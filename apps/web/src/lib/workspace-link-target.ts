import type { QueryClient } from '@tanstack/react-query';
import type { NoteListItem, NoteRef } from '@mygitnotes/core/note-query';
import { isNotebookPath } from '@mygitnotes/core/notebook-path';
import type { AssetItem, FolderItem, NotebookConfig } from './types.js';
import { overlayDraftLookup } from './draft-overlay.js';
import { notebookAssetsOptions, noteLookupOptions, notePathsOptions, type NoteQueryScope } from './use-note-queries.js';
import { filesRoute, notebookRoute, parseWorkspaceRoute } from './routes.js';
import { notebookOfPath, publishedHrefProblem, type PublishedLinkProblem, publishedLinkProblem, resolveNoteLinkPath, resolveWorkspaceHref } from './workspace-links.js';
import { keyedLink, linkAliases, linkedNote, linkFolderTree, type LinkScope, linkScope, noteLinkRefs, slugNoteRef } from './use-linked-note-preload.js';

/**
 * What a workspace link leads to, as following it would find it. Clicking a link and its preview card both read it here, so the
 * card shows exactly what the click opens.
 */
export type LinkTarget =
  | { kind: 'invalid'; }
  | { kind: 'external'; url: string; }
  | { kind: 'anchor'; anchor: string; }
  /** An app page; `note` is the note it opens, read when the link is followed in place; `published` as a note link's. */
  | { kind: 'route'; url: string; note?: NoteListItem; published?: PublishedLinkProblem; }
  /** `published` says why the link will not work once its source notebook is published (`publishedLinkProblem`). */
  | { kind: 'note'; note: NoteListItem; notebook: NotebookConfig; anchor: string; published?: PublishedLinkProblem; }
  /** A folder of notes, or of the notebook's assets; `route` is the page that lists it. */
  | { kind: 'folder'; notebook: NotebookConfig; path: string; route: string; }
  | { kind: 'asset'; asset: AssetItem; notebookId: string; }
  /** Any other file inside the notebook, read only when it is opened. */
  | { kind: 'file'; notebook: NotebookConfig; path: string; }
  | { kind: 'missing'; }
  /** A read failed: its message, or none when the notebook's files could not be listed. */
  | { kind: 'error'; message?: string; };

export interface LinkTargetContext {
  client: QueryClient;
  scope: NoteQueryScope;
  notebooks: NotebookConfig[];
  folders: FolderItem[];
  origin: string;
}

/** Notes as the views read them (`useNoteLookup`): the server's answer with this browser's drafts over it, a deleted one gone. */
async function readNotes(context: LinkTargetContext, refs: NoteRef[], content: boolean): Promise<NoteListItem[]> {
  const { notes } = await context.client.fetchQuery(noteLookupOptions(context.scope, refs, content));
  return overlayDraftLookup(refs, notes, context.scope.drafts);
}

/**
 * The note a path link names, by `noteLinkCandidates`, read in one lookup that a preload of the same link shares; failing those, the
 * note its site slug names in its folder (`slugNoteRef`), which only then lists that folder.
 */
async function readLinkedNote(context: LinkTargetContext, refs: NoteRef[], path: string, reach: LinkScope, content: boolean): Promise<NoteListItem | undefined> {
  const notes = await readNotes(context, refs, content);
  const found = resolveNoteLinkPath(path, candidate => notes.some(note => note.path === candidate));
  if (found !== undefined) return notes.find(note => note.path === found);
  const named = await slugNoteRef(context.client, context.scope, path, reach.notebooks, linkFolderTree(context.folders, reach.notebooks));
  return named && (await readNotes(context, [named], content))[0];
}

/** The link's scope and its resolved form, as `element` (a `[data-workspace-link]`) names it. */
export function readLink(element: HTMLElement, context: Pick<LinkTargetContext, 'scope' | 'notebooks' | 'origin'>) {
  const href = element.dataset.workspaceLink || '';
  const sourcePath = element.dataset.sourcePath || '';
  // A link reaches only the notebooks in its note's repository; a target elsewhere is missing.
  const reach = linkScope(element, context.notebooks, context.scope.repositories, context.scope.sourceId);
  const resolved = resolveWorkspaceHref(href, sourcePath, linkAliases(reach), context.origin);
  // A link written before notebook keys names a bare id; it opens the notebook that id stands for.
  return { href, sourcePath, reach, link: resolved && keyedLink(resolved, reach) };
}

/**
 * Finds what `element` links to. `content` reads a linked note's body (a link followed in place, or its card); a link opened in a
 * new tab needs none.
 */
export async function resolveLinkTarget(element: HTMLElement, context: LinkTargetContext, content: boolean): Promise<LinkTarget> {
  const { href, sourcePath, reach, link } = readLink(element, context);
  if (!link) return { kind: 'invalid' };
  if (link.kind === 'external' || link.kind === 'anchor') return link;
  if (link.kind === 'route') return routeTarget(link.url, href, sourcePath, reach, context, content);
  const notebook = link.kind === 'path' ? notebookOfPath(link.path, reach.notebooks) : undefined;
  if (link.kind === 'path' && notebook) {
    const refs = noteLinkRefs(link.path, reach);
    try {
      const note = await readLinkedNote(context, refs, link.path, reach, content);
      const home = note && notebookOfPath(note.path, reach.notebooks);
      if (note && home) {
        // A target off the site is not reachable however the link is written; else how it is written breaks it whatever its status.
        const off = publishedLinkProblem(reach.source, home, note.status);
        const published = off?.kind === 'notebook' ? off : publishedHrefProblem(reach.source, link, href) ?? off;
        return { kind: 'note', note, notebook: home, anchor: link.anchor, ...(published ? { published } : {}) };
      }
    } catch (error) {
      return { kind: 'error', message: (error as Error).message };
    }
    const assets = `${notebook.root}/${notebook.assets || 'assets'}`;
    if (link.path === assets || link.path.startsWith(`${assets}/`) && !/\.[^/]+$/.test(link.path)) {
      return { kind: 'folder', notebook, path: link.path, route: filesRoute(notebook.id, { directory: link.path.slice(assets.length + 1) }) };
    }
    const folder = link.path === notebook.root || context.folders.some(item => item.notebookId === notebook.id && `${notebook.root}/${item.path}` === link.path);
    try {
      if (folder || (await context.client.fetchQuery(notePathsOptions(context.scope, { notebookId: notebook.id, folders: [link.path], descendants: true, showHidden: true }))).notes.length > 0) {
        return { kind: 'folder', notebook, path: link.path, route: notebookRoute(notebook.id, link.path.slice(notebook.root.length + 1) || null) };
      }
    } catch (error) {
      return { kind: 'error', message: (error as Error).message };
    }
  }
  try {
    const candidates = notebook ? [notebook] : reach.notebooks;
    const lists = await Promise.all(candidates.map(async nb => ({ notebookId: nb.id, assets: await context.client.fetchQuery(notebookAssetsOptions(context.scope, nb.id)) })));
    for (const list of lists) {
      const asset = list.assets.find(asset => link.kind === 'asset-hash' ? asset.hash === link.hash : asset.path === link.path);
      if (asset) return { kind: 'asset', asset, notebookId: list.notebookId };
    }
  } catch {
    return { kind: 'error' };
  }
  // Any other file inside the notebook opens read-only; the file manager decides what is there to read.
  if (link.kind === 'path' && notebook && link.path.startsWith(`${notebook.root}/`) && isNotebookPath(link.path.slice(notebook.root.length + 1), notebook)) {
    return { kind: 'file', notebook, path: link.path };
  }
  return { kind: 'missing' };
}

async function routeTarget(url: string, href: string, sourcePath: string, reach: LinkScope, context: LinkTargetContext, content: boolean): Promise<LinkTarget> {
  const parsed = new URL(url, context.origin);
  const routed = parseWorkspaceRoute(parsed.pathname, parsed.search);
  if (routed.note && context.notebooks.some(nb => nb.id === routed.notebook) && !reach.notebooks.some(nb => nb.id === routed.notebook)) return { kind: 'missing' };
  // An app address is no page of the site its source notebook is published as.
  const problem = publishedHrefProblem(reach.source, { kind: 'route', url }, href);
  const published = problem ? { published: problem } : {};
  if (!content) return { kind: 'route', url, ...published };
  const refs = linkedNote(href, sourcePath, reach, context.origin);
  if (!refs) return { kind: 'route', url, ...published };
  try {
    return { kind: 'route', url, note: (await readNotes(context, refs, true))[0], ...published };
  } catch (error) {
    return { kind: 'error', message: (error as Error).message };
  }
}
