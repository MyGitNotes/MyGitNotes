// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import type { ReactNode } from 'react';
import { type CompilationRow, parseCompilation } from '@mygitnotes/core/compilation';
import type { FocusLayout } from '@mygitnotes/core/focus-page';
import type { NoteRef } from '@mygitnotes/core/note-query';
import { compilationMetadata, writableCompilationText } from '../lib/compilation-rows.js';
import { I18nProvider, useTranslation } from '../lib/i18n/index.js';
import type { NotesFilter } from '../lib/focus-convert.js';
import type { WrittenNote } from '../lib/use-note-queries.js';
import { CONVERSION_UNDO_MS, type ConversionFocus, useCompilationConversion } from '../app/useCompilationConversion.js';
import { ToCompilationDialog, ToFocusDialog } from './ConvertDialogs.js';

/*
 * Spec 2026-11-29-focus-compilation slice 25, 轉換 in the app: 轉成合輯 of a named Focus changes only its display and
 * lands on the 合輯 page; of the default Focus it writes a new compilation (its open notes with item tabs, or the
 * filters in force in the oldest source shape) and the default Focus starts empty; 轉成 Focus arranges the file as
 * Focus with every note tabbed and lands on the Notes page. Each replaces the history entry, and 復原 takes it back
 * for ten seconds unless the file changed since. Neither dialog offers Focus as a display.
 */

const NOTEBOOK = 'nb1', ROOT = 'notes/nb1';
const notebooks = [{ id: NOTEBOOK, title: 'NB1', root: ROOT }];
const DISPLAYS = ['Book', 'Whiteboard', 'Cards · Thumbnail', 'Cards · Small', 'Cards · Medium'];
const deskPath = `${ROOT}/desk.compilation.yml`, shelfPath = `${ROOT}/shelf.compilation.yml`;
const desk = `version: 1\nid: desk\ntitle: Desk\narrangement: focus\nitems:\n  - { id: n1, kind: note, path: ${ROOT}/a.md }\n  - { id: n2, kind: note, path: ${ROOT}/b.md }\nfocus:\n  root: { kind: pane, id: p1, tabs: [{ item: n1 }, { item: n2 }] }\n`;
const shelf = `version: 1\nid: shelf\ntitle: Shelf\narrangement: book\nitems:\n  - { id: h1, kind: heading, title: Part }\n  - { id: a, kind: note, path: ${ROOT}/a.md }\n  - { id: f, kind: folder, path: ${ROOT}/ideas }\n  - { id: b, kind: note, path: ${ROOT}/b.md }\n`;
const dynamicShelf = `version: 1\nid: shelf\ntitle: Shelf\narrangement: book\nsource: { kind: tag, tag: seminar }\n`;
const NO_FILTER: NotesFilter = { notebookId: NOTEBOOK, folders: [], descendants: true, tags: [], tagMode: 'any', status: null, kind: 'note', showHidden: false };
const twoPanes: FocusLayout = { root: { kind: 'split', id: 's1', orientation: 'horizontal', children: [{ kind: 'pane', id: 'p1', tabs: [{ kind: 'note', path: `${ROOT}/a.md` }, { kind: 'note', path: `${ROOT}/b.md` }] }, { kind: 'pane', id: 'p2', tabs: [{ kind: 'note', path: `${ROOT}/b.md` }, { kind: 'note', path: `${ROOT}/c.md` }] }] } };

const wrapper = ({ children }: { children: ReactNode; }) => <I18nProvider>{children}</I18nProvider>;

beforeEach(() => {
  window.localStorage.setItem('github-notes:language', 'en');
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
  window.localStorage.clear();
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
});

describe('the 轉換 dialogs', () => {
  it('asks a named Focus only its display, the 合輯 page’s five and never Focus, and says where it goes', async () => {
    const onSubmit = vi.fn(async () => {});
    render(<ToCompilationDialog named='Desk' filter onSubmit={onSubmit} onClose={() => {}} />, { wrapper });
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('“Desk” moves to the Compilations page; the Focus menu no longer lists it.')).toBeInTheDocument();
    const display = within(dialog).getByRole('combobox', { name: 'Display' });
    expect(within(display).getAllByRole('option').map(option => option.textContent)).toEqual(DISPLAYS);
    expect(display).toHaveValue('book');
    expect(within(dialog).queryByRole('textbox')).toBeNull();
    fireEvent.change(display, { target: { value: 'small' } });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Convert' }));
    });
    expect(onSubmit).toHaveBeenCalledWith({ display: 'small' });
  });

  it('asks the default Focus a name, its contents and its display; the filter is offered where it names one notebook', async () => {
    const onSubmit = vi.fn(async () => {});
    render(<ToCompilationDialog filter={false} onSubmit={onSubmit} onClose={() => {}} />, { wrapper });
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('textbox', { name: 'Name' })).toHaveValue('Untitled compilation');
    expect(within(dialog).getByRole('radio', { name: 'The open notes (custom compilation)' })).toBeChecked();
    expect(within(dialog).getByRole('radio', { name: 'The current filter (dynamic compilation)' })).toBeDisabled();
    expect(within(within(dialog).getByRole('combobox', { name: 'Display' })).getAllByRole('option').map(option => option.textContent)).toEqual(DISPLAYS);
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Name' }), { target: { value: 'Reading' } });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Convert' }));
    });
    expect(onSubmit).toHaveBeenCalledWith({ display: 'book', name: 'Reading', contents: 'open' });
  });

  it('confirms 轉成 Focus with what moves and what stays, and shows why it cannot where it cannot', async () => {
    const onConfirm = vi.fn(async () => {});
    const { unmount } = render(<ToFocusDialog request={{ ref: { notebookId: NOTEBOOK, path: shelfPath }, name: 'Shelf', notes: 2 }} onConfirm={onConfirm} onClose={() => {}} />, { wrapper });
    expect(screen.getByText(/“Shelf” moves to the Notes page’s Focus menu and its 2 notes open as tabs; chapter titles, folders and asset items stay in the file/)).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Convert' }));
    });
    expect(onConfirm).toHaveBeenCalledOnce();
    unmount();
    render(<ToFocusDialog request={{ ref: { notebookId: NOTEBOOK, path: shelfPath }, name: 'Shelf', notes: 0, unavailable: 'dynamic' }} onConfirm={onConfirm} onClose={() => {}} />, { wrapper });
    expect(screen.getByText('A dynamic compilation’s notes come from its filter; it cannot become a Focus')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Convert' })).toBeDisabled();
  });
});

/** The repository's files, written and read as the workspace's note actions would. */
function workspace(files: Record<string, string>, { shown = 'current', layout = twoPanes, filter = NO_FILTER, writable = true, drafted }: { shown?: string; layout?: FocusLayout; filter?: typeof NO_FILTER; writable?: boolean; drafted?: (ref: NoteRef) => boolean; } = {}) {
  // The note queries' refresh never answers here: a conversion lands without waiting for it.
  const settle = vi.fn((_written: WrittenNote) => {});
  const store = new Map<string, { content: string; metadata: Record<string, unknown>; }>(Object.entries(files).map(([path, content]) => [path, { content, metadata: { title: parseCompilation(content).title } }]));
  const save = vi.fn(async (ref: Pick<NoteRef, 'path'>, content: string, metadata: Record<string, unknown>) => void store.set(ref.path, { content, metadata }));
  const create = vi.fn(async (_notebookId: string, path: string, content: string, metadata: Record<string, unknown>) => {
    store.set(path, { content, metadata });
    return { id: path, path, notebookId: NOTEBOOK, title: '', content, metadata, tags: [] };
  });
  const discard = vi.fn(async (ref: NoteRef) => void store.delete(ref.path));
  const navigate = vi.fn();
  const focus: ConversionFocus = { notebookId: NOTEBOOK, shown, focuses: shown === 'desk' ? [{ id: 'desk', legacy: false, readOnly: false, path: deskPath }] : [], notebookOf: () => NOTEBOOK, defaultLayout: () => layout, releaseDefault: vi.fn(() => ({ layout, id: 'released' })), restoreDefault: vi.fn(), forget: vi.fn() };
  const plan = async (row: CompilationRow) => {
    const path = `${ROOT}/${row.name.toLowerCase()}.compilation.yml`;
    return { path, content: writableCompilationText({ ...row, path }), metadata: compilationMetadata(row) };
  };
  const hook = renderHook(() => useCompilationConversion({ notebooks, actions: { save, create, canWrite: () => writable }, read: async ref => store.get(ref.path) ?? null, ...(drafted ? { drafted } : {}), plan, discard, flushEditors: async () => true, settle, navigate, focus, filter, t: useTranslation().t }), { wrapper });
  return { store, save, create, discard, navigate, settle, focus, hook, text: (path: string) => store.get(path)!.content };
}

describe('轉成合輯', () => {
  it('changes only a named Focus’s display, and lands on the 合輯 page with it open, replacing the entry', async () => {
    const files = workspace({ [deskPath]: desk }, { shown: 'desk' });
    await act(() => files.hook.result.current.toCompilation({ display: 'book' }));
    expect(files.text(deskPath)).toBe(desk.replace('arrangement: focus\n', 'arrangement: book\n'));
    expect(files.navigate).toHaveBeenCalledWith(`/compilations?${new URLSearchParams({ notebook: NOTEBOOK, compilation: deskPath })}`, { replace: true });
    expect(files.focus.forget).toHaveBeenCalledWith('desk');
    expect(files.hook.result.current.notice).toMatchObject({ kind: 'compilation', name: 'Desk' });
  });

  // The page landed on reads the written file from the cached lists, so it neither waits for them nor redirects on what they held.
  it('shows the written file in the note queries before it lands, without waiting for them to be read again', async () => {
    const files = workspace({ [deskPath]: desk }, { shown: 'desk' });
    files.settle.mockImplementation(() => new Promise<void>(() => {}));
    void files.hook.result.current.toCompilation({ display: 'book' });
    await vi.waitFor(() => expect(files.navigate).toHaveBeenCalledOnce());
    expect(files.settle).toHaveBeenCalledWith({ notebookId: NOTEBOOK, path: deskPath, content: files.text(deskPath) });
    expect(files.settle.mock.invocationCallOrder[0]).toBeLessThan(files.navigate.mock.invocationCallOrder[0]);
    const shelfFiles = workspace({ [shelfPath]: shelf });
    shelfFiles.settle.mockImplementation(() => new Promise<void>(() => {}));
    void shelfFiles.hook.result.current.toFocus({ notebookId: NOTEBOOK, path: shelfPath });
    await vi.waitFor(() => expect(shelfFiles.navigate).toHaveBeenCalledWith(`/notebooks/${NOTEBOOK}?focus=shelf`, { replace: true }));
    expect(shelfFiles.settle).toHaveBeenCalledWith({ notebookId: NOTEBOOK, path: shelfPath, content: shelfFiles.text(shelfPath) });
  });

  it('writes a lane’s size with its arrangement', async () => {
    const files = workspace({ [deskPath]: desk }, { shown: 'desk' });
    await act(() => files.hook.result.current.toCompilation({ display: 'medium' }));
    expect(parseCompilation(files.text(deskPath))).toMatchObject({ arrangement: 'lane', size: 'medium', focus: parseCompilation(desk).focus });
  });

  it('writes the default Focus’s open notes as a custom compilation with item tabs, and the default Focus starts empty', async () => {
    const files = workspace({});
    await act(() => files.hook.result.current.toCompilation({ display: 'book', name: 'Reading', contents: 'open' }));
    const path = `${ROOT}/reading.compilation.yml`;
    const file = parseCompilation(files.text(path));
    expect(file).toMatchObject({ title: 'Reading', arrangement: 'book', items: [{ id: 'n1', path: `${ROOT}/a.md` }, { id: 'n2', path: `${ROOT}/b.md` }, { id: 'n3', path: `${ROOT}/c.md` }] });
    expect(file.focus).toEqual({ root: { kind: 'split', id: 's1', orientation: 'horizontal', children: [{ kind: 'pane', id: 'p1', tabs: [{ item: 'n1' }, { item: 'n2' }] }, { kind: 'pane', id: 'p2', tabs: [{ item: 'n2' }, { item: 'n3' }] }] } });
    expect(files.focus.releaseDefault).toHaveBeenCalledWith(file.id);
    expect(files.navigate).toHaveBeenCalledWith(`/compilations?${new URLSearchParams({ notebook: NOTEBOOK, compilation: path })}`, { replace: true });
  });

  it('writes the filters in force as a dynamic compilation in the oldest source shape that expresses them', async () => {
    const tagged = workspace({}, { filter: { ...NO_FILTER, tags: ['seminar'] } });
    await act(() => tagged.hook.result.current.toCompilation({ display: 'small', name: 'Seminar', contents: 'filter' }));
    expect(parseCompilation(tagged.text(`${ROOT}/seminar.compilation.yml`))).toMatchObject({ arrangement: 'lane', source: { kind: 'tag', tag: 'seminar' } });
    expect(parseCompilation(tagged.text(`${ROOT}/seminar.compilation.yml`)).items).toBeUndefined();
    const filtered = workspace({}, { filter: { ...NO_FILTER, tags: ['seminar'], status: 'draft' } });
    await act(() => filtered.hook.result.current.toCompilation({ display: 'book', name: 'Drafts', contents: 'filter' }));
    expect(parseCompilation(filtered.text(`${ROOT}/drafts.compilation.yml`)).source).toMatchObject({ kind: 'filter', tags: ['seminar'], status: 'draft' });
  });

  it('offers no filter that spans every notebook', () => {
    expect(workspace({}, { filter: { ...NO_FILTER, notebookId: 'all' } }).hook.result.current.filterAvailable).toBe(false);
    expect(workspace({}).hook.result.current.filterAvailable).toBe(true);
  });
});

describe('轉成 Focus', () => {
  it('arranges the file as Focus with every note tabbed, other items untouched, and lands on the Notes page showing it', async () => {
    const files = workspace({ [shelfPath]: shelf });
    await act(() => files.hook.result.current.toFocus({ notebookId: NOTEBOOK, path: shelfPath }));
    const file = parseCompilation(files.text(shelfPath));
    expect(file).toMatchObject({ id: 'shelf', arrangement: 'focus', items: parseCompilation(shelf).items });
    expect(file.focus!.root).toMatchObject({ kind: 'pane', tabs: [{ item: 'a' }, { item: 'b' }] });
    expect(files.navigate).toHaveBeenCalledWith(`/notebooks/${NOTEBOOK}?focus=shelf`, { replace: true });
    expect(files.hook.result.current.notice).toMatchObject({ kind: 'focus', name: 'Shelf' });
  });

  it('asks first, and says why a dynamic or read-only compilation cannot', async () => {
    const files = workspace({ [shelfPath]: shelf });
    await act(() => files.hook.result.current.requestToFocus({ notebookId: NOTEBOOK, path: shelfPath }));
    expect(files.hook.result.current.asking).toMatchObject({ name: 'Shelf', notes: 2 });
    expect(files.hook.result.current.asking!.unavailable).toBeUndefined();
    expect(files.save).not.toHaveBeenCalled();
    const dynamic = workspace({ [shelfPath]: dynamicShelf });
    await act(() => dynamic.hook.result.current.requestToFocus({ notebookId: NOTEBOOK, path: shelfPath }));
    expect(dynamic.hook.result.current.asking!.unavailable).toBe('dynamic');
    await expect(dynamic.hook.result.current.toFocus({ notebookId: NOTEBOOK, path: shelfPath })).rejects.toThrow('A dynamic compilation’s notes come from its filter');
    const readOnly = workspace({ [shelfPath]: shelf }, { writable: false });
    await act(() => readOnly.hook.result.current.requestToFocus({ notebookId: NOTEBOOK, path: shelfPath }));
    expect(readOnly.hook.result.current.asking!.unavailable).toBe('readOnly');
  });

  it('refuses a compilation whose notes would take more than 100 tabs', async () => {
    // 100 notes, half of them tabbed in two panes by an earlier Focus: 150 tabs.
    const tabs = Array.from({ length: 50 }, (_, index) => `{ item: n${index} }`).join(', ');
    const many = `version: 1\nid: shelf\ntitle: Shelf\narrangement: book\nitems:\n${Array.from({ length: 100 }, (_, index) => `  - { id: n${index}, kind: note, path: ${ROOT}/n${index}.md }\n`).join('')}focus:\n  root:\n    kind: split\n    id: s1\n    orientation: horizontal\n    children:\n      - { kind: pane, id: p1, tabs: [${tabs}] }\n      - { kind: pane, id: p2, tabs: [${tabs}] }\n`;
    const files = workspace({ [shelfPath]: many });
    await act(() => files.hook.result.current.requestToFocus({ notebookId: NOTEBOOK, path: shelfPath }));
    expect(files.hook.result.current.asking!.unavailable).toBe('tab-limit');
  });
});

describe('復原', () => {
  it('writes a converted file’s previous text back and returns where it was, replacing the entry', async () => {
    const files = workspace({ [shelfPath]: shelf });
    await act(() => files.hook.result.current.toFocus({ notebookId: NOTEBOOK, path: shelfPath }));
    await act(() => files.hook.result.current.undo());
    expect(files.text(shelfPath)).toBe(shelf);
    expect(files.settle).toHaveBeenLastCalledWith({ notebookId: NOTEBOOK, path: shelfPath, content: shelf });
    expect(files.navigate).toHaveBeenLastCalledWith(`/compilations?${new URLSearchParams({ notebook: NOTEBOOK, compilation: shelfPath })}`, { replace: true });
    expect(files.hook.result.current.notice).toBeNull();
  });

  // Review R-C005: online, a file converted without a draft goes back to no draft, not to a draft equal to its committed text.
  it('drops the draft the conversion made online where the file had none before', async () => {
    const files = workspace({ [shelfPath]: shelf }, { drafted: () => false });
    await act(() => files.hook.result.current.toFocus({ notebookId: NOTEBOOK, path: shelfPath }));
    files.save.mockClear();
    await act(() => files.hook.result.current.undo());
    expect(files.discard).toHaveBeenCalledWith({ notebookId: NOTEBOOK, path: shelfPath });
    expect(files.save).not.toHaveBeenCalled();
  });

  it('takes a new file back and restores the default Focus’s tabs', async () => {
    const files = workspace({});
    await act(() => files.hook.result.current.toCompilation({ display: 'book', name: 'Reading', contents: 'open' }));
    await act(() => files.hook.result.current.undo());
    expect(files.discard).toHaveBeenCalledWith({ notebookId: NOTEBOOK, path: `${ROOT}/reading.compilation.yml` });
    expect(files.store.has(`${ROOT}/reading.compilation.yml`)).toBe(false);
    expect(files.settle).toHaveBeenLastCalledWith({ notebookId: NOTEBOOK, path: `${ROOT}/reading.compilation.yml`, content: null });
    expect(files.focus.restoreDefault).toHaveBeenCalledWith({ layout: twoPanes, id: 'released' });
    expect(files.navigate).toHaveBeenLastCalledWith(`/notebooks/${NOTEBOOK}`, { replace: true });
  });

  it('is refused, with the reason, once the file changed since', async () => {
    const files = workspace({ [deskPath]: desk }, { shown: 'desk' });
    await act(() => files.hook.result.current.toCompilation({ display: 'book' }));
    files.store.set(deskPath, { content: `${files.text(deskPath)}# edited\n`, metadata: {} });
    const writes = files.save.mock.calls.length;
    await act(() => files.hook.result.current.undo());
    expect(files.save).toHaveBeenCalledTimes(writes);
    expect(files.hook.result.current.notice?.error).toBe('“Desk” changed after it was converted; the conversion cannot be undone');
  });

  it('is offered for ten seconds', async () => {
    vi.useFakeTimers();
    const files = workspace({ [shelfPath]: shelf });
    await act(() => files.hook.result.current.toFocus({ notebookId: NOTEBOOK, path: shelfPath }));
    expect(files.hook.result.current.notice).not.toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(CONVERSION_UNDO_MS);
    });
    expect(files.hook.result.current.notice).toBeNull();
  });
});
