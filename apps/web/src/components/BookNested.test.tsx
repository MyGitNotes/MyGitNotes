// @vitest-environment jsdom
import { createElement, type ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import type { CompilationRow } from '@mygitnotes/core/compilation';
import { emptyStudyWorkspace } from '@mygitnotes/core/study';
import { resetBookReadingMode, writeBookReadingMode } from '../lib/book-reading.js';
import { CompilationEditingProvider, useCompilationEditing } from '../lib/compilation-editing.js';
import type { NotebookConfig } from '../lib/types.js';
import { setNoteQueryScope } from '../lib/use-note-queries.js';
import type { StudyController } from '../lib/use-study-workspace.js';
import { CompilationBook } from './CompilationBook.js';

// Sections read here, far from view: their editors are the book tests' concern.
vi.mock('../lib/near-viewport.js', async importOriginal => ({ ...await importOriginal<typeof import('../lib/near-viewport.js')>(), useNearViewport: () => false }));
vi.mock('../lib/note-editing.js', () => ({ useNoteEditing: () => ({ flushEditors: async () => true, saveEditors: async () => 'saved' as const, refreshNotes: async () => {}, editorProps: () => ({ readOnly: false }) }) }));
vi.mock('./NoteEditorHost.js', () => ({ HostedNoteEditor: ({ path }: { path: string; }) => createElement('textarea', { 'aria-label': `Editor ${path}`, 'defaultValue': 'body' }) }));
/** Every lane's notes, the outer book's and each nested compilation's alike. */
const lane = vi.hoisted(() => ({ notes: [] as unknown[] }));
vi.mock('../lib/compilation-queries.js', async importOriginal => {
  const actual = await importOriginal<typeof import('../lib/compilation-queries.js')>();
  return { ...actual, useLaneNotes: (row: CompilationRow | undefined) => ({ notes: row ? lane.notes : [], loading: false, error: '', hasMore: false, loadingMore: false, loadMore: () => {} }) };
});

const notebooks: NotebookConfig[] = [{ id: 'nb1', title: 'NB1', root: 'notes/nb1' }];
const note = (name: string, title: string, content: string) => ({ id: `notes/nb1/${name}`, path: `notes/nb1/${name}`, notebookId: 'nb1', title, tags: [], metadata: {}, content });
const compilationFile = (id: string, title: string, arrangement: string, paths: (string | { heading: string; })[]) => `version: 1\nid: ${id}\ntitle: ${title}\narrangement: ${arrangement}\nitems:\n${paths.map((entry, index) => typeof entry === 'string' ? `  - { id: n${index}, kind: note, path: notes/nb1/${entry} }` : `  - { id: h${index}, kind: heading, title: ${entry.heading} }`).join('\n')}\n`;
const noteA = note('a.md', 'Note A', 'The body of note A.');
const noteB = note('b.md', 'Note B', 'The body of note B.');
const noteC = note('c.md', 'Note C', 'The body of note C.');
const noteD = note('d.md', 'Note D', 'The body of note D.');
// The nested compilation opens in Focus; it holds a compilation that holds a note, and the book it is read in: both stay references.
const inner = note('inner.compilation.yml', 'Inner', compilationFile('inner', 'Inner', 'focus', ['b.md', { heading: 'Part' }, 'c.md', 'deeper.compilation.yml', 'reading.compilation.yml']));
const deeper = note('deeper.compilation.yml', 'Deeper', compilationFile('deeper', 'Deeper', 'book', ['d.md']));
const outerFile = note('reading.compilation.yml', 'Reading', '');
const nest = (id: string) => ({ id, kind: 'note' as const, notebookId: 'nb1', path: 'notes/nb1/inner.compilation.yml' });
const row: CompilationRow = { id: 'reading', path: 'notes/nb1/reading.compilation.yml', name: 'Reading', view: 'book', notebookId: 'nb1', kind: 'custom', items: [nest('first'), { id: 'part-one', kind: 'heading', title: 'Part one' }, { id: 'a', kind: 'note', notebookId: 'nb1', path: 'notes/nb1/a.md' }, nest('inside')] };
const study: StudyController = { study: emptyStudyWorkspace(), save: async () => false, action: async () => false, reload: async () => {}, loading: false, saving: false, error: '', writable: false };

let client: QueryClient;
beforeEach(() => {
  localStorage.clear();
  resetBookReadingMode();
  lane.notes = [noteA, noteB, noteC, noteD, inner, deeper, outerFile];
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ notes: [], assets: [] })));
  Element.prototype.scrollTo = vi.fn() as unknown as typeof Element.prototype.scrollTo;
  client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  setNoteQueryScope({ sourceId: 'test', revisions: {}, repositories: {}, drafts: {} });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const Editing = ({ children }: { children: ReactNode; }) => createElement(CompilationEditingProvider, { value: useCompilationEditing() }, children);
const wrapper = ({ children }: { children: ReactNode; }) => createElement(QueryClientProvider, { client }, createElement(Editing, null, children));
const book = (props: Partial<Parameters<typeof CompilationBook>[0]> = {}) => createElement(CompilationBook, { row, nesting: 0, study, notebooks, assets: [], onOpen: () => {}, disabled: false, readOnly: true, ...props });
const chapters = () => [...document.querySelectorAll<HTMLElement>('.compilation-book > .compilation-book-section')];
const headings = (root: HTMLElement, level: number) => within(root).getAllByRole('heading', { level }).map(heading => heading.textContent);
const levels = () => within(screen.getByRole('navigation', { name: 'Contents' })).getAllByRole('listitem').map(entry => [entry.querySelector('.compilation-book-jump')?.textContent, entry.getAttribute('data-level')]);
const nextSection = () => within(screen.getByRole('navigation', { name: 'Sections' })).getByRole('button', { name: /^Next/ });

it('reads a nested compilation before the first heading as a chapter of its items, its headings one level down, and nothing deeper than a subsection', async () => {
  render(book(), { wrapper });
  // A nested compilation is a section of its own, as a heading is.
  await waitFor(() => expect(chapters()).toHaveLength(1));
  const [nested] = chapters();
  expect(nested).toHaveAttribute('data-kind', 'compilation');
  expect(headings(nested, 2)).toEqual(['Inner']);
  expect(headings(nested, 3)).toEqual(['Note B', 'Part']);
  expect(headings(nested, 4)).toEqual(['Note C', 'Deeper', 'Reading']);
  expect(within(nested).getByText('The body of note B.')).toBeInTheDocument();
  expect(within(nested).getByText('The body of note C.')).toBeInTheDocument();
});

it('reads a nested compilation inside a chapter as a book section whose items are subsections', async () => {
  render(book(), { wrapper });
  await waitFor(() => expect(chapters()).toHaveLength(1));
  fireEvent.click(nextSection());
  await waitFor(() => expect(headings(chapters()[0], 2)).toEqual(['Part one']));
  const part = chapters()[0];
  expect(headings(part, 2)).toEqual(['Part one']);
  expect(headings(part, 3)).toEqual(['Note A', 'Inner']);
  // Its own heading and the items under it are flattened into the subsection level.
  expect(headings(part, 4)).toEqual(['Note B', 'Part', 'Note C', 'Deeper', 'Reading']);
});

it('names the nested sections in the contents under the compilation, never deeper than level 2', async () => {
  render(book(), { wrapper });
  await waitFor(() => expect(levels()).toEqual([['Inner', '0'], ['Note B', '1'], ['Part', '1'], ['Note C', '2'], ['Deeper', '2'], ['Reading', '2'], ['Part one', '0'], ['Note A', '1'], ['Inner', '1'], ['Note B', '2'], ['Part', '2'], ['Note C', '2'], ['Deeper', '2'], ['Reading', '2']]));
});

it("shows the nested compilation's compilation items as references that open them and never expand, so a cycle stops at one level", async () => {
  const onOpen = vi.fn();
  render(book({ onOpen }), { wrapper });
  await waitFor(() => expect(chapters()).toHaveLength(1));
  const [nested] = chapters();
  // Deeper holds Note D, and Reading holds Inner again: neither is drawn.
  expect(screen.queryByText('The body of note D.')).toBeNull();
  expect(within(nested).getAllByRole('heading', { name: 'Inner' })).toHaveLength(1);
  expect(nested.querySelectorAll('.compilation-book-reference')).toHaveLength(2);
  fireEvent.click(within(nested).getByRole('button', { name: 'Open this compilation: Deeper' }));
  expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ kind: 'note', path: 'notes/nb1/deeper.compilation.yml' }), expect.objectContaining({ title: 'Deeper' }));
  fireEvent.click(within(nested).getByRole('button', { name: 'Open this compilation: Inner' }));
  expect(onOpen).toHaveBeenLastCalledWith(expect.objectContaining({ path: 'notes/nb1/inner.compilation.yml' }), expect.objectContaining({ title: 'Inner' }));
});

// Owner decision 10 (2026-11-30): a compilation tab in a Focus pane counts as a nested level, so its compilation items are references that
// open them; the same book at level 0 (zoom, until the 合輯 page) still reads them as chapters (above).
it('reads the compilation items of a book in a Focus pane (level 1) as references that open them, never as chapters of their items', async () => {
  const onOpen = vi.fn();
  render(book({ nesting: 1, focusPane: { active: true }, onOpen }), { wrapper });
  await waitFor(() => expect(chapters()).toHaveLength(1));
  const [first] = chapters();
  expect(first).toHaveClass('compilation-book-reference');
  expect(first).toHaveAttribute('data-kind', 'compilation');
  expect(headings(first, 2)).toEqual(['Inner']);
  expect(document.querySelector('.compilation-book-nested')).toBeNull();
  expect(screen.queryByText('The body of note B.')).toBeNull();
  fireEvent.click(within(first).getByRole('button', { name: 'Open this compilation: Inner' }));
  expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ path: 'notes/nb1/inner.compilation.yml' }), expect.objectContaining({ title: 'Inner' }));
  // Inside a chapter it is a book section naming it; the contents list it without its items.
  fireEvent.click(nextSection());
  await waitFor(() => expect(headings(chapters()[0], 2)).toEqual(['Part one']));
  expect(headings(chapters()[0], 3)).toEqual(['Note A', 'Inner']);
  expect(within(chapters()[0]).queryAllByRole('heading', { level: 4 })).toEqual([]);
  fireEvent.click(screen.getByRole('button', { name: 'Show contents' }));
  expect(within(within(screen.getByRole('dialog', { name: 'Contents' })).getByRole('navigation', { name: 'Contents' })).getAllByRole('listitem').map(entry => [entry.querySelector('.compilation-book-jump')?.textContent, entry.getAttribute('data-level')])).toEqual([['Inner', '0'], ['Part one', '0'], ['Note A', '1'], ['Inner', '1']]);
});

// Coordinator review (2026-11-30): at level 1 a compilation item is one entry of the book, so the pager and its parts or pages come from
// the book's own items only, whichever the reading mode; at level 0 the nested compilation's items are pages of their own (above).
it.each(['continuous', 'paged'] as const)('turns %s through the own items of a book in a Focus pane (level 1), a compilation item one part or page that holds none of its items', async mode => {
  writeBookReadingMode(mode);
  render(book({ nesting: 1, focusPane: { active: true } }), { wrapper });
  const pager = () => within(screen.getByRole('navigation', { name: mode === 'paged' ? 'Pages' : 'Sections' }));
  const shown = () => chapters().map(chapter => within(chapter).getAllByRole('heading')[0].textContent);
  const turns = () => pager().getAllByRole('button').map(button => button.querySelector('.compilation-book-turn-title')?.textContent ?? null);
  const seen: [string[], (string | null)[]][] = [];
  await waitFor(() => expect(shown()).toEqual(['Inner']));
  for (let step = 0; step < 6; step++) {
    seen.push([shown(), turns()]);
    const next = pager().getByRole('button', { name: /^Next/ });
    if (next.hasAttribute('disabled')) break;
    const before = shown().join();
    fireEvent.click(next);
    await waitFor(() => expect(shown().join()).not.toEqual(before));
  }
  expect(seen).toEqual(mode === 'paged' ? [[['Inner'], [null, 'Note A']], [['Note A'], ['Inner', 'Inner']], [['Inner'], ['Note A', null]]] : [[['Inner'], [null, 'Part one']], [['Part one'], ['Inner', null]]]);
  expect(screen.queryByText('The body of note B.')).toBeNull();
});

it('reads a nested compilation whose default display is Focus as a book, never as panes or as its YAML', async () => {
  render(book({ row: { ...row, items: [nest('only')] } }), { wrapper });
  await waitFor(() => expect(headings(chapters()[0], 3)).toEqual(['Note B', 'Part']));
  expect(document.querySelector('.focus-pane, .focus-area')).toBeNull();
  expect(screen.queryByText(/arrangement: focus/)).toBeNull();
});

it('shows a nested compilation file that does not open as such, in its place', async () => {
  lane.notes = [{ ...inner, content: 'version: 1\nid: broken\n' }];
  render(book({ row: { ...row, items: [nest('only')] } }), { wrapper });
  expect(await within(chapters()[0]).findByText('This compilation file cannot be read. Fix the file and reload.')).toBeInTheDocument();
  expect(headings(chapters()[0], 2)).toEqual(['Inner']);
});

it('never reads a dynamic compilation that takes compilations as a chapter of itself, though its own file is among the loaded notes', async () => {
  const everything = note('everything.compilation.yml', 'Everything', 'version: 1\nid: everything\ntitle: Everything\narrangement: book\nsource: { kind: filter, type: all }\n');
  lane.notes = [noteA, inner, everything];
  const dynamic: CompilationRow = { id: 'everything', path: everything.path, name: 'Everything', view: 'book', notebookId: 'nb1', kind: 'dynamic', source: { kind: 'filter', tags: [], match: 'any', folders: [], recursive: true, type: 'all', hidden: false, notebookId: 'nb1' } };
  render(book({ row: dynamic }), { wrapper });
  await waitFor(() => expect(chapters().map(chapter => within(chapter).getAllByRole('heading', { level: 2 })[0].textContent)).toEqual(['Inner']));
  fireEvent.click(nextSection());
  await waitFor(() => expect(chapters().map(chapter => within(chapter).getAllByRole('heading', { level: 2 })[0].textContent)).toEqual(['Note A']));
  // Its title is the book's own header, never a heading of its body.
  expect(within(document.querySelector<HTMLElement>('.compilation-book')!).queryByRole('heading', { name: 'Everything' })).toBeNull();
});

it("pages a nested compilation's items one by one, as notes of the book, and never its headings", async () => {
  writeBookReadingMode('paged');
  render(book(), { wrapper });
  const page = () => chapters().map(chapter => within(chapter).getAllByRole('heading')[0].textContent);
  const next = () => within(screen.getByRole('navigation', { name: 'Pages' })).getByRole('button', { name: /^Next/ });
  await waitFor(() => expect(page()).toEqual(['Note B']));
  expect(chapters()[0]).toHaveAttribute('data-page');
  expect(screen.queryByRole('heading', { name: 'Inner' })).toBeNull();
  fireEvent.click(next());
  await waitFor(() => expect(page()).toEqual(['Note C']));
  fireEvent.click(next());
  await waitFor(() => expect(page()).toEqual(['Deeper']));
});
