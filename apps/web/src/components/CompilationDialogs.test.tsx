// @vitest-environment jsdom
import { createElement, type ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import type { CompilationItem, CompilationRow } from '@mygitnotes/core/compilation';
import type { NotebookConfig } from '../lib/types.js';
import { compilationText } from '../lib/compilation-rows.js';
import { setNoteQueryScope } from '../lib/use-note-queries.js';
import { zhTW } from '../lib/i18n/zh-TW.js';
import { CompilationAddItem, CompilationEditRow } from './CompilationDialogs.js';

// A native select stands in for the Radix one, which jsdom cannot open.
vi.mock('./Select.js', () => ({ Select: ({ value, onValueChange, options, ...rest }: { value: string; onValueChange: (value: string) => void; options: { value: string; label: string; disabled?: boolean; }[]; }) => createElement('select', { ...rest, value, onChange: (event: { target: { value: string; }; }) => onValueChange(event.target.value) }, options.map(option => createElement('option', { key: option.value, value: option.value, disabled: option.disabled }, option.label))) }));

const REVISION = 'f'.repeat(40);
let client: QueryClient;
let requested: string[];
const notebooks: NotebookConfig[] = [{ id: 'r~a', title: 'Company', root: 'notes/a' }, { id: 'r~b', title: 'Manual', root: 'notes/b' }, { id: 'other~c', title: 'Elsewhere', root: 'notes/c' }];
const noteOf = (notebookId: string, root: string) => ({ id: `${root}/x.md`, path: `${root}/x.md`, notebookId, title: `X of ${notebookId}`, tags: [], metadata: {} });
/** The compilation the add tests add to. */
const manual = { path: 'notes/a/manual.compilation.yml', id: 'manual', name: 'Manual' };

beforeEach(() => {
  requested = [];
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const text = decodeURIComponent(`${String(input)} ${typeof init?.body === 'string' ? init.body : ''}`);
      requested.push(text);
      const notes = text.includes('r~b') ? [noteOf('r~b', 'notes/b')] : text.includes('/assets') ? [] : [noteOf('r~a', 'notes/a')];
      return new Response(JSON.stringify(text.includes('/assets') ? { assets: [] } : { revision: REVISION, total: notes.length, notes }), { headers: { 'Content-Type': 'application/json' } });
    }),
  );
  client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  setNoteQueryScope({ sourceId: 'github:me/notes', revisions: { 'github:me/notes': REVISION }, repositories: {}, drafts: {} });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const wrapper = ({ children }: { children: ReactNode; }) => createElement(QueryClientProvider, { client }, children);

it("offers the notebooks of the compilation's repository only, the compilation's own first, and pins a note of the chosen notebook by its repository path", async () => {
  const onAdd = vi.fn<(items: CompilationItem[]) => void>();
  render(createElement(CompilationAddItem, { target: manual, notebookId: 'r~a', notebooks, assets: [], folders: [], items: [], onAdd, onClose: () => {} }), { wrapper });
  const picker = screen.getByRole('combobox', { name: 'Notebook' });
  expect(picker).toHaveValue('r~a');
  expect(within(picker).getAllByRole('option').map(option => option.textContent)).toEqual(['Company', 'Manual']);
  expect(await screen.findByText('X of r~a')).toBeInTheDocument();
  fireEvent.change(picker, { target: { value: 'r~b' } });
  fireEvent.click(await screen.findByText('X of r~b'));
  await waitFor(() => expect(onAdd).toHaveBeenCalled());
  const item = onAdd.mock.calls[0][0][0];
  expect(item).toMatchObject({ kind: 'note', notebookId: 'r~b', path: 'notes/b/x.md' });
  expect(requested.some(url => url.includes('r~b'))).toBe(true);
  const row: CompilationRow = { id: 'manual', name: 'Manual', notebookId: 'r~a', path: 'notes/a/manual.compilation.yml', view: 'book', kind: 'custom', items: [item] };
  const yaml = compilationText(row);
  expect(yaml).toContain('path: notes/b/x.md');
  expect(yaml).not.toContain('r~b');
});

it("lists the chosen notebook's folders", () => {
  render(createElement(CompilationAddItem, { target: manual, notebookId: 'r~a', notebooks, assets: [], folders: [{ notebookId: 'r~b', path: 'guide', title: 'Guide' }] as never, items: [], onAdd: () => {}, onClose: () => {} }), { wrapper });
  fireEvent.change(screen.getByRole('combobox', { name: /Item type|Type/ }), { target: { value: 'folder' } });
  expect(screen.queryByText('notes/b/guide')).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole('combobox', { name: 'Notebook' }), { target: { value: 'r~b' } });
  expect(screen.getByText('notes/b/guide')).toBeInTheDocument();
});

it("keeps a folder source's own notebook when its compilation is edited, and shows its path (F002)", () => {
  const row: CompilationRow = { id: 'row', name: 'Manual', view: 'small', notebookId: 'r~a', path: 'notes/a/m.compilation.yml', kind: 'dynamic', source: { kind: 'folder', notebookId: 'r~b', path: 'notes/b/sub', recursive: true } };
  const onApply = vi.fn();
  render(createElement(CompilationEditRow, { row, notebooks, assets: [], folders: [], selectedNotebookId: 'r~a', onApply, onRemove: () => {}, onClose: () => {} }), { wrapper });
  expect(screen.getByRole('option', { name: 'notes/b/sub' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
  expect(onApply.mock.calls[0][0].source).toEqual({ kind: 'folder', notebookId: 'r~b', path: 'notes/b/sub', recursive: true });
});

it('carries the Focus panes and the board of a compilation through an edit unchanged', () => {
  const focus = { root: { kind: 'split' as const, id: 's1', orientation: 'horizontal' as const, children: [{ kind: 'pane' as const, id: 'p1', size: 40, tabs: [{ item: 'n1' }] }, { kind: 'pane' as const, id: 'p2', tabs: [{ path: 'notes/a/loose.md' }] }] } };
  const board = { cards: [{ item: 'n1', x: 10, y: 20 }] };
  const row: CompilationRow = { id: 'row', name: 'Desk', view: 'focus', notebookId: 'r~a', path: 'notes/a/desk.compilation.yml', kind: 'custom', items: [{ id: 'n1', kind: 'note', notebookId: 'r~a', path: 'notes/a/one.md' }], focus, board };
  const onApply = vi.fn();
  render(createElement(CompilationEditRow, { row, notebooks, assets: [], folders: [], selectedNotebookId: 'r~a', onApply, onRemove: () => {}, onClose: () => {} }), { wrapper });
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
  expect(onApply.mock.calls[0][0].focus).toEqual(focus);
  expect(onApply.mock.calls[0][0].board).toEqual(board);
});

it('carries the cards folder of a compilation through an edit unchanged', () => {
  const row: CompilationRow = { id: 'row', name: 'Box', view: 'small', notebookId: 'r~a', path: 'notes/a/box.compilation.yml', kind: 'custom', items: [], cards: { folder: 'notes/a/cards' } };
  const onApply = vi.fn();
  render(createElement(CompilationEditRow, { row, notebooks, assets: [], folders: [], selectedNotebookId: 'r~a', onApply, onRemove: () => {}, onClose: () => {} }), { wrapper });
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
  expect(onApply.mock.calls[0][0].cards).toEqual({ folder: 'notes/a/cards' });
});

it('sets where new cards go (新卡片放在) to a folder of the notebook, and clears it back to the inbox folder', () => {
  const folders = [{ notebookId: 'r~a', path: 'zettel', title: 'zettel', order: 0 }, { notebookId: 'r~a', path: 'zettel/cards', title: 'cards', order: 0 }, { notebookId: 'r~b', path: 'elsewhere', title: 'elsewhere', order: 0 }];
  const row: CompilationRow = { id: 'row', name: 'Box', view: 'small', notebookId: 'r~a', path: 'notes/a/box.compilation.yml', kind: 'custom', items: [] };
  const onApply = vi.fn();
  render(createElement(CompilationEditRow, { row, notebooks, assets: [], folders, selectedNotebookId: 'r~a', onApply, onRemove: () => {}, onClose: () => {} }), { wrapper });
  const picker = screen.getByRole('combobox', { name: 'New cards go in' });
  expect(picker).toHaveValue('');
  expect(within(picker).getAllByRole('option').map(option => option.textContent)).toEqual(['Inbox folder', 'zettel', 'zettel/cards']);
  fireEvent.change(picker, { target: { value: 'notes/a/zettel/cards' } });
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
  expect(onApply.mock.calls[0][0].cards).toEqual({ folder: 'notes/a/zettel/cards' });
  cleanup();
  const cleared = vi.fn();
  render(createElement(CompilationEditRow, { row: { ...row, cards: { folder: 'notes/a/zettel/cards' } }, notebooks, assets: [], folders, selectedNotebookId: 'r~a', onApply: cleared, onRemove: () => {}, onClose: () => {} }), { wrapper });
  const set = screen.getByRole('combobox', { name: 'New cards go in' });
  expect(set).toHaveValue('notes/a/zettel/cards');
  fireEvent.change(set, { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
  expect(cleared.mock.calls[0][0]).not.toHaveProperty('cards');
});

it('offers 新卡片放在 for a tag compilation, and not for a folder compilation (its cards go in its folder) or a general filter', () => {
  const tagged: CompilationRow = { id: 'row', name: 'Habits', view: 'small', notebookId: 'r~a', path: 'notes/a/h.compilation.yml', kind: 'dynamic', source: { kind: 'tag', tag: 'habit', notebookId: 'r~a' } };
  render(createElement(CompilationEditRow, { row: tagged, notebooks, assets: [], folders: [], selectedNotebookId: 'r~a', onApply: () => {}, onRemove: () => {}, onClose: () => {} }), { wrapper });
  expect(screen.getByRole('combobox', { name: 'New cards go in' })).toBeInTheDocument();
  fireEvent.change(screen.getByRole('combobox', { name: 'Compilation type' }), { target: { value: 'folder' } });
  expect(screen.queryByRole('combobox', { name: 'New cards go in' })).toBeNull();
  cleanup();
  const filtered: CompilationRow = { ...tagged, source: { kind: 'filter', tags: ['habit'], match: 'any', folders: [], recursive: true, type: 'note', hidden: false, notebookId: 'r~a' } };
  render(createElement(CompilationEditRow, { row: filtered, notebooks, assets: [], folders: [], selectedNotebookId: 'r~a', onApply: () => {}, onRemove: () => {}, onClose: () => {} }), { wrapper });
  expect(screen.queryByRole('combobox', { name: 'New cards go in' })).toBeNull();
});

it('keeps a filter source, which the dialog cannot edit yet, through an edit, and offers no source type for it', () => {
  const source = { kind: 'filter' as const, tags: ['seminar', 'reading'], match: 'all' as const, folders: ['notes/b/thesis'], recursive: false, status: 'doing', type: 'outline' as const, hidden: true, notebookId: 'r~b' };
  const row: CompilationRow = { id: 'row', name: 'Seminar', view: 'book', notebookId: 'r~a', path: 'notes/a/s.compilation.yml', kind: 'dynamic', source, group: 'folder' };
  const onApply = vi.fn();
  render(createElement(CompilationEditRow, { row, notebooks, assets: [], folders: [], selectedNotebookId: 'r~a', onApply, onRemove: () => {}, onClose: () => {} }), { wrapper });
  expect(screen.queryByRole('combobox', { name: 'Compilation type' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole('textbox', { name: 'Compilation name' }), { target: { value: 'Seminar notes' } });
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
  expect(onApply.mock.calls[0][0]).toMatchObject({ name: 'Seminar notes', kind: 'dynamic', group: 'folder', source });
});

const meetings: CompilationItem[] = [{ id: 'internal', kind: 'heading', title: 'Internal meetings' }, { id: 'm1', kind: 'note', notebookId: 'r~a', path: 'notes/a/m1.md' }, { id: 'external', kind: 'heading', title: 'External meetings' }, { id: 'm2', kind: 'note', notebookId: 'r~a', path: 'notes/a/m2.md' }, { id: 'product', kind: 'heading', title: 'Product meetings' }, { id: 'm3', kind: 'note', notebookId: 'r~a', path: 'notes/a/m3.md' }];

it('offers no Chapter select when the compilation has no headings', () => {
  render(createElement(CompilationAddItem, { target: manual, notebookId: 'r~a', notebooks, assets: [], folders: [], items: meetings.filter(item => item.kind !== 'heading'), onAdd: () => {}, onClose: () => {} }), { wrapper });
  expect(screen.queryByRole('combobox', { name: 'Chapter' })).not.toBeInTheDocument();
});

it("adds at the end by default and, with a chapter chosen, as that chapter's last item", async () => {
  const onAdd = vi.fn<(items: CompilationItem[]) => void>();
  render(createElement(CompilationAddItem, { target: manual, notebookId: 'r~a', notebooks, assets: [], folders: [], items: meetings, onAdd, onClose: () => {} }), { wrapper });
  const chapter = screen.getByRole('combobox', { name: 'Chapter' });
  expect(chapter).toHaveValue('');
  expect(within(chapter).getAllByRole('option').map(option => option.textContent)).toEqual(['At the end', 'Internal meetings', 'External meetings', 'Product meetings']);
  fireEvent.change(chapter, { target: { value: 'external' } });
  fireEvent.click(await screen.findByText('X of r~a'));
  await waitFor(() => expect(onAdd).toHaveBeenCalled());
  expect(onAdd.mock.calls[0][0].map(item => item.kind === 'heading' ? item.title : 'path' in item ? item.path : item.id)).toEqual(['Internal meetings', 'notes/a/m1.md', 'External meetings', 'notes/a/m2.md', 'notes/a/x.md', 'Product meetings', 'notes/a/m3.md']);
  cleanup();
  const atEnd = vi.fn<(items: CompilationItem[]) => void>();
  render(createElement(CompilationAddItem, { target: manual, notebookId: 'r~a', notebooks, assets: [], folders: [], items: meetings, onAdd: atEnd, onClose: () => {} }), { wrapper });
  fireEvent.click(await screen.findByText('X of r~a'));
  await waitFor(() => expect(atEnd).toHaveBeenCalled());
  expect(atEnd.mock.calls[0][0].at(-1)).toMatchObject({ kind: 'note', path: 'notes/a/x.md' });
});

it('sets and clears the chapters by folder of a dynamic compilation from its Chapters select', () => {
  const row: CompilationRow = { id: 'row', name: 'Live', view: 'book', notebookId: 'r~a', path: 'notes/a/live.compilation.yml', kind: 'dynamic', source: { kind: 'tag', tag: 'meeting', notebookId: 'r~a' } };
  const onApply = vi.fn();
  const { rerender } = render(createElement(CompilationEditRow, { row, notebooks, assets: [], folders: [], selectedNotebookId: 'r~a', onApply, onRemove: () => {}, onClose: () => {} }), { wrapper });
  const chapters = screen.getByRole('combobox', { name: 'Chapters' });
  expect(chapters).toHaveValue('');
  expect(within(chapters).getAllByRole('option').map(option => option.textContent)).toEqual(['None', 'One per folder']);
  fireEvent.change(chapters, { target: { value: 'folder' } });
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
  expect(onApply.mock.calls[0][0]).toMatchObject({ kind: 'dynamic', group: 'folder' });
  rerender(createElement(CompilationEditRow, { row: { ...row, group: 'folder' }, notebooks, assets: [], folders: [], selectedNotebookId: 'r~a', onApply, onRemove: () => {}, onClose: () => {} }));
  fireEvent.change(screen.getByRole('combobox', { name: 'Chapters' }), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
  expect(onApply.mock.calls[1][0]).not.toHaveProperty('group');
});

it("pins a note whole by default, or one heading's section picked from the note's headings, a repeated heading disabled", async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ revision: REVISION, total: 1, notes: [{ ...noteOf('r~a', 'notes/a'), content: '## Monday\n\n### Action items\n\n## Tuesday\n\n### Action items\n' }] }), { headers: { 'Content-Type': 'application/json' } })));
  const onAdd = vi.fn<(items: CompilationItem[]) => void>();
  render(createElement(CompilationAddItem, { target: manual, notebookId: 'r~a', notebooks, assets: [], folders: [], items: [], onAdd, onClose: () => {} }), { wrapper });
  fireEvent.click(await screen.findByText('X of r~a'));
  const picker = await screen.findByRole('combobox', { name: 'Heading in the note' });
  expect(picker).toHaveValue('');
  const options = within(picker).getAllByRole('option') as HTMLOptionElement[];
  expect(options.map(option => [option.textContent!.trim(), option.disabled])).toEqual([['Whole note', false], ['Monday', false], ['Action items', false], ['Tuesday', false], ['Action items (Same text as an earlier heading; only the first can be pinned)', true]]);
  expect(onAdd).not.toHaveBeenCalled();
  fireEvent.change(picker, { target: { value: options[3].value } });
  fireEvent.click(screen.getByRole('button', { name: 'Pin' }));
  expect(onAdd.mock.calls[0][0]).toEqual([expect.objectContaining({ kind: 'note', path: 'notes/a/x.md', anchor: 'Tuesday' })]);
});

it('shows the error when the chosen note cannot be read, instead of pinning it whole (REV-F005)', async () => {
  const listed = fetch;
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => (typeof init?.body === 'string' && init.body.includes('"content":true') ? new Response(JSON.stringify({ error: 'Lookup broke' }), { status: 500, headers: { 'Content-Type': 'application/json' } }) : listed(input, init))));
  const onAdd = vi.fn<(items: CompilationItem[]) => void>();
  const onClose = vi.fn();
  render(createElement(CompilationAddItem, { target: manual, notebookId: 'r~a', notebooks, assets: [], folders: [], items: [], onAdd, onClose }), { wrapper });
  fireEvent.click(await screen.findByText('X of r~a'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Lookup broke');
  expect(onAdd).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
});

it('builds the heading option labels from one template per language, with full-width parentheses and no full stop inside in zh-TW (REV-F004)', () => {
  expect(zhTW['screen.headingDuplicateOption']).toBe('{label}（與前面的標題同名，只能釘選第一個）');
  expect(zhTW['screen.headingMissingOption']).toBe('{label}（筆記裡已經沒有這個標題）');
});

it('refuses a compilation added to itself or one that holds compilations, one level of nesting, and pins one that holds none', async () => {
  const compilation = (path: string, metadata: Record<string, unknown>) => ({ id: path, path, notebookId: 'r~a', title: path.split('/').pop()!, tags: [], metadata, content: 'version: 1\n' });
  const listed = [compilation(manual.path, { id: 'manual' }), compilation('notes/a/deep.compilation.yml', { id: 'deep', compilations: 2 }), compilation('notes/a/plain.compilation.yml', { id: 'plain', itemCount: 3 })];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = typeof init?.body === 'string' ? init.body : '';
      return new Response(JSON.stringify({ revision: REVISION, total: listed.length, notes: listed.filter(note => !body || body.includes(note.path)) }), { headers: { 'Content-Type': 'application/json' } });
    }),
  );
  const onAdd = vi.fn<(items: CompilationItem[]) => void>();
  render(createElement(CompilationAddItem, { target: manual, notebookId: 'r~a', notebooks, assets: [], folders: [], items: [], onAdd, onClose: () => {} }), { wrapper });
  fireEvent.click(await screen.findByText('manual.compilation.yml', { selector: 'span' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('A compilation cannot be added to itself.');
  fireEvent.click(screen.getByText('deep.compilation.yml', { selector: 'span' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('A compilation inside a compilation cannot hold compilations.'));
  expect(onAdd).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('plain.compilation.yml', { selector: 'span' }));
  await waitFor(() => expect(onAdd).toHaveBeenCalledWith([expect.objectContaining({ kind: 'note', path: 'notes/a/plain.compilation.yml' })]));
});

it('pins a note without headings at once, as before', async () => {
  const onAdd = vi.fn<(items: CompilationItem[]) => void>();
  render(createElement(CompilationAddItem, { target: manual, notebookId: 'r~a', notebooks, assets: [], folders: [], items: [], onAdd, onClose: () => {} }), { wrapper });
  fireEvent.click(await screen.findByText('X of r~a'));
  await waitFor(() => expect(onAdd).toHaveBeenCalled());
  expect(onAdd.mock.calls[0][0][0]).not.toHaveProperty('anchor');
});
