// @vitest-environment jsdom
import { createElement, Fragment, type ReactNode, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import type { CompilationRow } from '@mygitnotes/core/compilation';
import { emptyStudyWorkspace } from '@mygitnotes/core/study';
import { BookColumnProvider, useBookColumn } from '../lib/book-contents-column.js';
import { BOOK_READING_STORAGE_KEY, resetBookReadingMode, writeBookReadingMode } from '../lib/book-reading.js';
import { CompilationEditingProvider, useCompilationEditing } from '../lib/compilation-editing.js';
import { writeNoteViewPreferences } from '../lib/editor-preferences.js';
import { publishMdxComponents } from '../lib/mdx-components/availability.js';
import { useInlineToolbar } from '../lib/inline-toolbar.js';
import type { NotebookConfig } from '../lib/types.js';
import { setNoteQueryScope } from '../lib/use-note-queries.js';
import type { StudyController } from '../lib/use-study-workspace.js';
import { CompilationBook } from './CompilationBook.js';
import { openMenu } from './compilation-test-helpers.js';
import { FoldedBookDots } from './FoldedNoteDots.js';

const flushEditors = vi.fn<(keys?: readonly string[]) => Promise<boolean>>();
const editorProps = vi.fn<(note: { notebookId: string; }) => { readOnly: boolean; }>();
/** Which note slots are near the part in view: none unless a test says otherwise, so a section reads as it does far from view. */
const nearSlots = vi.hoisted(() => ({ all: false, slots: new Set<string>() }));
vi.mock('../lib/near-viewport.js', async importOriginal => ({ ...await importOriginal<typeof import('../lib/near-viewport.js')>(), useNearViewport: (element: HTMLElement | null) => Boolean(element) && (nearSlots.all || nearSlots.slots.has(element!.dataset.inlineSlot ?? '')) }));
/** The component frames mounted, by the block's name. */
const frames = vi.hoisted(() => ({ mounted: [] as string[], destroyed: [] as string[] }));
vi.mock('../lib/mdx-components/frame.js', () => ({
  mountComponentFrame: (placeholder: HTMLElement) => {
    const name = placeholder.dataset.mdxName ?? '';
    frames.mounted.push(name);
    return { reload() {}, destroy: () => void frames.destroyed.push(name) };
  },
}));
vi.mock('../lib/note-editing.js', () => ({ useNoteEditing: () => ({ flushEditors, refreshNotes: async () => {}, editorProps }) }));
/** What the editors were given to save, by note path. */
const typed = vi.hoisted(() => vi.fn<(path: string, text: string) => void>());
/** Paths whose editor renders into the page's body instead of the section, as a note's zoom borrowing it does. */
const portalled = new Set<string>();
/** Whether each mounted editor reads continuously (a section) or as a Focus pane's note (a page), by note path. */
const continuity = vi.hoisted(() => new Map<string, boolean | undefined>());
vi.mock('./NoteEditorHost.js', () => ({
  HostedNoteEditor: ({ path, continuous, onSession, actionsSlot, agentSection }: { path: string; continuous?: boolean; actionsSlot?: HTMLElement | null; agentSection?: { compilation: string; caret: boolean; }; onSession?: (session: { content: string; title: string; dirty: boolean; locked: boolean; } | null) => void; }) => {
    continuity.set(path, continuous);
    useEffect(() => {
      onSession?.({ content: 'body', title: `Editing ${path}`, dirty: false, locked: false });
      return () => onSession?.(null);
    }, [onSession, path]);
    // Expose the bound note's path so the host test can observe which editor owns the controls. Like the note editor, it puts into its
    // mode group whatever modes the host hands it.
    const host = useInlineToolbar() as { modes?: ReactNode; } | undefined;
    const toolbar = actionsSlot && createPortal(createElement('div', { 'role': 'toolbar', 'aria-label': `Toolbar of ${path}` }, createElement('div', { 'role': 'group', 'aria-label': 'Editor modes' }, host?.modes)), actionsSlot);
    const editor = createElement('textarea', { 'aria-label': portalled.has(path) ? 'Zoom editor' : 'Note content', 'defaultValue': 'body', 'data-agent': agentSection && `${agentSection.compilation}${agentSection.caret ? ' caret' : ''}`, 'onChange': (event: { target: { value: string; }; }) => typed(path, event.target.value) });
    return createElement(Fragment, null, portalled.has(path) ? createPortal(editor, document.body) : editor, toolbar);
  },
}));
/** The targets a section without an editor names to the agent panel, while they are published. */
const published = vi.hoisted(() => new Set<unknown>());
vi.mock('../lib/pi-agent/session.js', async importOriginal => {
  const { useEffect: effect } = await import('react');
  return {
    ...await importOriginal<typeof import('../lib/pi-agent/session.js')>(),
    usePublishAgentTarget: (target: unknown, active: boolean) =>
      effect(() => {
        if (!active || !target) return;
        published.add(target);
        return () => void published.delete(target);
      }, [target, active]),
  };
});
const laneOverride: { current: ReturnType<typeof import('../lib/compilation-queries.js').useLaneNotes> | null; } = { current: null };
vi.mock('../lib/compilation-queries.js', async importOriginal => {
  const actual = await importOriginal<typeof import('../lib/compilation-queries.js')>();
  return { ...actual, useLaneNotes: (...args: Parameters<typeof actual.useLaneNotes>) => laneOverride.current ?? actual.useLaneNotes(...args) };
});

const REVISION = 'e'.repeat(40);
let client: QueryClient;

const notebooks: NotebookConfig[] = [{ id: 'nb1', title: 'NB1', root: 'notes/nb1' }];
const noteA = { id: 'notes/nb1/a.md', path: 'notes/nb1/a.md', notebookId: 'nb1', title: 'Note A', tags: [], metadata: {}, content: '# Chapter One\n\nThe body of note A.' };
const row: CompilationRow = { id: 'row-1', path: 'notes/nb1/reading.compilation.yml', name: 'Reading', view: 'book', notebookId: 'nb1', kind: 'custom', items: [{ id: 'item-1', kind: 'note', notebookId: 'nb1', path: 'notes/nb1/a.md' }, { id: 'item-2', kind: 'note', notebookId: 'nb1', path: 'notes/nb1/gone.md' }, { id: 'item-3', kind: 'youtube', videoId: 'dQw4w9WgXcQ', start: 0, title: 'A talk' }] };
const study: StudyController = { study: emptyStudyWorkspace(), save: async () => false, action: async () => false, reload: async () => {}, loading: false, saving: false, error: '', writable: false };

beforeEach(() => {
  localStorage.clear();
  resetBookReadingMode();
  flushEditors.mockReset().mockResolvedValue(true);
  editorProps.mockReset().mockReturnValue({ readOnly: false });
  portalled.clear();
  continuity.clear();
  typed.mockClear();
  nearSlots.all = false;
  nearSlots.slots.clear();
  laneOverride.current = null;
  published.clear();
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ revision: REVISION, notes: [noteA] }), { headers: { 'Content-Type': 'application/json' } })));
  Element.prototype.scrollTo = vi.fn() as unknown as typeof Element.prototype.scrollTo;
  client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  setNoteQueryScope({ sourceId: 'github:me/notes', revisions: { 'github:me/notes': REVISION }, repositories: {}, drafts: {} });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const Editing = ({ children }: { children: ReactNode; }) => createElement(CompilationEditingProvider, { value: useCompilationEditing() }, children);
const wrapper = ({ children }: { children: ReactNode; }) => createElement(QueryClientProvider, { client }, createElement(Editing, null, children));
const book = (props: Partial<Parameters<typeof CompilationBook>[0]> = {}) => createElement(CompilationBook, { row, study, notebooks, assets: [], onOpen: () => {}, disabled: false, readOnly: true, ...props });
const chapters = () => [...document.querySelectorAll<HTMLElement>('.compilation-book > .compilation-book-section')];

/** The reading body of the note `name`'s section or card. */
const readingOf = async (name: string) => waitFor(() => (screen.getAllByRole('heading', { name }).find(heading => heading.matches('.compilation-book-heading'))!.closest('.compilation-book-section')!.querySelector<HTMLElement>('.compilation-inline-reading'))!);
/** A phone's viewport, where a section reads until a double tap edits it. */
const phone = () => vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('max-width'), addEventListener() {}, removeEventListener() {} }));
/** Edits note `name` in place on a phone, as a double tap on its body does. */
const editNote = async (name: string) => {
  const reading = await readingOf(name);
  const point = { clientX: 10, clientY: 10 };
  const tap = () => {
    fireEvent.touchStart(reading, { touches: [point], changedTouches: [point] });
    fireEvent.touchEnd(reading, { touches: [], changedTouches: [point] });
  };
  tap();
  fireEvent.pointerDown(reading, { pointerType: 'touch' });
  fireEvent.click(reading);
  tap();
};
/** The book's bar, where the one toolbar goes. */
const bookBar = () => document.querySelector<HTMLElement>('.screen-lane-header .screen-lane-actions')!;

it("makes each note section its note's editor at once, as a Focus pane is: typing in a section goes to that section's note, and the contents follow the editor's title", async () => {
  nearSlots.all = true;
  laneOverride.current = { notes: [noteA, noteB] as never, loading: false, error: '', hasMore: false, loadingMore: false, loadMore: () => {} };
  render(book({ row: pairRow, readOnly: false }), { wrapper });
  await waitFor(() => expect(chapters()).toHaveLength(2));
  const [first, second] = chapters().map(chapter => within(chapter).getByLabelText('Note content'));
  expect(screen.queryByRole('button', { name: /^(Edit|Finish editing) / })).toBeNull();
  expect(chapters()[0]).not.toHaveAttribute('data-editing');
  fireEvent.change(second, { target: { value: 'typed in the second' } });
  expect(typed).toHaveBeenCalledWith('notes/nb1/b.md', 'typed in the second');
  expect(typed).not.toHaveBeenCalledWith('notes/nb1/a.md', expect.anything());
  expect(first).toHaveValue('body');
  expect(within(chapters()[1]).getByRole('heading', { level: 2 })).toHaveTextContent('Editing notes/nb1/b.md');
  expect(await within(screen.getByRole('navigation', { name: 'Contents' })).findByRole('button', { name: /Editing notes\/nb1\/b\.md/ })).toBeInTheDocument();
});

// Owner report (0.53.0): reading a book, the agent was told only the .compilation.yml, and read "line 28" as the YAML's.
it('names the section being read to the agent: the one in view, then the one focus moves to with its caret, with the compilation, and none in an inactive pane', async () => {
  nearSlots.all = true;
  laneOverride.current = { notes: [noteA, noteB] as never, loading: false, error: '', hasMore: false, loadingMore: false, loadMore: () => {} };
  const view = render(book({ row: pairRow, readOnly: false, focusPane: { active: true } }), { wrapper });
  await waitFor(() => expect(chapters()).toHaveLength(2));
  const editors = () => chapters().map(chapter => within(chapter).getByLabelText('Note content'));
  // In view only, the section is named without its caret; once focus is in a section, that one is named with its caret.
  await waitFor(() => expect(editors().map(editor => editor.dataset.agent)).toEqual([pairRow.path, undefined]));
  act(() => editors()[1].focus());
  await waitFor(() => expect(editors().map(editor => editor.dataset.agent)).toEqual([undefined, `${pairRow.path} caret`]));
  expect(published.size).toBe(0);
  view.rerender(book({ row: pairRow, readOnly: false, focusPane: { active: false } }));
  await waitFor(() => expect(editors().map(editor => editor.dataset.agent)).toEqual([undefined, undefined]));
});

// Coordinator follow-up: a focused section scrolled out of view must not stay named, or "line 28" edits the article left behind.
it('names the focused section with its caret only while it is in view: scrolled away, the section in view without a caret; scrolled back, the focused one again', async () => {
  nearSlots.all = true;
  laneOverride.current = { notes: [noteA, noteB] as never, loading: false, error: '', hasMore: false, loadingMore: false, loadMore: () => {} };
  render(book({ row: pairRow, readOnly: false, focusPane: { active: true } }), { wrapper });
  await waitFor(() => expect(chapters()).toHaveLength(2));
  const body = document.querySelector<HTMLElement>('.compilation-book')!;
  /** How far the reader has scrolled: each section is 1000px tall, the view 800px. */
  let scrolled = 0;
  const rect = (top: number, height: number) => ({ top, bottom: top + height, left: 0, right: 800, width: 800, height }) as DOMRect;
  body.getBoundingClientRect = () => rect(0, 800);
  chapters().forEach((chapter, index) => {
    chapter.getBoundingClientRect = () => rect(index * 1000 - scrolled, 1000);
  });
  const editors = () => chapters().map(chapter => within(chapter).getByLabelText('Note content'));
  const scrollTo = async (to: number) => {
    scrolled = to;
    await act(async () => {
      body.dispatchEvent(new Event('scroll'));
      await new Promise(resolve => setTimeout(resolve, 50));
    });
  };
  act(() => editors()[0].focus());
  await waitFor(() => expect(editors().map(editor => editor.dataset.agent)).toEqual([`${pairRow.path} caret`, undefined]));
  await scrollTo(1100);
  await waitFor(() => expect(editors().map(editor => editor.dataset.agent)).toEqual([undefined, pairRow.path]));
  await scrollTo(0);
  await waitFor(() => expect(editors().map(editor => editor.dataset.agent)).toEqual([`${pairRow.path} caret`, undefined]));
});

// Coordinator decision (bookjump): a turn focuses the page's heading for the keyboard, which is not the person placing a caret.
it('names the note a paged book shows, without its caret until focus is in it, and the note a turn shows without its caret until the person clicks or types in its editor', async () => {
  writeBookReadingMode('paged');
  nearSlots.all = true;
  laneOverride.current = { notes: [noteA, noteB] as never, loading: false, error: '', hasMore: false, loadingMore: false, loadMore: () => {} };
  render(book({ row: pairRow, readOnly: false, focusPane: { active: true } }), { wrapper });
  await waitFor(() => expect(plainTitle()).toEqual(['Note A']));
  const editor = () => within(chapters()[0]).getByLabelText('Note content');
  await waitFor(() => expect(editor().dataset.agent).toBe(pairRow.path));
  act(() => editor().focus());
  await waitFor(() => expect(editor().dataset.agent).toBe(`${pairRow.path} caret`));
  // The focused note is on the page left behind; the turn focuses the next page's heading, and that note is named without a caret.
  fireEvent.click(next());
  await waitFor(() => expect(plainTitle()).toEqual(['Note B']));
  await waitFor(() => expect(chapters()[0].querySelector('[data-book-anchor]')).toHaveFocus());
  await waitFor(() => expect(editor().dataset.agent).toBe(pairRow.path));
  // Keys on the heading are not typing in the note.
  fireEvent.keyDown(chapters()[0].querySelector('[data-book-anchor]')!, { key: 'ArrowDown' });
  await new Promise(resolve => setTimeout(resolve, 20));
  expect(editor().dataset.agent).toBe(pairRow.path);
  // A click in the editor puts the person's caret there.
  fireEvent.pointerDown(editor());
  act(() => editor().focus());
  await waitFor(() => expect(editor().dataset.agent).toBe(`${pairRow.path} caret`));
  // A turn back holds the caret again until the person types in the editor.
  fireEvent.click(previous());
  await waitFor(() => expect(plainTitle()).toEqual(['Note A']));
  await waitFor(() => expect(editor().dataset.agent).toBe(pairRow.path));
  act(() => editor().focus());
  await new Promise(resolve => setTimeout(resolve, 20));
  expect(editor().dataset.agent).toBe(pairRow.path);
  fireEvent.keyDown(editor(), { key: 'x' });
  await waitFor(() => expect(editor().dataset.agent).toBe(`${pairRow.path} caret`));
  expect(published.size).toBe(0);
});

it("names the lead part's section without its caret after a turn back to it focuses that section's heading, until the person clicks in its editor", async () => {
  nearSlots.all = true;
  laneOverride.current = { notes: [noteA, noteB] as never, loading: false, error: '', hasMore: false, loadingMore: false, loadMore: () => {} };
  const parted: CompilationRow = { ...row, items: [{ id: 'item-1', kind: 'note', notebookId: 'nb1', path: 'notes/nb1/a.md' }, { id: 'two', kind: 'heading', title: 'Two' }, { id: 'item-2', kind: 'note', notebookId: 'nb1', path: 'notes/nb1/b.md' }] };
  render(book({ row: parted, readOnly: false, focusPane: { active: true } }), { wrapper });
  await waitFor(() => expect(plainTitle()).toEqual(['Note A']));
  fireEvent.click(next('Sections'));
  await waitFor(() => expect(pageTitle()).toEqual(['Two']));
  fireEvent.click(previous('Sections'));
  await waitFor(() => expect(plainTitle()).toEqual(['Note A']));
  const editor = () => within(chapters()[0]).getByLabelText('Note content');
  await waitFor(() => expect(chapters()[0].querySelector('[data-book-anchor]')).toHaveFocus());
  await waitFor(() => expect(editor().dataset.agent).toBe(parted.path));
  fireEvent.pointerDown(editor());
  act(() => editor().focus());
  await waitFor(() => expect(editor().dataset.agent).toBe(`${parted.path} caret`));
});

it('names a section of the part being read continuously, and one of the next part after a turn', async () => {
  nearSlots.all = true;
  laneOverride.current = { notes: [noteA, noteB] as never, loading: false, error: '', hasMore: false, loadingMore: false, loadMore: () => {} };
  const parted: CompilationRow = { ...row, items: [{ id: 'item-1', kind: 'note', notebookId: 'nb1', path: 'notes/nb1/a.md' }, { id: 'two', kind: 'heading', title: 'Two' }, { id: 'item-2', kind: 'note', notebookId: 'nb1', path: 'notes/nb1/b.md' }] };
  render(book({ row: parted, readOnly: false, focusPane: { active: true } }), { wrapper });
  await waitFor(() => expect(plainTitle()).toEqual(['Note A']));
  const named = () => [...document.querySelectorAll<HTMLElement>('[aria-label="Note content"]')].map(editor => editor.dataset.agent);
  await waitFor(() => expect(named()).toEqual([parted.path]));
  fireEvent.click(next('Sections'));
  await waitFor(() => expect(pageTitle()).toEqual(['Two']));
  // The part's heading takes focus, which is no section's, so the section in view is named without a caret.
  await waitFor(() => expect(named()).toEqual([parted.path]));
  expect(within(chapters()[0]).getByLabelText('Note content').dataset.agent).toBe(parted.path);
});

it("names a phone's section that reads, which has no editor, by its note without a caret (phone)", async () => {
  phone();
  laneOverride.current = { notes: [noteA, noteB] as never, loading: false, error: '', hasMore: false, loadingMore: false, loadMore: () => {} };
  render(book({ row: pairRow }), { wrapper });
  await readingOf('Note A');
  await waitFor(() => expect([...published]).toEqual([{ notebookId: 'nb1', path: 'notes/nb1/a.md', compilation: pairRow.path, rank: 'section' }]));
});

it('mounts editors only for the sections near the part of the book in view; the others read as they render', async () => {
  nearSlots.slots.add('item-1');
  laneOverride.current = { notes: [noteA, noteB] as never, loading: false, error: '', hasMore: false, loadingMore: false, loadMore: () => {} };
  render(book({ row: pairRow }), { wrapper });
  await waitFor(() => expect(chapters()).toHaveLength(2));
  expect(within(chapters()[0]).getByLabelText('Note content')).toBeInTheDocument();
  expect(within(chapters()[1]).queryByLabelText('Note content')).toBeNull();
  expect(within(chapters()[1]).getByText('The body of note B.')).toBeInTheDocument();
});

// Owner report (0.51.0): 「連續捲動和分頁居然跑去和 live preview 和 source code 放在同一個選擇組件」.
it("puts one toolbar in the book's bar for the section in view, the reading modes a group of their own after it and never in its mode group, and moves the toolbar to the section focus moves to", async () => {
  nearSlots.all = true;
  laneOverride.current = { notes: [noteA, noteB] as never, loading: false, error: '', hasMore: false, loadingMore: false, loadMore: () => {} };
  render(book({ row: pairRow, readOnly: false }), { wrapper });
  const first = await within(bookBar()).findByRole('toolbar', { name: 'Toolbar of notes/nb1/a.md' });
  expect(within(bookBar()).getAllByRole('toolbar')).toHaveLength(1);
  const reading = () => within(bookBar()).getByRole('group', { name: 'Reading mode' });
  expect(screen.getAllByRole('group', { name: 'Reading mode' })).toHaveLength(1);
  expect(first).not.toContainElement(reading());
  expect(first.compareDocumentPosition(reading()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  act(() => within(chapters()[1]).getByLabelText('Note content').focus());
  const second = await within(bookBar()).findByRole('toolbar', { name: 'Toolbar of notes/nb1/b.md' });
  expect(within(bookBar()).getAllByRole('toolbar')).toHaveLength(1);
  expect(second).not.toContainElement(reading());
  expect(screen.getAllByRole('group', { name: 'Reading mode' })).toHaveLength(1);
  // Switching the reading mode from there saves the editors, then pages.
  fireEvent.click(within(reading()).getByRole('button', { name: 'Paged' }));
  await waitFor(() => expect(chapters()).toHaveLength(1));
  expect(flushEditors).toHaveBeenCalledWith(['nb1:notes/nb1/a.md', 'nb1:notes/nb1/b.md']);
});

it('shows the reading modes as icon buttons with no text, named by their tooltip and label and pressed for the one in use, alone in the bar while no section serves the toolbar', async () => {
  render(book(), { wrapper });
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Chapter One' })).toBeInTheDocument());
  const modes = within(bookBar()).getByRole('group', { name: 'Reading mode' });
  expect(modes).toHaveClass('note-mode-group');
  expect(within(bookBar()).queryByRole('toolbar')).toBeNull();
  const buttons = within(modes).getAllByRole('button');
  expect(buttons.map(button => [button.getAttribute('aria-label'), button.getAttribute('aria-pressed'), button.textContent])).toEqual([['Continuous', 'true', ''], ['Paged', 'false', '']]);
  fireEvent.click(buttons[1]);
  await screen.findByRole('navigation', { name: 'Pages' });
  expect(within(bookBar()).getByRole('button', { name: 'Paged' })).toHaveAttribute('aria-pressed', 'true');
});

it("focuses a note section's editor from the contents, mounting it though it is far from view", async () => {
  laneOverride.current = { notes: [noteA, noteB] as never, loading: false, error: '', hasMore: false, loadingMore: false, loadMore: () => {} };
  render(book({ row: pairRow }), { wrapper });
  await waitFor(() => expect(chapters()).toHaveLength(2));
  expect(within(chapters()[1]).queryByLabelText('Note content')).toBeNull();
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Contents' })).getByRole('button', { name: 'Note B' }));
  expect(document.querySelector<HTMLElement>('.compilation-book')!.scrollTo).toHaveBeenCalled();
  await waitFor(() => expect(within(chapters()[1]).getByLabelText('Note content')).toHaveFocus());
  expect(await within(bookBar()).findByRole('toolbar', { name: 'Toolbar of notes/nb1/b.md' })).toBeInTheDocument();
});

it("saves the page's editors before a page turn or a change of mode, and stays when a save fails (P5)", async () => {
  writeBookReadingMode('paged');
  nearSlots.all = true;
  laneOverride.current = { notes: [noteA, noteB] as never, loading: false, error: '', hasMore: false, loadingMore: false, loadMore: () => {} };
  render(book({ row: pairRow, readOnly: false }), { wrapper });
  await waitFor(() => expect(within(chapters()[0]).getByLabelText('Note content')).toBeInTheDocument());
  flushEditors.mockResolvedValue(false);
  fireEvent.click(next());
  await waitFor(() => expect(flushEditors).toHaveBeenCalledWith(['nb1:notes/nb1/a.md']));
  fireEvent.click(within(bookBar()).getByRole('button', { name: 'Continuous' }));
  await waitFor(() => expect(flushEditors).toHaveBeenCalledTimes(2));
  await act(async () => {});
  expect(plainTitle()).toEqual(['Note A']);
  flushEditors.mockResolvedValue(true);
  fireEvent.click(next());
  await waitFor(() => expect(plainTitle()).toEqual(['Note B']));
});

it('lays the items out in order as chapters: the full note, a missing notice in place, the video player', async () => {
  render(book(), { wrapper });
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Chapter One' })).toBeInTheDocument());
  expect(screen.getByText('The body of note A.')).toBeInTheDocument();
  expect(within(chapters()[0]).getByRole('heading', { level: 2, name: 'Note A' })).toBeInTheDocument();
  expect(chapters().map(chapter => within(chapter).getByRole('heading', { level: 2 }).textContent)).toEqual(['Note A', 'gone.md', 'A talk']);
  expect(within(chapters()[1]).getByText('This item may have moved or been deleted.')).toBeInTheDocument();
  expect(within(chapters()[2]).getByLabelText('Play video: A talk')).toBeInTheDocument();
});

it('names every chapter in a Contents landmark, marks the missing one, and jumps to a chapter on click', async () => {
  render(book(), { wrapper });
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Chapter One' })).toBeInTheDocument());
  const nav = screen.getByRole('navigation', { name: 'Contents' });
  const entries = within(nav).getAllByRole('button');
  expect(entries.map(entry => entry.textContent)).toEqual(['Note A', 'gone.md', 'A talk']);
  expect(within(entries[1]).getByLabelText('This item may have moved or been deleted.')).toBeInTheDocument();
  const body = document.querySelector<HTMLElement>('.compilation-book')!;
  const heading = within(chapters()[2]).getByRole('heading', { level: 2 });
  body.getBoundingClientRect = () => ({ top: 100 }) as DOMRect;
  heading.getBoundingClientRect = () => ({ top: 700 }) as DOMRect;
  body.scrollTop = 50;
  fireEvent.click(entries[2]);
  expect(body.scrollTo).toHaveBeenCalledWith({ top: 650, behavior: 'smooth' });
  expect(heading).toHaveFocus();
  expect(window.location.hash).toBe('');
});

it('jumps without animation for a reader who prefers reduced motion', async () => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), addEventListener() {}, removeEventListener() {} }));
  render(book(), { wrapper });
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Chapter One' })).toBeInTheDocument());
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Contents' })).getByRole('button', { name: /A talk/ }));
  expect(document.querySelector<HTMLElement>('.compilation-book')!.scrollTo).toHaveBeenCalledWith(expect.objectContaining({ behavior: 'auto' }));
});

it('highlights the entry whose heading last passed the top quarter of the body', async () => {
  render(book(), { wrapper });
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Chapter One' })).toBeInTheDocument());
  const body = document.querySelector<HTMLElement>('.compilation-book')!;
  body.getBoundingClientRect = () => ({ top: 0 }) as DOMRect;
  Object.defineProperty(body, 'clientHeight', { value: 800, configurable: true });
  Object.defineProperty(body, 'scrollHeight', { value: 3000, configurable: true });
  const tops = [-500, 150, 900];
  chapters().forEach((chapter, index) => {
    within(chapter).getByRole('heading', { level: 2 }).getBoundingClientRect = () => ({ top: tops[index] }) as DOMRect;
  });
  act(() => void body.dispatchEvent(new Event('scroll')));
  await waitFor(() => expect(within(screen.getByRole('navigation', { name: 'Contents' })).getByRole('button', { name: /gone\.md/ })).toHaveAttribute('aria-current', 'location'));
  expect(within(screen.getByRole('navigation', { name: 'Contents' })).getAllByRole('button').filter(entry => entry.getAttribute('aria-current'))).toHaveLength(1);
});

it('opens an item from its heading', async () => {
  const onOpen = vi.fn();
  render(book({ onOpen }), { wrapper });
  fireEvent.click(await waitFor(() => within(chapters()[0]).getByRole('button', { name: 'Note A' })));
  expect(onOpen).toHaveBeenCalledWith(row.kind === 'custom' ? row.items[0] : undefined, expect.objectContaining({ path: 'notes/nb1/a.md' }));
});

it('is read-only: no Edit control, no drag handle or unpin control, and a body click opens the note (phone)', async () => {
  phone();
  const onOpen = vi.fn();
  render(book({ onOpen }), { wrapper });
  await waitFor(() => expect(screen.getByText('The body of note A.')).toBeInTheDocument());
  expect(screen.queryByRole('button', { name: /^Edit / })).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Move item: Note A')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Unpin: Note A')).not.toBeInTheDocument();
  fireEvent.pointerDown(screen.getByText('The body of note A.'), { pointerType: 'mouse' });
  fireEvent.click(screen.getByText('The body of note A.'), { pointerType: 'mouse' });
  expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 'item-1' }), expect.objectContaining({ path: 'notes/nb1/a.md' }));
});

it("edits a note section in place, saves it for the next one, and follows the editor's title in the contents (phone)", async () => {
  phone();
  render(book({ readOnly: false }), { wrapper });
  await editNote('Note A');
  const section = chapters()[0];
  await waitFor(() => expect(section).toHaveAttribute('data-editing'));
  expect(within(section).getByLabelText('Note content')).toBeInTheDocument();
  expect(within(section).getByRole('heading', { level: 2 })).toHaveTextContent('Editing notes/nb1/a.md');
  expect(await within(screen.getByRole('navigation', { name: 'Contents' })).findByRole('button', { name: /Editing notes\/nb1\/a\.md/ })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /^Finish editing/ }));
  await waitFor(() => expect(section).not.toHaveAttribute('data-editing'));
  expect(flushEditors).toHaveBeenCalledWith(['nb1:notes/nb1/a.md']);
  expect(within(screen.getByRole('navigation', { name: 'Contents' })).getByRole('button', { name: 'Note A' })).toBeInTheDocument();
});

it('highlights the chapter that edits in the contents wherever the book is scrolled, and scrolling decides again once editing ends (B12) (phone)', async () => {
  phone();
  const noteB = { ...noteA, id: 'notes/nb1/b.md', path: 'notes/nb1/b.md', title: 'Note B', content: '# Chapter Two\n\nThe body of note B.' };
  const pair: CompilationRow = { ...row, items: [{ id: 'item-1', kind: 'note', notebookId: 'nb1', path: 'notes/nb1/a.md' }, { id: 'item-2', kind: 'note', notebookId: 'nb1', path: 'notes/nb1/b.md' }] };
  laneOverride.current = { notes: [noteA, noteB] as never, loading: false, error: '', hasMore: false, loadingMore: false, loadMore: () => {} };
  render(book({ row: pair, readOnly: false }), { wrapper });
  await readingOf('Note A');
  const nav = screen.getByRole('navigation', { name: 'Contents' });
  const current = () => within(nav).getAllByRole('button').filter(entry => entry.getAttribute('aria-current') === 'location').map(entry => entry.textContent);
  // The reader has scrolled to the end of the book, where the second chapter is the one in view.
  const body = document.querySelector<HTMLElement>('.compilation-book')!;
  body.getBoundingClientRect = () => ({ top: 0 }) as DOMRect;
  Object.defineProperty(body, 'clientHeight', { value: 800, configurable: true });
  Object.defineProperty(body, 'scrollHeight', { value: 3000, configurable: true });
  chapters().forEach((chapter, index) => {
    within(chapter).getByRole('heading', { level: 2 }).getBoundingClientRect = () => ({ top: [-2000, 100][index] }) as DOMRect;
  });
  act(() => void body.dispatchEvent(new Event('scroll')));
  await waitFor(() => expect(current()).toEqual(['Note B']));
  // Editing the first chapter names it at once, though the book is still scrolled to the second.
  await editNote('Note A');
  await waitFor(() => expect(chapters()[0]).toHaveAttribute('data-editing'));
  await waitFor(() => expect(current()).toEqual(['Editing notes/nb1/a.md']));
  act(() => void body.dispatchEvent(new Event('scroll')));
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 50));
  });
  expect(current()).toEqual(['Editing notes/nb1/a.md']);
  fireEvent.click(screen.getByRole('button', { name: /^Finish editing/ }));
  await waitFor(() => expect(chapters()[0]).not.toHaveAttribute('data-editing'));
  await waitFor(() => expect(current()).toEqual(['Note B']));
});

it('ends a section only on keys typed inside it, not on keys of its editor portalled into zoom (E4, K2) (phone)', async () => {
  phone();
  portalled.add('notes/nb1/a.md');
  render(book({ readOnly: false }), { wrapper });
  await editNote('Note A');
  const zoomEditor = await screen.findByLabelText('Zoom editor');
  expect(chapters()[0]).not.toContainElement(zoomEditor);
  fireEvent.keyDown(zoomEditor, { key: 'Escape' });
  await act(async () => {});
  expect(chapters()[0]).toHaveAttribute('data-editing');
  expect(flushEditors).not.toHaveBeenCalled();
});

it('holds same-named notes of different folders apart while one edits, as a note id is not unique (E11) (phone)', async () => {
  phone();
  const notesAt = ['x', 'y'].map(folder => ({ id: 'index', path: `notes/nb1/${folder}/index.md`, notebookId: 'nb1', title: `Index ${folder}`, tags: [], metadata: {}, content: `Body of ${folder}` }));
  laneOverride.current = { notes: notesAt as never, loading: false, error: '', hasMore: false, loadingMore: false, loadMore: () => {} };
  const same: CompilationRow = { ...row, items: ['x', 'y'].map(folder => ({ id: `pin-${folder}`, kind: 'note' as const, notebookId: 'nb1', path: `notes/nb1/${folder}/index.md` })) };
  render(book({ row: same, readOnly: false }), { wrapper });
  await editNote('Index x');
  await waitFor(() => expect(chapters()[0]).toHaveAttribute('data-editing'));
  expect(screen.getByText('Body of y')).toBeInTheDocument();
  expect(chapters()[1].querySelector('.compilation-inline-reading')).toHaveTextContent('Body of y');
  expect(screen.queryByText('This item may have moved or been deleted.')).not.toBeInTheDocument();
  expect(chapters()).toHaveLength(2);
});

it('offers no Edit on a note whose repository cannot be written, though the compilation can (E13) (phone)', async () => {
  phone();
  editorProps.mockImplementation(note => ({ readOnly: note.notebookId === 'nb1' }));
  const onOpen = vi.fn();
  render(book({ readOnly: false, onOpen }), { wrapper });
  await waitFor(() => expect(screen.getByText('The body of note A.')).toBeInTheDocument());
  expect(screen.queryByRole('button', { name: /^Edit / })).not.toBeInTheDocument();
  await editNote('Note A');
  fireEvent.pointerDown(screen.getByText('The body of note A.'), { pointerType: 'mouse' });
  fireEvent.click(screen.getByText('The body of note A.'), { pointerType: 'mouse' });
  expect(chapters()[0]).not.toHaveAttribute('data-editing');
  expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 'item-1' }), expect.objectContaining({ path: 'notes/nb1/a.md' }));
});

it("lists a folder's notes as sub-sections under it, in the book and in the contents, each a note section", async () => {
  const folder: CompilationRow = { ...row, items: [{ id: 'folder-1', kind: 'folder', notebookId: 'nb1', path: 'notes/nb1/sub' }] };
  render(book({ row: folder, readOnly: false }), { wrapper });
  await waitFor(() => expect(within(chapters()[0]).getByRole('heading', { level: 3, name: 'Note A' })).toBeInTheDocument());
  expect(within(chapters()[0]).getByRole('heading', { level: 2, name: 'sub' })).toBeInTheDocument();
  expect(await readingOf('Note A')).toHaveTextContent('The body of note A.');
  const entries = within(screen.getByRole('navigation', { name: 'Contents' })).getAllByRole('listitem');
  expect(entries.map(entry => [entry.textContent, entry.getAttribute('data-level')])).toEqual([['sub', '0'], ['Note A', '1']]);
});

it('shows the empty message and an empty contents list for a compilation with no members', () => {
  render(book({ row: { ...row, items: [] } }), { wrapper });
  expect(screen.getByText('Add notes, folders, assets or YouTube, or drag from another custom compilation.')).toBeInTheDocument();
  expect(within(screen.getByRole('navigation', { name: 'Contents' })).queryAllByRole('button')).toHaveLength(0);
});

it('ends the contents list with Load more chapters while a paging dynamic compilation has more', async () => {
  const loadMore = vi.fn();
  laneOverride.current = { notes: [noteA] as never, loading: false, error: '', hasMore: true, loadingMore: false, loadMore };
  const dynamic: CompilationRow = { id: 'live', path: 'notes/nb1/live.compilation.yml', name: 'Live', view: 'book', notebookId: 'nb1', kind: 'dynamic', source: { kind: 'tag', tag: 'clue', notebookId: 'nb1' }, sort: { field: 'title', order: 'asc' } };
  render(book({ row: dynamic }), { wrapper });
  const more = within(screen.getByRole('navigation', { name: 'Contents' })).getByRole('button', { name: 'Load more chapters' });
  fireEvent.click(more);
  expect(loadMore).toHaveBeenCalledTimes(1);
  laneOverride.current = { notes: [noteA] as never, loading: false, error: '', hasMore: false, loadingMore: false, loadMore };
  cleanup();
  render(book({ row: dynamic }), { wrapper });
  expect(screen.queryByRole('button', { name: 'Load more chapters' })).not.toBeInTheDocument();
});

// Owner report (0.53.0): 「背景 loading 好像也沒在跑」: a dynamic compilation's later members came only once the reader reached the end.
it("reads a dynamic compilation's next batch while the end of the book is still two screens away, not once the reader is there", async () => {
  const observers: { target: Element; root: Element | Document | null | undefined; margin: string | undefined; notify: () => void; }[] = [];
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(private callback: IntersectionObserverCallback, private options: IntersectionObserverInit = {}) {}
      observe(target: Element) {
        observers.push({ target, root: this.options.root, margin: this.options.rootMargin, notify: () => this.callback([{ isIntersecting: true, target } as unknown as IntersectionObserverEntry], this as unknown as IntersectionObserver) });
      }
      unobserve() {}
      disconnect() {}
    },
  );
  const scrolls = document.head.appendChild(document.createElement('style'));
  scrolls.textContent = '.compilation-book { overflow-y: auto; }';
  const loadMore = vi.fn();
  laneOverride.current = { notes: [noteA] as never, loading: false, error: '', hasMore: true, loadingMore: false, loadMore };
  const dynamic: CompilationRow = { id: 'live', path: 'notes/nb1/live.compilation.yml', name: 'Live', view: 'book', notebookId: 'nb1', kind: 'dynamic', source: { kind: 'tag', tag: 'clue', notebookId: 'nb1' }, sort: { field: 'title', order: 'asc' } };
  try {
    render(book({ row: dynamic }), { wrapper });
    const sentinel = await waitFor(() => observers.find(observer => observer.target.matches('.screen-lane-sentinel'))!);
    expect(sentinel.root).toBe(document.querySelector('.compilation-book'));
    expect(sentinel.margin).toBe('200% 200% 200% 200%');
    expect(loadMore).not.toHaveBeenCalled();
    sentinel.notify();
    expect(loadMore).toHaveBeenCalledTimes(1);
  } finally {
    scrolls.remove();
  }
});

it('moves the contents into a drawer behind a Contents button: choosing an entry closes it and jumps, Escape or the close button returns focus', async () => {
  render(book(), { wrapper });
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Chapter One' })).toBeInTheDocument());
  const open = screen.getByRole('button', { name: 'Show contents' });
  fireEvent.click(open);
  const drawer = screen.getByRole('dialog', { name: 'Contents' });
  expect(within(drawer).getByRole('button', { name: 'Close contents' })).toHaveFocus();
  fireEvent.click(within(drawer).getByRole('button', { name: /A talk/ }));
  expect(screen.queryByRole('dialog', { name: 'Contents' })).not.toBeInTheDocument();
  expect(within(chapters()[2]).getByRole('heading', { level: 2 })).toHaveFocus();

  fireEvent.click(open);
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  expect(screen.queryByRole('dialog', { name: 'Contents' })).not.toBeInTheDocument();
  expect(open).toHaveFocus();

  fireEvent.click(open);
  fireEvent.click(screen.getByRole('button', { name: 'Close contents' }));
  expect(screen.queryByRole('dialog', { name: 'Contents' })).not.toBeInTheDocument();
  expect(open).toHaveFocus();

  fireEvent.click(open);
  fireEvent.click(screen.getByTestId('book-drawer-backdrop'));
  expect(screen.queryByRole('dialog', { name: 'Contents' })).not.toBeInTheDocument();
  expect(open).toHaveFocus();
});

/** The Notes page's side of the list column, and a book in a Focus pane beside it. */
function ColumnPage({ available = true, active = true, inPane = true, folded = false, bookRow = row, writable = false, mount = 0 }: { available?: boolean; active?: boolean; inPane?: boolean; /** The column is folded to its dots, as the Notes page does at the Focus's top left. */ folded?: boolean; bookRow?: CompilationRow; writable?: boolean; /** A new value mounts the book afresh, as a notebook switch rebuilds the Focus. */ mount?: number; }) {
  const column = useBookColumn(available);
  const dots = folded && column.book ? column.book.dots : null;
  const body = folded ? dots && createElement(FoldedBookDots, dots) : column.book && createElement(Fragment, null, createElement('button', { type: 'button', onClick: column.book.onClose }, 'Close contents'), createElement('div', { ref: column.contentsRef }));
  // The notebooks column beside the list: picking a notebook, folder, outlines or compilations there.
  const tree = createElement('button', { type: 'button', onClick: column.showNotes }, 'Pick a folder');
  return createElement(BookColumnProvider, { value: column.value }, tree, createElement('aside', { 'aria-label': 'List column', 'data-title': column.book?.title ?? '', 'data-showing': column.book ? 'contents' : '' }, body), createElement(Fragment, { key: mount }, book({ row: bookRow, focusPane: inPane ? { active } : undefined, readOnly: !writable, onAdd: () => {} })));
}
const listColumn = () => screen.getByRole('complementary', { name: 'List column' });

// Boss: a book open in the Focus puts its contents in the list column instead of a second list inside the book; the column folds as the list does.
it('puts the contents of the book in the active pane in the list column, named after the book, and takes the whole width', async () => {
  render(createElement(ColumnPage), { wrapper });
  await waitFor(() => expect(within(listColumn()).getByRole('navigation', { name: 'Contents' })).toBeInTheDocument());
  expect(listColumn()).toHaveAttribute('data-title', 'Reading');
  expect(screen.getAllByRole('navigation', { name: 'Contents' })).toHaveLength(1);
  expect(document.querySelector('.compilation-book-view')).toHaveAttribute('data-contents', 'column');
  expect(screen.queryByRole('button', { name: 'Show contents' })).not.toBeInTheDocument();
  // The column's entries still jump within the book.
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Chapter One' })).toBeInTheDocument());
  const heading = within(chapters()[2]).getByRole('heading', { level: 2 });
  fireEvent.click(within(listColumn()).getByRole('button', { name: /A talk/ }));
  expect(heading).toHaveFocus();
});

// Owner report (0.51.0): the column's 目錄｜筆記 switch was a trap. ✕ in the column always gets back to the note list; the book's own Contents
// button puts the contents back in the column.
it('closes the contents for the note list from the column, brings them back from the book, and opens on them again when the book becomes active again', async () => {
  const view = render(createElement(ColumnPage), { wrapper });
  await waitFor(() => expect(within(listColumn()).getByRole('navigation', { name: 'Contents' })).toBeInTheDocument());
  expect(screen.queryByRole('button', { name: 'Show contents' })).not.toBeInTheDocument();
  fireEvent.click(within(listColumn()).getByRole('button', { name: 'Close contents' }));
  await waitFor(() => expect(listColumn()).toHaveAttribute('data-showing', ''));
  expect(screen.queryByRole('navigation', { name: 'Contents' })).not.toBeInTheDocument();
  expect(document.querySelector('.compilation-book-view')).toHaveAttribute('data-contents', 'released');
  fireEvent.click(screen.getByRole('button', { name: 'Show contents' }));
  await waitFor(() => expect(within(listColumn()).getByRole('navigation', { name: 'Contents' })).toBeInTheDocument());
  expect(screen.queryByRole('dialog', { name: 'Contents' })).not.toBeInTheDocument();
  fireEvent.click(within(listColumn()).getByRole('button', { name: 'Close contents' }));
  await waitFor(() => expect(listColumn()).toHaveAttribute('data-showing', ''));
  view.rerender(createElement(ColumnPage, { active: false }));
  expect(listColumn()).toHaveAttribute('data-showing', '');
  view.rerender(createElement(ColumnPage));
  await waitFor(() => expect(listColumn()).toHaveAttribute('data-showing', 'contents'));
  expect(within(listColumn()).getByRole('navigation', { name: 'Contents' })).toBeInTheDocument();
});

// Owner report (0.55.1): with a book's contents in the list column, picking a folder in the tree left the column on the contents, and
// picking a notebook brought them back as the Focus rebuilt the book. A pick shows that list's notes, the book staying open in its pane,
// until the person asks for the contents from the book.
it('shows the note list when the person picks a notebook or folder, and keeps it while the pick rebuilds the book', async () => {
  const view = render(createElement(ColumnPage), { wrapper });
  await waitFor(() => expect(within(listColumn()).getByRole('navigation', { name: 'Contents' })).toBeInTheDocument());
  fireEvent.click(screen.getByRole('button', { name: 'Pick a folder' }));
  await waitFor(() => expect(listColumn()).toHaveAttribute('data-showing', ''));
  expect(document.querySelector('.compilation-book-view')).toHaveAttribute('data-contents', 'released');
  // A notebook pick rebuilds the Focus, mounting the same book again: the column stays on the notes.
  view.rerender(createElement(ColumnPage, { mount: 1 }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Show contents' })).toBeInTheDocument());
  expect(listColumn()).toHaveAttribute('data-showing', '');
  expect(document.querySelector('.compilation-book-view')).toHaveAttribute('data-contents', 'released');
  // The book's own Contents button brings them back; a pick puts them away again.
  fireEvent.click(screen.getByRole('button', { name: 'Show contents' }));
  await waitFor(() => expect(listColumn()).toHaveAttribute('data-showing', 'contents'));
  fireEvent.click(screen.getByRole('button', { name: 'Pick a folder' }));
  await waitFor(() => expect(listColumn()).toHaveAttribute('data-showing', ''));
  // Another book taking the active pane opens on its own contents.
  view.rerender(createElement(ColumnPage, { mount: 2, bookRow: { ...row, id: 'other', path: 'notes/nb1/other.compilation.yml', name: 'Other' } }));
  await waitFor(() => expect(listColumn()).toHaveAttribute('data-showing', 'contents'));
  expect(listColumn()).toHaveAttribute('data-title', 'Other');
});

// Owner decision A1 (2026-11-29): the list's controls go with the list. On the Notes page the list column holds the contents, so the
// status, 「＋ 加入」 and the list's ⋯ sit there under its header, before the contents; nothing of them stays in the book's header.
it('puts the list controls in the list column with the contents, before them, and none in the book', async () => {
  render(createElement(ColumnPage, { writable: true }), { wrapper });
  const contents = await within(listColumn()).findByRole('navigation', { name: 'Contents' });
  const controls = within(listColumn()).getByRole('group', { name: 'List controls: Reading' });
  expect(controls.nextElementSibling).toBe(contents);
  expect(within(controls).getAllByRole('button').map(button => button.getAttribute('aria-label') ?? button.textContent)).toEqual(['Status: All', 'Add item: Reading']);
  expect(screen.getAllByRole('group', { name: /^List controls/ })).toHaveLength(1);
  expect(document.querySelector('.screen-lane-header .compilation-list-button')).toBeNull();
});

// Owner decision C1: folded, the list column keeps its expand button and dots; the list's controls fold away with the list, and the book
// gains no button for them.
it('folds the list controls away with the list column, leaving nothing of them in the book', async () => {
  render(createElement(ColumnPage, { writable: true, folded: true }), { wrapper });
  await waitFor(() => expect(within(listColumn()).getByRole('list', { name: 'Sections of the book' })).toBeInTheDocument());
  expect(screen.queryByRole('group', { name: /^List controls/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Show contents' })).not.toBeInTheDocument();
});

// Owner decision B1: a book in a Focus tab opens its contents from the first button of its title row; the drawer is headed as the list
// column is, with the list's controls under its name.
it('opens the contents of a book in a tab from the first button of its title row, the drawer headed by the name, count and list controls', async () => {
  render(createElement(ColumnPage, { active: false, writable: true }), { wrapper });
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Chapter One' })).toBeInTheDocument());
  const title = document.querySelector<HTMLElement>('.screen-lane-heading')!;
  expect(title.querySelector('button')).toBe(within(title).getByRole('button', { name: 'Show contents' }));
  fireEvent.click(within(title).getByRole('button', { name: 'Show contents' }));
  const drawer = screen.getByRole('dialog', { name: 'Contents' });
  expect(within(drawer).getByRole('heading', { name: /^Reading/ })).toHaveTextContent('Reading3 items');
  const controls = within(drawer).getByRole('group', { name: 'List controls: Reading' });
  expect(controls.nextElementSibling).toBe(within(drawer).getByRole('navigation', { name: 'Contents' }));
});

// Owner decision P1/P2: on a phone the title row has no room for the 目錄 button, so it stays in the book's bar with Continuous/Paged; its
// drawer is headed as on a desktop, the list's controls under the name.
it('keeps the contents button in the book bar on a phone, and its drawer headed with the list controls (phone)', async () => {
  phone();
  render(book({ readOnly: false }), { wrapper });
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Chapter One' })).toBeInTheDocument());
  expect(document.querySelector('.screen-lane-heading .compilation-list-button')).toBeNull();
  const bar = document.querySelector<HTMLElement>('.compilation-book-bar')!;
  expect(within(bar).getByRole('group', { name: 'Reading mode' })).toBeInTheDocument();
  fireEvent.click(within(bar).getByRole('button', { name: 'Show contents' }));
  const drawer = screen.getByRole('dialog', { name: 'Contents' });
  expect(within(drawer).getByRole('heading', { name: /^Reading/ })).toBeInTheDocument();
  expect(within(drawer).getByRole('group', { name: 'List controls: Reading' })).toBeInTheDocument();
  expect(within(document.querySelector<HTMLElement>('.screen-lane-heading')!).getByRole('combobox', { name: 'Display: Reading' })).toBeInTheDocument();
});

it('opens the contents of a book in another pane as a drawer, so its width stays when its pane becomes active', async () => {
  render(createElement(ColumnPage, { active: false }), { wrapper });
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Chapter One' })).toBeInTheDocument());
  expect(listColumn()).toHaveAttribute('data-showing', '');
  expect(screen.queryByRole('navigation', { name: 'Contents' })).not.toBeInTheDocument();
  expect(document.querySelector('.compilation-book-view')).toHaveAttribute('data-contents', 'drawer');
  fireEvent.click(screen.getByRole('button', { name: 'Show contents' }));
  expect(within(screen.getByRole('dialog', { name: 'Contents' })).getByRole('navigation', { name: 'Contents' })).toBeInTheDocument();
});

it('keeps its contents beside it where the page has no list column to give, and outside a Focus pane', async () => {
  for (const props of [{ available: false }, { inPane: false }]) {
    const view = render(createElement(ColumnPage, props), { wrapper });
    await waitFor(() => expect(screen.getByRole('navigation', { name: 'Contents' })).toBeInTheDocument());
    expect(within(listColumn()).queryByRole('navigation')).not.toBeInTheDocument();
    expect(document.querySelector('.compilation-book-view')).not.toHaveAttribute('data-contents');
    view.unmount();
  }
});

it('keeps a section editing, and every chapter as a note, when its note drops out of the loaded notes while it edits (E11) (phone)', async () => {
  phone();
  const noteB = { ...noteA, id: 'notes/nb1/b.md', path: 'notes/nb1/b.md', title: 'Note B', content: '# Chapter Two\n\nThe body of note B.' };
  const pair: CompilationRow = { ...row, items: [{ id: 'item-1', kind: 'note', notebookId: 'nb1', path: 'notes/nb1/a.md' }, { id: 'item-2', kind: 'note', notebookId: 'nb1', path: 'notes/nb1/b.md' }] };
  const lane = (notes: unknown[]) => ({ notes: notes as never, loading: false, error: '', hasMore: false, loadingMore: false, loadMore: () => {} });
  laneOverride.current = lane([noteA, noteB]);
  const { rerender } = render(book({ row: pair, readOnly: false }), { wrapper });
  await editNote('Note A');
  await waitFor(() => expect(chapters()[0]).toHaveAttribute('data-editing'));
  // A page of the dynamic list moves on and takes the edited note and its neighbour out of what is loaded.
  laneOverride.current = lane([]);
  rerender(book({ row: pair, readOnly: false }));
  expect(chapters()[0]).toHaveAttribute('data-editing');
  expect(within(chapters()[0]).getByLabelText('Note content')).toBeInTheDocument();
  expect(screen.queryByText('This item may have moved or been deleted.')).not.toBeInTheDocument();
  expect(chapters().map(chapter => within(chapter).getByRole('heading', { level: 2 }).textContent)).toEqual(['Editing notes/nb1/a.md', 'Note B']);
  fireEvent.click(screen.getByRole('button', { name: /^Finish editing/ }));
  await waitFor(() => expect(chapters()[0]).not.toHaveAttribute('data-editing'));
  // With editing over, the live notes apply again.
  await waitFor(() => expect(screen.getAllByText('This item may have moved or been deleted.')).toHaveLength(2));
});

const pager = (name = 'Pages') => screen.getByRole('navigation', { name });
const next = (name?: string) => within(pager(name)).getByRole('button', { name: /^Next/ });
const previous = (name?: string) => within(pager(name)).getByRole('button', { name: /^Previous/ });
/** What a page or a part shows, by its first heading (a note page's is out of sight). */
const titleOf = (section: HTMLElement) => within(section).getAllByRole('heading')[0].textContent;
const pageTitle = () => chapters().map(titleOf);
/** A note section's title as the note has it: a page turn focuses the section's heading, so its editor mounts and the heading follows the editor's title. */
const plain = (title: string | null) => title?.replace(/^Editing notes\/nb1\/(\w)\.md$/, (_, letter: string) => `Note ${letter.toUpperCase()}`) ?? null;
const plainTitle = () => pageTitle().map(plain);
const contentsButtons = () => within(screen.getByRole('navigation', { name: 'Contents' })).getAllByRole('button').filter(button => button.classList.contains('compilation-book-jump'));
const touch = (element: Element, type: 'touchStart' | 'touchEnd', x: number, y = 100) => fireEvent[type](element, type === 'touchStart' ? { touches: [{ clientX: x, clientY: y }] } : { changedTouches: [{ clientX: x, clientY: y }], touches: [] });
const noteB = { ...noteA, id: 'notes/nb1/b.md', path: 'notes/nb1/b.md', title: 'Note B', content: '# Chapter Two\n\nThe body of note B.' };
const pairRow: CompilationRow = { ...row, items: [{ id: 'item-1', kind: 'note', notebookId: 'nb1', path: 'notes/nb1/a.md' }, { id: 'item-2', kind: 'note', notebookId: 'nb1', path: 'notes/nb1/b.md' }] };
const lane = (notes: unknown[], more: Partial<{ hasMore: boolean; loadingMore: boolean; loadMore: () => void; }> = {}) => ({ notes: notes as never, loading: false, error: '', hasMore: false, loadingMore: false, loadMore: () => {}, ...more });

it('reads continuously until this device picks paging, and keeps the choice in the browser without writing the compilation', async () => {
  const onView = vi.fn();
  render(book({ onView }), { wrapper });
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Chapter One' })).toBeInTheDocument());
  expect(chapters()).toHaveLength(3);
  expect(screen.queryByRole('navigation', { name: 'Pages' })).not.toBeInTheDocument();
  const modes = screen.getByRole('group', { name: 'Reading mode' });
  expect(within(modes).getByRole('button', { name: 'Continuous' })).toHaveAttribute('aria-pressed', 'true');
  const calls = vi.mocked(fetch).mock.calls.length;
  // At the top of the book the first chapter is the one in view, which paged opens on.
  chapters().forEach((chapter, index) => {
    within(chapter).getByRole('heading', { level: 2 }).getBoundingClientRect = () => ({ top: index * 900 }) as DOMRect;
  });
  act(() => void document.querySelector('.compilation-book')!.dispatchEvent(new Event('scroll')));
  await waitFor(() => expect(contentsButtons()[0]).toHaveAttribute('aria-current', 'location'));
  fireEvent.click(within(modes).getByRole('button', { name: 'Paged' }));
  await waitFor(() => expect(within(screen.getByRole('group', { name: 'Reading mode' })).getByRole('button', { name: 'Paged' })).toHaveAttribute('aria-pressed', 'true'));
  expect(localStorage.getItem(BOOK_READING_STORAGE_KEY)).toBe('paged');
  expect(pageTitle()).toEqual(['Note A']);
  // Nothing was sent to the server and the compilation file was not touched.
  expect(onView).not.toHaveBeenCalled();
  expect(vi.mocked(fetch).mock.calls.slice(calls).filter(([, init]) => init?.method && init.method !== 'GET')).toEqual([]);
  // A reload on this device opens paged.
  cleanup();
  resetBookReadingMode();
  render(book(), { wrapper });
  await screen.findByRole('navigation', { name: 'Pages' });
  expect(chapters()).toHaveLength(1);
});

// Owner (2026-11-29): 「我現在切換成分頁，一次應該就只看一篇。這樣的話分頁模式就不需要有頁 container。讀到最後再出現上下頁的切換，和一般文件一樣」.
it('shows one note per page as a Focus pane shows it, with no section frame, and ends the page with Previous and Next named by their titles, disabled at the ends', async () => {
  writeBookReadingMode('paged');
  nearSlots.all = true;
  render(book(), { wrapper });
  await waitFor(() => expect(plainTitle()).toEqual(['Note A']));
  const page = chapters()[0];
  expect(page).toHaveAttribute('data-page');
  // No section heading row: the page has the Focus pane's title row instead, its title text and no button.
  expect(page.querySelector('.compilation-book-heading-row')).toBeNull();
  expect(within(within(page).getByRole('heading', { level: 2 })).queryByRole('button')).not.toBeInTheDocument();
  // The note's editor is a Focus pane's, not a section's continuous one.
  await waitFor(() => expect(continuity.get('notes/nb1/a.md')).toBe(false));
  // The turn ends the page, after the note, with no page count.
  const body = document.querySelector<HTMLElement>('.compilation-book')!;
  expect(body.lastElementChild).toBe(pager());
  expect(within(pager()).queryByRole('status')).toBeNull();
  expect(previous()).toBeDisabled();
  expect(next()).toHaveTextContent('Nextgone.md');
  body.scrollTop = 400;
  fireEvent.click(next());
  await waitFor(() => expect(pageTitle()).toEqual(['gone.md']));
  expect(body.scrollTop).toBe(0);
  expect(within(chapters()[0]).getByRole('heading', { level: 2 })).toHaveFocus();
  expect(previous()).toHaveTextContent('PreviousNote A');
  expect(next()).toHaveTextContent('NextA talk');
  fireEvent.click(next());
  await waitFor(() => expect(pageTitle()).toEqual(['A talk']));
  expect(next()).toBeDisabled();
  expect(next()).toHaveTextContent(/^Next$/);
  fireEvent.click(previous());
  await waitFor(() => expect(pageTitle()).toEqual(['gone.md']));
});

it("highlights the page's chapter in the contents and goes to a page from the contents list and the drawer", async () => {
  writeBookReadingMode('paged');
  render(book(), { wrapper });
  await waitFor(() => expect(pageTitle()).toEqual(['Note A']));
  const current = () => contentsButtons().filter(entry => entry.getAttribute('aria-current') === 'location').map(entry => entry.textContent);
  expect(current()).toEqual(['Note A']);
  fireEvent.click(contentsButtons()[2]);
  await waitFor(() => expect(pageTitle()).toEqual(['A talk']));
  expect(current()).toEqual(['A talk']);
  fireEvent.click(screen.getByRole('button', { name: 'Show contents' }));
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Contents' })).getByRole('button', { name: /gone\.md/ }));
  await waitFor(() => expect(pageTitle()).toEqual(['gone.md']));
  expect(screen.queryByRole('dialog', { name: 'Contents' })).not.toBeInTheDocument();
  expect(current()).toEqual(['gone.md']);
});

it('turns the page with ← and →, but not from an editor, an input, a dialog, or with a modifier (phone)', async () => {
  phone();
  writeBookReadingMode('paged');
  laneOverride.current = lane([noteA, noteB]);
  render(book({ row: pairRow, readOnly: false }), { wrapper });
  await waitFor(() => expect(pageTitle()).toEqual(['Note A']));
  const outside = document.body.appendChild(document.createElement('input'));
  fireEvent.keyDown(outside, { key: 'ArrowRight' });
  fireEvent.keyDown(document.body, { key: 'ArrowRight', altKey: true });
  fireEvent.keyDown(document.body, { key: 'ArrowRight', isComposing: true });
  expect(pageTitle()).toEqual(['Note A']);
  // The contents drawer is a dialog over the book.
  await editNote('Note A');
  const editor = await screen.findByLabelText('Note content');
  fireEvent.keyDown(editor, { key: 'ArrowRight' });
  expect(pageTitle()).toEqual(['Editing notes/nb1/a.md']);
  fireEvent.click(screen.getByRole('button', { name: /^Finish editing/ }));
  await waitFor(() => expect(chapters()[0]).not.toHaveAttribute('data-editing'));
  fireEvent.click(screen.getByRole('button', { name: 'Show contents' }));
  fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
  expect(pageTitle()).toEqual(['Note A']);
  fireEvent.click(screen.getByRole('button', { name: 'Close contents' }));
  fireEvent.keyDown(document.body, { key: 'ArrowRight' });
  await waitFor(() => expect(pageTitle()).toEqual(['Note B']));
  fireEvent.keyDown(chapters()[0], { key: 'ArrowLeft' });
  await waitFor(() => expect(pageTitle()).toEqual(['Note A']));
  outside.remove();
});

it('turns the page with a horizontal swipe on the body, but not a vertical scroll, a text selection or a section being edited (phone)', async () => {
  phone();
  writeBookReadingMode('paged');
  laneOverride.current = lane([noteA, noteB]);
  render(book({ row: pairRow, readOnly: false }), { wrapper });
  await waitFor(() => expect(pageTitle()).toEqual(['Note A']));
  const body = document.querySelector<HTMLElement>('.compilation-book')!;
  touch(body, 'touchStart', 300, 100);
  touch(body, 'touchEnd', 290, 400);
  touch(body, 'touchStart', 300, 100);
  touch(body, 'touchEnd', 280, 100);
  expect(pageTitle()).toEqual(['Note A']);
  const selection = vi.spyOn(window, 'getSelection').mockReturnValue({ isCollapsed: false, toString: () => 'text' } as Selection);
  touch(body, 'touchStart', 300, 100);
  touch(body, 'touchEnd', 100, 110);
  expect(pageTitle()).toEqual(['Note A']);
  selection.mockRestore();
  await editNote('Note A');
  await waitFor(() => expect(chapters()[0]).toHaveAttribute('data-editing'));
  touch(await screen.findByLabelText('Note content'), 'touchStart', 300, 100);
  touch(body, 'touchEnd', 100, 110);
  expect(pageTitle()).toEqual(['Editing notes/nb1/a.md']);
  fireEvent.click(screen.getByRole('button', { name: /^Finish editing/ }));
  await waitFor(() => expect(chapters()[0]).not.toHaveAttribute('data-editing'));
  touch(body, 'touchStart', 300, 100);
  touch(body, 'touchEnd', 100, 110);
  await waitFor(() => expect(pageTitle()).toEqual(['Note B']));
  touch(body, 'touchStart', 100, 100);
  touch(body, 'touchEnd', 300, 90);
  await waitFor(() => expect(pageTitle()).toEqual(['Note A']));
});

it('saves a section that edits before leaving its page, and stays with its notice when the save fails (P5) (phone)', async () => {
  phone();
  writeBookReadingMode('paged');
  laneOverride.current = lane([noteA, noteB]);
  render(book({ row: pairRow, readOnly: false }), { wrapper });
  await editNote('Note A');
  await waitFor(() => expect(chapters()[0]).toHaveAttribute('data-editing'));
  flushEditors.mockResolvedValueOnce(false);
  fireEvent.click(next());
  await waitFor(() => expect(flushEditors).toHaveBeenCalledWith(['nb1:notes/nb1/a.md']));
  await act(async () => {});
  expect(pageTitle()).toEqual(['Editing notes/nb1/a.md']);
  expect(chapters()[0]).toHaveAttribute('data-editing');
  flushEditors.mockResolvedValue(true);
  fireEvent.click(next());
  await waitFor(() => expect(pageTitle()).toEqual(['Note B']));
  expect(flushEditors).toHaveBeenCalledTimes(2);
  expect(screen.queryByLabelText('Note content')).not.toBeInTheDocument();
});

it('loads the next batch of a dynamic compilation at the last loaded page, and keeps Next available until nothing is left (P6)', async () => {
  writeBookReadingMode('paged');
  const loadMore = vi.fn();
  laneOverride.current = lane([noteA], { hasMore: true, loadMore });
  const { rerender } = render(book(), { wrapper });
  await waitFor(() => expect(pageTitle()).toEqual(['Note A']));
  expect(loadMore).not.toHaveBeenCalled();
  expect(next()).toHaveTextContent('Nextgone.md');
  fireEvent.click(next());
  await waitFor(() => expect(pageTitle()).toEqual(['gone.md']));
  fireEvent.click(next());
  await waitFor(() => expect(pageTitle()).toEqual(['A talk']));
  // The last loaded page asks for the next batch, and Next stays available because more is coming.
  await waitFor(() => expect(loadMore).toHaveBeenCalledTimes(1));
  expect(next()).toBeEnabled();
  // While the batch loads, Next waits.
  laneOverride.current = lane([noteA], { hasMore: true, loadingMore: true, loadMore });
  rerender(book());
  expect(next()).toBeDisabled();
  // The batch arrives and Next goes on into it.
  const longer: CompilationRow = { ...row, items: [...(row as Extract<CompilationRow, { kind: 'custom'; }>).items, { id: 'item-4', kind: 'note', notebookId: 'nb1', path: 'notes/nb1/b.md' }] };
  laneOverride.current = lane([noteA, noteB], { hasMore: true, loadMore });
  rerender(book({ row: longer }));
  expect(next()).toHaveTextContent('NextNote B');
  fireEvent.click(next());
  await waitFor(() => expect(pageTitle()).toEqual(['Note B']));
  // Nothing is left: the last page ends the book.
  laneOverride.current = lane([noteA, noteB], { hasMore: false, loadMore });
  rerender(book({ row: longer }));
  expect(next()).toBeDisabled();
});

it('keeps the reader at the same chapter when the mode changes (P7)', async () => {
  laneOverride.current = lane([noteA, noteB]);
  render(book({ row: pairRow }), { wrapper });
  await waitFor(() => expect(chapters()).toHaveLength(2));
  const body = document.querySelector<HTMLElement>('.compilation-book')!;
  body.getBoundingClientRect = () => ({ top: 0 }) as DOMRect;
  Object.defineProperty(body, 'clientHeight', { value: 800, configurable: true });
  Object.defineProperty(body, 'scrollHeight', { value: 3000, configurable: true });
  chapters().forEach((chapter, index) => {
    within(chapter).getByRole('heading', { level: 2 }).getBoundingClientRect = () => ({ top: [-2000, 120][index] }) as DOMRect;
  });
  act(() => void body.dispatchEvent(new Event('scroll')));
  await waitFor(() => expect(contentsButtons().filter(entry => entry.getAttribute('aria-current')).map(entry => entry.textContent)).toEqual(['Note B']));
  // Continuous with Note B in view opens paged on Note B.
  fireEvent.click(screen.getByRole('button', { name: 'Paged' }));
  await waitFor(() => expect(pageTitle()).toEqual(['Note B']));
  // Back to continuous scrolls to Note B at once, not smoothly.
  vi.mocked(body.scrollTo).mockClear();
  fireEvent.click(screen.getByRole('button', { name: 'Continuous' }));
  await waitFor(() => expect(chapters()).toHaveLength(2));
  await waitFor(() => expect(body.scrollTo).toHaveBeenCalledWith(expect.objectContaining({ behavior: 'auto' })));
  expect(localStorage.getItem(BOOK_READING_STORAGE_KEY)).toBe('continuous');
});

it('opens paged on the chapter that edits without remounting its editor, so nothing typed is lost (P7) (phone)', async () => {
  phone();
  laneOverride.current = lane([noteA, noteB]);
  render(book({ row: pairRow, readOnly: false }), { wrapper });
  await readingOf('Note B');
  // The reader has scrolled to Note A, but it is Note B that edits.
  const body = document.querySelector<HTMLElement>('.compilation-book')!;
  body.getBoundingClientRect = () => ({ top: 0 }) as DOMRect;
  Object.defineProperty(body, 'clientHeight', { value: 800, configurable: true });
  Object.defineProperty(body, 'scrollHeight', { value: 3000, configurable: true });
  chapters().forEach((chapter, index) => {
    within(chapter).getByRole('heading', { level: 2 }).getBoundingClientRect = () => ({ top: [100, 900][index] }) as DOMRect;
  });
  act(() => void body.dispatchEvent(new Event('scroll')));
  await waitFor(() => expect(contentsButtons().filter(entry => entry.getAttribute('aria-current')).map(entry => entry.textContent)).toEqual(['Note A']));
  await editNote('Note B');
  const editor = await screen.findByLabelText('Note content');
  fireEvent.change(editor, { target: { value: 'typed and not yet saved' } });
  const toggle = screen.getByRole('button', { name: 'Paged' });
  toggle.focus();
  fireEvent.click(toggle);
  await waitFor(() => expect(chapters()).toHaveLength(1));
  expect(chapters()[0]).toHaveAttribute('data-editing');
  expect(pageTitle()).toEqual(['Editing notes/nb1/b.md']);
  // The same editor, with its text, and the focus still on the button that was pressed.
  expect(screen.getByLabelText('Note content')).toBe(editor);
  expect(editor).toHaveValue('typed and not yet saved');
  expect(toggle).toHaveFocus();
});

// Coordinator review of b7619978: paged showed no title at all, so only the contents said which note was open.
it("heads a note page with the Focus pane's title row: the note's title as its editor names it, and its status read only", async () => {
  writeBookReadingMode('paged');
  nearSlots.all = true;
  laneOverride.current = lane([{ ...noteA, status: 'todo' }, noteB]);
  render(book({ row: pairRow }), { wrapper });
  await waitFor(() => expect(plainTitle()).toEqual(['Note A']));
  const head = chapters()[0].querySelector<HTMLElement>('.compilation-book-page-head')!;
  expect(head).toBeInTheDocument();
  expect(head).toHaveClass('border-b', 'bg-sidebar/60');
  // The heading is the row's own, visible, and follows the editor's title.
  const heading = within(head).getByRole('heading', { level: 2 });
  await waitFor(() => expect(heading).toHaveTextContent('Editing notes/nb1/a.md'));
  expect(heading).toHaveAttribute('data-book-anchor', 'chapter:item-1');
  expect(within(head).getByRole('combobox', { name: 'Status' })).toBeDisabled();
  fireEvent.click(next());
  await waitFor(() => expect(plainTitle()).toEqual(['Note B']));
  expect(within(chapters()[0].querySelector<HTMLElement>('.compilation-book-page-head')!).queryByRole('combobox')).toBeNull();
});

it("pages a folder's notes one by one, each a page of its own without the folder's frame", async () => {
  writeBookReadingMode('paged');
  const mixed: CompilationRow = { ...row, items: [{ id: 'folder-1', kind: 'folder', notebookId: 'nb1', path: 'notes/nb1/sub' }, { id: 'item-3', kind: 'youtube', videoId: 'dQw4w9WgXcQ', start: 0, title: 'A talk' }] };
  render(book({ row: mixed }), { wrapper });
  await waitFor(() => expect(plainTitle()).toEqual(['Note A']));
  expect(chapters()[0]).toHaveAttribute('data-page');
  expect(screen.queryByRole('heading', { name: 'sub' })).not.toBeInTheDocument();
  expect(previous()).toBeDisabled();
  fireEvent.click(next());
  await waitFor(() => expect(pageTitle()).toEqual(['A talk']));
  expect(previous()).toHaveTextContent('PreviousNote A');
});

it("keeps a folder's notes in the contents while the book is on another page, and a click on one goes to its page and section", async () => {
  writeBookReadingMode('paged');
  const mixed: CompilationRow = { ...row, items: [{ id: 'folder-1', kind: 'folder', notebookId: 'nb1', path: 'notes/nb1/sub' }, { id: 'item-3', kind: 'youtube', videoId: 'dQw4w9WgXcQ', start: 0, title: 'A talk' }] };
  render(book({ row: mixed }), { wrapper });
  await waitFor(() => expect(plainTitle()).toEqual(['Note A']));
  await waitFor(() => expect(contentsButtons().map(entry => entry.textContent)).toEqual(['sub', 'Note A', 'A talk']));
  fireEvent.click(next());
  await waitFor(() => expect(pageTitle()).toEqual(['A talk']));
  expect(contentsButtons().map(entry => entry.textContent)).toEqual(['sub', 'Note A', 'A talk']);
  fireEvent.click(contentsButtons()[1]);
  await waitFor(() => expect(plainTitle()).toEqual(['Note A']));
  // The contents' jump focuses the note section's editor, as a click in it would.
  await waitFor(() => expect(within(chapters()[0]).getByLabelText('Note content')).toHaveFocus());
});

it('turns one page for two quick presses of Next while the section that edits is still saving (P5) (phone)', async () => {
  phone();
  writeBookReadingMode('paged');
  render(book({ readOnly: false }), { wrapper });
  await editNote('Note A');
  await waitFor(() => expect(chapters()[0]).toHaveAttribute('data-editing'));
  let finishSave: (saved: boolean) => void = () => {};
  flushEditors.mockReturnValueOnce(new Promise<boolean>(resolve => void (finishSave = resolve)));
  fireEvent.click(next());
  fireEvent.click(next());
  await act(async () => finishSave(true));
  await waitFor(() => expect(pageTitle()).toEqual(['gone.md']));
  expect(flushEditors).toHaveBeenCalledTimes(1);
});

it('leaves focus on the mode button when the mode changes, in both directions', async () => {
  render(book(), { wrapper });
  await waitFor(() => expect(chapters()).toHaveLength(3));
  const toggle = (name: string) => within(screen.getByRole('group', { name: 'Reading mode' })).getByRole('button', { name });
  toggle('Paged').focus();
  fireEvent.click(toggle('Paged'));
  await screen.findByRole('navigation', { name: 'Pages' });
  expect(toggle('Paged')).toHaveFocus();
  toggle('Continuous').focus();
  fireEvent.click(toggle('Continuous'));
  await waitFor(() => expect(chapters()).toHaveLength(3));
  expect(toggle('Continuous')).toHaveFocus();
});

it('turns only the Book the reader last used when ← or → is pressed with nothing focused', async () => {
  writeBookReadingMode('paged');
  laneOverride.current = lane([noteA, noteB]);
  render(createElement('div', null, book({ row: pairRow }), book({ row: { ...pairRow, id: 'row-2' } })), { wrapper });
  const books = () => [...document.querySelectorAll<HTMLElement>('.compilation-book-view')];
  const pageOf = (view: HTMLElement) => view.querySelector<HTMLElement>('.compilation-book > .compilation-book-section')!;
  const titles = () => books().map(view => plain(titleOf(pageOf(view))));
  await waitFor(() => expect(titles()).toEqual(['Note A', 'Note A']));
  fireEvent.keyDown(document.body, { key: 'ArrowRight' });
  await waitFor(() => expect(titles()).toEqual(['Note B', 'Note A']));
  fireEvent.pointerDown(pageOf(books()[1]));
  fireEvent.keyDown(document.body, { key: 'ArrowRight' });
  await waitFor(() => expect(titles()).toEqual(['Note B', 'Note B']));
  fireEvent.keyDown(document.body, { key: 'ArrowLeft' });
  await waitFor(() => expect(titles()).toEqual(['Note B', 'Note A']));
});

it('lets the contents drawer leave the reader where it opened from when the page cannot turn (phone)', async () => {
  phone();
  writeBookReadingMode('paged');
  render(book({ readOnly: false }), { wrapper });
  await editNote('Note A');
  await waitFor(() => expect(chapters()[0]).toHaveAttribute('data-editing'));
  flushEditors.mockResolvedValueOnce(false);
  const open = screen.getByRole('button', { name: 'Show contents' });
  fireEvent.click(open);
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Contents' })).getByRole('button', { name: 'A talk' }));
  await waitFor(() => expect(flushEditors).toHaveBeenCalled());
  await waitFor(() => expect(open).toHaveFocus());
  expect(chapters()[0]).toHaveAttribute('data-editing');
});

it('leaves ← and → to a wide code block the reader clicked, though the click leaves focus on the page', async () => {
  writeBookReadingMode('paged');
  render(book(), { wrapper });
  await waitFor(() => expect(pageTitle()).toEqual(['Note A']));
  const block = document.createElement('pre');
  block.style.overflowX = 'auto';
  Object.defineProperty(block, 'scrollWidth', { value: 900, configurable: true });
  Object.defineProperty(block, 'clientWidth', { value: 300, configurable: true });
  chapters()[0].appendChild(block);
  fireEvent.pointerDown(block);
  fireEvent.keyDown(document.body, { key: 'ArrowRight' });
  expect(pageTitle()).toEqual(['Note A']);
  fireEvent.pointerDown(chapters()[0]);
  fireEvent.keyDown(document.body, { key: 'ArrowRight' });
  await waitFor(() => expect(pageTitle()).toEqual(['gone.md']));
});

it('hands the arrow keys to a remaining Book when the one the reader used goes away', async () => {
  writeBookReadingMode('paged');
  laneOverride.current = lane([noteA, noteB]);
  const both = (second: boolean) => createElement('div', null, book({ row: pairRow }), second ? book({ row: { ...pairRow, id: 'row-2' } }) : null);
  const { rerender } = render(both(true), { wrapper });
  const books = () => [...document.querySelectorAll<HTMLElement>('.compilation-book-view')];
  await waitFor(() => expect(books()).toHaveLength(2));
  fireEvent.pointerDown(books()[1].querySelector('.compilation-book > .compilation-book-section')!);
  rerender(both(false));
  await waitFor(() => expect(books()).toHaveLength(1));
  fireEvent.keyDown(document.body, { key: 'ArrowRight' });
  await waitFor(() => expect(plain(titleOf(books()[0].querySelector<HTMLElement>('.compilation-book > .compilation-book-section')!))).toBe('Note B'));
});

it('returns to the chapter the page showed, not to one a stale scroll position names, when the mode goes back and forth (P7)', async () => {
  writeBookReadingMode('paged');
  render(book(), { wrapper });
  await waitFor(() => expect(plainTitle()).toEqual(['Note A']));
  fireEvent.click(next());
  await waitFor(() => expect(plainTitle()).toEqual(['gone.md']));
  fireEvent.click(next());
  await waitFor(() => expect(plainTitle()).toEqual(['A talk']));
  fireEvent.click(previous());
  await waitFor(() => expect(plainTitle()).toEqual(['gone.md']));
  fireEvent.click(previous());
  await waitFor(() => expect(plainTitle()).toEqual(['Note A']));
  fireEvent.click(screen.getByRole('button', { name: 'Continuous' }));
  await waitFor(() => expect(chapters()).toHaveLength(3));
  // Nothing scrolled, so the page's chapter is the one in view, whatever the scroll spy last measured.
  fireEvent.click(screen.getByRole('button', { name: 'Paged' }));
  await waitFor(() => expect(chapters()).toHaveLength(1));
  expect(plainTitle()).toEqual(['Note A']);
});

it("stops treating a click in a wide code block as the reader's place once they press anywhere else", async () => {
  writeBookReadingMode('paged');
  render(book(), { wrapper });
  await waitFor(() => expect(pageTitle()).toEqual(['Note A']));
  const block = document.createElement('pre');
  block.style.overflowX = 'auto';
  Object.defineProperty(block, 'scrollWidth', { value: 900, configurable: true });
  Object.defineProperty(block, 'clientWidth', { value: 300, configurable: true });
  chapters()[0].appendChild(block);
  fireEvent.pointerDown(block);
  fireEvent.pointerDown(document.body);
  fireEvent.keyDown(document.body, { key: 'ArrowRight' });
  await waitFor(() => expect(pageTitle()).toEqual(['gone.md']));
});

it('does not take its own jump back to the chapter for the reader scrolling, even when the next chapter is short enough to be in view (P7)', async () => {
  writeBookReadingMode('paged');
  render(book(), { wrapper });
  await waitFor(() => expect(pageTitle()).toEqual(['Note A']));
  const body = document.querySelector<HTMLElement>('.compilation-book')!;
  body.getBoundingClientRect = () => ({ top: 0 }) as DOMRect;
  Object.defineProperty(body, 'clientHeight', { value: 800, configurable: true });
  Object.defineProperty(body, 'scrollHeight', { value: 3000, configurable: true });
  // A real scrollTo moves the position at once and the browser sends its scroll event afterwards.
  body.scrollTo = (({ top }: { top: number; }) => {
    body.scrollTop = top;
    setTimeout(() => body.dispatchEvent(new Event('scroll')), 0);
  }) as typeof body.scrollTo;
  const tops: Record<string, number> = { 'Note A': 40, 'gone.md': 60, 'A talk': 900 };
  const place = () =>
    chapters().forEach(chapter => {
      const heading = within(chapter).queryByRole('heading', { level: 2 });
      if (heading) heading.getBoundingClientRect = () => ({ top: tops[heading.textContent!] ?? 900 }) as DOMRect;
    });
  place();
  fireEvent.click(screen.getByRole('button', { name: 'Continuous' }));
  await waitFor(() => expect(chapters()).toHaveLength(3));
  place();
  await waitFor(() => expect(body.scrollTop).toBe(40));
  await waitFor(() => expect(contentsButtons().filter(entry => entry.getAttribute('aria-current')).map(entry => entry.textContent)).toEqual(['gone.md']));
  // The scroll spy would name the second chapter, which is also in view; the reader never scrolled, so the page's chapter stays.
  fireEvent.click(screen.getByRole('button', { name: 'Paged' }));
  await waitFor(() => expect(chapters()).toHaveLength(1));
  expect(pageTitle()).toEqual(['Note A']);
});

it('does not count scrolling within a page as scrolling the continuous book (P7)', async () => {
  writeBookReadingMode('paged');
  render(book(), { wrapper });
  await waitFor(() => expect(plainTitle()).toEqual(['Note A']));
  fireEvent.click(next());
  await waitFor(() => expect(plainTitle()).toEqual(['gone.md']));
  const body = document.querySelector<HTMLElement>('.compilation-book')!;
  act(() => void body.dispatchEvent(new Event('scroll')));
  // The scroll spy measures the page the reader scrolled in.
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 60));
  });
  fireEvent.click(previous());
  await waitFor(() => expect(plainTitle()).toEqual(['Note A']));
  fireEvent.click(screen.getByRole('button', { name: 'Continuous' }));
  await waitFor(() => expect(chapters()).toHaveLength(3));
  fireEvent.click(screen.getByRole('button', { name: 'Paged' }));
  await waitFor(() => expect(chapters()).toHaveLength(1));
  expect(plainTitle()).toEqual(['Note A']);
});

it("reads a chapter from another notebook of the repository as that notebook's note, editing it under its own key, and shows a path in no notebook as missing (phone)", async () => {
  phone();
  const noteB = { id: 'notes/nb2/b.md', path: 'notes/nb2/b.md', notebookId: 'nb2', title: 'Note B', tags: [], metadata: {}, content: 'The body of note B.' };
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ revision: REVISION, notes: [noteB] }), { headers: { 'Content-Type': 'application/json' } })));
  const cross: CompilationRow = { ...row, items: [{ id: 'b', kind: 'note', notebookId: 'nb2', path: 'notes/nb2/b.md' }, { id: 'lost', kind: 'note', notebookId: 'nb1', path: 'elsewhere/lost.md' }] };
  render(book({ row: cross, readOnly: false, notebooks: [...notebooks, { id: 'nb2', title: 'NB2', root: 'notes/nb2' }] }), { wrapper });
  expect(await screen.findByText('The body of note B.')).toBeInTheDocument();
  expect(within(chapters()[1]).getByText('This item may have moved or been deleted.')).toBeInTheDocument();
  await editNote('Note B');
  await waitFor(() => expect(chapters()[0]).toHaveAttribute('data-editing'));
  expect(editorProps).toHaveBeenCalledWith(expect.objectContaining({ notebookId: 'nb2', path: 'notes/nb2/b.md' }));
  fireEvent.click(screen.getByRole('button', { name: /^Finish editing/ }));
  await waitFor(() => expect(flushEditors).toHaveBeenCalledWith(['nb2:notes/nb2/b.md']));
});

const chapteredRow: CompilationRow = { ...row, items: [{ id: 'item-1', kind: 'note', notebookId: 'nb1', path: 'notes/nb1/a.md' }, { id: 'internal', kind: 'heading', title: 'Internal meetings' }, { id: 'item-2', kind: 'note', notebookId: 'nb1', path: 'notes/nb1/gone.md' }, { id: 'item-3', kind: 'youtube', videoId: 'dQw4w9WgXcQ', start: 0, title: 'A talk' }, { id: 'later', kind: 'heading', title: 'Later' }] };
const levels = () => within(screen.getByRole('navigation', { name: 'Contents' })).getAllByRole('listitem').map(entry => [entry.textContent, entry.getAttribute('data-level')]);

const current = () => contentsButtons().filter(entry => entry.getAttribute('aria-current') === 'location').map(entry => entry.textContent);

it('shows a chapter heading as a level-2 heading with its items one level down, an empty chapter with its notice, and the contents in levels 0 and 1', async () => {
  render(book({ row: chapteredRow }), { wrapper });
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Chapter One' })).toBeInTheDocument());
  expect(levels()).toEqual([['Note A', '0'], ['Internal meetings', '0'], ['gone.md', '1'], ['A talk', '1'], ['Later', '0']]);
  fireEvent.click(next('Sections'));
  await waitFor(() => expect(pageTitle()).toEqual(['Internal meetings']));
  const internal = chapters()[0];
  expect(within(internal).getAllByRole('heading', { level: 3 }).map(heading => heading.textContent)).toEqual(['gone.md', 'A talk']);
  expect(within(internal).getByRole('heading', { level: 2, name: 'Internal meetings' })).toHaveAttribute('data-book-anchor', 'chapter:internal');
  // A heading names nothing to open: its title is text, not a button.
  expect(within(within(internal).getByRole('heading', { level: 2 })).queryByRole('button')).not.toBeInTheDocument();
  fireEvent.click(next('Sections'));
  await waitFor(() => expect(pageTitle()).toEqual(['Later']));
  expect(within(chapters()[0]).getByText('No items in this chapter')).toBeInTheDocument();
});

// Owner (2026-11-29): 「書本模式同一個區塊的閱讀變得好長，導致捲軸的預覽也變得超級長。我在想，分頁和連續捲動，應該是切換區塊階的，只有無區塊的時候才是全書的」.
it('reads continuously one section at a time, the notes before the first heading leading, each ended by the previous and next section named by their titles', async () => {
  render(book({ row: chapteredRow }), { wrapper });
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Chapter One' })).toBeInTheDocument());
  expect(pageTitle()).toEqual(['Note A']);
  expect(screen.queryByRole('heading', { name: 'Internal meetings' })).not.toBeInTheDocument();
  const body = document.querySelector<HTMLElement>('.compilation-book')!;
  expect(body.lastElementChild).toBe(pager('Sections'));
  expect(previous('Sections')).toBeDisabled();
  expect(next('Sections')).toHaveTextContent('Next sectionInternal meetings');
  body.scrollTop = 500;
  fireEvent.click(next('Sections'));
  await waitFor(() => expect(pageTitle()).toEqual(['Internal meetings']));
  expect(body.scrollTop).toBe(0);
  expect(within(chapters()[0]).getByRole('heading', { level: 2 })).toHaveFocus();
  expect(previous('Sections')).toHaveTextContent('Previous sectionNote A');
  expect(next('Sections')).toHaveTextContent('Next sectionLater');
  fireEvent.click(next('Sections'));
  await waitFor(() => expect(pageTitle()).toEqual(['Later']));
  expect(next('Sections')).toBeDisabled();
  fireEvent.click(previous('Sections'));
  await waitFor(() => expect(pageTitle()).toEqual(['Internal meetings']));
});

it('reads a book with no headings whole, with nothing to turn', async () => {
  render(book(), { wrapper });
  await waitFor(() => expect(chapters()).toHaveLength(3));
  expect(screen.queryByRole('navigation', { name: 'Sections' })).not.toBeInTheDocument();
  expect(screen.queryByRole('navigation', { name: 'Pages' })).not.toBeInTheDocument();
});

it('opens the section of a contents entry chosen in another section at that entry, and highlights it', async () => {
  render(book({ row: chapteredRow }), { wrapper });
  await waitFor(() => expect(pageTitle()).toEqual(['Note A']));
  fireEvent.click(contentsButtons().find(entry => entry.textContent === 'A talk')!);
  await waitFor(() => expect(pageTitle()).toEqual(['Internal meetings']));
  await waitFor(() => expect(within(chapters()[0]).getByRole('heading', { level: 3, name: 'A talk' })).toHaveFocus());
  await waitFor(() => expect(current()).toEqual(['A talk']));
  // The drawer's entries do the same.
  fireEvent.click(screen.getByRole('button', { name: 'Show contents' }));
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Contents' })).getByRole('button', { name: 'Note A' }));
  await waitFor(() => expect(pageTitle()).toEqual(['Note A']));
});

it('remembers on this device the section and the page each compilation was read at', async () => {
  render(book({ row: chapteredRow }), { wrapper });
  await waitFor(() => expect(pageTitle()).toEqual(['Note A']));
  fireEvent.click(next('Sections'));
  await waitFor(() => expect(pageTitle()).toEqual(['Internal meetings']));
  cleanup();
  render(book({ row: chapteredRow }), { wrapper });
  await waitFor(() => expect(pageTitle()).toEqual(['Internal meetings']));
  // Paged opens on that section's first note, and the note turned to is kept too.
  fireEvent.click(screen.getByRole('button', { name: 'Paged' }));
  await waitFor(() => expect(pageTitle()).toEqual(['gone.md']));
  fireEvent.click(next());
  await waitFor(() => expect(pageTitle()).toEqual(['A talk']));
  cleanup();
  render(book({ row: chapteredRow }), { wrapper });
  await waitFor(() => expect(pageTitle()).toEqual(['A talk']));
  // Another compilation keeps its own place.
  cleanup();
  render(book({ row: { ...chapteredRow, id: 'other' } }), { wrapper });
  await waitFor(() => expect(pageTitle()).toEqual(['Note A']));
});

it("lists a folder's notes two levels down under a chapter heading, in the body and the contents", async () => {
  const folder: CompilationRow = { ...row, items: [{ id: 'part', kind: 'heading', title: 'Part one' }, { id: 'folder-1', kind: 'folder', notebookId: 'nb1', path: 'notes/nb1/sub' }] };
  render(book({ row: folder, readOnly: false }), { wrapper });
  await waitFor(() => expect(within(chapters()[0]).getByRole('heading', { level: 4, name: 'Note A' })).toBeInTheDocument());
  expect(within(chapters()[0]).getByRole('heading', { level: 3, name: 'sub' })).toBeInTheDocument();
  await waitFor(() => expect(levels()).toEqual([['Part one', '0'], ['sub', '1'], ['Note A', '2']]));
});

it("keeps a chaptered folder's notes in the contents when the book remounts with them cached and when an item is added while it is open (REV-F001)", async () => {
  const folder: CompilationRow = { ...row, items: [{ id: 'part', kind: 'heading', title: 'Part one' }, { id: 'folder-1', kind: 'folder', notebookId: 'nb1', path: 'notes/nb1/sub' }] };
  const first = render(book({ row: folder }), { wrapper });
  await waitFor(() => expect(levels()).toEqual([['Part one', '0'], ['sub', '1'], ['Note A', '2']]));
  first.unmount();
  const view = render(book({ row: folder }), { wrapper });
  await waitFor(() => expect(within(chapters()[0]).getByRole('heading', { level: 4, name: 'Note A' })).toBeInTheDocument());
  await waitFor(() => expect(levels()).toEqual([['Part one', '0'], ['sub', '1'], ['Note A', '2']]));
  view.rerender(book({ row: { ...folder, items: [...folder.items, { id: 'item-3', kind: 'youtube', videoId: 'dQw4w9WgXcQ', start: 0, title: 'A talk' }] } }));
  await waitFor(() => expect(levels()).toEqual([['Part one', '0'], ['sub', '1'], ['Note A', '2'], ['A talk', '1']]));
});

it("pages a heading's items one by one, an empty heading as its own page, and turns to the page of an entry chosen in the contents", async () => {
  writeBookReadingMode('paged');
  render(book({ row: chapteredRow }), { wrapper });
  await waitFor(() => expect(pageTitle()).toEqual(['Note A']));
  fireEvent.click(next());
  await waitFor(() => expect(pageTitle()).toEqual(['gone.md']));
  expect(screen.queryByRole('heading', { name: 'Internal meetings' })).not.toBeInTheDocument();
  expect(chapters()[0]).toHaveAttribute('data-page');
  fireEvent.click(next());
  await waitFor(() => expect(pageTitle()).toEqual(['A talk']));
  fireEvent.click(next());
  await waitFor(() => expect(pageTitle()).toEqual(['Later']));
  expect(within(chapters()[0]).getByText('No items in this chapter')).toBeInTheDocument();
  expect(next()).toBeDisabled();
  // A heading chosen in the contents opens its first item; an item, itself, highlighted.
  fireEvent.click(contentsButtons().find(entry => entry.textContent === 'Internal meetings')!);
  await waitFor(() => expect(pageTitle()).toEqual(['gone.md']));
  fireEvent.click(contentsButtons().find(entry => entry.textContent === 'A talk')!);
  await waitFor(() => expect(pageTitle()).toEqual(['A talk']));
  expect(current()).toEqual(['A talk']);
  await waitFor(() => expect(within(chapters()[0]).getByRole('heading', { level: 3, name: 'A talk' })).toHaveFocus());
});

it('offers Arrange contents in the list ⋯ over the contents of a writable custom compilation', async () => {
  const onArrange = vi.fn();
  render(book({ row: chapteredRow, readOnly: false, onArrange }), { wrapper });
  const controls = await screen.findByRole('group', { name: 'List controls: Reading' });
  expect(controls.nextElementSibling).toBe(screen.getByRole('navigation', { name: 'Contents' }));
  openMenu(within(controls).getByRole('button', { name: 'List options: Reading' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Arrange contents' }));
  expect(onArrange).toHaveBeenCalledTimes(1);
});

const groupedRow: CompilationRow = { id: 'by-folder', path: 'notes/nb1/by-folder.compilation.yml', name: 'By folder', view: 'book', notebookId: 'nb1', kind: 'dynamic', source: { kind: 'folder', path: 'notes/nb1', recursive: true, notebookId: 'nb1' }, sort: { field: 'title', order: 'asc' }, group: 'folder' };
const inFolder = (folder: string, name: string) => ({ ...noteA, id: `notes/nb1/${folder}/${name}.md`, path: `notes/nb1/${folder}/${name}.md`, title: name, content: `Body of ${name}` });
const groupFolders = [{ notebookId: 'nb1', path: 'x', title: 'Ex', order: 0 }, { notebookId: 'nb1', path: 'y', title: 'Why', order: 1 }];

it('shows a dynamic compilation grouped by folder as one section per folder, and pages its notes', async () => {
  laneOverride.current = lane([inFolder('y', 'Two'), inFolder('x', 'One'), inFolder('x', 'Also')]);
  render(book({ row: groupedRow, folders: groupFolders }), { wrapper });
  const shown = () => chapters().map(chapter => [within(chapter).getByRole('heading', { level: 2 }).textContent, within(chapter).getAllByRole('heading', { level: 3 }).map(heading => heading.textContent)]);
  await waitFor(() => expect(shown()).toEqual([['Ex', ['Also', 'One']]]));
  expect(levels()).toEqual([['Ex', '0'], ['Also', '1'], ['One', '1'], ['Why', '0'], ['Two', '1']]);
  fireEvent.click(next('Sections'));
  await waitFor(() => expect(shown()).toEqual([['Why', ['Two']]]));
  cleanup();
  localStorage.clear();
  writeBookReadingMode('paged');
  render(book({ row: groupedRow, folders: groupFolders }), { wrapper });
  await waitFor(() => expect(plainTitle()).toEqual(['Also']));
  fireEvent.click(next());
  await waitFor(() => expect(plainTitle()).toEqual(['One']));
  fireEvent.click(next());
  await waitFor(() => expect(plainTitle()).toEqual(['Two']));
});

const weeklyNote = { ...noteA, id: 'notes/nb1/weekly.md', path: 'notes/nb1/weekly.md', title: 'Weekly 2025', content: '# 2025\n\nIntro.\n\n## 2025-08-26 週會\n\nFirst meeting.\n\n### Action items\n\n- one\n\n## 2025-09-02 週會\n\nSecond meeting.\n' };
const anchoredRow: CompilationRow = { ...row, items: [{ id: 'w1', kind: 'note', notebookId: 'nb1', path: 'notes/nb1/weekly.md', anchor: '2025-08-26-週會' }, { id: 'w2', kind: 'note', notebookId: 'nb1', path: 'notes/nb1/weekly.md', anchor: 'Renamed away' }] };

it("shows an anchored item as its heading's section only, titled with the heading as the note has it, and its Edit opens zoom at the heading without an editor in place", async () => {
  laneOverride.current = lane([weeklyNote]);
  const onOpen = vi.fn();
  render(book({ row: anchoredRow, readOnly: false, onOpen }), { wrapper });
  await waitFor(() => expect(within(chapters()[0]).getByRole('heading', { level: 2 })).toHaveTextContent('2025-08-26 週會'));
  const section = chapters()[0];
  expect(within(section).getByText('First meeting.')).toBeInTheDocument();
  expect(within(section).getByRole('heading', { name: 'Action items' })).toBeInTheDocument();
  expect(within(section).queryByText('Second meeting.')).not.toBeInTheDocument();
  expect(within(section).queryByText('Intro.')).not.toBeInTheDocument();
  expect(contentsButtons()[0]).toHaveTextContent('2025-08-26 週會');
  fireEvent.pointerDown(within(section).getByText('First meeting.'), { pointerType: 'mouse' });
  fireEvent.click(within(section).getByText('First meeting.'), { pointerType: 'mouse' });
  expect(onOpen).not.toHaveBeenCalled();
  fireEvent.click(within(section).getByRole('button', { name: 'Edit 2025-08-26 週會' }));
  expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 'w1', anchor: '2025-08-26-週會' }), expect.objectContaining({ path: 'notes/nb1/weekly.md' }));
  expect(screen.queryByRole('textbox', { name: 'Note content' })).not.toBeInTheDocument();
  expect(section).not.toHaveAttribute('data-editing');
});

it('shows an anchored item whose heading is gone as missing in place, titled with the stored anchor, with a button that opens the whole note', async () => {
  laneOverride.current = lane([weeklyNote]);
  const onOpen = vi.fn();
  render(book({ row: anchoredRow, readOnly: false, onOpen }), { wrapper });
  await waitFor(() => expect(within(chapters()[1]).getByRole('heading', { level: 2 })).toHaveTextContent('Renamed away'));
  expect(within(chapters()[1]).getByText('This heading is no longer in the note.')).toBeInTheDocument();
  expect(within(contentsButtons()[1]).getByLabelText('This item may have moved or been deleted.')).toBeInTheDocument();
  fireEvent.click(within(chapters()[1]).getByRole('button', { name: 'Open the note' }));
  expect(onOpen).toHaveBeenCalledWith(expect.not.objectContaining({ anchor: expect.anything() }), expect.objectContaining({ path: 'notes/nb1/weekly.md' }));
});

// Boss: 「你怎麼沒有做收納起來的 dot 列表？」 Folded, the list column a book holds keeps a dot per section of its contents.
it('hands the folded list column a dot per contents entry: a note in its status colour, a heading a dash, the entry in view marked, a press jumping there', async () => {
  writeBookReadingMode('paged');
  laneOverride.current = lane([{ ...noteA, status: 'todo' }]);
  render(createElement(ColumnPage, { folded: true, bookRow: chapteredRow }), { wrapper });
  const dots = () => within(within(listColumn()).getByRole('list', { name: 'Sections of the book' })).getAllByRole('button');
  await waitFor(() => expect(dots().map(dot => dot.getAttribute('aria-label'))).toEqual(['Note A', 'Internal meetings', 'gone.md', 'A talk', 'Later']));
  expect(screen.queryByRole('navigation', { name: 'Contents' })).not.toBeInTheDocument();
  expect(dots()[0].querySelector('.status-dot')).not.toHaveClass('status-dot-empty');
  expect(dots()[2].querySelector('.status-dot')).toHaveClass('status-dot-empty');
  expect(dots().map(dot => Boolean(dot.querySelector('.browse-folded-dash')))).toEqual([false, true, false, false, true]);
  const current = () => dots().filter(dot => dot.getAttribute('aria-current') === 'true').map(dot => dot.getAttribute('aria-label'));
  expect(current()).toEqual(['Note A']);
  fireEvent.click(dots()[4]);
  await waitFor(() => expect(pageTitle()).toEqual(['Later']));
  expect(current()).toEqual(['Later']);
});

it("scrolls the book body with the note editor's overview rail: its scrollbar hidden, the room asked of the text, a mark per chapter and note heading", async () => {
  // The test DOM lays nothing out: the rail reads where it sits from its offset parent, and the body scrolls a long book.
  const offsetParent = vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(function(this: HTMLElement) {
    return this.parentElement;
  });
  const canvas = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  try {
    render(book(), { wrapper });
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Chapter One' })).toBeInTheDocument());
    const body = document.querySelector<HTMLElement>('.compilation-book')!;
    Object.defineProperty(body, 'clientHeight', { value: 800, configurable: true });
    Object.defineProperty(body, 'scrollHeight', { value: 3000, configurable: true });
    act(() => void body.dispatchEvent(new Event('scroll')));
    const rail = document.querySelector<HTMLElement>('.overview-rail')!;
    await waitFor(() => expect(rail).toHaveAttribute('data-overview-rail'));
    // A sibling of the body, so the body's own changes never include the rail's.
    expect(rail.parentElement).toBe(body.parentElement);
    expect(body).toHaveAttribute('data-overview-rail-scroller');
    expect(body.style.getPropertyValue('--overview-rail-space')).not.toBe('');
    // Note A, gone.md and A talk, and Chapter One within Note A; a break between each two chapters.
    await waitFor(() => expect(rail.querySelectorAll('.overview-rail-heading')).toHaveLength(4));
    expect(rail.querySelectorAll('.overview-rail-break')).toHaveLength(2);
  } finally {
    offsetParent.mockRestore();
    canvas.mockRestore();
  }
});

it('shows no rail on the book while the view setting has the overview rail off', async () => {
  writeNoteViewPreferences({ overviewRail: false });
  try {
    render(book(), { wrapper });
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Chapter One' })).toBeInTheDocument());
    expect(document.querySelector('.overview-rail')).not.toBeInTheDocument();
  } finally {
    writeNoteViewPreferences({ overviewRail: true });
  }
});

it("mounts a section's and an anchored chapter's component frames only once each block comes within a screen of view, and takes them down with the book", async () => {
  const observers: { target: Element; margin: string | undefined; notify: () => void; }[] = [];
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(private callback: IntersectionObserverCallback, private options: IntersectionObserverInit = {}) {}
      observe(target: Element) {
        observers.push({ target, margin: this.options.rootMargin, notify: () => this.callback([{ isIntersecting: true, target } as unknown as IntersectionObserverEntry], this as unknown as IntersectionObserver) });
      }
      unobserve() {}
      disconnect() {}
    },
  );
  frames.mounted.length = 0;
  frames.destroyed.length = 0;
  publishMdxComponents({ on: true, revision: 'r1' });
  const content = 'import Chart from \'./components/Chart.tsx\'\n\n# Charts\n\n<Chart title="one" />\n\n## Later\n\n<Chart title="two" />\n';
  const chart = { ...noteA, id: 'notes/nb1/c.mdx', path: 'notes/nb1/c.mdx', title: 'Charts', content };
  laneOverride.current = { notes: [chart] as never, loading: false, error: '', hasMore: false, loadingMore: false, loadMore: () => {} };
  const mdxRow: CompilationRow = { ...row, items: [{ id: 'item-1', kind: 'note', notebookId: 'nb1', path: chart.path }, { id: 'item-2', kind: 'note', notebookId: 'nb1', path: chart.path, anchor: 'Later' }] };
  try {
    const view = render(book({ row: mdxRow }), { wrapper });
    const blocks = () => observers.filter(observer => observer.target.matches('.mdx-component'));
    await waitFor(() => expect(blocks()).toHaveLength(3));
    expect(blocks().every(observer => observer.margin === '100% 100% 100% 100%')).toBe(true);
    // Read, laid out and rendered, but out of view: no frame yet.
    expect(frames.mounted).toEqual([]);
    expect(document.querySelectorAll('.compilation-book .mdx-component-tag')).toHaveLength(3);
    act(() => blocks()[2].notify());
    expect(frames.mounted).toEqual(['Chart']);
    expect(blocks()[2].target.closest('[data-anchored]')).not.toBeNull();
    act(() => blocks()[0].notify());
    expect(frames.mounted).toEqual(['Chart', 'Chart']);
    view.unmount();
    expect(frames.destroyed).toHaveLength(2);
  } finally {
    publishMdxComponents({ on: false, revision: '' });
  }
});
