import { type RefObject, useEffect, useMemo } from 'react';
import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { type NoteRef, noteRefKey } from '@mygitnotes/core/note-query';
import type { RepositoryId } from '@mygitnotes/core/repository';
import type { FolderItem, NotebookConfig } from './types.js';
import { overlayDraftPaths } from './draft-overlay.js';
import { noteDrafts } from './note-templates.js';
import { noteLookupOptions, notePathsOptions, noteQueryInput, type NoteQueryScope, useNoteQueryScope } from './use-note-queries.js';
import { keyedAppUrl, parseWorkspaceRoute } from './routes.js';
import { type FolderTree, folderTree, notebookOfPath, noteLinkCandidates, noteLinkListedFolders, resolveNoteLinkPath, resolveWorkspaceHref, type WorkspaceLink } from './workspace-links.js';
import type { NotebookKey } from '@mygitnotes/core/notebook-key';
import { resolveBareId } from './notebook-keys.js';

/** What a link can reach: the notebooks in its source note's repository, and the source notebook when known. */
export interface LinkScope {
  source?: NotebookConfig;
  notebooks: NotebookConfig[];
  /** The key an app link's bare notebook id stands for, by the rule that redirects old URLs. */
  resolve: (localId: string) => NotebookKey | null;
}

/**
 * A link resolves within its source note's repository. The source notebook is the nearest
 * `data-source-notebook`, since notebook roots may repeat across repositories; without one it
 * is the notebook whose root holds the source path.
 */
export function linkScope(element: HTMLElement, notebooks: NotebookConfig[], repositories: Record<string, RepositoryId>, defaultRepository: RepositoryId): LinkScope {
  const sourceId = element.closest<HTMLElement>('[data-source-notebook]')?.dataset.sourceNotebook;
  const source = notebooks.find(nb => nb.id === sourceId) ?? notebookOfPath(element.dataset.sourcePath || '', notebooks);
  const repository = source && repositories[source.id];
  return { source, notebooks: source ? notebooks.filter(nb => (repositories[nb.id] ?? '') === (repository ?? '')) : [], resolve: localId => resolveBareId(repositories, defaultRepository, localId) };
}

/** Path aliases come from the source notebook when known. */
export const linkAliases = (scope: LinkScope) => scope.source ? scope.source.pathAliases ?? {} : scope.notebooks;

/** An app link with a bare notebook id names the notebook's key instead, keeping its path, query and fragment. */
export function keyedLink(link: WorkspaceLink, scope: LinkScope): WorkspaceLink {
  return link.kind === 'route' ? { kind: 'route', url: keyedAppUrl(link.url, scope.resolve) } : link;
}

/** The notes a path link may name (`noteLinkCandidates`), each in the notebook that holds it; one lookup reads them all. */
export function noteLinkRefs(path: string, scope: LinkScope): NoteRef[] {
  return noteLinkCandidates(path).flatMap(candidate => {
    const notebook = notebookOfPath(candidate, scope.notebooks);
    return notebook ? [{ notebookId: notebook.id, path: candidate }] : [];
  });
}

/** The listing of one folder's own notes that a slug or slugged folder link is looked for in. */
export const slugListingQuery = (notebookId: string, folder: string) => ({ notebookId, folders: [folder], descendants: false, showHidden: true });

/** The repository folder tree of `folders` (the workspace's folder list), each under its notebook's root, for slugged folder names. */
export function linkFolderTree(folders: readonly FolderItem[], notebooks: readonly NotebookConfig[]): FolderTree {
  const roots = new Map(notebooks.map(notebook => [notebook.id, notebook.root]));
  return folderTree([...roots.values(), ...folders.flatMap(item => roots.has(item.notebookId) ? [`${roots.get(item.notebookId)}/${item.path}`] : [])]);
}

/**
 * The note a path link names by its site slug (`/posts/a/9meta-ground/` for `9.meta-ground.md`), or through its slugged folder names
 * (`/posts/trpg/gm/x/` for `trpg/GM/x.md`, read by `folders`), for when none of its candidates is a note: read from one listing of each
 * folder it may be in (`noteLinkListedFolders`), which a click, its card and a preload of the link share, with this browser's drafts
 * over it as the note graph has them.
 */
export async function slugNoteRef(client: QueryClient, scope: NoteQueryScope, path: string, notebooks: NotebookConfig[], folders?: FolderTree): Promise<NoteRef | undefined> {
  const listed = noteLinkListedFolders(path, folders).flatMap(folder => {
    const notebook = notebookOfPath(folder, notebooks);
    return notebook ? [{ notebook, folder }] : [];
  });
  if (!listed.length) return undefined;
  const listings = await Promise.all(listed.map(async ({ notebook, folder }) => {
    const query = slugListingQuery(notebook.id, folder);
    const { notes } = await client.fetchQuery(notePathsOptions(scope, query));
    return overlayDraftPaths(notes, noteQueryInput(query), noteDrafts(scope.drafts));
  }));
  const paths = new Set(listings.flatMap(notes => notes.map(note => note.path)));
  const found = resolveNoteLinkPath(path, candidate => paths.has(candidate), () => paths, folders);
  const notebook = found === undefined ? undefined : notebookOfPath(found, notebooks);
  return found === undefined || !notebook ? undefined : { notebookId: notebook.id, path: found };
}

/**
 * The notes a link may lead to, as the lookup that follows it reads them: a Markdown path, an extensionless path's candidates, or a
 * same-origin note route. Assets, other files, anchors and external URLs need no speculative reads, so they give null; an
 * extensionless path may name a note as a site URL does, so its candidates are read even when it turns out to be a folder. A dotted
 * name (`2024.01.15`) still opens its note on a click, but is not read ahead, since it is as likely a file.
 */
export function linkedNote(href: string, source: string, scope: LinkScope, origin: string): NoteRef[] | null {
  const resolved = resolveWorkspaceHref(href, source, linkAliases(scope), origin);
  const link = resolved && keyedLink(resolved, scope);
  if (link?.kind === 'path' && link.path !== source && /(?:\.md|\/[^./]+)$/i.test(link.path)) {
    const refs = noteLinkRefs(link.path, scope);
    return refs.length ? refs : null;
  }
  if (link?.kind === 'route') {
    const url = new URL(link.url, origin);
    const route = parseWorkspaceRoute(url.pathname, url.search);
    const notebook = scope.notebooks.find(nb => nb.id === route.notebook);
    if (route.valid && route.note && notebook) {
      const path = `${notebook.root}/${route.note}`;
      return path !== source && /\.md$/i.test(path) ? [{ notebookId: notebook.id, path }] : null;
    }
  }
  return null;
}

const PRELOAD_LIMIT = 8;
const SCAN_LIMIT = 200;
const SOURCE_LIMIT = 4;
type Connection = { saveData?: boolean; effectiveType?: string; };

/** Preload rendered links one at a time, sharing the exact body query used by every note editor. */
export function useLinkedNotePreload(surface: RefObject<HTMLElement>, notebooks: NotebookConfig[], folders: readonly FolderItem[] = []): void {
  const client = useQueryClient();
  const tree = useMemo(() => linkFolderTree(folders, notebooks), [folders, notebooks]);
  const { sourceId, revisions, repositories, members } = useNoteQueryScope();
  useEffect(() => {
    const root = surface.current;
    if (!root || !sourceId) return;
    const scope = { sourceId, revisions, repositories, members, drafts: {} };
    const attempted = new Map<string, Set<string>>();
    let stopped = false;
    let busy = false;
    let scheduled: number | undefined;
    const idle = typeof window.requestIdleCallback === 'function';
    const cancel = () => {
      if (scheduled === undefined) return;
      if (idle) window.cancelIdleCallback(scheduled);
      else window.clearTimeout(scheduled);
      scheduled = undefined;
    };
    const allowed = () => {
      const connection = (navigator as Navigator & { connection?: Connection; }).connection;
      return document.visibilityState !== 'hidden' && !connection?.saveData && !['slow-2g', '2g'].includes(connection?.effectiveType || '');
    };
    const schedule = () => {
      if (stopped || busy || scheduled !== undefined || !allowed()) return;
      scheduled = idle ? window.requestIdleCallback(() => void run()) : window.setTimeout(() => void run(), 250);
    };
    const run = async () => {
      scheduled = undefined;
      if (stopped || !allowed()) return;
      // A zoomed note owns the visible reading surface; background browse cards do not compete with it.
      const visible = root.querySelector('.note-dialog') || root;
      const elements = visible.querySelectorAll<HTMLElement>('[data-workspace-link][data-source-path]');
      const sources = new Set<string>();
      const candidates: { source: string; refs: NoteRef[]; reach: LinkScope; }[] = [];
      for (let index = 0; index < Math.min(elements.length, SCAN_LIMIT); index++) {
        const element = elements[index];
        const sourcePath = element.dataset.sourcePath!;
        const reach = linkScope(element, notebooks, repositories, sourceId);
        if (!reach.source) continue;
        const source = noteRefKey({ notebookId: reach.source.id, path: sourcePath });
        if (!sources.has(source) && sources.size >= SOURCE_LIMIT) continue;
        sources.add(source);
        const refs = linkedNote(element.dataset.workspaceLink!, sourcePath, reach, window.location.origin);
        if (refs) candidates.push({ source, refs, reach });
      }
      for (const source of attempted.keys()) if (!sources.has(source)) attempted.delete(source);
      for (const { source, refs, reach } of candidates) {
        const paths = attempted.get(source) || new Set<string>();
        attempted.set(source, paths);
        const key = refs.map(noteRefKey).join('\n');
        if (paths.size >= PRELOAD_LIMIT || paths.has(key)) continue;
        paths.add(key);
        const options = noteLookupOptions(scope, refs, true);
        const query = client.getQueryState(options.queryKey);
        const found = () => Boolean((client.getQueryData(options.queryKey) as { notes?: unknown[]; } | undefined)?.notes?.length);
        const cached = Boolean(query?.data && !query.isInvalidated);
        // No candidate is a note: the link may name one by its site slug, found in its folder's listing.
        const slugged = cached && !found() && noteLinkListedFolders(refs[0].path, tree).length > 0;
        if (cached && !slugged) continue;
        busy = true;
        // React Query records failures; clicking still retries and presents the normal link error.
        try {
          if (!cached) await client.prefetchQuery({ ...options, retry: false });
          if (!found()) {
            const named = await slugNoteRef(client, scope, refs[0].path, reach.notebooks, tree);
            if (named) await client.prefetchQuery({ ...noteLookupOptions(scope, [named], true), retry: false });
          }
        } catch {
          // A failed folder listing is retried by a click, which presents its error.
        } finally {
          busy = false;
        }
        schedule();
        return;
      }
    };
    const observer = new MutationObserver(schedule);
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-workspace-link', 'data-source-path'] });
    document.addEventListener('visibilitychange', schedule);
    schedule();
    return () => {
      stopped = true;
      cancel();
      observer.disconnect();
      document.removeEventListener('visibilitychange', schedule);
    };
  }, [surface, notebooks, tree, client, sourceId, revisions, repositories, members]);
}
