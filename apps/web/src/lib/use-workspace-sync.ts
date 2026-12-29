import { stagedNoteFields } from './staged-note.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { announceWorkspaceFilesChanged } from './workspace-changes.js';
import { useQueryClient } from '@tanstack/react-query';
import type { RepositoryId } from '@mygitnotes/core/repository';
import { useFocusPage } from './use-focus-page.js';
import { convertedFocusFile, focusDeletionPending } from './old-focus-conversion.js';
import { legacyBookmarkRecoveries } from './legacy-bookmark-recovery.js';
import { useTranslation } from './i18n/index.js';
import { adoptDeviceDrafts, pendingDocumentDrafts } from './use-workspace-document.js';
import { CHANGES_DOCUMENT_CLIENTS, WORKSPACE_DOCUMENT_CLIENTS } from './workspace-document-clients.js';
import { AssetItem, FolderItem, GitStatus, NoteItem, WorkspaceConfig } from './types.js';
import { fetchAssets, fetchFolders, fetchGitStatus, fetchWorkspace, openWorkspaceEvents } from './api.js';
import { followPage } from './page-events.js';
import { clearCommittedNotes, type CommittedNote, discardShownWorkingNote, LIVE_MERGE_CONFLICT, readWorkingNotes, stagedEntry, updateWorkingNote, type WorkingNote, type WorkingNotes } from './working-notes.js';
import { isNotebookKey, resolveBareId } from './notebook-keys.js';
import { sameValue } from './merge-note.js';
import { invalidateNoteQueries, NOTE_QUERY_KEY } from './use-note-queries.js';
import { setWorkspaceNotebooks } from './workspace-links.js';
import { setNotebookPreferences } from './notebook-preferences.js';
import { openingNotebook, readLastNotebook, rememberLastNotebook } from './last-notebook.js';
import { DEFAULT_WORKSPACE_PREFERENCES } from '@mygitnotes/core/workspace-preferences';
import { listLocalDrafts } from './storage.js';
import { recordOpenedScopes } from './kept-drafts.js';
import { draftScope, draftStore, editable, notebookRepositories, repositoryOf, type WorkspaceRepository } from './workspace-repositories.js';
import { registerDemoRepositories } from './demo-storage.js';
import { useDemo } from './demo.js';
import { noteRefKey } from '@mygitnotes/core/note-query';
import { strandedDrafts } from './file-change-scope.js';
import { publishMdxComponents } from './mdx-components/availability.js';

export interface UseWorkspaceSyncOptions {
  routeNotebook?: string;
  onStageNote?: (note: NoteItem) => void;
}

/** Whether a workspace `change` event says the members changed, rather than files in a worktree. */
function membershipEvent(event: Event): boolean {
  try {
    return (JSON.parse(String((event as MessageEvent).data)) as { membership?: unknown; } | null)?.membership === true;
  } catch {
    return false;
  }
}

/** The revision component sources are read at on a remote workspace: every repository's. */
const componentRevision = (repositories: readonly Pick<WorkspaceRepository, 'id' | 'revision'>[]) => repositories.map(repository => `${repository.id}@${repository.revision ?? ''}`).join(',');

export function useWorkspaceSync(options: UseWorkspaceSyncOptions) {
  const { routeNotebook, onStageNote } = options;
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const inDemo = useDemo() !== null;
  // The translator stays out of the workspace refresh's dependencies: the refresh runs on mount and must not restart with the language.
  const translate = useRef(t);
  useEffect(() => {
    translate.current = t;
  }, [t]);

  const [folders, setFolders] = useState<FolderItem[]>([]);
  // True until the first folder list arrives; until then an empty `folders` means unknown, not none.
  const [foldersLoading, setFoldersLoading] = useState(true);
  // The workspace is identified by its default repository.
  const [sourceId, setSourceId] = useState('');
  const [remote, setRemote] = useState(false);
  const loadedWorkspace = useRef('');
  const refreshRequest = useRef(0);
  const [repositories, setRepositories] = useState<WorkspaceRepository[]>([]);
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(true);
  const [actionError, setActionError] = useState('');

  const [repoRoot, setRepoRoot] = useState<string>('');
  /** The deployment lets each visitor choose their repository. */
  const [repositoryChoice, setRepositoryChoice] = useState(false);
  /** Settings offers Core updates: for a local Core checkout, or a remote deployment's product repository. */
  const [coreUpdate, setCoreUpdate] = useState(false);
  /** The deployment runs the owner's components in `.mdx` notes (`mdxComponents`), and how many times a local workspace was refreshed. */
  const mdxComponents = useRef(false);
  const localRefreshes = useRef(0);
  /** The workspace configuration as routes and the app name it: every notebook by its key. */
  const [config, setConfig] = useState<WorkspaceConfig | null>(null);
  useEffect(() => {
    setWorkspaceNotebooks(config?.notebooks || []);
  }, [config]);
  const [serverGitStatus, setGitStatus] = useState<GitStatus | null>(null);
  const [assets, setAssets] = useState<AssetItem[]>([]);
  /** Staged remote drafts, by repository. */
  const [workingNotes, setWorkingNotes] = useState<Record<RepositoryId, WorkingNotes>>({});

  /** The key an old bare local id stands for in the loaded workspace, as the bare-id redirect resolves it. */
  const resolveBareNotebook = (localId: string) => resolveBareId(notebookRepositories(repositories), sourceId, localId);
  // A route that still names a bare local id selects the notebook it resolves to while the redirect replaces the URL.
  const routedNotebook = routeNotebook && !isNotebookKey(routeNotebook) ? resolveBareNotebook(routeNotebook) ?? routeNotebook : routeNotebook;
  const defaultRepository = repositories.find(repository => repository.id === sourceId);
  // The notebook last opened is remembered per workspace, by its default repository; a demo starts at its default notebook every visit.
  const lastNotebookScope = defaultRepository && !defaultRepository.demo ? defaultRepository.id : null;
  // Read again whenever the route changes, so returning to an address without a notebook finds the one just opened.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `routedNotebook` and `config` only mark when the stored value may have changed.
  const remembered = useMemo(() => (lastNotebookScope ? readLastNotebook(lastNotebookScope) : null), [lastNotebookScope, routedNotebook, config]);
  const selectedNotebookId = openingNotebook({ routed: routedNotebook, remembered, config });
  useEffect(() => {
    if (!config || !lastNotebookScope) return;
    if (routedNotebook && config.notebooks.some(notebook => notebook.id === routedNotebook)) rememberLastNotebook(lastNotebookScope, routedNotebook);
  }, [config, lastNotebookScope, routedNotebook]);

  const defaultRepositoryBranch = defaultRepository?.branch ?? '';
  const repositoryFor = (notebookId: string) => repositoryOf(repositories, notebookId);
  // Each note takes the preferences of its own repository; without a notebook, the default repository's, and with
  // none, the built-in ones. Children read them while they render — a `useState` initializer runs before any
  // effect — so setting them in an effect would hand the first mount the previous preferences.
  setNotebookPreferences(notebookId => (notebookId ? repositoryFor(notebookId)?.preferences : undefined) ?? defaultRepository?.preferences ?? DEFAULT_WORKSPACE_PREFERENCES);
  /** Whether an edit to the notebook ends as a working change or a local commit: it may be committed to, or it is a demo's. */
  const canWriteNotebook = (notebookId: string) => editable(repositoryFor(notebookId));
  /** Whether the server will change the notebook's files (moves, renames, assets): a demo repository never. */
  const canChangeFiles = (notebookId: string) => Boolean(repositoryFor(notebookId)?.write);
  const revisionFor = (notebookId: string) => repositoryFor(notebookId)?.revision ?? '';
  // A commit sets its repository's revision without a refresh; components read at the old one are read again.
  useEffect(() => {
    if (remote) publishMdxComponents({ on: mdxComponents.current, revision: componentRevision(repositories) });
  }, [remote, repositories]);
  const setRepositoryRevision = (id: RepositoryId, revision: string) => setRepositories(previous => previous.map(repository => repository.id === id ? { ...repository, revision } : repository));
  /** Keeps the revision a manifest save answered, since a refetch may still answer from the snapshot before it. */
  const setManifestRevision = (id: RepositoryId, configRevision: string) => setRepositories(previous => previous.map(repository => repository.id === id ? { ...repository, configRevision } : repository));
  const setNotebookRevision = (notebookId: string, revision: string) => {
    const repository = repositoryFor(notebookId);
    if (repository) setRepositoryRevision(repository.id, revision);
  };
  const available = repositories.filter(repository => !repository.unavailable);

  /** The draft store of the repository serving a notebook. */
  const draftStoreFor = (notebookId: string) => {
    const repository = repositoryFor(notebookId);
    if (!repository) throw new Error(`Notebook ${notebookId} is not served by any repository.`);
    return { repository, store: draftStore(repository) };
  };
  const readDraft = (notebookId: string, path: string): WorkingNote | undefined => readWorkingNotes(draftStoreFor(notebookId).store)[path];
  /** Every draft of the repository serving a notebook, by path, read as they are stored now rather than as last rendered. */
  const draftsFor = (notebookId: string): WorkingNotes => readWorkingNotes(draftStoreFor(notebookId).store);
  /** The draft at a path of one repository, as the Changes dialog names it. */
  const readDraftIn = (repositoryId: RepositoryId, path: string): WorkingNote | undefined => {
    const repository = available.find(candidate => candidate.id === repositoryId);
    return repository ? readWorkingNotes(draftStore(repository))[path] : undefined;
  };
  const updateDraft = (notebookId: string, path: string, entry: WorkingNote | null) => {
    const { repository, store } = draftStoreFor(notebookId);
    const entries = updateWorkingNote(store, path, entry);
    setWorkingNotes(previous => ({ ...previous, [repository.id]: entries }));
  };
  /**
   * Drops the draft at a path only while storage still holds `shown`, the version the person saw; without one it drops
   * nothing. Either way the drafts are read again, so what the page offers next is what storage keeps.
   */
  const discardShownDraft = (notebookId: string, path: string, shown?: WorkingNote): boolean => {
    const { repository, store } = draftStoreFor(notebookId);
    const { entries, dropped } = shown ? discardShownWorkingNote(store, path, shown) : { entries: readWorkingNotes(store), dropped: false };
    setWorkingNotes(previous => ({ ...previous, [repository.id]: entries }));
    return dropped;
  };
  /** Clears the drafts a commit to `repository` sent, keeping any edit made meanwhile, on the note the commit stored. */
  const clearCommittedDrafts = (repository: WorkspaceRepository, sent: WorkingNotes, committed?: Record<string, CommittedNote>) => {
    const entries = clearCommittedNotes(draftStore(repository), sent, committed);
    setWorkingNotes(previous => ({ ...previous, [repository.id]: entries }));
  };

  // Workspace documents live in each notebook repository; the open notebook's repository serves Screen and Focus.
  const documentRepository = repositoryFor(selectedNotebookId);
  const documentOwner = documentRepository && !documentRepository.unavailable ? { id: documentRepository.id, alias: documentRepository.alias, ...(documentRepository.demo ? { demo: true } : {}) } : undefined;
  const refreshGitStatus = () => {
    void fetchGitStatus().then((result) => setGitStatus(result.status));
  };
  const focusFile = useFocusPage(documentOwner, refreshGitStatus, remote, Boolean(config && sourceId));
  // Online, once the old Focus file's deletion waits in Changes, its named Focuses are converted: their files list them.
  const focus = remote && documentOwner && focusDeletionPending(documentOwner) ? convertedFocusFile(focusFile) : focusFile;

  const documents = [focus];
  /**
   * What a file change to `paths` (files or folders of `notebookId`) would strand: the notes under them that hold a
   * staged or unsaved editor draft, except the `carried` ones the change moves along itself, and a pending Focus that
   * names one of those paths, by its file. Drafts elsewhere stay valid: the commit that sends them merges the change.
   */
  const draftsUnder = (notebookId: string, paths: readonly string[], carried: readonly string[] = []): string[] => {
    if (legacyBookmarkRecoveries(repositories.map(repository => repository.id)).length > 0) throw new Error(t('legacyOutline.blocker'));
    const repository = repositoryFor(notebookId);
    if (!repository || repository.unavailable || paths.length === 0) return [];
    const drafts = [...Object.keys(readWorkingNotes(draftStore(repository))), ...listLocalDrafts(draftScope(repository)).map(draft => draft.path)];
    const pages = [...pendingDocumentDrafts(WORKSPACE_DOCUMENT_CLIENTS, [repository]), ...documents.filter(document => document.dirty)].map(document => ({ file: document.file, page: document.page }));
    return strandedDrafts({ notebookId, paths: [...paths], carried: [...carried] }, drafts, pages);
  };
  // Remote drafts wait in Changes until committed, whichever notebook is open; local ones autosave to the working tree.
  // The Focus layout is no such draft online: it stays on this device (`deviceKey`).
  const pendingDocuments = remote ? pendingDocumentDrafts(CHANGES_DOCUMENT_CLIENTS, repositories.filter(editable)) : [];
  const writable = repositories.filter(editable).map(repository => repository.id).join('\n');
  const writableOwners = repositories.filter(editable).map(repository => `${repository.id}\t${repository.alias}`).join('\n');
  // Focus drafts an earlier version left in Changes become this device's layouts, the closed repositories' included.
  useEffect(() => {
    if (remote) adoptDeviceDrafts(WORKSPACE_DOCUMENT_CLIENTS, writableOwners.split('\n').filter(Boolean).map(line => line.split('\t')).map(([id, alias]) => ({ id, alias })));
  }, [remote, writableOwners]);
  /** Drafts of the repositories this requester may commit to, by `noteRefKey`: two repositories can hold the same path. */
  const activeWorkingNotes = useMemo<WorkingNotes>(() => (remote ? Object.fromEntries(writable.split('\n').filter(Boolean).flatMap(id => Object.values(workingNotes[id] ?? {})).map(entry => [noteRefKey(entry.note), entry])) : {}), [remote, writable, workingNotes]);

  /* eslint-disable react/use-memo -- The joined pending-document repositories and paths intentionally form a stable primitive projection key. */
  /* eslint-disable react-hooks/exhaustive-deps -- Pending file paths are the status projection key; newly allocated document controllers with the same paths must retain the memoized status identity. */
  const gitStatus = useMemo<GitStatus | null>(() => {
    if (remote) {
      return { branch: defaultRepositoryBranch, isClean: !pendingDocuments.length && Object.keys(activeWorkingNotes).length === 0, staged: [], modified: [...Object.values(activeWorkingNotes).filter((entry) => entry.base).map((entry) => entry.note.path), ...pendingDocuments.map((document) => document.file)], untracked: Object.values(activeWorkingNotes).filter((entry) => !entry.base).map((entry) => entry.note.path) };
    }
    return serverGitStatus;
  }, [remote, defaultRepositoryBranch, serverGitStatus, pendingDocuments.map((document) => `${document.repository}\t${document.file}`).join('\n'), activeWorkingNotes]);
  /* eslint-enable react-hooks/exhaustive-deps */
  /* eslint-enable react/use-memo */

  const scopes = available.map(repository => `${repository.id}\t${draftScope(repository)}\t${repository.alias}`).join('\n');
  // A demo's drafts are cleared on their own clock, so the offline screen does not list them.
  const keptScopes = available.filter(repository => !repository.demo).map(repository => draftScope(repository)).join('\n');
  // The offline screen lists only the drafts of what this session opened. Nothing loaded yet leaves the earlier record alone.
  useEffect(() => {
    const opened = keptScopes.split('\n').filter(Boolean);
    if (opened.length > 0) recordOpenedScopes(localStorage, opened);
  }, [keptScopes]);
  useEffect(() => {
    const refresh = (event: StorageEvent) => {
      for (const line of scopes.split('\n').filter(Boolean)) {
        const [id, scope, alias] = line.split('\t');
        if (event.key !== `gh_notes_working:${scope}`) continue;
        try {
          setWorkingNotes(previous => ({ ...previous, [id]: readWorkingNotes({ scope, alias }) }));
        } catch (error) {
          setActionError((error as Error).message);
        }
      }
    };
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, [scopes]);

  // The workspace answer is applied, and the page shown, before folders arrive, so the note queries
  // keyed by source and revision start in parallel with `/api/folders` instead of waiting behind it;
  // the folder tree fills in when its answer lands.
  // `fresh` reads each branch head past the server's cache, which may still hold a head from
  // before a commit when another server instance answers.
  const refreshWorkspace = useCallback(async (fresh?: boolean) => {
    const request = ++refreshRequest.current;
    try {
      const ws = await fetchWorkspace(fresh === true);
      if (request !== refreshRequest.current) return;
      // A tab that was signed in and lost its session is answered with the demo: say so instead of showing its notebooks as the person's own.
      if (!inDemo && ws.repositories.some(repository => repository.demo)) throw new Error(translate.current('demo.sessionEnded'));
      // The reverse: the server did not take this page for the demo (the browser hid its address) and answered with the person's own repositories; one of them anywhere in the answer is enough to open none, and they never open under the demo's copy.
      if (inDemo && ws.repositories.some(repository => !repository.demo)) throw new Error(translate.current('demo.referrer'));
      // No repository at all is a demo cookie that did not arrive, which the gate explains on the first load.
      if (inDemo && ws.repositories.length === 0) throw new Error(translate.current('demo.cookies'));
      const folderRequest = fetchFolders();
      const workspace = JSON.stringify([ws.defaultRepository, ws.repositories.map((repository) => [repository.id, repository.branch]), ws.keyedConfig?.notebooks.map((nb) => [nb.id, nb.root])]);
      // A local workspace has no revisions, so its cached answers are refetched by hand.
      if (ws.local && loadedWorkspace.current) void invalidateNoteQueries(queryClient);
      if (loadedWorkspace.current !== workspace) setFoldersLoading(true);
      loadedWorkspace.current = workspace;
      setSourceId(ws.defaultRepository ?? '');
      setRemote(!ws.local);
      setRepositories((previous) => (sameValue(previous, ws.repositories) ? previous : ws.repositories));
      setLoadError('');
      setRepoRoot(ws.repoRoot ?? '');
      setRepositoryChoice(ws.repositoryChoice === true);
      setCoreUpdate(ws.coreUpdate === true);
      // Component sources are read again at each revision: a remote repository's, or every refresh of a local workspace, which follows its edits.
      mdxComponents.current = ws.mdxComponents === true;
      publishMdxComponents({ on: mdxComponents.current, revision: ws.local ? `local:${++localRefreshes.current}` : componentRevision(ws.repositories) });
      setConfig((previous) => (sameValue(previous, ws.keyedConfig) ? previous : ws.keyedConfig));
      // Demo repositories register first: a scope made on another head of the demo is cleared before its drafts are read.
      registerDemoRepositories(ws.local ? [] : ws.repositories);
      setWorkingNotes(ws.local ? {} : Object.fromEntries(ws.repositories.filter((repository) => !repository.unavailable).map((repository) => [repository.id, readWorkingNotes(draftStore(repository))])));
      setGitStatus(ws.repositories.find((repository) => repository.id === ws.defaultRepository)?.gitStatus ?? null);
      setLoading(false);

      const folderList = await folderRequest;
      if (request !== refreshRequest.current) return;
      setFolders((previous) => (sameValue(previous, folderList) ? previous : folderList));
      setFoldersLoading(false);
    } catch (err) {
      if (request !== refreshRequest.current) return;
      loadedWorkspace.current = '';
      setFolders([]);
      setFoldersLoading(false);
      setAssets([]);
      setConfig(null);
      setLoadError(err instanceof Error ? err.message : 'Failed to load workspace');
    } finally {
      if (request === refreshRequest.current) setLoading(false);
    }
  }, [queryClient, inDemo]);

  useEffect(() => {
    void refreshWorkspace();
    return () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps -- Invalidate the latest request, including refreshes started after mounting; this ref is a sequence counter, not a DOM node.
      refreshRequest.current++;
    };
  }, [refreshWorkspace]);

  /** After a membership change, here or in another tab: the workspace again, and no cached result of a repository that left or was hidden. */
  const membershipChanged = useCallback(async () => {
    await refreshWorkspace(true);
    await queryClient.resetQueries({ queryKey: NOTE_QUERY_KEY });
  }, [refreshWorkspace, queryClient]);

  // A local workspace hears of files changed outside the app (an editor, an agent, Git) from the
  // server's watcher; it reconnects when its repositories change, so a newly mapped worktree is watched.
  // A membership change made in any tab arrives here too, so every tab drops a repository that was hidden or removed.
  const watchedRepositories = remote || !sourceId ? '' : repositories.map(repository => repository.id).join('\n');
  useEffect(() => {
    if (!watchedRepositories) return;
    return followPage(restored => {
      const events = openWorkspaceEvents();
      events.addEventListener('change', event => {
        announceWorkspaceFilesChanged();
        void (membershipEvent(event) ? membershipChanged() : refreshWorkspace());
      });
      // A page restored from the back/forward cache missed the changes made while it was away, and the stream replays none.
      if (restored) {
        announceWorkspaceFilesChanged();
        void membershipChanged();
      }
      return events;
    });
  }, [watchedRepositories, refreshWorkspace, membershipChanged]);

  useEffect(() => {
    if (!sourceId || !config) return;
    let active = true;
    fetchAssets(selectedNotebookId).then((items) => {
      if (active) setAssets(items);
    }).catch(console.error);
    return () => {
      active = false;
    };
  }, [sourceId, selectedNotebookId, config]);

  /**
   * Stages `note` against `base`; with `deleted`, stages the deletion of `base`; `sent` is a new note's text as a commit is about to send it. A live note's conflict draft is never
   * written over: the person picks what to keep first (`updateDraft(…, null)` drops it), so this throws instead.
   */
  const stageWorkingNote = (note: NoteItem, base: NoteItem | null, blocked?: string, deleted?: boolean, sent?: WorkingNote['sent']) => {
    note = stagedNoteFields(note);
    const previous = readDraft(note.notebookId, note.path);
    if (previous?.blocked === LIVE_MERGE_CONFLICT && !(blocked === LIVE_MERGE_CONFLICT && sameValue(previous.note, note))) throw new Error(translate.current('live.conflictPending'));
    const entry = stagedEntry(previous, note, base, { blocked, deleted, sent });
    if (!sameValue(previous, entry)) updateDraft(note.notebookId, note.path, entry);
    onStageNote?.(note);
    return note;
  };

  return { selectedNotebookId, resolveBareNotebook, folders, foldersLoading, setFolders, sourceId, remote, repositories, defaultRepository, defaultRepositoryBranch, repositoryFor, canWriteNotebook, canChangeFiles, revisionFor, setRepositoryRevision, setNotebookRevision, setManifestRevision, loadError, loading, setLoading, actionError, setActionError, repoRoot, repositoryChoice, coreUpdate, config, setConfig, serverGitStatus, gitStatus, setGitStatus, assets, setAssets, workingNotes, activeWorkingNotes, readDraft, draftsFor, readDraftIn, updateDraft, discardShownDraft, clearCommittedDrafts, draftsUnder, focus, documents, pendingDocuments, refreshWorkspace, membershipChanged, stageWorkingNote };
}
