// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode, useMemo, useState } from 'react';
import { useQueryStates } from 'nuqs';
import { NuqsAdapter } from 'nuqs/adapters/react-router/v6';
import { BrowserRouter, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { filterParsers } from '../lib/filter-query.js';
import { readLastCompilation, rememberLastCompilation } from '../lib/last-compilation.js';
import { setNoteQueryScope } from '../lib/use-note-queries.js';
import { openingNotebook } from '../lib/last-notebook.js';
import { compilationsRoute, FOCUS_NOTE_STATE, isFocusNoteState, parseWorkspaceRoute } from '../lib/routes.js';
import type { FolderItem } from '../lib/types.js';
import { useBrowseRoute } from './useBrowseRoute.js';
import { useWorkspaceNavigation } from './useWorkspaceNavigation.js';

const config = { workspace: { default_notebook: 'life' }, notebooks: [{ id: 'life', title: 'Life', root: 'notes/life' }, { id: 'thesis', title: 'Thesis', root: 'notes/thesis' }] };
const editorRegistry = { flushEditors: async () => true } as never;
const fileManagerRef: { current: { prepareLeave: () => Promise<boolean>; } | null; } = { current: null };
const resolveBareNotebook = () => null;
const folders: FolderItem[] = [{ notebookId: 'life', path: 'journal', title: 'Journal', order: 0 }, { notebookId: 'life', path: 'archive', title: 'Archive', order: 1 }, { notebookId: 'thesis', path: 'sources/因果', title: 'Sources', order: 0 }];
const folderKey = (id: string, repository = 'repo') => `github-notes:last-folder:${repository}:${id}`;

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  fileManagerRef.current = null;
  vi.unstubAllGlobals();
});

/** Exercise the browse and navigation hooks together with the app's query adapter. */
interface OpenOptions {
  foldersLoading?: boolean;
  rememberedNotebook?: string | null;
  repositoryId?: string;
  inFocus?: boolean;
}

function notesAt(url: string, { foldersLoading = false, rememberedNotebook = null, repositoryId = 'repo', inFocus = false }: OpenOptions = {}) {
  window.history.replaceState(null, '', '/settings');
  window.history.pushState({ usr: inFocus ? FOCUS_NOTE_STATE : null }, '', url);
  const wrapper = ({ children }: { children: ReactNode; }) => createElement(BrowserRouter, null, createElement(NuqsAdapter, null, children));
  return renderHook(({ foldersLoading }) => {
    const location = useLocation();
    const navigate = useNavigate();
    const navigationType = useNavigationType();
    const editorRoute = useMemo(() => parseWorkspaceRoute(location.pathname, location.search), [location.pathname, location.search]);
    const [queryState, setFilterQuery] = useQueryStates(filterParsers);
    const [filtersOpen, setFiltersOpen] = useState(false);
    const selectedNotebookId = openingNotebook({ routed: editorRoute.notebook ?? undefined, remembered: rememberedNotebook, config });
    const workspaceConfig = config as never;
    const browse = useBrowseRoute({ editorRoute, config: workspaceConfig, location, queryState, loading: false, loadError: '', filtersOpen, setFiltersOpen, selectedNotebookId, focusNoteRoute: isFocusNoteState(location.state), phone: false, folders, foldersLoading, repositoryId });
    const navigation = useWorkspaceNavigation({ repositoryId, location, navigate, ...browse, editorRoute, selectedNotebookId, config: workspaceConfig, loading: false, resolveBareNotebook, queryState, setFilterQuery, viewMode: 'flat', editorRegistry, fileManagerRef: fileManagerRef as never });
    return { ...browse, location, navigation, navigationType, back: () => navigate(-1) };
  }, { wrapper, initialProps: { foldersLoading } });
}

it.each(['/files', '/assets/'])('replaces the old %s address and preserves notebook and path', async path => {
  const { result } = notesAt(`${path}?notebook=life&asset=notes%2Flife%2F圖.png`);
  await waitFor(() => expect(result.current.location.pathname).toBe('/settings'));
  expect(result.current.route.files).toBe(true);
  expect(Object.fromEntries(new URLSearchParams(result.current.location.search))).toEqual({ section: 'files', notebook: 'life', asset: 'notes/life/圖.png' });
  expect(result.current.navigationType).toBe('REPLACE');
});

it('asks the file manager before leaving Settings → Files for another page, a settings section or another notebook', async () => {
  let stay = true;
  const asked: string[] = [];
  fileManagerRef.current = { prepareLeave: async () => (asked.push('leave'), !stay) };
  const { result } = notesAt('/settings?section=files&notebook=life');
  expect(result.current.route.files).toBe(true);
  await act(() => result.current.navigation.setActiveTab('notes'));
  expect(await act(() => result.current.navigation.navigateSettings('#settings-theme'))).toBe(false);
  await act(() => result.current.navigation.setSelectedNotebookId('thesis'));
  expect(asked).toEqual(['leave', 'leave', 'leave']);
  expect(result.current.location.pathname + result.current.location.search).toBe('/settings?section=files&notebook=life');
  stay = false;
  await act(() => result.current.navigation.setSelectedNotebookId('thesis'));
  await waitFor(() => expect(result.current.location.search).toBe('?section=files&notebook=thesis'));
  expect(await act(() => result.current.navigation.navigateSettings('#settings-theme'))).toBe(true);
  await waitFor(() => expect(result.current.location.hash).toBe('#settings-theme'));
  expect(result.current.route.files).toBe(false);
});

// UAT (boss): tags 社會 and CoC picked in two notebooks stayed on when thesis opened, so it listed no notes until Clear all.
it("opens another notebook without the last notebook's tags and status, keeping the search", async () => {
  const { result } = notesAt('/notebooks/life?tag=%E7%A4%BE%E6%9C%83&tag=CoC&tagMode=all&status=todo&q=causal');
  await act(async () => {
    await result.current.navigation.setSelectedNotebookId('thesis');
  });
  const query = new URLSearchParams(result.current.location.search);
  expect(result.current.location.pathname).toBe('/notebooks/thesis');
  expect(query.getAll('tag')).toEqual([]);
  expect(query.get('tagMode')).toBeNull();
  expect(query.get('status')).toBeNull();
  expect(query.get('q')).toBe('causal');
});

it('restores each notebook’s list filters without adding a history entry', async () => {
  const { result } = notesAt('/notebooks/life?showHidden=true&groupByFolder=true');
  await act(() => result.current.navigation.setSelectedNotebookId('thesis'));
  expect(result.current.location.search).not.toMatch(/showHidden|groupByFolder/);
  await act(async () => result.current.navigation.changeFilters({ kind: 'outline' }));
  await waitFor(() => expect(window.location.search).toContain('kind=outline'));
  await act(() => result.current.navigation.setSelectedNotebookId('life'));
  await waitFor(() => expect(result.current.route.groupByFolder).toBe(true));
  expect(result.current.route.showHidden).toBe(true);
  expect(result.current.navigationType).toBe('REPLACE');
  await act(async () => result.current.navigation.clearFilters());
  await waitFor(() => expect(result.current.route.groupByFolder).toBe(false));
  expect(result.current.route.showHidden).toBe(false);
  await act(() => result.current.navigation.setSelectedNotebookId('thesis'));
  await waitFor(() => expect(result.current.route.kind).toBe('outline'));
  await act(async () => result.current.navigation.changeFilters({ kind: 'note' }));
  await waitFor(() => expect(result.current.route.kind).toBe('note'));
  expect(localStorage.getItem('github-notes:list-filters:repo:thesis')).toBeNull();
});

it.each([['/notebooks/life', 'life', 'journal', null], ['/', 'thesis', 'sources/因果', 'thesis']] as const)('restores the folder on opening %s, using the resolved notebook', async (url, notebook, folder, rememberedNotebook) => {
  localStorage.setItem(folderKey(notebook), folder);
  const { result } = notesAt(url, { rememberedNotebook });
  expect(result.current.selectedFolder).toBe(folder);
  expect(result.current.selectedFolders).toEqual([`notes/${notebook}/${folder}`]);
  expect(result.current.navigationType).toBe('REPLACE');
  act(() => result.current.back());
  await waitFor(() => expect(result.current.location.pathname).toBe('/settings'));
});

it.each(['/notebooks/life/folders/archive', '/notebooks/life?folder=archive', '/notebooks/life?folders=notes%2Flife%2Farchive'])('prefers the folder in %s and remembers it', url => {
  localStorage.setItem(folderKey('life'), 'journal');
  const { result } = notesAt(url);
  expect(result.current.selectedFolder).toBe('archive');
  expect(localStorage.getItem(folderKey('life'))).toBe('archive');
  expect(result.current.navigationType).toBe('POP');
});

it('clears the remembered folder when choosing root and stays there on reload', async () => {
  const page = notesAt('/notebooks/life?folders=notes%2Flife%2Fjournal');
  expect(localStorage.getItem(folderKey('life'))).toBe('journal');
  await act(async () => page.result.current.navigation.setSelectedFolder(null));
  expect(page.result.current.selectedFolder).toBeNull();
  expect(localStorage.getItem(folderKey('life'))).toBeNull();
  const { pathname, search } = page.result.current.location;
  page.unmount();
  const reload = notesAt(pathname + search);
  expect(reload.result.current.selectedFolder).toBeNull();
  reload.unmount();
  // The URL still means root if another tab has since remembered a different folder.
  localStorage.setItem(folderKey('life'), 'archive');
  expect(notesAt(pathname + search).result.current.selectedFolder).toBeNull();
});

it('records root even if the folder list is still loading', async () => {
  localStorage.setItem(folderKey('life'), 'journal');
  const { result } = notesAt('/notebooks/life', { foldersLoading: true });
  expect(result.current.selectedFolder).toBe('journal');
  await act(async () => result.current.navigation.setSelectedFolder(null));
  expect(result.current.selectedFolder).toBeNull();
  expect(localStorage.getItem(folderKey('life'))).toBeNull();
});

it('restores the folder beside a Focus note without replacing the note or losing its hash or state', () => {
  localStorage.setItem(folderKey('life'), 'journal');
  const { result } = notesAt('/notebooks/life/notes/entry.md#heading', { inFocus: true });
  expect(result.current.selectedFolder).toBe('journal');
  expect(result.current.returnTo).toBe('/notebooks/life?folders=notes%2Flife%2Fjournal');
  expect(result.current.location).toMatchObject({ pathname: '/notebooks/life/notes/entry.md', hash: '#heading', state: FOCUS_NOTE_STATE });
});

it.each(['/notebooks/life', '/notebooks/life/folders/deleted'])('forgets a missing folder at %s only after the folder list arrives', url => {
  localStorage.setItem(folderKey('life'), 'deleted');
  const { result, rerender } = notesAt(url, { foldersLoading: true });
  expect(result.current.selectedFolder).toBe('deleted');
  expect(localStorage.getItem(folderKey('life'))).toBe('deleted');
  expect(result.current.navigationType).toBe('POP');
  rerender({ foldersLoading: false });
  expect(result.current.selectedFolder).toBeNull();
  expect(result.current.selectedFolders).toEqual([]);
  expect(localStorage.getItem(folderKey('life'))).toBeNull();
  expect(result.current.navigationType).toBe('REPLACE');
  expect(result.current.location.pathname).toBe('/notebooks/life');
});

it('opens the target folder on notebook switch without adding a second history entry', async () => {
  localStorage.setItem(folderKey('thesis'), 'sources/因果');
  const { result } = notesAt('/notebooks/life/folders/journal?tag=work&status=todo&sortField=title&sortOrder=desc&q=causal');
  await act(async () => result.current.navigation.setSelectedNotebookId('thesis'));
  expect(result.current.selectedFolder).toBe('sources/因果');
  expect(result.current.navigationType).toBe('REPLACE');
  expect(result.current.route).toMatchObject({ q: 'causal', tags: [], status: null, sortField: null, sortOrder: null });
  act(() => result.current.back());
  await waitFor(() => expect(result.current.location.pathname).toBe('/notebooks/life/folders/journal'));
  expect(result.current.selectedFolder).toBe('journal');
});

it('does not restore or overwrite the notes folder on the outline list or the 合輯 page', () => {
  localStorage.setItem(folderKey('life'), 'journal');
  for (const url of ['/notebooks/life?kind=outline&folders=notes%2Flife%2Farchive', '/compilations?notebook=life']) {
    const page = notesAt(url);
    expect(page.result.current.location.pathname + page.result.current.location.search).toBe(url);
    expect(localStorage.getItem(folderKey('life'))).toBe('journal');
    page.unmount();
  }
});

it("redirects the Notes page's former graph view to the notebook's list of boards, replacing the address", async () => {
  const { result } = notesAt('/notebooks/thesis/folders/sources?view=graph&tag=demo&q=causal');
  await waitFor(() => expect(result.current.location.pathname + result.current.location.search).toBe('/compilations?notebook=thesis&show=board'));
  expect(result.current.navigationType).toBe('REPLACE');
  expect(result.current.route.tab).toBe('compilations');
});

it('opens the 合輯 page from the top bar on its list, and another notebook there on its own list', async () => {
  const { result } = notesAt('/notebooks/life?q=causal');
  await act(() => result.current.navigation.setActiveTab('compilations'));
  expect(result.current.location.pathname + result.current.location.search).toBe('/compilations?notebook=life');
  const open = notesAt('/compilations?notebook=life&compilation=notes%2Flife%2Fa.compilation.yml&note=notes%2Flife%2Fn.md');
  await act(() => open.result.current.navigation.setSelectedNotebookId('thesis'));
  expect(open.result.current.location.pathname + open.result.current.location.search).toBe('/compilations?notebook=thesis');
});

it('opens the last compilation from the navigation bar and the last outline when switching notebooks', async () => {
  const book = 'notes/life/book.compilation.yml', outline = 'notes/thesis/plan.outline.md';
  setNoteQueryScope({ sourceId: 'workspace', repositories: {}, revisions: {}, drafts: {} });
  rememberLastCompilation('workspace', 'life', { path: book, display: 'medium' });
  rememberLastCompilation('workspace', 'thesis', { path: outline, display: null });
  const notes = [{ notebookId: 'life', path: book, title: 'Book', metadata: {}, kind: 'compilation' }, { notebookId: 'thesis', path: outline, title: 'Plan', metadata: {}, kind: 'outline' }];
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ notes })));
  const { result } = notesAt('/notebooks/life');
  const address = () => result.current.location.pathname + result.current.location.search;
  await act(() => result.current.navigation.setActiveTab('compilations'));
  expect(address()).toBe(compilationsRoute('life', book, { display: 'medium' }));
  expect(result.current.navigationType).toBe('PUSH');
  await act(() => result.current.navigation.setSelectedNotebookId('thesis'));
  expect(address()).toBe(compilationsRoute('thesis', outline));
  // It still exists, but is now listed on the Notes page as a named Focus.
  notes[0].metadata = { arrangement: 'focus' };
  await act(() => result.current.navigation.setSelectedNotebookId('life'));
  expect(address()).toBe(compilationsRoute('life'));
  expect(readLastCompilation('workspace', 'life')).toBeNull();
});

// The addresses the 合輯 page took over are replaced on arrival.
it.each([['/boards?notebook=thesis', '/compilations?notebook=thesis&show=board'], ['/boards?notebook=life&board=notes%2Flife%2Fa.compilation.yml&note=notes%2Flife%2Fn.md&card=n1', '/compilations?notebook=life&compilation=notes%2Flife%2Fa.compilation.yml&display=board&note=notes%2Flife%2Fn.md&card=n1'], ['/notebooks/life/notes/reading.compilation.yml', '/compilations?notebook=life&compilation=notes%2Flife%2Freading.compilation.yml'], ['/notebooks/life/notes/reading.compilation.yml?zoom', '/compilations?notebook=life&compilation=notes%2Flife%2Freading.compilation.yml'], ['/notebooks/thesis?kind=compilation', '/compilations?notebook=thesis']])('replaces %s with %s', async (url, target) => {
  const { result } = notesAt(url);
  await waitFor(() => expect(result.current.location.pathname + result.current.location.search).toBe(target));
  expect(result.current.navigationType).toBe('REPLACE');
  expect(result.current.route.tab).toBe('compilations');
});

it('does not restore the last folder of a same-named notebook in another repository', () => {
  localStorage.setItem(folderKey('life', 'other-repo'), 'journal');
  expect(notesAt('/notebooks/life').result.current.selectedFolder).toBeNull();
  expect(localStorage.getItem(folderKey('life', 'other-repo'))).toBe('journal');
});

it('opens /capture as the Notes page with the quick card filled from the share, replacing the address so Back does not reopen it', async () => {
  const { result } = notesAt('/capture?title=a&text=b&url=https%3A%2F%2Fx');
  await waitFor(() => expect(result.current.location.pathname).toBe('/notebooks/life'));
  expect(result.current.navigationType).toBe('REPLACE');
  expect(result.current.route.tab).toBe('notes');
  expect(result.current.navigation.capture).toEqual({ title: 'a', body: 'b\n\nhttps://x' });
  act(() => result.current.navigation.endCapture());
  expect(result.current.navigation.capture).toBeNull();
  act(() => result.current.back());
  await waitFor(() => expect(result.current.location.pathname).toBe('/settings'));
  expect(result.current.navigation.capture).toBeNull();
});

it('opens the quick card of /capture in the notebook the address names', async () => {
  const { result } = notesAt('/capture?notebook=thesis&text=b');
  await waitFor(() => expect(result.current.location.pathname).toBe('/notebooks/thesis'));
  expect(result.current.navigation.capture).toEqual({ title: '', body: 'b' });
});

// The search field shows `route.q`; beside an open note it must not wait for the address, or React writes the old value back between keys.
it('shows each keystroke of the search at once beside an open note, before the address is written', async () => {
  const { result } = notesAt('/notebooks/life/notes/a.md', { inFocus: true });
  for (const q of ['c', 'ca']) {
    act(() => result.current.navigation.changeFilters({ q }));
    expect(result.current.route.q).toBe(q);
  }
  await waitFor(() => expect(window.location.search).toBe('?q=ca'));
  expect(result.current.route.q).toBe('ca');
});

it('keeps the search of the page a zoomed note returns to', () => {
  const { result } = notesAt('/notebooks/life/notes/a.md?returnTo=%2Fnotebooks%2Flife%3Fq%3Dcausal');
  expect(result.current.route.q).toBe('causal');
});
