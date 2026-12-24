// @vitest-environment jsdom
import { createElement, type ReactNode, useLayoutEffect } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type Location, MemoryRouter, type NavigateFunction, type NavigationType, Route, Routes, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { compilationFields } from '@mygitnotes/core/compilation';
import { readLastCompilation, rememberLastCompilation } from '../../lib/last-compilation.js';
import { compilationsRoute } from '../../lib/routes.js';
import { setNoteQueryScope } from '../../lib/use-note-queries.js';
import { stubScrollIntoView } from '../compilation-test-helpers.js';
import type { CompilationViewProps } from '../CompilationView.js';
import { CompilationsPageInApp } from './compilations-page-test-helper.js';

const flushEditors = vi.fn<() => Promise<boolean>>();
vi.mock('../../lib/note-editing.js', () => ({ useNoteEditing: () => ({ flushEditors }) }));
const shown = vi.fn<(props: CompilationViewProps) => void>();
vi.mock('../CompilationView.js', () => ({
  CompilationView: (props: CompilationViewProps) => {
    shown(props);
    return createElement('section', { 'aria-label': `Compilation ${props.path}` }, props.trailing);
  },
}));
const outlineShown = vi.fn<(props: { path: string; notebookId: string; }) => void>();
vi.mock('./OutlineBookView.js', () => ({
  OutlineBookView: (props: { path: string; notebookId: string; trailing?: unknown; }) => {
    outlineShown(props);
    return createElement('section', { 'aria-label': `Outline book ${props.path}` }, props.trailing as never);
  },
}));
const phone = { current: false };
vi.mock('../../lib/use-phone.js', async importOriginal => ({ ...await importOriginal<typeof import('../../lib/use-phone.js')>(), usePhone: () => phone.current }));

const notebooks = [{ id: 'thesis', title: 'Thesis', root: 'notes/thesis' }];
const items = 'items:\n  - id: h1\n    kind: heading\n    title: 一、問題\n  - id: n1\n    kind: note\n    path: notes/thesis/a.md\n  - id: n2\n    kind: note\n    path: notes/thesis/b.md\n';
const file = (id: string, title: string, arrangement: string, updated: string, extra = '') => {
  const path = `notes/thesis/${id}.compilation.yml`, raw = `version: 1\nid: ${id}\ntitle: ${title}\n${extra}arrangement: ${arrangement}\n${arrangement === 'lane' ? 'size: small\n' : ''}${items}`;
  const fields = compilationFields(raw, path, ['notes/thesis']);
  return { id: path, path, notebookId: 'thesis', title: fields.title, tags: [], kind: 'compilation', content: raw, metadata: { ...fields.metadata, updated } };
};
// A board, a book that was a board (it keeps board data), a lane and a plain book with a description, newest edit first.
const listing = [file('chapter', '第三章', 'board', '2026-11-24T12:00:00Z', ''), file('kept', '曾是白板', 'book', '2026-11-24T11:00:00Z', 'board: {}\n'), file('reading', '閱讀清單', 'lane', '2026-11-24T10:00:00Z'), file('essay', '論文大綱', 'book', '2026-11-24T09:00:00Z', 'description: 類屬立基與同一性\n')];
const sidePanel = { focusNotebook: 'thesis', openInFocus: vi.fn(), fullscreen: vi.fn() };
const onCreate = vi.fn<(view: 'book' | 'board' | 'small') => Promise<string | undefined>>();
const at: { location?: Location; navigate?: NavigateFunction; type?: NavigationType; } = {};
function Probe() {
  const location = useLocation(), navigate = useNavigate(), type = useNavigationType();
  useLayoutEffect(() => {
    at.location = location;
    at.navigate = navigate;
    at.type = type;
  }, [location, navigate, type]);
  return null;
}

/** `routed`: the page shows only at `/compilations`, as in the app, so leaving it unmounts it. */
function page(url: string, { writable = true, routed = false } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  const wrapper = ({ children }: { children: ReactNode; }) => (
    <MemoryRouter initialEntries={[url]}>
      <Probe />
      <QueryClientProvider client={client}>
        {routed
          ? (
            <Routes>
              <Route path='/compilations' element={children} />
              <Route path='*' element={null} />
            </Routes>
          )
          : children}
      </QueryClientProvider>
    </MemoryRouter>
  );
  return render(createElement(CompilationsPageInApp, { notebookId: 'thesis', notebooks, folders: [], writable, sidePanel, onOpenNote: vi.fn(), onCreate }), { wrapper });
}
const address = () => at.location!.pathname + at.location!.search;
const overview = () => within(screen.getByRole('region', { name: 'Compilations' }));
const column = () => within(screen.getByRole('complementary', { name: 'Compilation column' }));
const titles = () => within(screen.getByRole('list', { name: 'Compilations of this notebook' })).getAllByRole('button').map(tile => tile.querySelector('.compilations-tile-title')!.textContent);
async function chooseShow(option: string) {
  stubScrollIntoView();
  const select = screen.getByRole('combobox', { name: 'Show' });
  act(() => select.focus());
  fireEvent.keyDown(select, { key: 'Enter' });
  const choice = await screen.findByRole('option', { name: option });
  act(() => choice.focus());
  fireEvent.keyDown(choice, { key: 'Enter' });
}

beforeEach(() => {
  localStorage.clear();
  phone.current = false;
  flushEditors.mockReset().mockResolvedValue(true);
  shown.mockReset();
  onCreate.mockReset();
  setNoteQueryScope({ sourceId: 'test', revisions: {}, repositories: {}, drafts: {} });
  outlineShown.mockReset();
  vi.stubGlobal('fetch', vi.fn(async (input: string) => Response.json(new URL(input, 'http://localhost').searchParams.get('kind') === 'compilation' ? { notes: listing, total: listing.length, nextCursor: null } : { notes: [] })));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('lists every compilation of the notebook as a tile with its display icon and count, newest edit first', async () => {
  page(compilationsRoute('thesis'));
  await screen.findByRole('list', { name: 'Compilations of this notebook' });
  expect(titles()).toEqual(['第三章', '曾是白板', '閱讀清單', '論文大綱']);
  const tile = (name: RegExp) => overview().getByRole('button', { name });
  expect(column().getAllByRole('button', { pressed: false }).map(row => row.textContent)).toEqual(titles());
  expect(overview().queryByRole('searchbox')).toBeNull();
  expect(tile(/第三章/)).toHaveAttribute('data-display', 'board');
  expect(tile(/第三章/)).toHaveTextContent('2 cards');
  expect(tile(/曾是白板/)).toHaveAttribute('data-display', 'book');
  expect(tile(/閱讀清單/)).toHaveAttribute('data-display', 'small');
  expect(tile(/論文大綱/)).toHaveAttribute('data-display', 'book');
  expect(tile(/論文大綱/)).toHaveTextContent('類屬立基與同一性');
  expect(tile(/論文大綱/)).toHaveTextContent('1 chapters');
  expect(tile(/論文大綱/)).toHaveTextContent('2 items');
  for (const name of [/第三章/, /閱讀清單/, /論文大綱/]) expect(tile(name).querySelector('svg')).not.toBeNull();
});

it('narrows the list by its display filter, which the address keeps; show=board is the former 白板 list', async () => {
  page(compilationsRoute('thesis', null, { show: 'board' }));
  await screen.findByRole('list', { name: 'Compilations of this notebook' });
  // The 白板 page's list: boards, and compilations holding board data.
  expect(titles()).toEqual(['第三章', '曾是白板']);
  await chooseShow('Book');
  await waitFor(() => expect(address()).toBe(compilationsRoute('thesis', null, { show: 'book' })));
  expect(titles()).toEqual(['曾是白板', '論文大綱']);
  await chooseShow('Cards');
  await waitFor(() => expect(address()).toBe(compilationsRoute('thesis', null, { show: 'lane' })));
  expect(titles()).toEqual(['閱讀清單']);
  expect(column().getAllByRole('button', { pressed: false }).map(row => row.textContent)).toEqual(titles());
  await chooseShow('All');
  await waitFor(() => expect(address()).toBe(compilationsRoute('thesis')));
  expect(titles()).toHaveLength(4);
});

it('narrows the list by a search of titles and descriptions', async () => {
  page(compilationsRoute('thesis'));
  await screen.findByRole('list', { name: 'Compilations of this notebook' });
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search compilations' }), { target: { value: '同一性' } });
  expect(titles()).toEqual(['論文大綱']);
  expect(column().getAllByRole('button', { pressed: false }).map(row => row.textContent)).toEqual(titles());
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search compilations' }), { target: { value: '白板' } });
  expect(titles()).toEqual(['曾是白板']);
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search compilations' }), { target: { value: 'nothing' } });
  expect(screen.getByText('No compilation matches this search.')).toBeInTheDocument();
});

it('opens a tile as the open compilation in a new history entry, at nesting level 0, and ✕ goes back to the list', async () => {
  page(compilationsRoute('thesis'));
  fireEvent.click(await overview().findByRole('button', { name: /論文大綱/ }));
  expect(address()).toBe(compilationsRoute('thesis', 'notes/thesis/essay.compilation.yml'));
  expect(at.type).toBe('PUSH');
  await screen.findByRole('region', { name: 'Compilation notes/thesis/essay.compilation.yml' });
  expect(shown).toHaveBeenLastCalledWith(expect.objectContaining({ frame: 'page', level: 0, notebookId: 'thesis', path: 'notes/thesis/essay.compilation.yml', sidePanel }));
  // The contents stage names it and counts its items; the list keeps it in its place.
  expect(column().getByRole('button', { name: 'Back to all compilations: 論文大綱' })).toBeInTheDocument();
  expect(document.querySelector('[data-contents-stage]')).toHaveTextContent('2 items');
  expect(column().getAllByRole('button', { pressed: false }).map(row => row.textContent)).toEqual(['第三章', '曾是白板', '閱讀清單']);
  // ✕ saves the note panel's note, then pushes the list.
  fireEvent.click(screen.getByRole('button', { name: 'Back to compilations' }));
  await waitFor(() => expect(address()).toBe(compilationsRoute('thesis')));
  expect(at.type).toBe('PUSH');
  expect(flushEditors).toHaveBeenCalled();
});

it('remembers a listed compilation and its display; ✕ and a plain overview never reopen it', async () => {
  const saved = { path: listing[0].path, display: 'small' } as const;
  const url = compilationsRoute('thesis', saved.path, { display: saved.display, card: 'n2' });
  page(url);
  await waitFor(() => expect(readLastCompilation('test', 'thesis')).toEqual(saved));
  fireEvent.click(screen.getByRole('button', { name: 'Back to compilations' }));
  await waitFor(() => expect(address()).toBe(compilationsRoute('thesis')));
  expect(readLastCompilation('test', 'thesis')).toBeNull();
  act(() => void at.navigate!(-1));
  await waitFor(() => expect(readLastCompilation('test', 'thesis')).toEqual(saved));
  cleanup();
  page(compilationsRoute('thesis'));
  await overview().findByRole('list');
  await waitFor(() => expect(readLastCompilation('test', 'thesis')).toBeNull());
  expect(address()).toBe(compilationsRoute('thesis'));
});

it('forgets a remembered path the loaded list no longer contains', async () => {
  const saved = { path: 'notes/thesis/gone.compilation.yml', display: null };
  rememberLastCompilation('test', 'thesis', saved);
  page(compilationsRoute('thesis', saved.path));
  await waitFor(() => expect(readLastCompilation('test', 'thesis')).toBeNull());
});

it('creates an empty compilation of the chosen display with 新增合輯 and opens it; the book by default', async () => {
  onCreate.mockResolvedValue('notes/thesis/untitled.compilation.yml');
  page(compilationsRoute('thesis'));
  await act(async () => fireEvent.click(await screen.findByRole('button', { name: 'New compilation' })));
  expect(onCreate).toHaveBeenLastCalledWith('book');
  await waitFor(() => expect(address()).toBe(compilationsRoute('thesis', 'notes/thesis/untitled.compilation.yml')));
  act(() => void at.navigate!(compilationsRoute('thesis')));
  for (const [label, view] of [['Whiteboard', 'board'], ['Cards', 'small'], ['Book', 'book']] as const) {
    const trigger = await screen.findByRole('button', { name: 'New compilation as…' });
    act(() => trigger.focus());
    fireEvent.keyDown(trigger, { key: 'Enter' });
    await act(async () => fireEvent.click(await screen.findByRole('menuitem', { name: label })));
    expect(onCreate).toHaveBeenLastCalledWith(view);
    act(() => void at.navigate!(compilationsRoute('thesis')));
  }
});

it('offers no 新增合輯 in a read-only notebook or on a phone', async () => {
  page(compilationsRoute('thesis'), { writable: false });
  await screen.findByRole('list', { name: 'Compilations of this notebook' });
  expect(screen.queryByRole('button', { name: 'New compilation' })).toBeNull();
  cleanup();
  phone.current = true;
  page(compilationsRoute('thesis'));
  await screen.findByRole('list', { name: 'Compilations of this notebook' });
  expect(screen.queryByRole('button', { name: 'New compilation' })).toBeNull();
});

it('counts dynamic cards and folder sections from the current members', async () => {
  const content = 'version: 1\nid: dyn\ntitle: Dynamic\narrangement: board\nsource: { kind: tag, tag: t }\ngroup: folder\n';
  const path = 'notes/thesis/dyn.compilation.yml';
  const dynamic = { ...listing[0], path, content, ...compilationFields(content, path, ['notes/thesis']) };
  const notes = ['a', 'sub/b'].map(key => ({ id: key, path: `notes/thesis/${key}.md`, notebookId: 'thesis', title: key, tags: ['t'], metadata: {} }));
  vi.mocked(fetch).mockImplementation(async input => Response.json(String(input).includes('kind=compilation') ? { notes: [dynamic], total: 1, nextCursor: null } : { notes }));
  page(compilationsRoute('thesis'));
  const tile = await overview().findByRole('button', { name: /Dynamic/ });
  await waitFor(() => expect(tile).toHaveTextContent('2 cards'));
  expect(tile).toHaveTextContent('2 sections');
});

it('retains the legacy target until retry reads its compilation', async () => {
  vi.mocked(fetch).mockRejectedValueOnce(new Error('offline'));
  const url = '/graph?notebook=thesis&lanes=chapter';
  page(url);
  expect(await screen.findByRole('alert')).toHaveTextContent('offline');
  expect(address()).toBe(url);
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(address()).toBe(compilationsRoute('thesis', listing[0]!.path, { display: 'board' })));
});

it.each([['/graph?notebook=thesis', compilationsRoute('thesis', null, { show: 'board' })], ['/graph?notebook=thesis&lanes=chapter', compilationsRoute('thesis', 'notes/thesis/chapter.compilation.yml', { display: 'board' })], ['/graph?notebook=thesis&lanes=kept', compilationsRoute('thesis', 'notes/thesis/kept.compilation.yml', { display: 'board' })], ['/graph?notebook=thesis&lanes=reading', compilationsRoute('thesis', 'notes/thesis/reading.compilation.yml')]])('replaces the former graph address %s with %s', async (url, target) => {
  page(url);
  await waitFor(() => expect(address()).toBe(target));
});

it('leaves named Focuses out of the list: the Focus menu lists them (slice 24)', async () => {
  const desk = file('desk', '工作桌', 'focus', '2026-11-24T13:00:00Z');
  const dynamic = { ...file('tagged', '標籤合輯', 'focus', '2026-11-24T08:00:00Z'), metadata: { ...file('tagged', '標籤合輯', 'focus', '2026-11-24T08:00:00Z').metadata, sourceKind: 'tag' } };
  vi.stubGlobal('fetch', vi.fn(async (input: string) => Response.json(new URL(input, 'http://localhost').searchParams.get('kind') === 'compilation' ? { notes: [desk, ...listing, dynamic], total: listing.length + 2, nextCursor: null } : { notes: [] })));
  page(compilationsRoute('thesis'));
  await screen.findByRole('list', { name: 'Compilations of this notebook' });
  // A dynamic compilation arranged as Focus (only by hand) is no named Focus: it stays, shown as a book.
  expect(titles()).toEqual(['第三章', '曾是白板', '閱讀清單', '論文大綱', '標籤合輯']);
});

it('replaces the address of a named Focus opened here with the Notes page showing it (`?focus=<id>`)', async () => {
  const desk = file('desk', '工作桌', 'focus', '2026-11-24T13:00:00Z');
  vi.stubGlobal('fetch', vi.fn(async (input: string) => Response.json(new URL(input, 'http://localhost').searchParams.get('kind') === 'compilation' ? { notes: [desk, ...listing], total: listing.length + 1, nextCursor: null } : { notes: [] })));
  // Passing through keeps the notebook's last compilation.
  const saved = { path: 'notes/thesis/chapter.compilation.yml', display: null };
  rememberLastCompilation('test', 'thesis', saved);
  page(compilationsRoute('thesis', 'notes/thesis/desk.compilation.yml'), { routed: true });
  await waitFor(() => expect(address()).toBe('/notebooks/thesis?focus=desk'));
  expect(at.type).toBe('REPLACE');
  expect(readLastCompilation('test', 'thesis')).toEqual(saved);
});

// Slice 27: outlines read as books.
const outline = (id: string, title: string, updated: string) => ({ id: `notes/thesis/${id}.outline.md`, path: `notes/thesis/${id}.outline.md`, notebookId: 'thesis', title, tags: [], kind: 'outline', metadata: { updated } });
const withOutlines = (outlines: ReturnType<typeof outline>[]) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const kind = new URL(input, 'http://localhost').searchParams.get('kind');
      return Response.json(kind === 'compilation' ? { notes: listing, total: listing.length, nextCursor: null } : kind === 'outline' ? { notes: outlines, total: outlines.length, nextCursor: null } : { notes: [] });
    }),
  );

it('lists the notebook’s outlines under 大綱, after the compilations, narrowed by the search and kept by the 書本 filter only', async () => {
  withOutlines([outline('plan', '論文計畫', '2026-11-24T08:00:00Z'), outline('reading', '讀書筆記', '2026-11-25T08:00:00Z')]);
  page(compilationsRoute('thesis'));
  const outlines = await screen.findByRole('list', { name: 'Outlines' });
  expect(within(outlines).getAllByRole('button').map(tile => tile.textContent)).toEqual([expect.stringContaining('讀書筆記'), expect.stringContaining('論文計畫')]);
  expect(within(outlines).getByRole('button', { name: /論文計畫/ })).toHaveAttribute('data-display', 'book');
  // The compilations' list holds no outline.
  expect(titles()).toEqual(['第三章', '曾是白板', '閱讀清單', '論文大綱']);
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search compilations' }), { target: { value: '計畫' } });
  expect(within(screen.getByRole('list', { name: 'Outlines' })).getAllByRole('button')).toHaveLength(1);
  // Only an outline matches: no 「找不到」 above the 大綱 tile shown.
  expect(screen.queryByText('No compilation matches this search.')).toBeNull();
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search compilations' }), { target: { value: 'nothing matches this' } });
  expect(screen.getByText('No compilation matches this search.')).toBeInTheDocument();
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search compilations' }), { target: { value: '' } });
  await chooseShow('Book');
  expect(within(await screen.findByRole('list', { name: 'Outlines' })).getAllByRole('button')).toHaveLength(2);
  await chooseShow('Whiteboard');
  await waitFor(() => expect(screen.queryByRole('list', { name: 'Outlines' })).toBeNull());
});

it('opens an outline tile as its book (`compilation=<outline path>`), not as a compilation file, with ✕ back to the list', async () => {
  withOutlines([outline('plan', '論文計畫', '2026-11-24T08:00:00Z')]);
  page(compilationsRoute('thesis'));
  expect(await within(await column().findByRole('group', { name: 'Outlines' })).findByRole('button', { name: '論文計畫' })).toBeInTheDocument();
  fireEvent.click(await overview().findByRole('button', { name: /論文計畫/ }));
  expect(address()).toBe(compilationsRoute('thesis', 'notes/thesis/plan.outline.md'));
  expect(at.type).toBe('PUSH');
  await screen.findByRole('region', { name: 'Outline book notes/thesis/plan.outline.md' });
  expect(outlineShown).toHaveBeenLastCalledWith(expect.objectContaining({ notebookId: 'thesis', path: 'notes/thesis/plan.outline.md', sidePanel }));
  expect(shown).not.toHaveBeenCalled();
  // The contents column names it by its title.
  expect(column().getByRole('button', { name: '論文計畫' })).toHaveAttribute('aria-current');
  fireEvent.change(column().getByRole('searchbox', { name: 'Search compilations' }), { target: { value: 'no match' } });
  await chooseShow('Whiteboard');
  expect(column().getByRole('button', { name: '論文計畫' })).toHaveAttribute('aria-current');
  expect(column().queryByRole('button', { name: '第三章' })).toBeNull();
  await chooseShow('All');
  fireEvent.click(screen.getByRole('button', { name: 'Back to compilations' }));
  await waitFor(() => expect(address()).toBe(compilationsRoute('thesis')));
});
