// @vitest-environment jsdom
import { createElement, type ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseCompilation } from '@mygitnotes/core/compilation';
import { emptyFocusPage, type FocusPage, focusPanes } from '@mygitnotes/core/focus-page';
import type { NoteListItem } from '@mygitnotes/core/note-query';
import { focusDocumentClient, type FocusPageController } from './use-focus-page.js';
import type { WorkspaceDocumentClient } from './use-workspace-document.js';

/*
 * Spec 2026-11-29-focus-compilation slice 23: the Notes page's named Focuses are compilation files (custom, arrangement
 * focus). The host reads and writes a named Focus's `focus` and items through the compilation controller: after 350 ms of
 * quiet, one write per burst; switching tabs or panes writes nothing. Its note items follow its tabs.
 */

vi.mock('./i18n/index.js', () => {
  const t = (key: string) => key;
  return { useTranslation: () => ({ t }) };
});
// The compilations are listed without content (their listing metadata only), and the named Focus files read with it.
const lists = vi.hoisted(() => ({ files: [] as NoteListItem[], read: [] as string[][] }));
vi.mock('./use-note-queries.js', () => ({
  useNoteList: (_query: unknown, options: { content?: boolean; }) => ({ notes: lists.files.map(entry => options.content ? entry : { ...entry, content: undefined }), uncommitted: [], loading: false, error: '', hasMore: false, loadingMore: false, loadMore: () => {} }),
  useNoteLookup: (refs: { notebookId: string; path: string; }[], content: boolean) => {
    if (content) lists.read.push(refs.map(ref => ref.path));
    return { notes: refs.flatMap(ref => lists.files.filter(entry => entry.path === ref.path)), committed: [], loading: false, paused: false, error: '', updatedAt: 1, withheld: [] };
  },
  useNoteFacets: () => ({ facets: {}, loading: false, error: '' }),
}));

const { useNoteFocus } = await import('./use-note-focus.js');
const { useNamedFocusFiles } = await import('./use-named-focus-files.js');

const SCOPE = 'named-focus-host-test', REPOSITORY = 'github:owner/kb@main', NOTEBOOK = 'kb~life';
const notebooks = [{ id: NOTEBOOK, title: 'Life', root: 'notes/life' }, { id: 'kb~work', title: 'Work', root: 'notes/work' }];
const DESK = 'notes/life/desk.compilation.yml';
const desk = (tabs = '[{ item: n1 }]', items = '  - { id: h1, kind: heading, title: Part one }\n  - { id: n1, kind: note, path: notes/life/a.md }\n') => `version: 1\nid: desk\ntitle: Desk\narrangement: focus\nitems:\n${items}focus:\n  root: { kind: pane, id: p1, tabs: ${tabs} }\n`;
/** A compilation file with the listing metadata the server gives it: its `id`, `arrangement` and dynamic source kind. */
const file = (path: string, content: string): NoteListItem => {
  const field = (name: string) => new RegExp(`^${name}: (\\S+)$`, 'm').exec(content)?.[1];
  const sourceKind = /^source: \{ kind: (\w+)/m.exec(content)?.[1];
  return { id: path, path, notebookId: NOTEBOOK, title: path, kind: 'compilation', content, metadata: { id: field('id'), arrangement: field('arrangement'), ...(sourceKind ? { sourceKind } : {}) }, tags: [] } as unknown as NoteListItem;
};
const shelf = file('notes/life/shelf.compilation.yml', 'version: 1\nid: shelf\ntitle: Shelf\narrangement: book\nitems: []\n');

const save = vi.fn(async (..._args: unknown[]) => ({}));
const create = vi.fn(async (..._args: unknown[]) => ({}));
const actions = { canWrite: () => true, save, create, remove: vi.fn(async () => {}), repository: () => REPOSITORY } as never;
const legacy = (page: FocusPage = emptyFocusPage()): FocusPageController => ({ client: focusDocumentClient as WorkspaceDocumentClient<unknown>, repository: 'local:/workspace', file: '.github-notes-focus.yaml', device: false, page, latest: () => page, change: () => true, save: async () => {}, reload: async () => {}, refresh: async () => {}, loading: false, saving: false, dirty: false, error: '', writable: true, setError: () => {}, diff: '' });

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode; }) => createElement(QueryClientProvider, { client }, children);
function render({ focusKey = 'desk', writable = true, page = legacy() }: { focusKey?: string | null; writable?: boolean; page?: FocusPageController; } = {}) {
  return renderHook(() => {
    const compilations = useNamedFocusFiles({ actions, register: () => () => {} }, NOTEBOOK, notebooks as never);
    return useNoteFocus({ page, compilations, notebooks, notebookId: NOTEBOOK, notebookRoot: 'notes/life', repository: REPOSITORY, scope: SCOPE, focusKey, writable, flushEditors: async () => true });
  }, { wrapper });
}
/** The text of the `index`-th write of the named Focus file, parsed. */
const written = (index = 0) => {
  const call = save.mock.calls[index] as unknown as [{ path: string; }, string];
  expect(call[0].path).toBe(DESK);
  return parseCompilation(call[1]);
};
const quiet = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const tabPaths = (layout: { root: unknown; } | null | undefined) => layout ? focusPanes(layout as never).map(pane => pane.tabs.map(tab => (tab as { path: string; }).path)) : [];

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  lists.files = [file(DESK, desk()), shelf];
  lists.read = [];
});
afterEach(() => {
  vi.useRealTimers();
  save.mockClear();
  create.mockClear();
  localStorage.clear();
});

describe('a named Focus shown on the Notes page', () => {
  it('is listed from its compilation file, and `?focus=<id>` shows it; other compilations are not Focuses', () => {
    const { result } = render();
    expect(result.current.shown).toBe('desk');
    expect(result.current.focuses.map(focus => [focus.id, focus.name])).toEqual([['desk', 'Desk']]);
    expect(tabPaths(result.current.layout)).toEqual([['notes/life/a.md']]);
    expect(result.current.compilationAt('shelf')).toBe('notes/life/shelf.compilation.yml');
    expect(result.current.compilationAt('desk')).toBeUndefined();
    // Only the named Focus file is read with its content; the book is known from its listing.
    expect(lists.read.at(-1)).toEqual([DESK]);
    // An id of a compilation that is not a Focus, or of none, shows the default Focus.
    expect(render({ focusKey: 'shelf' }).result.current.shown).toBe('current');
  });

  it('adds a note opened from the list as its last item with an item tab, written once after 350 ms of quiet', async () => {
    const { result } = render();
    await act(async () => expect(await result.current.openNote('notes/life/b.md')).toBe('opened'));
    expect(tabPaths(result.current.layout)).toEqual([['notes/life/a.md', 'notes/life/b.md']]);
    await quiet(349);
    expect(save).not.toHaveBeenCalled();
    await quiet(1);
    expect(save).toHaveBeenCalledTimes(1);
    const next = written();
    expect(next.items).toEqual([{ id: 'h1', kind: 'heading', title: 'Part one' }, { id: 'n1', kind: 'note', path: 'notes/life/a.md' }, { id: 'n2', kind: 'note', path: 'notes/life/b.md' }]);
    expect(next.focus).toEqual({ root: { kind: 'pane', id: 'p1', tabs: [{ item: 'n1' }, { item: 'n2' }] } });
  });

  it('removes a note item when its last tab closes, keeping the heading item', async () => {
    const { result } = render();
    await act(() => result.current.close('note:notes/life/a.md', 'p1'));
    await quiet(350);
    expect(written().items).toEqual([{ id: 'h1', kind: 'heading', title: 'Part one' }]);
  });

  it('writes a split once after quiet, and nothing for switching tabs or panes', async () => {
    lists.files = [file(DESK, desk('[{ item: n1 }, { item: n2 }]', '  - { id: n1, kind: note, path: notes/life/a.md }\n  - { id: n2, kind: note, path: notes/life/b.md }\n'))];
    const { result } = render();
    await act(() => result.current.show('p1', 'note:notes/life/b.md'));
    act(() => result.current.activate('p1'));
    await quiet(1000);
    expect(save).not.toHaveBeenCalled();
    await act(() => result.current.splitShown('p1', 'horizontal'));
    await act(() => result.current.show('p1', 'note:notes/life/a.md'));
    await quiet(1000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(written().focus?.root).toMatchObject({ kind: 'split', children: [{ tabs: [{ item: 'n1' }, { item: 'n2' }] }, { tabs: [{ item: 'n2' }] }] });
  });

  it('shows a hand-written path tab, and its next write turns it into an item tab: the note item at its path, or a new one', async () => {
    lists.files = [file(DESK, desk('[{ path: notes/life/a.md }, { path: notes/work/far.md }]'))];
    const { result } = render();
    expect(tabPaths(result.current.layout)).toEqual([['notes/life/a.md', 'notes/work/far.md']]);
    await act(async () => expect(await result.current.openNote('notes/life/b.md')).toBe('opened'));
    await quiet(350);
    const next = written();
    expect(next.focus).toEqual({ root: { kind: 'pane', id: 'p1', tabs: [{ item: 'n1' }, { item: 'n2' }, { item: 'n3' }] } });
    expect(next.items?.slice(1)).toEqual([{ id: 'n1', kind: 'note', path: 'notes/life/a.md' }, { id: 'n2', kind: 'note', path: 'notes/work/far.md' }, { id: 'n3', kind: 'note', path: 'notes/life/b.md' }]);
  });

  it('is read-only where the notebook cannot be written: a note opens in zoom, and nothing is written', async () => {
    const { result } = render({ writable: false });
    expect(result.current.shown).toBe('desk');
    expect(result.current.editable).toBe(false);
    await act(async () => expect(await result.current.openNote('notes/life/b.md')).toBe('readonly'));
    await quiet(1000);
    expect(save).not.toHaveBeenCalled();
  });

  it('opens a file whose tabs and untabbed note items pass 100 read-only: nothing is written, so no item is lost', async () => {
    // 50 notes open in two panes (100 tabs) and one more note item no tab names: the first write would drop it.
    const items = Array.from({ length: 51 }, (_, index) => `  - { id: n${index + 1}, kind: note, path: notes/life/n${index + 1}.md }\n`).join('');
    const tabs = `[${Array.from({ length: 50 }, (_, index) => `{ item: n${index + 1} }`).join(', ')}]`;
    lists.files = [file(DESK, `version: 1\nid: desk\ntitle: Desk\narrangement: focus\nitems:\n${items}focus:\n  root:\n    kind: split\n    id: s1\n    orientation: horizontal\n    children:\n      - { kind: pane, id: p1, tabs: ${tabs} }\n      - { kind: pane, id: p2, tabs: ${tabs} }\n`)];
    const { result } = render();
    expect(result.current.shown).toBe('desk');
    expect(result.current.editable).toBe(false);
    expect(result.current.focuses.find(focus => focus.id === 'desk')).toMatchObject({ legacy: false, readOnly: true });
    await act(async () => expect(await result.current.openNote('notes/life/b.md')).toBe('readonly'));
    await act(async () => {
      await result.current.close('note:notes/life/n1.md', 'p1').catch(() => false);
    });
    await quiet(1000);
    expect(save).not.toHaveBeenCalled();
  });

  it('shows a note item no stored tab names in the first pane, so the next write keeps it', async () => {
    lists.files = [file(DESK, desk('[{ item: n1 }]', '  - { id: n1, kind: note, path: notes/life/a.md }\n  - { id: n2, kind: note, path: notes/life/b.md }\n'))];
    const { result } = render();
    expect(tabPaths(result.current.layout)).toEqual([['notes/life/a.md', 'notes/life/b.md']]);
    await act(async () => expect(await result.current.openNote('notes/life/c.md')).toBe('opened'));
    await quiet(350);
    expect(written().items?.map(item => item.id)).toEqual(['n1', 'n2', 'n3']);
  });

  it('keeps a note item no stored tab names when the file is renamed', async () => {
    lists.files = [file(DESK, desk('[{ item: n1 }]', '  - { id: n1, kind: note, path: notes/life/a.md }\n  - { id: n2, kind: note, path: notes/life/b.md }\n'))];
    const { result } = render();
    act(() => expect(result.current.rename('desk', 'Desk two')).toBe(true));
    await quiet(350);
    expect(written()).toMatchObject({ title: 'Desk two', items: [{ id: 'n1' }, { id: 'n2' }], focus: { root: { tabs: [{ item: 'n1' }, { item: 'n2' }] } } });
  });

  it('keeps the view state of a named Focus by its compilation id', async () => {
    lists.files = [file(DESK, desk('[{ item: n1 }, { item: n2 }]', '  - { id: n1, kind: note, path: notes/life/a.md }\n  - { id: n2, kind: note, path: notes/life/b.md }\n'))];
    const { result } = render();
    await act(() => result.current.show('p1', 'note:notes/life/b.md'));
    expect(JSON.parse(localStorage.getItem(`github-notes:focus-view:${REPOSITORY}:${NOTEBOOK}`)!)).toMatchObject({ last: 'desk', entries: { desk: { shown: { p1: 'note:notes/life/b.md' } } } });
  });
});

describe('naming, renaming and deleting a named Focus', () => {
  it('names the default Focus as a named Focus file with item tabs in tree order, and starts the default Focus empty', async () => {
    lists.files = [];
    const { result } = render({ focusKey: 'current' });
    await act(() => result.current.openNote('notes/life/a.md'));
    await act(() => result.current.openNote('notes/work/far.md'));
    let id: string | undefined;
    act(() => {
      id = result.current.name('Reading');
    });
    expect(id).toBeTypeOf('string');
    expect(tabPaths(result.current.view.current)).toEqual([[]]);
    await quiet(350);
    expect(create).toHaveBeenCalledTimes(1);
    const [notebookId, path, content] = create.mock.calls[0] as unknown as [string, string, string];
    expect([notebookId, path]).toEqual([NOTEBOOK, 'notes/life/reading.compilation.yml']);
    expect(parseCompilation(content)).toMatchObject({ id, title: 'Reading', arrangement: 'focus', items: [{ id: 'n1', kind: 'note', path: 'notes/life/a.md' }, { id: 'n2', kind: 'note', path: 'notes/work/far.md' }], focus: { root: { kind: 'pane', id: 'p1', tabs: [{ item: 'n1' }, { item: 'n2' }] } } });
  });

  it('takes no path this page holds a draft at that the listing leaves out', async () => {
    lists.files = [];
    (actions as { drafted?: (notebookId: string, path: string) => boolean; }).drafted = (notebookId, path) => notebookId === NOTEBOOK && path === 'notes/life/reading.compilation.yml';
    try {
      const { result } = render({ focusKey: 'current' });
      await act(() => result.current.openNote('notes/life/a.md'));
      act(() => void result.current.name('Reading'));
      await quiet(350);
      expect(create.mock.calls.map(call => call[1])).toEqual(['notes/life/reading-2.compilation.yml']);
    } finally {
      delete (actions as { drafted?: unknown; }).drafted;
    }
  });

  it('renames the file’s title and deletes the file only', async () => {
    const remove = (actions as { remove: ReturnType<typeof vi.fn>; }).remove;
    const { result } = render();
    act(() => expect(result.current.rename('desk', 'Desk two')).toBe(true));
    await quiet(350);
    expect(written().title).toBe('Desk two');
    await act(async () => expect(await result.current.remove('desk')).toBe(true));
    await quiet(350);
    expect(remove).toHaveBeenCalledWith(expect.objectContaining({ path: DESK }));
  });
});

describe('an old named Focus of .github-notes-focus.yaml, before conversion', () => {
  it('is listed and shown read-only beside the named Focus files', async () => {
    const page = legacy({ version: 2, focuses: [{ id: 'old', notebookId: NOTEBOOK, name: 'Old', root: { kind: 'pane', id: 'p1', tabs: [{ kind: 'note', path: 'notes/life/a.md' }] } }] });
    const { result } = render({ focusKey: 'old', page });
    expect(result.current.focuses.map(focus => [focus.id, focus.legacy])).toEqual([['desk', false], ['old', true]]);
    expect(result.current.shown).toBe('old');
    expect(result.current.editable).toBe(false);
    await act(async () => expect(await result.current.openNote('notes/life/b.md')).toBe('readonly'));
  });
});
