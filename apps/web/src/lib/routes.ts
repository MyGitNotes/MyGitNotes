import { readFilterQuery } from './filter-query.js';
import { LIVE_EDIT_PARAM } from './live-edit-url.js';
import { noteWebPath } from '@mygitnotes/core/workspace-links';
import { isBareNotebookId } from '@mygitnotes/core/notebook-key';
import { matchPath } from 'react-router-dom';
import { isCompilationPath } from '@mygitnotes/core/compilation';
/** The paths the router serves with the app itself, before any edition's routes. */
export const APP_ROUTE_PATHS = ['/', '/notes', '/index.html', '/notebooks', '/notebooks/:notebook', '/notebooks/:notebook/folders/*', '/notebooks/:notebook/notes/*', '/assets', '/files', '/agent', '/boards', '/graph', '/settings', '/screen', '/screen/lanes/:lane', '/notes/study'];
/** The first segment of each app path: a one-segment address starting with one is a page of the app, not something else's name. */
export const APP_ROOT_SEGMENTS = [...new Set(APP_ROUTE_PATHS.map(path => path.split('/')[1]!).filter(Boolean))];
export type WorkspaceTab = 'notes' | 'agent' | 'boards' | 'settings';
export function parseWorkspaceRoute(pathname: string, search: string) {
  pathname = pathname.replace(/\/+$/, '') || '/';
  const legacyFiles = pathname === '/files' || pathname === '/assets';
  if (legacyFiles) pathname = '/settings';
  if (pathname === '/index.html' || pathname === '/index' || pathname === '/notebooks') pathname = '/notes';
  const query = new URLSearchParams(search);
  /** The id of a Screen lane named by a former `/screen/lanes/:id` URL, which now resolves to a compilation. */
  let legacyLane: string | null = null;
  let legacyScreen = false;
  /** A former graph address (`/graph`), which the 白板 page redirects (`legacyGraphRoute`). */
  let legacyGraph = false;
  let study = false;
  let tab: WorkspaceTab = 'notes';
  let notebook: string | null = null;
  let folder: string | null = null;
  let note: string | null = null;
  let valid = true;
  try {
    const lanePath = matchPath('/screen/lanes/:lane', pathname);
    if (lanePath) {
      legacyScreen = true;
      legacyLane = lanePath.params.lane!;
      valid = /^[a-zA-Z0-9_-]{1,64}$/.test(legacyLane);
    } else if (pathname === '/screen') legacyScreen = true;
    else if (pathname === '/notes/study') study = true;
    else if (pathname === '/graph') {
      tab = 'boards';
      legacyGraph = true;
    } else if (['/agent', '/boards', '/settings'].includes(pathname)) tab = pathname.slice(1) as WorkspaceTab;
    else if (pathname !== '/' && pathname !== '/notes') {
      const entry = matchPath('/notebooks/:notebook/notes/*', pathname);
      const directory = matchPath('/notebooks/:notebook/folders/*', pathname);
      const root = matchPath('/notebooks/:notebook', pathname);
      const match = entry || directory || root;
      if (!match) valid = false;
      else {
        notebook = decodeURIComponent(match.params.notebook!);
        if (entry) note = decodeURIComponent(entry.params['*']!).replace(/^\/+|\/+$/g, '') || null;
        if (directory) folder = decodeURIComponent(directory.params['*']!).replace(/^\/+|\/+$/g, '') || null;
      }
    }
  } catch {
    valid = false;
  }
  const queryNotebook = query.get('notebook');
  if (queryNotebook) notebook = queryNotebook;
  // `all` named the former all-notebooks scope; it now opens the default notebook.
  const legacyAllNotebooks = notebook === 'all';
  if (legacyAllNotebooks) notebook = null;
  const queryFolder = query.get('folder');
  if (queryFolder) folder = queryFolder;
  if ((note !== null && !safeRelative(note)) || (folder !== null && !safeRelative(folder))) valid = false;
  const filters = readFilterQuery(query);
  const allNotebooks = filters.allNotebooks || (legacyAllNotebooks && tab === 'notes');
  // `focus` selects a Focus (or `current`); it is not a filter, so it is read separately from readFilterQuery.
  const queryFocus = query.get('focus');
  const focus = queryFocus && /^[a-zA-Z0-9_-]{1,64}$/.test(queryFocus) ? queryFocus : null;
  // A study session names its compilation by path, in the query.
  const studyPath = study ? query.get('path') : null;
  if (study && (!studyPath || !safeRelative(studyPath))) valid = false;
  const files = tab === 'settings' && (legacyFiles || query.get('section') === 'files');
  return { valid, tab, files, legacyFiles, legacyScreen, legacyLane, legacyGraph, study: study && studyPath ? studyPath : null, notebook, folder, note, ...filters, allNotebooks, legacyAllNotebooks, tag: filters.tag[0] || null, tags: filters.tag, focus };
}
/** Settings → 檔案: a notebook's file manager, opened at a file or folder (`asset`, a repository path) or at a folder of the notebook's assets (`directory`). */
export function filesRoute(notebook: string, open: { asset?: string; directory?: string; } = {}) {
  const query = new URLSearchParams({ section: 'files', notebook });
  if (open.asset) query.set('asset', open.asset);
  if (open.directory !== undefined) query.set('directory', open.directory);
  return `/settings?${query}`;
}
/** Where a former Files page address (`/files`, `/assets`) goes, replacing it: Settings → 檔案 with its query kept; null for any other address. */
export function legacyFilesRoute(pathname: string, search: string): string | null {
  if (!parseWorkspaceRoute(pathname, search).legacyFiles) return null;
  const query = new URLSearchParams(search);
  query.delete('section');
  return `/settings?${new URLSearchParams([['section', 'files'], ...query])}`;
}
/** The canonical URL for a former all-notebooks URL, or null for any other URL. */
export function legacyAllNotebooksRoute(pathname: string, search: string, defaultNotebook: string): string | null {
  const route = parseWorkspaceRoute(pathname, search);
  if (!route.legacyAllNotebooks) return null;
  const query = new URLSearchParams(search);
  query.set('notebook', defaultNotebook);
  if (route.allNotebooks) query.set('allNotebooks', 'true');
  return (route.tab === 'notes' && !route.note ? notebookRoute(defaultNotebook) : pathname) + '?' + query.toString();
}
/**
 * The URL a route naming a notebook by its bare local id redirects to, with the path's notebook segment and the
 * `?notebook=` value replaced by the key `resolve` answers, and the rest of the path and query kept; null when the
 * route names no bare id or `resolve` finds none, which leaves the route to show "notebook not found".
 */
export function bareNotebookRoute(pathname: string, search: string, resolve: (localId: string) => string | null): string | null {
  const route = parseWorkspaceRoute(pathname, search);
  if (!route.valid || route.legacyAllNotebooks) return null;
  const keyOf = (value: string | null) => value !== null && value !== 'all' && isBareNotebookId(value) ? resolve(value) : null;
  const query = new URLSearchParams(search);
  const queryKey = keyOf(query.get('notebook'));
  if (queryKey) query.set('notebook', queryKey);
  const segment = matchPath('/notebooks/:notebook/*', pathname) ?? matchPath('/notebooks/:notebook', pathname);
  const pathKey = segment ? keyOf(decodeURIComponent(segment.params.notebook!)) : null;
  if (!queryKey && !pathKey) return null;
  const path = pathKey ? pathname.replace(/^\/notebooks\/[^/]+/, `/notebooks/${encodeURIComponent(pathKey)}`) : pathname;
  return path + (query.size ? '?' + query.toString() : '');
}
/** An app URL, as a link inside a note names it, with a bare notebook id replaced by its key; unchanged otherwise. */
export function keyedAppUrl(url: string, resolve: (localId: string) => string | null): string {
  const parsed = new URL(url, 'https://workspace.invalid');
  const keyed = bareNotebookRoute(parsed.pathname, parsed.search, resolve);
  return keyed ? keyed + parsed.hash : url;
}
export function safeRelative(value: string) {
  return Boolean(value) && !value.includes('\\') && !value.includes('\0') && value.split('/').every(part => Boolean(part) && part !== '.' && part !== '..');
}
const encodePath = (value: string) => value.split('/').map(encodeURIComponent).join('/');
export function notebookRoute(notebook: string, folder: string | null = null) {
  return `/notebooks/${encodeURIComponent(notebook)}${folder ? '/folders/' + encodePath(folder) : ''}`;
}
export function noteRoute(notebook: string, relativePath: string) {
  return noteWebPath(notebook, relativePath);
}

// Editor URLs carry their workspace origin so closing and reloading preserve context.
export function noteReturnRoute(search: string, notebook: string, folder: string | null = null): string {
  const query = new URLSearchParams(search);
  const origin = query.get('returnTo');
  // The former graph page, named by its tab, is the 白板 page now.
  if (origin === 'graph') return boardsRoute(notebook);
  if (origin?.startsWith('/') && !origin.startsWith('//') && !origin.includes('\\')) {
    const url = new URL(origin, 'https://workspace.invalid');
    const route = parseWorkspaceRoute(url.pathname, url.search);
    if (route.valid && !route.note && !url.searchParams.has('returnTo')) return url.pathname + url.search + url.hash;
  }
  query.delete('returnTo');
  // A named folder becomes part of the path, but the explicit root stays in the query.
  if (query.get('folder') !== '') query.delete('folder');
  // `zoom` asked a note link to open in zoom, and `edit` to edit its note live; the browse view behind it has no use for either.
  query.delete('zoom');
  query.delete(LIVE_EDIT_PARAM);
  return notebookRoute(notebook, folder) + (query.size ? '?' + query.toString() : '');
}

/** The history state of an entry whose note route is the address of the note the Focus showed, not of zoom. */
export const FOCUS_NOTE_STATE = { focusNote: true } as const;
/** Whether a history entry is the address of a note shown in the Focus. */
export const isFocusNoteState = (state: unknown) => (state as { focusNote?: unknown; } | null)?.focusNote === true;
/** The state to keep when the URL of a Focus note's address changes (its query, or the note's path in a rename): the mark of a Focus address, else none. */
export const focusNoteState = (state: unknown) => isFocusNoteState(state) ? FOCUS_NOTE_STATE : null;
/**
 * The page a URL shows, for state that lasts while that page does: a note route with no `returnTo` or `zoom` is the
 * address of a note in the Focus of its notebook's page, so moving between the Focus's notes stays on that page.
 */
export function pageOf(pathname: string, search: string): string {
  const query = new URLSearchParams(search);
  const entry = matchPath('/notebooks/:notebook/notes/*', pathname.replace(/\/+$/, ''));
  return entry && !query.has('returnTo') && !query.has('zoom') ? `/notebooks/${entry.params.notebook}` : pathname;
}

// The notes a reader opened on the way to the current one, kept in history state so `returnTo` stays
// the browse view behind the editor; a history entry with no trail closes to `returnTo` as before.
export function noteTrail(state: unknown): string[] {
  const trail = (state as { noteTrail?: unknown; } | null)?.noteTrail;
  return Array.isArray(trail) ? trail.filter((entry): entry is string => typeof entry === 'string' && entry.startsWith('/') && !entry.startsWith('//') && !entry.includes('\\')) : [];
}

/**
 * The compilation a zoomed note was opened from: the last route of the trail when it names a compilation file of the
 * same notebook, as a path within the repository. It stays open behind the note, so a section still editing in place
 * returns to it, with its editing state, when the note closes.
 */
export function trailCompilation(state: unknown, notebook: string | null, notebookRoot: string): string | null {
  const previous = noteTrail(state).at(-1);
  if (!previous) return null;
  const url = new URL(previous, 'http://workspace.invalid');
  const route = parseWorkspaceRoute(url.pathname, url.search);
  if (!route.valid || route.tab !== 'notes' || !route.note || route.notebook !== notebook) return null;
  const path = `${notebookRoot}/${route.note}`;
  return isCompilationPath(path) ? path : null;
}

/** What the 白板 page's address names besides its notebook: a board by its repository path, the note its side panel shows, and a card to centre and select. */
export interface BoardsQuery {
  board: string | null;
  note: string | null;
  card: string | null;
}

/** Reads the 白板 page's query; a path that is not a plain relative path names nothing. */
export function boardsQuery(search: string): BoardsQuery {
  const query = new URLSearchParams(search);
  const path = (name: string) => {
    const value = query.get(name);
    return value && safeRelative(value) ? value : null;
  };
  return { board: path('board'), note: path('note'), card: query.get('card') || null };
}

/** The 白板 page of a notebook: its list of boards, or one board, with a note in its side panel and a card centred and selected. */
export function boardsRoute(notebook: string, board?: string | null, open: { note?: string | null; card?: string | null; } = {}) {
  const query = new URLSearchParams({ notebook });
  if (board) query.set('board', board);
  if (board && open.note) query.set('note', open.note);
  if (board && open.card) query.set('card', open.card);
  return `/boards?${query}`;
}

/**
 * Where a former graph address goes, replacing it: `/graph` to the 白板 page of its notebook; `/graph?lanes=<id>` to
 * that compilation's board when it is one (arranged as a board or holding board data), else to the compilation in zoom
 * on the Notes page; a compilation the notebook does not hold opens the list. Null while `compilations`, the
 * notebook's compilations by file id and path, are still being read.
 */
export function legacyGraphRoute(search: string, notebook: { id: string; root: string; }, compilations: readonly { id?: string; path: string; board: boolean; }[] | null): string | null {
  const lane = new URLSearchParams(search).get('lanes');
  if (!lane) return boardsRoute(notebook.id);
  if (!compilations) return null;
  const row = compilations.find(candidate => candidate.id === lane);
  if (!row) return boardsRoute(notebook.id);
  if (row.board) return boardsRoute(notebook.id, row.path);
  const root = notebook.root.replace(/\/$/, '');
  return row.path.startsWith(`${root}/`) ? `${noteRoute(notebook.id, row.path.slice(root.length + 1))}?zoom` : boardsRoute(notebook.id);
}

/** The study session of one compilation. */
export function compilationStudyRoute(notebook: string, path: string) {
  return `/notes/study?${new URLSearchParams({ notebook, path })}`;
}
