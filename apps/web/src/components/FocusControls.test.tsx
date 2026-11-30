// @vitest-environment jsdom
import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { parseCompilation } from '@mygitnotes/core/compilation';
import { emptyFocusPage, type FocusPage } from '@mygitnotes/core/focus-page';
import type { NoteListItem } from '@mygitnotes/core/note-query';
import { I18nProvider } from '../lib/i18n/index.js';
import { focusDocumentClient, type FocusPageController } from '../lib/use-focus-page.js';
import type { WorkspaceDocumentClient } from '../lib/use-workspace-document.js';
import { focusMenu } from '../lib/focus-menu.js';

/*
 * Spec 2026-11-29-focus-compilation slice 24, the Focus menu: 預設 Focus and the notebook's named Focuses (compilation
 * files arranged as Focus, never its other compilations) with their tab counts, a search field past 10, the old Focus
 * file's named Focuses read-only under 「舊的具名 Focus」, 命名 (not in a read-only notebook), 重新命名, 刪除 (the file
 * only), 關閉, and 清除, which asks first on a named Focus only. A phone opens the same menu as a sheet from the list
 * screen's Focus button.
 */

// The queries answer the same objects while nothing changes, as react-query does; a note a tab names exists.
const lists = vi.hoisted(() => ({ files: [] as NoteListItem[], answers: new Map<string, unknown>() }));
vi.mock('../lib/use-note-queries.js', () => {
  const once = <T,>(key: string, make: () => T): T => {
    const full = `${lists.files.map(entry => entry.path).join(',')}|${key}`;
    if (!lists.answers.has(full)) lists.answers.set(full, make());
    return lists.answers.get(full) as T;
  };
  const note = (path: string) => lists.files.find(entry => entry.path === path) ?? { id: path, path, notebookId: 'kb~life', title: path, metadata: {}, tags: [] };
  return { useNoteList: (_query: unknown, options: { content?: boolean; }) => once(`list:${Boolean(options.content)}`, () => ({ notes: lists.files.map(entry => options.content ? entry : { ...entry, content: undefined }), uncommitted: [], loading: false, error: '', hasMore: false, loadingMore: false, loadMore: () => {} })), useNoteLookup: (refs: { path: string; }[]) => once(`lookup:${refs.map(ref => ref.path).join(',')}`, () => ({ notes: refs.map(ref => note(ref.path)), committed: [], loading: false, paused: false, error: '', updatedAt: 1, withheld: [] })), useNoteFacets: () => once('facets', () => ({ facets: {}, loading: false, error: '' })) };
});

const { useNamedFocusFiles } = await import('../lib/use-named-focus-files.js');
const { useNoteFocus } = await import('../lib/use-note-focus.js');
const { FocusControls } = await import('./FocusControls.js');
const { FocusMenuDialogs } = await import('./focus/FocusMenuDialogs.js');
const { PhoneFocusMenu } = await import('./focus/PhoneFocusMenu.js');
type Dialog = import('./focus/FocusMenuDialogs.js').FocusMenuDialog;

const REPOSITORY = 'github:owner/kb@main', NOTEBOOK = 'kb~life';
const notebooks = [{ id: NOTEBOOK, title: 'Life', root: 'notes/life' }];
const focusFile = (id: string, title: string, tabs: string[]) => {
  const path = `notes/life/${id}.compilation.yml`;
  const items = tabs.map((tab, index) => `  - { id: n${index + 1}, kind: note, path: notes/life/${tab}.md }\n`).join('');
  const content = `version: 1\nid: ${id}\ntitle: ${title}\narrangement: focus\nitems:\n${items}focus:\n  root: { kind: pane, id: p1, tabs: [${tabs.map((_tab, index) => `{ item: n${index + 1} }`).join(', ')}] }\n`;
  return { id: path, path, notebookId: NOTEBOOK, title, kind: 'compilation', content, metadata: { id, arrangement: 'focus' }, tags: [] } as unknown as NoteListItem;
};
const book = { id: 'notes/life/shelf.compilation.yml', path: 'notes/life/shelf.compilation.yml', notebookId: NOTEBOOK, title: 'Shelf', kind: 'compilation', content: 'version: 1\nid: shelf\ntitle: Shelf\narrangement: book\nitems: []\n', metadata: { id: 'shelf', arrangement: 'book' }, tags: [] } as unknown as NoteListItem;

const save = vi.fn(async (..._args: unknown[]) => ({}));
const create = vi.fn(async (..._args: unknown[]) => ({}));
const remove = vi.fn(async (..._args: unknown[]) => {});
const converted = vi.fn(async (..._args: unknown[]) => {});
const actions = { canWrite: () => true, save, create, remove, repository: () => REPOSITORY } as never;
const legacy = (page: FocusPage = emptyFocusPage()): FocusPageController => ({ client: focusDocumentClient as WorkspaceDocumentClient<unknown>, repository: 'local:/workspace', file: '.github-notes-focus.yaml', device: false, page, latest: () => page, change: () => true, save: async () => {}, reload: async () => {}, refresh: async () => {}, loading: false, saving: false, dirty: false, error: '', writable: true, setError: () => {}, diff: '' });

let shown: string[] = [];
function Menu({ initial, writable, page, phone }: { initial: string; writable: boolean; page: FocusPageController; phone: boolean; }) {
  const [focusKey, setFocusKey] = useState(initial);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const compilations = useNamedFocusFiles({ actions, register: () => () => {} }, NOTEBOOK, notebooks as never);
  const focus = useNoteFocus({ page, compilations, notebooks, notebookId: NOTEBOOK, notebookRoot: 'notes/life', repository: REPOSITORY, scope: 'focus-controls-test', focusKey, writable, flushEditors: async () => true });
  const show = (key: string) => {
    shown.push(key);
    setFocusKey(key);
  };
  return (
    <>
      {phone ? <PhoneFocusMenu focus={focus} onShow={show} onDialog={setDialog} /> : <FocusControls focus={focus} onShow={show} onDialog={setDialog} onReload={() => {}} splittable />}
      <FocusMenuDialogs focus={focus} dialog={dialog} onDialogChange={setDialog} onShow={show} convert={{ filter: true, onSubmit: converted }} />
      <output data-testid='tabs'>{JSON.stringify(focus.layout)}</output>
    </>
  );
}
function renderMenu({ initial = 'current', writable = true, page = legacy(), phone = false } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <I18nProvider>
        <Menu initial={initial} writable={writable} page={page} phone={phone} />
      </I18nProvider>
    </QueryClientProvider>,
  );
}
async function openMenu() {
  const trigger = screen.getByRole('button', { name: 'Switch Focus' });
  trigger.focus();
  await act(async () => {
    fireEvent.keyDown(trigger, { key: 'Enter' });
  });
  return screen.findByRole('menu', { name: 'Switch Focus' });
}
const quiet = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

beforeEach(() => {
  window.localStorage.setItem('github-notes:language', 'en');
  lists.files = [focusFile('desk', 'Desk', ['a', 'b']), book];
  lists.answers.clear();
  shown = [];
  HTMLDialogElement.prototype.showModal = vi.fn(function(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  });
  HTMLDialogElement.prototype.close = vi.fn(function(this: HTMLDialogElement) {
    this.removeAttribute('open');
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  save.mockClear();
  create.mockClear();
  remove.mockClear();
  converted.mockClear();
  window.localStorage.clear();
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
});

describe('the Focus menu', () => {
  it('lists the default Focus and the named Focuses with their tab counts, never the other compilations', async () => {
    renderMenu();
    const menu = await openMenu();
    const items = within(menu).getAllByRole('menuitemradio');
    expect(items.map(item => item.textContent)).toEqual(['Default Focus', 'Desk2 tabs']);
    expect(within(menu).queryByText('Shelf')).toBeNull();
    expect(items[0]).toHaveAttribute('aria-checked', 'true');
  });

  it('lists the old Focus file’s named Focuses read-only under their own heading: shown, never renamed or deleted', async () => {
    const page = legacy({ version: 2, focuses: [{ id: 'old', notebookId: NOTEBOOK, name: 'Old', root: { kind: 'pane', id: 'p1', tabs: [{ kind: 'note', path: 'notes/life/a.md' }] } }] });
    renderMenu({ page, initial: 'old' });
    const menu = await openMenu();
    const heading = within(menu).getByText('Old named Focuses');
    expect(heading.compareDocumentPosition(within(menu).getByRole('menuitemradio', { name: /Old/ })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(menu).getByRole('menuitemradio', { name: /Old/ })).toHaveAttribute('aria-checked', 'true');
    expect(within(menu).queryByRole('menuitem', { name: 'Rename…' })).toBeNull();
    expect(within(menu).queryByRole('menuitem', { name: 'Delete…' })).toBeNull();
    expect(within(menu).queryByRole('menuitem', { name: 'Clear…' })).toBeNull();
    expect(within(menu).getByRole('menuitem', { name: 'Close Focus' })).toBeInTheDocument();
  });

  it('offers a search field once there are more than 10 named Focuses, narrowing them by name', async () => {
    lists.files = Array.from({ length: 11 }, (_, index) => focusFile(`f${index + 1}`, `Focus ${index + 1}`, ['a']));
    renderMenu();
    const menu = await openMenu();
    const search = within(menu).getByRole('searchbox', { name: 'Search Focuses' });
    fireEvent.change(search, { target: { value: 'focus 1' } });
    expect(within(menu).getAllByRole('menuitemradio').map(item => item.textContent)).toEqual(['Default Focus', 'Focus 11 tabs', 'Focus 101 tabs', 'Focus 111 tabs']);
  });

  it('has no search field with 10 named Focuses or fewer', async () => {
    renderMenu();
    expect(within(await openMenu()).queryByRole('searchbox')).toBeNull();
  });

  it('names the default Focus as a named Focus file, its notes as items in tree order, and shows it', async () => {
    lists.files = [];
    localStorage.setItem(`github-notes:focus-view:${REPOSITORY}:${NOTEBOOK}`, JSON.stringify({ current: { root: { kind: 'split', id: 's1', orientation: 'horizontal', children: [{ kind: 'pane', id: 'p1', tabs: [{ kind: 'note', path: 'notes/life/b.md' }] }, { kind: 'pane', id: 'p2', tabs: [{ kind: 'note', path: 'notes/life/a.md' }] }] } }, entries: {} }));
    renderMenu();
    const menu = await openMenu();
    vi.useFakeTimers();
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Name this Focus…' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Reading' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await quiet(350);
    expect(create).toHaveBeenCalledTimes(1);
    const [, path, content] = create.mock.calls[0] as unknown as [string, string, string];
    expect(path).toBe('notes/life/reading.compilation.yml');
    expect(parseCompilation(content)).toMatchObject({ title: 'Reading', arrangement: 'focus', items: [{ id: 'n1', path: 'notes/life/b.md' }, { id: 'n2', path: 'notes/life/a.md' }] });
    expect(shown.at(-1)).toBe(parseCompilation(content).id);
  });

  it('names a Focus whose name another compilation’s file holds at the next free path, never over that file', async () => {
    lists.files = [book];
    localStorage.setItem(`github-notes:focus-view:${REPOSITORY}:${NOTEBOOK}`, JSON.stringify({ current: { root: { kind: 'pane', id: 'p1', tabs: [{ kind: 'note', path: 'notes/life/a.md' }] } }, entries: {} }));
    renderMenu();
    const menu = await openMenu();
    vi.useFakeTimers();
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Name this Focus…' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Shelf' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await quiet(350);
    expect(create.mock.calls[0]?.[1]).toBe('notes/life/shelf-2.compilation.yml');
  });

  it('offers 轉成合輯… on the default Focus and on a named Focus file, asking the display of a named one only', async () => {
    renderMenu();
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Turn into a compilation…' }));
    expect(within(screen.getByRole('dialog')).getByRole('textbox', { name: 'Name' })).toBeInTheDocument();
    cleanup();
    renderMenu({ initial: 'desk' });
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Turn into a compilation…' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByRole('textbox')).toBeNull();
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Convert' }));
    });
    expect(converted).toHaveBeenCalledWith({ display: 'book' });
  });

  it('offers no 轉成合輯 in a read-only notebook, nor on an old named Focus', async () => {
    renderMenu({ writable: false });
    expect(within(await openMenu()).queryByRole('menuitem', { name: 'Turn into a compilation…' })).toBeNull();
    cleanup();
    const page = legacy({ version: 2, focuses: [{ id: 'old', notebookId: NOTEBOOK, name: 'Old', root: { kind: 'pane', id: 'p1', tabs: [{ kind: 'note', path: 'notes/life/a.md' }] } }] });
    renderMenu({ page, initial: 'old' });
    expect(within(await openMenu()).queryByRole('menuitem', { name: 'Turn into a compilation…' })).toBeNull();
  });

  it('has no 命名 in a read-only notebook', async () => {
    renderMenu({ writable: false });
    const menu = await openMenu();
    expect(within(menu).queryByRole('menuitem', { name: 'Name this Focus…' })).toBeNull();
  });

  it('deletes a named Focus’s file only, after asking, and shows the default Focus', async () => {
    renderMenu({ initial: 'desk' });
    const menu = await openMenu();
    vi.useFakeTimers();
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Delete…' }));
    await act(async () => {
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
    });
    await quiet(350);
    expect(remove).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledWith(expect.objectContaining({ path: 'notes/life/desk.compilation.yml' }));
    expect(shown.at(-1)).toBe('current');
  });

  it('clears the default Focus at once', async () => {
    localStorage.setItem(`github-notes:focus-view:${REPOSITORY}:${NOTEBOOK}`, JSON.stringify({ current: { root: { kind: 'pane', id: 'p1', tabs: [{ kind: 'note', path: 'notes/life/a.md' }] } }, entries: {} }));
    renderMenu();
    const menu = await openMenu();
    await act(async () => {
      fireEvent.click(within(menu).getByRole('menuitem', { name: 'Clear…' }));
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByTestId('tabs').textContent).not.toContain('a.md');
  });

  it('asks before clearing a named Focus, which writes its file', async () => {
    renderMenu({ initial: 'desk' });
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Clear…' }));
    expect(within(screen.getByRole('dialog')).getByText(/Desk/)).toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
  });
});

describe('the Focus menu on a phone', () => {
  it('opens as a sheet from the list screen’s Focus button, listing the same Focuses, and shows the one picked', async () => {
    renderMenu({ phone: true });
    fireEvent.click(screen.getByRole('button', { name: 'Switch Focus' }));
    const sheet = await screen.findByRole('dialog', { name: 'Switch Focus' });
    expect(within(sheet).getAllByRole('radio').map(item => item.textContent)).toEqual(['Default Focus', 'Desk2 tabs']);
    expect(within(sheet).getByRole('button', { name: 'Name this Focus…' })).toBeInTheDocument();
    fireEvent.click(within(sheet).getByRole('radio', { name: /Desk/ }));
    expect(shown).toEqual(['desk']);
    expect(screen.queryByRole('dialog', { name: 'Switch Focus' })).toBeNull();
  });
});

describe('focusMenu', () => {
  it('keeps the shown Focus listed whatever the search', () => {
    const focuses = Array.from({ length: 12 }, (_, index) => ({ id: `f${index}`, notebookId: NOTEBOOK, name: `Focus ${index}`, legacy: false, readOnly: false, root: { kind: 'pane' as const, id: 'p1', tabs: [] } }));
    const model = focusMenu({ shown: 'f3', focuses, canName: true, editable: true, editableFocus: () => true }, 'zzz');
    expect(model.named.map(item => item.id)).toEqual(['f3']);
    expect(model.actions).toEqual({ name: false, rename: { id: 'f3', name: 'Focus 3' }, close: true, clear: true, convert: true });
  });
});
