import { readFilterQuery } from './filter-query.js';
import { LIVE_EDIT_PARAM } from './live-edit-url.js';
import { noteWebPath } from '@mygitnotes/core/workspace-links';
import { isBareNotebookId } from '@mygitnotes/core/notebook-key';
import { matchPath } from 'react-router-dom';
import { isCompilationPath } from '@mygitnotes/core/compilation';
/** The paths the router serves with the app itself, before any edition's routes. */
export const APP_ROUTE_PATHS = ['/', '/notes', '/index.html', '/notebooks', '/notebooks/:notebook', '/notebooks/:notebook/folders/*', '/notebooks/:notebook/notes/*', '/assets', '/files', '/agent', '/compilations', '/boards', '/graph', '/settings', '/screen', '/screen/lanes/:lane', '/notes/study', '/capture'];
/** The first segment of each app path: a one-segment address starting with one is a page of the app, not something else's name. */
export const APP_ROOT_SEGMENTS = [...new Set(APP_ROUTE_PATHS.map(path => path.split('/')[1]!).filter(Boolean))];
export type WorkspaceTab = 'notes' | 'agent' | 'compilations' | 'settings';
export function parseWorkspaceRoute(pathname: string, search: string) {
  pathname = pathname.replace(/\/+$/, '') || '/';
  const legacyFiles = pathname === '/files' || pathname === '/assets';
  if (legacyFiles) pathname = '/settings';
  if (pathname === '/index.html' || pathname === '/index' || pathname === '/notebooks') pathname = '/notes';
  const query = new URLSearchParams(search);
  /** The id of a Screen lane named by a former `/screen/lanes/:id` URL, which now resolves to a compilation. */
  let legacyLane: string | null = null;
  let legacyScreen = false;
  /** A former graph address (`/graph`), which the 合輯 page redirects (`legacyGraphRoute`). */
  let legacyGraph = false;
  /** A former 白板 page address (`/boards`), which `compilationsRedirect` replaces. */
  let legacyBoards = false;
  let study = false;
  /** The capture address of the home screen shortcut and of a share (`parseCaptureRoute`), which opens the Notes page with the quick card. */
  let capture = false;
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
    else if (pathname === '/capture') capture = true;
    else if (pathname === '/graph') {
      tab = 'compilations';
      legacyGraph = true;
    } else if (pathname === '/boards') {
      tab = 'compilations';
      legacyBoards = true;
    } else if (['/agent', '/compilations', '/settings'].includes(pathname)) tab = pathname.slice(1) as WorkspaceTab;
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
  // A note of another notebook of the repository the Focus shows, by its repository path (`focusNoteSearch`): the Notes page's only.
  const queryNote = tab === 'notes' && note === null ? query.get('note') : null;
  const noteRef = queryNote || null;
  if (noteRef !== null && !safeRelative(noteRef)) valid = false;
  // A study session names its compilation by path, in the query.
  const studyPath = study ? query.get('path') : null;
  if (study && (!studyPath || !safeRelative(studyPath))) valid = false;
  const files = tab === 'settings' && (legacyFiles || query.get('section') === 'files');
  return { valid, tab, files, capture, legacyFiles, legacyScreen, legacyLane, legacyGraph, legacyBoards, study: study && studyPath ? studyPath : null, notebook, folder, note, ...filters, allNotebooks, legacyAllNotebooks, tag: filters.tag[0] || null, tags: filters.tag, focus, noteRef: valid ? noteRef : null };
}
/**
 * What the capture address (`/capture`, the home screen shortcut's and a share's) puts in the quick card: `title` in its title line, and
 * `text` then `url` in its body, the address left out when the text already holds it; null for any other address.
 */
export function parseCaptureRoute(pathname: string, search: string): { title: string; body: string; } | null {
  if ((pathname.replace(/\/+$/, '') || '/') !== '/capture') return null;
  const query = new URLSearchParams(search);
  const text = query.get('text')?.trim() ?? '';
  const url = query.get('url')?.trim() ?? '';
  return { title: query.get('title')?.trim() ?? '', body: [text, url && !text.includes(url) ? url : ''].filter(Boolean).join('\n\n') };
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
  // The former graph page, named by its tab, is the 合輯 page's list of boards now.
  if (origin === 'graph') return compilationsRoute(notebook, null, { show: 'board' });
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
  // Nor does it name a note of another notebook the Focus showed (`?note=`).
  query.delete('note');
  return notebookRoute(notebook, folder) + (query.size ? '?' + query.toString() : '');
}

/** The history state of an entry whose note route is the address of the note the Focus showed, not of zoom. */
export const FOCUS_NOTE_STATE = { focusNote: true } as const;
/** Whether a history entry is the address of a note shown in the Focus. */
export const isFocusNoteState = (state: unknown) => (state as { focusNote?: unknown; } | null)?.focusNote === true;
/** What a followed link to a heading adds to its entry's state: the same link followed again goes there again, though the address stays as it is. */
export const headingJump = () => ({ headingJump: Date.now() });
export const headingJumpOf = (state: unknown) => (state as { headingJump?: number; } | null)?.headingJump;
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

/** The display filter of the 合輯 page's list (`show=`): compilations shown as a book, a board or a lane by default. */
export const COMPILATIONS_SHOW = ['book', 'board', 'lane'] as const;
export type CompilationsShow = (typeof COMPILATIONS_SHOW)[number];
/** The display an open compilation is shown in for one visit (`display=`), without changing its default display. */
export const COMPILATION_DISPLAYS = ['book', 'board', 'thumbnail', 'small', 'medium'] as const;
export type CompilationDisplay = (typeof COMPILATION_DISPLAYS)[number];

/**
 * What the 合輯 page's address names besides its notebook: the list's display filter, or the open compilation by its
 * repository path, the display it is shown in for this visit, the note its note panel shows and a card to centre and select.
 */
export interface CompilationsQuery {
  show: CompilationsShow | null;
  compilation: string | null;
  display: CompilationDisplay | null;
  note: string | null;
  card: string | null;
}

const oneOf = <T extends string>(values: readonly T[], value: string | null): T | null => value !== null && (values as readonly string[]).includes(value) ? value as T : null;

/** Reads the 合輯 page's query; a path that is not a plain relative path, or an unknown value, names nothing. */
export function compilationsQuery(search: string): CompilationsQuery {
  const query = new URLSearchParams(search);
  const path = (name: string) => {
    const value = query.get(name);
    return value && safeRelative(value) ? value : null;
  };
  return { show: oneOf(COMPILATIONS_SHOW, query.get('show')), compilation: path('compilation'), display: oneOf(COMPILATION_DISPLAYS, query.get('display')), note: path('note'), card: query.get('card') || null };
}

/**
 * The 合輯 page of a notebook: its list (narrowed by `show`), or the compilation at a repository path open, in a
 * display for this visit, with a note in its note panel and a card centred and selected.
 */
export function compilationsRoute(notebook: string, compilation?: string | null, open: { show?: CompilationsShow | null; display?: CompilationDisplay | null; note?: string | null; card?: string | null; } = {}) {
  const query = new URLSearchParams({ notebook });
  if (!compilation) {
    if (open.show) query.set('show', open.show);
    return `/compilations?${query}`;
  }
  query.set('compilation', compilation);
  if (open.display) query.set('display', open.display);
  if (open.note) query.set('note', open.note);
  if (open.card) query.set('card', open.card);
  return `/compilations?${query}`;
}

/**
 * Where an older address that the 合輯 page took over goes, replacing it; null for any other address:
 * - `/boards` to the list of boards (`show=board`), and `/boards?board=<P>` to that compilation drawn as a board
 *   (`display=board`), its note panel and card kept;
 * - a compilation's note route, with or without `?zoom`, to the 合輯 page with it open;
 * - the Notes list of compilations (`kind=compilation`) to the 合輯 list.
 * `notebooks` are the workspace's, by id and folder; `defaultNotebook` is taken where the address names none.
 */
export function compilationsRedirect(pathname: string, search: string, notebooks: readonly { id: string; root: string; }[], defaultNotebook: string): string | null {
  const route = parseWorkspaceRoute(pathname, search);
  if (!route.valid) return null;
  const query = new URLSearchParams(search);
  if (route.legacyBoards) {
    const notebook = route.notebook ?? defaultNotebook;
    const board = query.get('board');
    if (!board || !safeRelative(board)) return compilationsRoute(notebook, null, { show: 'board' });
    const { note, card } = compilationsQuery(search);
    return compilationsRoute(notebook, board, { display: 'board', note, card });
  }
  if (route.tab !== 'notes' || route.study) return null;
  if (route.note) {
    const notebook = notebooks.find(candidate => candidate.id === route.notebook);
    if (!notebook || !isCompilationPath(route.note)) return null;
    return compilationsRoute(notebook.id, `${notebook.root.replace(/\/$/, '')}/${route.note}`);
  }
  // A Notes list that names no notebook (`/notes`, `/`) is the default notebook's.
  return query.get('kind') === 'compilation' ? compilationsRoute(route.notebook ?? defaultNotebook) : null;
}

/**
 * Where a former graph address goes, replacing it: `/graph` to the 合輯 page's list of boards; `/graph?lanes=<id>` to
 * that compilation on the 合輯 page, drawn as a board when it is one (arranged as a board or holding board data); a
 * compilation the notebook does not hold opens the list of boards. Null while `compilations`, the notebook's
 * compilations by file id and path, are still being read.
 */
export function legacyGraphRoute(search: string, notebook: { id: string; root: string; }, compilations: readonly { id?: string; path: string; board: boolean; }[] | null): string | null {
  const boards = compilationsRoute(notebook.id, null, { show: 'board' });
  const lane = new URLSearchParams(search).get('lanes');
  if (!lane) return boards;
  if (!compilations) return null;
  const row = compilations.find(candidate => candidate.id === lane);
  if (!row) return boards;
  return compilationsRoute(notebook.id, row.path, row.board ? { display: 'board' } : {});
}

/**
 * Where the Notes page's `?focus=<id>` goes instead, replacing it: the 合輯 page with the compilation of that id open, when
 * `compilationAt` finds one that is no named Focus (one converted to a book since). Null when the id names a named
 * Focus, no compilation, or the default Focus.
 */
export function focusCompilationRoute(notebook: string, focus: string | null, compilationAt: (id: string) => string | undefined): string | null {
  const path = focus ? compilationAt(focus) : undefined;
  return path ? compilationsRoute(notebook, path) : null;
}

/**
 * Where the 合輯 page's address of a named Focus goes instead, replacing it: the Notes page showing it (`?focus=<id>`),
 * since a named Focus shows there only. `listed` are the notebook's compilations as listed; null when `compilation` is
 * none of its named Focuses, or one whose file has no id.
 */
export function namedFocusRoute(notebook: string, compilation: string | null, listed: readonly { id?: string; path: string; namedFocus: boolean; }[]): string | null {
  const entry = compilation ? listed.find(candidate => candidate.path === compilation && candidate.namedFocus) : undefined;
  return entry?.id ? focusRoute(notebook, entry.id) : null;
}

/** The Notes page showing the Focus `id` of `notebook` (a named Focus's id is its compilation file's `id`). */
export function focusRoute(notebook: string, id: string): string {
  return `${notebookRoute(notebook)}?${new URLSearchParams({ focus: id })}`;
}

/** The Notes page's query without `focus=current`, which the default Focus needs no parameter for; null when it has none. */
export function withoutDefaultFocus(search: string): string | null {
  const query = new URLSearchParams(search);
  if (query.get('focus') !== 'current') return null;
  query.delete('focus');
  return query.size ? `?${query}` : '';
}

/** The notebook route's query naming `path`, a note of another notebook the Focus shows (`?note=`), or none (null). */
export function focusNoteSearch(search: string, path: string | null): string {
  const query = new URLSearchParams(search);
  query.delete('note');
  if (path) query.set('note', path);
  return query.size ? `?${query}` : '';
}

/** The study session of one compilation. */
export function compilationStudyRoute(notebook: string, path: string) {
  return `/notes/study?${new URLSearchParams({ notebook, path })}`;
}
