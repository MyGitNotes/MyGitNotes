import fs from 'node:fs';
import path from 'node:path';
import type express from 'express';
import { aliasedMedia, type AvailableRepository, type CommitAuthor, createRemoteSource, createWorkspaceRepositories, isBareNotebookId, KEY_SEPARATOR, type KeyedNotebook, liveEditorOf, type LiveIdentity, type LiveNotes, liveRepository, localIdIn, localManifest, type NotebookConfig, type NotebookKey, notebookKey, type NoteCatalog, parseRevisions, prewarmNotebookScans, type RemoteCache, type RemoteChange, type RemoteCommitHeard, RemoteManifest, type RemoteSource, type RepositoryCatalog, type RepositoryId, RepositoryUnavailableError, sameSite, SourceError, SUPPORTED_SCHEMA_VERSION, visibleMembers, WORKSPACE_CONFIG_FILENAME, workspaceCatalog, type WorkspaceConfig, type WorkspaceConfigSource, type WorkspaceDocument, workspaceDocument, type WorkspaceMember, type WorkspacePerson, type WorkspaceRepositories, type WorkspaceRequest, type WorkspaceSettings, WorkspaceSetupError, type WorkspaceSite } from '@mygitnotes/core';
import { stageAndCommit } from '@mygitnotes/git';
import type { EditionSources } from './edition-sources.js';
import { CredentialRejected } from './auth.js';
import { identityOf, type IdentityOrSessions, type SignedIn } from './identity.js';
import { membershipGeneration } from './event-stream.js';
import { regularPath } from './workspace-files.js';

export interface LocalHandle {
  kind: 'local';
  id: RepositoryId;
  root: string;
}
export interface RemoteHandle {
  kind: 'remote';
  id: RepositoryId;
  reader: RemoteSource;
  /** Whether the request carries a signed-in credential for this repository. */
  authenticated: boolean;
}
export type RepositoryHandle = LocalHandle | RemoteHandle;
export type RequestWorkspace = WorkspaceRepositories<RepositoryHandle>;

/** A notebook as its repository's manifest declares it, without its workspace key. */
const localNotebook = ({ key: _key, ...notebook }: KeyedNotebook): NotebookConfig => notebook;

/** How a workspace is opened beyond its settings and credential. */
export interface OpenOptions {
  /** Re-read each remote repository's branch head instead of using a cached one (`?fresh=1`). */
  fresh?: boolean;
  /** The person the request acts for, whether or not they hold a credential on the site. */
  person?: WorkspacePerson;
  /** Whom the commits the request makes on the site's provider are authored by (`SignedIn.author`); without one, the credential's account. */
  author?: CommitAuthor;
  /** How the live editor shows and credits the person (`SignedIn.live`); without one, `author`. It authors no ordinary commit. */
  live?: LiveIdentity;
  /** Opens edition members; without it an edition member is unavailable. */
  editionSources?: EditionSources;
  /** The request as the configuration source saw it, handed to the edition. */
  request?: WorkspaceRequest;
  /** Why a provider member cannot open for a person with no credential on the site. */
  noCredentialMessage?: (site: WorkspaceSite) => string;
  /**
   * An edition's live editor: a remote repository it covers, opened for a signed-in person, reads its checked-out notes
   * from the editor and refuses Git writes to them. A signed-out request gets no view and makes no adapter call.
   */
  liveNotes?: LiveNotes;
  /**
   * Hears of each commit a remote repository opened here makes through its reader (`RemoteSource.onCommit`): the
   * repository, the commit's changes, and its revision. `/mcp` publishes its writes with it; a browser request's routes
   * publish their own.
   */
  committed?: (repository: RemoteHandle, changes: readonly RemoteChange[], commit: RemoteCommitHeard) => void;
}

/**
 * Opens the workspace of one request: each visible member of its settings, from its worktree in a local deployment
 * or through the provider with the request's credential in a remote one, each with its own manifest.
 */
export function openWorkspace(settings: WorkspaceSettings, token: string | undefined, cache?: RemoteCache, { fresh = false, person, author, live, editionSources, request = { headers: {} }, noCredentialMessage, liveNotes, committed }: OpenOptions = {}): RequestWorkspace {
  const members = visibleMembers(settings);
  if (settings.site.type === 'local') {
    return createWorkspaceRepositories<RepositoryHandle>({
      members,
      // A repository added beside the deployment's own creates its first manifest at its root, where every notebook root
      // is relative to; the deployment's own source keeps creating it under notes/, as it did as the home repository.
      manifest: (member, handle) => settings.manifest(member, () => localManifest((handle as LocalHandle).root, stageAndCommit, member.editable === 'environment' ? undefined : WORKSPACE_CONFIG_FILENAME)),
      async openRepository(member) {
        const worktree = member.localPath;
        if (!worktree) return { reason: 'unmapped', message: `No worktree is mapped for ${member.ref.id}. Add it under repositories in mygitnotes.server.yaml.` };
        // A platform repository is mapped to the worktree that checks it out; a local source is its directory, which
        // may lie inside a worktree (the examples workspace does).
        if (member.ref.source.type !== 'local' && !fs.existsSync(path.join(worktree, '.git'))) return { reason: 'unmapped', message: `${worktree} is not a Git worktree.` };
        return { kind: 'local', id: member.ref.id, root: worktree };
      },
    });
  }
  const { site } = settings;
  /** Hands an opened reader the request's view of the live editor of its repository, when one covers it and someone is signed in. */
  const attachLive = (reader: RemoteSource, member: WorkspaceMember, scope: () => Promise<WorkspaceConfig>) => {
    if (!liveNotes || !person) return;
    const view = liveRepository({ liveNotes, context: { person, ...(author ? { author } : {}), ...(live ? { live } : {}), request }, repository: member.ref.id, alias: member.alias, notebooks: async () => (await scope()).notebooks, ...(process.env.APP_URL ? { appUrl: process.env.APP_URL } : {}) });
    if (view) reader.useLive(view);
  };
  /** An opened repository as the workspace hands it on; its reader reports its commits where the caller listens. */
  const opened = (id: RepositoryId, reader: RemoteSource, authenticated: boolean): RemoteHandle => {
    const handle: RemoteHandle = { kind: 'remote', id, reader, authenticated };
    if (committed) reader.onCommit((changes, commit) => committed(handle, changes, commit));
    return handle;
  };
  return createWorkspaceRepositories<RepositoryHandle>({
    members,
    manifest: (member, handle) => settings.manifest(member, () => new RemoteManifest((handle as RemoteHandle).reader)),
    // Signed out, a member the provider refused answers as a missing one, so a guessed private name is not confirmed.
    // An edition repository is the edition's to refuse, and says so to the person it refused.
    refusedAsMissing: member => !token && member.ref.source.type !== 'edition',
    async openRepository(member, scope) {
      const { ref } = member;
      if (ref.source.type === 'edition') {
        if (!editionSources) return { reason: 'unsupported-platform', message: `${ref.id} is not on the workspace's platform and site.` };
        try {
          const reader = editionSources.open(ref.source, { person, request }, cache, scope);
          await reader.getSnapshot(fresh);
          attachLive(reader, member, scope);
          return opened(ref.id, reader, Boolean(person));
        } catch (error) {
          if (error instanceof RepositoryUnavailableError) return { reason: error.reason, message: error.message };
          throw error;
        }
      }
      if (ref.source.type === 'local' || !sameSite(site, ref.source)) return { reason: 'unsupported-platform', message: `${ref.id} is not on the workspace's platform and site.` };
      // A signed-in person with no credential here reaches nothing on this site, and no provider request says otherwise.
      if (person && !token) return { reason: 'no-credential', message: noCredentialMessage?.(site) ?? 'No credential for this repository.' };
      const reader = createRemoteSource(ref.source, token, fetch, cache, scope, author);
      try {
        await reader.getSnapshot(fresh);
      } catch (error) {
        // A signed-out request the default repository refuses fails as a whole, as before repository workspaces, so
        // the page asks the visitor to sign in instead of opening an empty workspace.
        const signInFirst = !token && member.default && error instanceof RepositoryUnavailableError && error.reason === 'no-access';
        if (error instanceof RepositoryUnavailableError && !signInFirst) return { reason: error.reason, message: error.message };
        throw error;
      }
      attachLive(reader, member, scope);
      return opened(ref.id, reader, Boolean(token));
    },
  });
}

/**
 * Whether a request opened with these settings gets a live editor view of any repository: someone is signed in and the
 * editor covers one of its remote members. Without one, the request sees the tools and fields it saw before live notes.
 */
export function hasLiveView(settings: WorkspaceSettings, person: WorkspacePerson | undefined, liveNotes: LiveNotes | undefined): boolean {
  if (!liveNotes || !person || settings.site.type === 'local') return false;
  return visibleMembers(settings).some(member => member.ref.source.type !== 'local' && liveEditorOf(liveNotes, member.ref.id) !== null);
}

/** Resolves the request's workspace once and stores it in `res.locals.workspace`. */
export function requestWorkspace(auth: IdentityOrSessions, configSource: WorkspaceConfigSource, cache?: RemoteCache, editionSources?: EditionSources, liveNotes?: LiveNotes): express.RequestHandler {
  const identity = identityOf(auth, configSource);
  return async (req, res, next) => {
    // Recorded before the members are read, so an event stream opened from them knows when a change came meanwhile.
    res.locals.membershipGeneration = membershipGeneration();
    let settings: WorkspaceSettings;
    try {
      settings = await configSource.settings(req);
    } catch (error) {
      if (error instanceof WorkspaceSetupError) return res.status(503).json({ error: error.message, setupRequired: true });
      return next(error);
    }
    let token: string | undefined, person: SignedIn | null = null;
    if (settings.site.type !== 'local') {
      try {
        token = await identity.token(req, res, settings.site);
        person = await identity.signedIn(req, res);
      } catch (error) {
        if (error instanceof CredentialRejected) return res.status(401).json({ error: 'Session unavailable. Sign in again.' });
        // The session store or provider did not answer; the reader's session still stands.
        console.warn(`[auth] session service unavailable: ${(error as Error).message}`);
        return res.status(503).json({ error: 'Session service temporarily unavailable. Retry shortly.' });
      }
    }
    res.locals.workspace = openWorkspace(settings, token, cache, { fresh: req.query.fresh === '1', ...(person ? { person: person.person } : {}), ...(person?.author ? { author: person.author } : {}), ...(person?.live ? { live: person.live } : {}), ...(editionSources ? { editionSources } : {}), ...(liveNotes ? { liveNotes } : {}), request: req, noCredentialMessage: site => identity.noCredentialMessage(site) });
    res.locals.token = token;
    res.locals.person = person;
    res.locals.site = settings.site;
    res.locals.members = settings.members;
    next();
  };
}

/** Every member of the request's workspace, hidden ones included, as its settings list them; nothing is opened. */
export function requestMembers(res: express.Response): WorkspaceMember[] {
  const members = res.locals.members as WorkspaceMember[] | undefined;
  if (!members) throw new SourceError('Workspace unavailable.', 503);
  return members;
}

/** The signed-in platform token of the request, for calls outside its repositories such as Gists. */
export function requestToken(res: express.Response): string | undefined {
  return res.locals.token as string | undefined;
}

/** The person signed in on the request, as the identity service sees them; null when nobody is. */
export function requestPerson(res: express.Response): SignedIn | null {
  return (res.locals.person as SignedIn | null | undefined) ?? null;
}

/** The platform and site of the request's workspace. */
export function requestSite(res: express.Response): WorkspaceSite {
  const site = res.locals.site as WorkspaceSite | undefined;
  if (!site) throw new SourceError('Workspace unavailable.', 503);
  return site;
}

export function workspaceOf(res: express.Response): RequestWorkspace {
  const workspace = res.locals.workspace as RequestWorkspace | undefined;
  if (!workspace) throw new SourceError('Workspace unavailable.', 503);
  return workspace;
}

/** The default repository's handle with its manifest; 404 in a workspace without one. */
export async function defaultRepository(res: express.Response): Promise<{ id: RepositoryId; handle: RepositoryHandle; alias: string; config: WorkspaceConfig; }> {
  const workspace = workspaceOf(res);
  const { ref, handle, alias } = await workspace.defaultRepository();
  return { id: ref.id, handle, alias, config: await workspace.scope(ref.id) };
}

/**
 * Parses every local worktree's notebooks in the background once the server listens, so the first page load does not
 * wait for a cold scan; requests arriving meanwhile are served between batches of files. A remote workspace has nothing to warm.
 */
export async function prewarmLocalScans(configSource: WorkspaceConfigSource): Promise<void> {
  const settings = await configSource.settings({ headers: {} });
  if (settings.site.type !== 'local') return;
  const repositories = await openWorkspace(settings, undefined).all();
  for (const repository of repositories) {
    if ('handle' in repository && repository.handle.kind === 'local') await prewarmNotebookScans(repository.handle.root, repository.notebooks.map(localNotebook));
  }
}

/** The note catalog over every available repository of the request's workspace, checked against the `revisions` the caller works from. */
export async function requestCatalog(res: express.Response, revisions: unknown, open: (handle: RepositoryHandle, notebooks: NotebookConfig[]) => RepositoryCatalog): Promise<NoteCatalog> {
  const expected = parseRevisions(revisions);
  const workspace = workspaceOf(res);
  const [config, repositories] = await Promise.all([workspace.keyedConfig(), workspace.all()]);
  const available = repositories.filter((repository): repository is AvailableRepository<RepositoryHandle> => 'handle' in repository);
  return workspaceCatalog(
    config ?? { schema_version: SUPPORTED_SCHEMA_VERSION, workspace: { title: '', default_notebook: '' }, notebooks: [] },
    available.map(repository => {
      const notebooks = repository.notebooks.map(localNotebook);
      return { id: repository.ref.id, alias: repository.alias, notebooks, catalog: open(repository.handle, notebooks) };
    }),
    expected,
  );
}

/** The repository a workspace-level request names, or the default repository when it names none; with that repository's manifest. */
export async function repositoryOrDefault(res: express.Response, id: unknown): Promise<{ id: RepositoryId; alias: string; handle: RepositoryHandle; config: WorkspaceConfig; }> {
  const workspace = workspaceOf(res);
  if (id !== undefined && typeof id !== 'string') throw new SourceError('repository must be a string.');
  const { ref, alias, handle } = id ? await workspace.byId(id) : await workspace.defaultRepository();
  return { id: ref.id, alias, handle, config: await workspace.scope(ref.id) };
}

/** The repository a request names in its `repository` field. */
export async function namedRepository(res: express.Response, id: unknown): Promise<AvailableRepository<RepositoryHandle>> {
  if (typeof id !== 'string' || !id) throw new SourceError('repository is required.');
  return workspaceOf(res).byId(id);
}

/** The remote repository a request names, with its handle. */
export async function namedRemote(res: express.Response, id: unknown): Promise<RemoteHandle> {
  const { handle } = await namedRepository(res, id);
  if (handle.kind !== 'remote') throw new SourceError('This operation requires a remote source.', 400);
  return handle;
}

/** The local worktree a request names, with the manifest scope it serves. */
export async function namedLocal(res: express.Response, id: unknown): Promise<{ root: string; config: WorkspaceConfig; }> {
  const { ref, handle } = await namedRepository(res, id);
  if (handle.kind !== 'local') throw new SourceError('This operation requires a local workspace.', 400);
  return { root: handle.root, config: await workspaceOf(res).scope(ref.id) };
}

/**
 * A repository with the manifest scope it serves (local ids) and the notebook a request named or a path fell in.
 * `notebook.id` is the local id that repository content stores; `key` is how responses name it.
 */
export interface ResolvedRepository {
  handle: RepositoryHandle;
  alias: string;
  config: WorkspaceConfig;
  notebook: NotebookConfig;
  key: NotebookKey;
}

const resolved = async (workspace: RequestWorkspace, entry: AvailableRepository<RepositoryHandle> & { notebook: KeyedNotebook; }): Promise<ResolvedRepository> => ({ handle: entry.handle, alias: entry.alias, config: await workspace.scope(entry.ref.id), notebook: localNotebook(entry.notebook), key: entry.notebook.key });

/** The repository of the notebook a request names by its key. */
export async function notebookRepository(res: express.Response, notebookId: unknown): Promise<ResolvedRepository> {
  if (typeof notebookId !== 'string' || !notebookId) throw new SourceError('notebookId is required.');
  const workspace = workspaceOf(res);
  return resolved(workspace, await workspace.forNotebook(notebookId));
}

/** The local id a request's notebook key names inside one repository; a key of another repository is refused. */
export function localNotebookId(alias: string, notebookId: string): string {
  const local = localIdIn(alias, notebookId);
  if (local === null) throw new SourceError(`Notebook ${notebookId} does not belong to this repository.`, 400);
  return local;
}

/**
 * A workspace document as a request names it (notebook keys) turned into what the repository stores (local ids), or back.
 * A stored value that is no valid local id (hand-edited or old data) names no notebook a key could stand for: it passes
 * both ways unchanged, so the document still loads and saves. A bare local id or another repository's key is refused.
 */
export const storedDocument = <T>(document: WorkspaceDocument<T>, alias: string, value: T): T => document.mapNotebookIds(value, id => isBareNotebookId(id) || id.includes(KEY_SEPARATOR) ? localNotebookId(alias, id) : id);
export const keyedDocument = <T>(document: WorkspaceDocument<T>, alias: string, value: T): T => document.mapNotebookIds(value, id => isBareNotebookId(id) ? notebookKey(alias, id) : id);

/** A workspace document draft a commit request carries; a `null` page deletes the file. */
export interface DocumentDraft {
  path: string;
  page: unknown;
  base: unknown;
}

/**
 * The workspace document drafts of a commit request with their notebook keys turned into the repository's local ids.
 * A request without drafts has none; a draft that names no document or fails its schema passes unchanged, for the commit to refuse.
 */
export function storedDocumentDrafts(alias: string, documents: unknown): DocumentDraft[] {
  if (documents === undefined) return [];
  if (!Array.isArray(documents)) throw new SourceError('Select between 1 and 200 files.');
  return documents.map((draft: DocumentDraft) => {
    const document = typeof draft?.path === 'string' ? workspaceDocument(draft.path) : undefined;
    if (!document) return draft;
    const page = draft.page === null ? { success: true as const, data: null } : document.schema.safeParse(draft.page), base = document.schema.safeParse(draft.base);
    if (!page.success || !base.success) return draft;
    return { ...draft, page: page.data === null ? null : storedDocument(document, alias, page.data), base: storedDocument(document, alias, base.data) };
  });
}

/**
 * The repository of a note or asset path: through the notebook the request names, which must
 * contain the path, or else through the notebook whose root contains it. With `aliasedMedia`, a media file under a
 * notebook's path alias target (`@/assets/x.png` → `blog/src/assets/x.png`) also belongs to that notebook.
 */
export async function noteRepository(res: express.Response, file: unknown, notebookId?: unknown, options: { aliasedMedia?: boolean; } = {}): Promise<ResolvedRepository> {
  if (typeof file !== 'string' || !file) throw new SourceError('path is required.');
  if (workspaceDocument(file)) throw new SourceError('Workspace metadata is protected.', 403);
  let found: ResolvedRepository;
  if (notebookId !== undefined && notebookId !== '') {
    found = await notebookRepository(res, notebookId);
    if (!file.startsWith(`${found.notebook.root}/`) && !(options.aliasedMedia && aliasedMedia(file, found.notebook))) throw new SourceError('Path is not in the named notebook.', 403);
  } else {
    const workspace = workspaceOf(res);
    found = await resolved(workspace, await workspace.forPath(file, options));
  }
  // Match managed-file policy: a lexical notebook path cannot alias metadata or another owner.
  if (found.handle.kind === 'local') regularPath(found.handle.root, file.replace(/\\/g, '/'));
  return found;
}

/** Every available repository of the request's workspace with its alias and the manifest scope it serves. */
export async function eachRepository(res: express.Response): Promise<{ id: RepositoryId; alias: string; handle: RepositoryHandle; config: WorkspaceConfig; }[]> {
  const workspace = workspaceOf(res);
  const entries = (await workspace.all()).filter((entry): entry is AvailableRepository<RepositoryHandle> => 'handle' in entry);
  return Promise.all(entries.map(async entry => ({ id: entry.ref.id, alias: entry.alias, handle: entry.handle, config: await workspace.scope(entry.ref.id) })));
}

/** A local handle, for routes that exist only in a local workspace. */
export function asLocal(handle: RepositoryHandle): LocalHandle {
  if (handle.kind !== 'local') throw new SourceError('This operation requires a local workspace.', 400);
  return handle;
}

/** A remote handle, for routes that exist only for remote sources. */
export function asRemote(handle: RepositoryHandle): RemoteHandle {
  if (handle.kind !== 'remote') throw new SourceError('This operation requires a remote source.', 400);
  return handle;
}

/** The local default worktree with its manifest. */
export async function localRepository(res: express.Response): Promise<{ root: string; config: WorkspaceConfig; }> {
  const { handle, config } = await defaultRepository(res);
  return { root: asLocal(handle).root, config };
}
