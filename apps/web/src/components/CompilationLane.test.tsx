// @vitest-environment jsdom
import { createElement, type ReactNode, useState } from 'react';
import { createPortal } from 'react-dom';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { horizontalListSortingStrategy, SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { DndContext } from '@dnd-kit/core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { type CompilationRow, moveCompilationItem } from '@mygitnotes/core/compilation';
import { screenCollision } from '../lib/compilation-drag.js';
import { CompilationMoveContext } from '../lib/compilation-move.js';
import { emptyStudyWorkspace } from '@mygitnotes/core/study';
import type { NotebookConfig } from '../lib/types.js';
import { type CompilationEditing, CompilationEditingProvider, useCompilationEditing, useCompilationEditingContext } from '../lib/compilation-editing.js';
import { setNoteQueryScope } from '../lib/use-note-queries.js';
import type { StudyController } from '../lib/use-study-workspace.js';
import { CompilationLane } from './CompilationLane.js';

/** Which note slots are near the part in view; every one unless a test says otherwise. */
const nearSlots = vi.hoisted(() => ({ all: true, slots: new Set<string>() }));
vi.mock('../lib/near-viewport.js', async importOriginal => ({ ...await importOriginal<typeof import('../lib/near-viewport.js')>(), useNearViewport: (element: HTMLElement | null) => Boolean(element) && (nearSlots.all || nearSlots.slots.has(element!.dataset.inlineSlot ?? '')) }));
vi.mock('@dnd-kit/sortable', async importOriginal => {
  const original = await importOriginal<typeof import('@dnd-kit/sortable')>();
  return { ...original, SortableContext: vi.fn(original.SortableContext), useSortable: vi.fn(original.useSortable) };
});

const flushEditors = vi.fn<(keys?: readonly string[]) => Promise<boolean>>();
const refreshNotes = vi.fn<() => Promise<void>>();
const editorProps = vi.fn<(note: { notebookId: string; }) => { readOnly: boolean; }>();
vi.mock('../lib/note-editing.js', () => ({ useNoteEditing: () => ({ flushEditors, refreshNotes, editorProps }) }));
/** The note's editor, and its toolbar where the host keeps it, as the hosted editor portals it. */
vi.mock('./NoteEditorHost.js', () => ({ HostedNoteEditor: ({ path, actionsSlot }: { path: string; actionsSlot?: HTMLElement | null; }) => createElement('div', null, createElement('textarea', { 'aria-label': `Editor ${path}`, 'defaultValue': 'body' }), actionsSlot && createPortal(createElement('div', { 'role': 'toolbar', 'aria-label': `Toolbar of ${path}` }), actionsSlot)) }));

const REVISION = 'e'.repeat(40);
let client: QueryClient;

const notebooks: NotebookConfig[] = [{ id: 'nb1', title: 'NB1', root: 'notes/nb1' }];
const itemA = { id: 'item-1', kind: 'note', notebookId: 'nb1', path: 'notes/nb1/a.md' } as const;
const itemB = { id: 'item-2', kind: 'note', notebookId: 'nb1', path: 'notes/nb1/b.md' } as const;
const row: CompilationRow = { id: 'row-1', path: 'notes/nb1/pinned.compilation.yml', name: 'Pinned', view: 'thumbnail', notebookId: 'nb1', kind: 'custom', items: [itemA] };
const two: CompilationRow = { ...row, view: 'small', items: [itemA, itemB] };
const study: StudyController = { study: emptyStudyWorkspace(), save: async () => false, action: async () => false, reload: async () => {}, loading: false, saving: false, error: '', writable: false };

let resizeCallbacks: ResizeObserverCallback[];
beforeEach(() => {
  vi.mocked(SortableContext).mockClear();
  vi.mocked(useSortable).mockClear();
  flushEditors.mockReset().mockResolvedValue(true);
  refreshNotes.mockReset().mockResolvedValue();
  editorProps.mockReset().mockReturnValue({ readOnly: false });
  resizeCallbacks = [];
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: ResizeObserverCallback) {
        resizeCallbacks.push(callback);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ revision: REVISION, notes: [{ id: 'a', path: 'notes/nb1/a.md', notebookId: 'nb1', title: 'Note A', content: 'Body of A', tags: [], metadata: {} }, { id: 'b', path: 'notes/nb1/b.md', notebookId: 'nb1', title: 'Note B', content: 'Body of B', tags: [], metadata: {} }] }), { headers: { 'Content-Type': 'application/json' } })));
  client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  setNoteQueryScope({ sourceId: 'github:me/notes', revisions: { 'github:me/notes': REVISION }, repositories: {}, drafts: {} });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

let editingRef: CompilationEditing;
const Editing = ({ children }: { children: ReactNode; }) => {
  const editing = useCompilationEditing();
  /* eslint-disable react/globals -- The test probe captures the hook's result for assertions after React commits. */
  editingRef = editing;
  /* eslint-enable react/globals */
  return createElement(CompilationEditingProvider, { value: editing }, children);
};
const wrapper = ({ children }: { children: ReactNode; }) => createElement(QueryClientProvider, { client }, createElement(Editing, null, children));

const lane = (props: Partial<Parameters<typeof CompilationLane>[0]> = {}) => createElement(CompilationLane, { row, disabled: false, study, notebooks, assets: [], onOpen: () => {}, ...props });

/** The editor of the note at `path`. */
const editorOf = (path: string) => screen.findByLabelText(`Editor ${path}`);
/** A phone's viewport, where a card reads until a double tap edits it. */
const phone = () => vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('max-width'), addEventListener() {}, removeEventListener() {} }));
const tap = (element: Element) => {
  const touch = { clientX: 10, clientY: 10 };
  fireEvent.touchStart(element, { touches: [touch], changedTouches: [touch] });
  fireEvent.touchEnd(element, { touches: [], changedTouches: [touch] });
};

it('read-only: renders cards and scroll buttons but no editing controls', async () => {
  render(lane({ readOnly: true }), { wrapper });
  await waitFor(() => expect(screen.getByText('Note A')).toBeInTheDocument());
  expect(screen.getByLabelText('Scroll left: Pinned')).toBeInTheDocument();
  expect(screen.getByLabelText('Scroll right: Pinned')).toBeInTheDocument();
  expect(screen.queryByLabelText('Filters and sorting: Pinned')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('View size: Pinned')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Start studying: Pinned')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Add item: Pinned')).not.toBeInTheDocument();
  expect(document.querySelector('.screen-card-header[data-drag]')).toBeNull();
  expect(screen.queryByLabelText('Unpin: Note A')).not.toBeInTheDocument();
});

it('read-only: clicking a card calls onOpen', async () => {
  const onOpen = vi.fn();
  render(lane({ readOnly: true, onOpen }), { wrapper });
  const title = await waitFor(() => screen.getByText('Note A'));
  fireEvent.click(title);
  expect(onOpen).toHaveBeenCalledTimes(1);
  expect(onOpen.mock.calls[0][0]).toMatchObject({ path: 'notes/nb1/a.md', notebookId: 'nb1' });
});

it('offers the order editor on a writable dynamic compilation only', async () => {
  const onEditOrder = vi.fn();
  const dynamic: CompilationRow = { id: 'row-2', path: 'notes/nb1/live.compilation.yml', name: 'Live', view: 'small', notebookId: 'nb1', kind: 'dynamic', source: { kind: 'folder', path: 'notes/nb1', recursive: true, notebookId: 'nb1' } };
  const { rerender } = render(lane({ row: dynamic, onEditOrder }), { wrapper });
  fireEvent.click(await screen.findByLabelText('Edit order: Live'));
  expect(onEditOrder).toHaveBeenCalledTimes(1);
  rerender(lane({ row: dynamic, onEditOrder, readOnly: true }));
  expect(screen.queryByLabelText('Edit order: Live')).not.toBeInTheDocument();
  rerender(lane({ onEditOrder }));
  expect(screen.queryByLabelText(/Edit order/)).not.toBeInTheDocument();
});

const compilationView = (width: string, props: Partial<Parameters<typeof CompilationLane>[0]> = {}) => createElement('div', { className: 'compilation-view', style: { width } }, lane(props));
const resizeTo = (width: number) => act(() => resizeCallbacks.forEach(callback => callback([{ contentRect: { width } } as ResizeObserverEntry], {} as ResizeObserver)));
const altWheel = (target: Element) => {
  const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 120, altKey: true });
  target.dispatchEvent(event);
  return event.defaultPrevented;
};
/** Whether the card titled `title` is dragged by its header. */
const draggable = (title: string) => [...document.querySelectorAll('.screen-card')].find(card => card.querySelector('.screen-card-title')?.textContent === title)?.querySelector('.screen-card-header')?.hasAttribute('data-drag');
const sortableStrategy = () => vi.mocked(SortableContext).mock.calls.at(-1)?.[0].strategy;

it('keeps the strip, its scroll buttons and Alt+wheel at 560px of compilation width', async () => {
  render(compilationView('560px'), { wrapper });
  await waitFor(() => expect(screen.getByText('Note A')).toBeInTheDocument());
  expect(document.querySelector('.screen-lane')).toHaveAttribute('data-orientation', 'horizontal');
  expect(screen.getByLabelText('Scroll left: Pinned')).toBeInTheDocument();
  expect(screen.getByLabelText('Scroll right: Pinned')).toBeInTheDocument();
  expect(altWheel(document.querySelector('.screen-lane-strip')!)).toBe(true);
  expect(sortableStrategy()).toBe(horizontalListSortingStrategy);
});

it('lists cards top to bottom under 560px: no scroll buttons, no Alt+wheel, a vertical sorting strategy', async () => {
  render(compilationView('559px'), { wrapper });
  await waitFor(() => expect(screen.getByText('Note A')).toBeInTheDocument());
  expect(document.querySelector('.screen-lane')).toHaveAttribute('data-orientation', 'vertical');
  expect(screen.queryByLabelText('Scroll left: Pinned')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Scroll right: Pinned')).not.toBeInTheDocument();
  expect(altWheel(document.querySelector('.screen-lane-strip')!)).toBe(false);
  expect(sortableStrategy()).toBe(verticalListSortingStrategy);
  expect(draggable('Note A')).toBe(true);
});

it('switches layout when the compilation is resized across 560px without writing anything', async () => {
  const onView = vi.fn(), onSort = vi.fn(), onRemove = vi.fn(), onStudyChange = vi.fn();
  render(compilationView('900px', { onView, onSort, onRemove, onStudyChange }), { wrapper });
  await waitFor(() => expect(screen.getByText('Note A')).toBeInTheDocument());
  const requests = vi.mocked(fetch).mock.calls.length;
  resizeTo(400);
  expect(document.querySelector('.screen-lane')).toHaveAttribute('data-orientation', 'vertical');
  expect(screen.queryByLabelText('Scroll right: Pinned')).not.toBeInTheDocument();
  expect(sortableStrategy()).toBe(verticalListSortingStrategy);
  resizeTo(560);
  expect(document.querySelector('.screen-lane')).toHaveAttribute('data-orientation', 'horizontal');
  expect(screen.getByLabelText('Scroll right: Pinned')).toBeInTheDocument();
  expect(sortableStrategy()).toBe(horizontalListSortingStrategy);
  expect(screen.getByText('Note A')).toBeInTheDocument();
  for (const callback of [onView, onSort, onRemove, onStudyChange]) expect(callback).not.toHaveBeenCalled();
  expect(vi.mocked(fetch).mock.calls.slice(requests).filter(([, init]) => init?.method && init.method !== 'GET')).toEqual([]);
});

it('offers the whiteboard in the arrangement switch where it offered the graph', () => {
  const onView = vi.fn();
  render(lane({ row, onView }), { wrapper });
  const tabs = within(screen.getByRole('group', { name: 'View size: Pinned' }));
  expect(tabs.getAllByRole('button').map(button => button.getAttribute('aria-label'))).toEqual(['Thumbnail', 'Small', 'Medium', 'Book', 'Whiteboard']);
  fireEvent.click(tabs.getByRole('button', { name: 'Whiteboard' }));
  expect(onView).toHaveBeenCalledWith('board');
});

const card = (title: string) => document.querySelector<HTMLElement>(`[data-screen-item="${title}"]`)!;
const mouseClick = (element: Element, pointerType = 'mouse') => {
  fireEvent.pointerDown(element, { pointerType });
  fireEvent.click(element, { pointerType });
};
const cardOrder = () => [...document.querySelectorAll('[data-screen-item]')].map(element => element.getAttribute('data-screen-item'));

it("makes every note card its note's editor at once: no click, no Edit, no Done, nothing reading in its place (E1)", async () => {
  const onOpen = vi.fn();
  render(lane({ row: two, onOpen }), { wrapper });
  const [editorA, editorB] = [await editorOf('notes/nb1/a.md'), await editorOf('notes/nb1/b.md')];
  expect(card('item-1')).toContainElement(editorA);
  expect(card('item-2')).toContainElement(editorB);
  await waitFor(() => expect(screen.queryByText('Body of A')).toBeNull());
  expect(screen.queryByRole('button', { name: /^(Edit|Finish editing) / })).toBeNull();
  expect(card('item-1')).not.toHaveAttribute('data-editing');
  // A click in a card's editor is the editor's: it opens nothing.
  mouseClick(await editorOf('notes/nb1/a.md'));
  expect(onOpen).not.toHaveBeenCalled();
  fireEvent.click(within(card('item-1')).getByRole('button', { name: 'Note A' }));
  expect(onOpen).toHaveBeenCalledTimes(1);
});

it("puts one toolbar at the top of the lane, the card in view's, and moves it to the card focus moves to", async () => {
  render(lane({ row: two }), { wrapper });
  const top = document.querySelector<HTMLElement>('.screen-lane-header .screen-lane-actions')!;
  expect(top.compareDocumentPosition(document.querySelector('.screen-lane-strip')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(await within(top).findByRole('toolbar', { name: 'Toolbar of notes/nb1/a.md' })).toBeInTheDocument();
  act(() => screen.getByLabelText('Editor notes/nb1/b.md').focus());
  expect(await within(top).findByRole('toolbar', { name: 'Toolbar of notes/nb1/b.md' })).toBeInTheDocument();
  expect(within(top).getAllByRole('toolbar')).toHaveLength(1);
  expect(card('item-1').querySelector('[role="toolbar"]')).toBeNull();
});

it('drags a card by its header row only, while it holds focus too: a press in its editor starts no drag, so it selects text (E12)', async () => {
  const onDragStart = vi.fn();
  render(createElement(DndContext, { onDragStart }, lane({ row: two, onRemove: vi.fn() })), { wrapper });
  const editor = await editorOf('notes/nb1/a.md');
  act(() => editor.focus());
  await waitFor(() => expect(editingRef.focused?.slot).toBe('item-1'));
  const sortable = (id: string) => vi.mocked(useSortable).mock.calls.filter(([args]) => args.id === id).at(-1)?.[0];
  expect(sortable('item-1')?.disabled).toEqual({ draggable: false, droppable: false });
  expect(draggable('Note A')).toBe(true);
  expect(editor.closest('[data-drag]')).toBeNull();
  fireEvent.pointerDown(editor, { isPrimary: true, button: 0, clientX: 10, clientY: 10 });
  fireEvent.pointerMove(editor, { isPrimary: true, clientX: 60, clientY: 10 });
  fireEvent.pointerUp(editor, { isPrimary: true });
  expect(onDragStart).not.toHaveBeenCalled();
  fireEvent.pointerDown(card('item-1').querySelector('.screen-card-header')!, { isPrimary: true, button: 0, clientX: 10, clientY: 10 });
  await waitFor(() => expect(onDragStart).toHaveBeenCalledTimes(1));
  expect(onDragStart.mock.calls[0][0].active.id).toBe('item-1');
  // The drag ends, and with it the sensor's hold on the document's clicks.
  fireEvent.pointerUp(document, { isPrimary: true });
  await act(async () => void await new Promise(resolve => setTimeout(resolve, 0)));
});

it('keeps asset and folder cards as they are, with no editor (E14)', async () => {
  const mixed: CompilationRow = { ...two, items: [{ id: 'asset-1', kind: 'asset', notebookId: 'nb1', path: 'notes/nb1/x.pdf' }, { id: 'item-1', kind: 'note', notebookId: 'nb1', path: 'notes/nb1/a.md' }] };
  render(lane({ row: mixed, assets: [{ notebookId: 'nb1', path: 'notes/nb1/x.pdf', name: 'x.pdf', size: 2048, rawUrl: '/x.pdf' } as never] }), { wrapper });
  await editorOf('notes/nb1/a.md');
  expect(card('asset-1').querySelector('.compilation-inline-body')).toBeNull();
  expect(within(card('asset-1')).queryByRole('textbox')).toBeNull();
  expect(card('item-1').querySelector('.compilation-inline-body')).not.toBeNull();
});

it('holds the card order while a card holds focus, and applies the live order once focus leaves the compilation (E11)', async () => {
  const reversed: CompilationRow = { ...two, items: [itemB, itemA] };
  const { rerender } = render(lane({ row: two }), { wrapper });
  const editor = await editorOf('notes/nb1/a.md');
  act(() => editor.focus());
  rerender(lane({ row: reversed }));
  expect(cardOrder()).toEqual(['item-1', 'item-2']);
  act(() => editingRef.leave());
  await waitFor(() => expect(cardOrder()).toEqual(['item-2', 'item-1']));
});

it('keeps the focused card and its editor across the 560px threshold and scrolls it into view (L6, L7)', async () => {
  const scrollIntoView = vi.fn();
  Element.prototype.scrollIntoView = scrollIntoView;
  render(compilationView('900px', { row: two }), { wrapper });
  const editor = await editorOf('notes/nb1/b.md');
  act(() => editor.focus());
  scrollIntoView.mockClear();
  resizeTo(400);
  expect(document.querySelector('.screen-lane')).toHaveAttribute('data-orientation', 'vertical');
  expect(screen.getByLabelText('Editor notes/nb1/b.md')).toBe(editor);
  expect(scrollIntoView).toHaveBeenCalledTimes(1);
  expect(scrollIntoView.mock.contexts[0]).toBe(card('item-2'));
  resizeTo(700);
  expect(screen.getByLabelText('Editor notes/nb1/b.md')).toBe(editor);
  expect(scrollIntoView).toHaveBeenCalledTimes(2);
  delete (Element.prototype as { scrollIntoView?: unknown; }).scrollIntoView;
});

it('keeps the focused card a note card when its note leaves the loaded page, until focus leaves (E11)', async () => {
  const dynamic: CompilationRow = { id: 'row-3', path: 'notes/nb1/live.compilation.yml', name: 'Live', view: 'small', notebookId: 'nb1', kind: 'dynamic', source: { kind: 'folder', path: 'notes/nb1', recursive: true, notebookId: 'nb1' } };
  render(lane({ row: dynamic }), { wrapper });
  act(() => void editorOf('notes/nb1/a.md').then(editor => editor.focus()));
  await waitFor(() => expect(editingRef.focused?.slot).toBe('dynamic:row-3:notes/nb1/a.md'));
  // An autosave moves the note out of the page the lane loaded: the next fetch no longer lists it.
  vi.mocked(fetch).mockImplementation(async () => new Response(JSON.stringify({ revision: REVISION, notes: [{ id: 'b', path: 'notes/nb1/b.md', notebookId: 'nb1', title: 'Note B', content: 'Body of B', tags: [], metadata: {} }] }), { headers: { 'Content-Type': 'application/json' } }));
  await act(async () => {
    await client.invalidateQueries();
  });
  await waitFor(() => expect(vi.mocked(fetch).mock.calls.length).toBeGreaterThan(1));
  expect(screen.getByLabelText('Editor notes/nb1/a.md')).toBeInTheDocument();
  expect(within(card('dynamic:row-3:notes/nb1/a.md')).queryByText('This item may have moved or been deleted.')).toBeNull();
  act(() => editingRef.leave());
  await waitFor(() => expect(document.querySelector('[data-screen-item="dynamic:row-3:notes/nb1/a.md"]')).toBeNull());
  expect(await editorOf('notes/nb1/b.md')).toBeInTheDocument();
});

it('holds same-named notes of different folders apart while one holds focus, as a note id is not unique (E11)', async () => {
  const notesAt = ['x', 'y'].map(folder => ({ id: 'index', path: `notes/nb1/${folder}/index.md`, notebookId: 'nb1', title: `Index ${folder}`, content: `Body of ${folder}`, tags: [], metadata: {} }));
  vi.mocked(fetch).mockImplementation(async () => new Response(JSON.stringify({ revision: REVISION, notes: notesAt }), { headers: { 'Content-Type': 'application/json' } }));
  const same: CompilationRow = { ...row, view: 'small', items: ['x', 'y'].map(folder => ({ id: `pin-${folder}`, kind: 'note' as const, notebookId: 'nb1', path: `notes/nb1/${folder}/index.md` })) };
  render(lane({ row: same }), { wrapper });
  act(() => void editorOf('notes/nb1/x/index.md').then(editor => editor.focus()));
  await waitFor(() => expect(editingRef.focused?.slot).toBe('pin-x'));
  expect(card('pin-x')).toContainElement(screen.getByLabelText('Editor notes/nb1/x/index.md'));
  expect(card('pin-y')).toContainElement(screen.getByLabelText('Editor notes/nb1/y/index.md'));
  expect(screen.queryByText('This item may have moved or been deleted.')).toBeNull();
});

it('reads on a phone: a double tap edits a card with its toolbar and Done at the top of the lane, and Done returns it to reading', async () => {
  phone();
  render(lane({ row: two }), { wrapper });
  const body = await screen.findByText('Body of A');
  expect(screen.queryByLabelText('Editor notes/nb1/a.md')).toBeNull();
  tap(body);
  fireEvent.pointerDown(body, { pointerType: 'touch' });
  fireEvent.click(body);
  tap(body);
  await waitFor(() => expect(card('item-1')).toHaveAttribute('data-editing'));
  const top = document.querySelector<HTMLElement>('.compilation-lane-toolbar')!;
  fireEvent.click(within(top).getByRole('button', { name: 'Finish editing Note A' }));
  await waitFor(() => expect(card('item-1')).not.toHaveAttribute('data-editing'));
  expect(flushEditors).toHaveBeenCalledWith(['nb1:notes/nb1/a.md']);
  expect(screen.getByText('Body of A')).toBeInTheDocument();
});

it('shows a folder outside its notebook as missing, never the notebook it falls back to (AC3)', async () => {
  const outside: CompilationRow = { ...two, items: [itemA, { id: 'up', kind: 'folder', notebookId: 'nb1', path: 'notes' }] };
  render(lane({ row: outside }), { wrapper });
  await screen.findByText('Body of A');
  expect(within(card('up')).getByText('This item may have moved or been deleted.')).toBeInTheDocument();
  expect(within(card('up')).queryByText('Note B')).toBeNull();
});

const heading = (id: string, title: string) => ({ id, kind: 'heading' as const, title });
const chaptered: CompilationRow = { ...row, view: 'small', items: [heading('h1', 'Internal meetings'), itemA, heading('h2', 'External meetings'), itemB] };
const divider = (title: string) => screen.getByRole('heading', { level: 4, name: title });

it('shows a chapter heading as a divider in the strip and as a header row under 560px, and counts only the items', async () => {
  render(compilationView('900px', { row: chaptered }), { wrapper });
  await waitFor(() => expect(screen.getByText('Note A')).toBeInTheDocument());
  expect(document.querySelector('.screen-lane')).toHaveAttribute('data-orientation', 'horizontal');
  expect(divider('Internal meetings').closest('[data-screen-heading]')).toHaveAttribute('data-screen-heading', 'h1');
  expect([...document.querySelectorAll('.screen-lane-strip > .screen-card-slot')].map(slot => slot.querySelector('[data-screen-heading]') ? `#${slot.textContent}` : slot.querySelector('.screen-card-title')?.textContent)).toEqual(['#Internal meetings', 'Note A', '#External meetings', 'Note B']);
  expect(document.querySelector('.screen-count')).toHaveTextContent('2');
  resizeTo(400);
  expect(document.querySelector('.screen-lane')).toHaveAttribute('data-orientation', 'vertical');
  expect(divider('External meetings')).toBeInTheDocument();
});

it('removes a divider alone, keeping its items, and offers no Edit or open on it', async () => {
  const onRemove = vi.fn(), onOpen = vi.fn();
  render(lane({ row: chaptered, onRemove, onOpen }), { wrapper });
  await waitFor(() => expect(screen.getByText('Note A')).toBeInTheDocument());
  fireEvent.click(divider('Internal meetings'));
  expect(onOpen).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Remove chapter heading (items stay): Internal meetings' }));
  expect(onRemove).toHaveBeenCalledWith('h1');
});

/** The lane inside the drag context and reorder the compilation view gives it, storing where a move leaves the items. */
function DragHarness({ start, onMoved }: { start: CompilationRow; onMoved: (ids: string[]) => void; }) {
  const [current, setCurrent] = useState(start);
  const { rehold } = useCompilationEditingContext();
  const reorder = (id: string, target: string) => {
    if (current.kind !== 'custom') return;
    rehold();
    const moved = moveCompilationItem({ rows: [current] }, id, current.id, current.items.findIndex(item => item.id === target)).rows[0];
    setCurrent(moved);
    if (moved.kind === 'custom') onMoved(moved.items.map(item => item.id));
  };
  return createElement(DndContext, { collisionDetection: screenCollision, onDragEnd: ({ active, over }) => over && active.id !== over.id && reorder(String(active.id), String(over.id)) }, createElement(CompilationMoveContext.Provider, { value: ({ id, target }) => reorder(id, target) }, lane({ row: current })));
}

const altArrow = (target: Element, key: string) => fireEvent.keyDown(target, { key, code: key, altKey: true });

it('drags a card by its header and a divider by itself, with no grip button', async () => {
  render(createElement(DragHarness, { start: chaptered, onMoved: vi.fn() }), { wrapper });
  await waitFor(() => expect(screen.getByText('Note A')).toBeInTheDocument());
  expect(screen.queryByRole('button', { name: /^Move (item|chapter heading):/ })).not.toBeInTheDocument();
  const sortable = (id: string) => vi.mocked(useSortable).mock.results.filter((_, index) => vi.mocked(useSortable).mock.calls[index][0].id === id).at(-1)?.value as ReturnType<typeof useSortable>;
  const header = card('item-1').querySelector('.screen-card-header')!;
  expect(header).toHaveAttribute('data-drag');
  expect(Object.keys(sortable('item-1').listeners ?? {})).toContain('onPointerDown');
  expect(screen.getByRole('button', { name: 'Note A' })).toHaveAttribute('aria-keyshortcuts', 'Alt+ArrowLeft Alt+ArrowRight');
  expect(screen.getByRole('group', { name: 'Move chapter heading: External meetings' })).toHaveAttribute('data-drag');
});

it('moves a card across a divider into the next chapter, and a divider alone, with Alt+arrows', async () => {
  const moved = vi.fn();
  render(createElement(DragHarness, { start: chaptered, onMoved: moved }), { wrapper });
  await waitFor(() => expect(screen.getByText('Note A')).toBeInTheDocument());
  const title = screen.getByRole('button', { name: 'Note A' });
  title.focus();
  altArrow(title, 'ArrowRight');
  await waitFor(() => expect(moved).toHaveBeenLastCalledWith(['h1', 'h2', 'item-1', 'item-2']));
  // The moved card keeps keyboard focus, and moves back the other way.
  await waitFor(() => expect(screen.getByRole('button', { name: 'Note A' })).toHaveFocus());
  altArrow(screen.getByRole('button', { name: 'Note A' }), 'ArrowLeft');
  await waitFor(() => expect(moved).toHaveBeenLastCalledWith(['h1', 'item-1', 'h2', 'item-2']));
  // Plain arrows and the cross axis do nothing.
  moved.mockClear();
  fireEvent.keyDown(screen.getByRole('button', { name: 'Note A' }), { key: 'ArrowRight', code: 'ArrowRight' });
  altArrow(screen.getByRole('button', { name: 'Note A' }), 'ArrowDown');
  expect(moved).not.toHaveBeenCalled();
  altArrow(screen.getByRole('group', { name: 'Move chapter heading: External meetings' }), 'ArrowRight');
  await waitFor(() => expect(moved).toHaveBeenLastCalledWith(['h1', 'item-1', 'item-2', 'h2']));
});

it('offers Arrange contents on a writable custom compilation', async () => {
  const onArrange = vi.fn();
  const { rerender } = render(lane({ row: chaptered, onArrange }), { wrapper });
  fireEvent.click(await screen.findByRole('button', { name: 'Arrange contents: Pinned' }));
  expect(onArrange).toHaveBeenCalledTimes(1);
  rerender(lane({ row: chaptered, onArrange, readOnly: true }));
  expect(screen.queryByRole('button', { name: /Arrange contents/ })).not.toBeInTheDocument();
});

it("shows an anchored note card as its heading's section, titled with the heading, and opens zoom at the heading from it", async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ revision: REVISION, notes: [{ id: 'w', path: 'notes/nb1/weekly.md', notebookId: 'nb1', title: 'Weekly', content: '## Monday\n\nMonday notes.\n\n## Tuesday\n\nTuesday notes.', tags: [], metadata: {} }] }), { headers: { 'Content-Type': 'application/json' } })));
  const onOpen = vi.fn();
  const anchored: CompilationRow = { ...row, view: 'small', items: [{ id: 'w2', kind: 'note', notebookId: 'nb1', path: 'notes/nb1/weekly.md', anchor: 'Tuesday' }] };
  render(lane({ row: anchored, onOpen }), { wrapper });
  await waitFor(() => expect(screen.getByText('Tuesday notes.')).toBeInTheDocument());
  expect(screen.queryByText('Monday notes.')).not.toBeInTheDocument();
  expect(card('w2').querySelector('.screen-card-title')).toHaveTextContent('Tuesday');
  expect(screen.queryByRole('button', { name: /^Edit / })).not.toBeInTheDocument();
  mouseClick(screen.getByText('Tuesday notes.'));
  expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ anchor: 'Tuesday' }), expect.objectContaining({ path: 'notes/nb1/weekly.md' }));
});

it('shows a compilation item as one card naming it, its display and its count, with no editor, and opens it from the card', async () => {
  // Arranged as Focus, which is top-level only: the card names the book it reads as nested.
  const inner = { id: 'inner', path: 'notes/nb1/inner.compilation.yml', notebookId: 'nb1', title: 'Inner', content: 'version: 1\nid: inner\ntitle: Inner\narrangement: focus\nitems:\n  - { id: h, kind: heading, title: Part }\n  - { id: n1, kind: note, path: notes/nb1/a.md }\n  - { id: n2, kind: note, path: notes/nb1/b.md }\n', tags: [], metadata: {} };
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ revision: REVISION, notes: [{ id: 'a', path: 'notes/nb1/a.md', notebookId: 'nb1', title: 'Note A', content: 'Body of A', tags: [], metadata: {} }, inner] })));
  const onOpen = vi.fn();
  render(lane({ row: { ...two, items: [itemA, { id: 'nest', kind: 'note', notebookId: 'nb1', path: inner.path }] }, onOpen }), { wrapper });
  await waitFor(() => expect(card('nest').querySelector('.screen-nested-summary')).toHaveTextContent('Book2 items'));
  expect(card('nest').querySelector('.screen-nested-summary')).toHaveAttribute('data-display', 'book');
  expect(card('nest').querySelector('.compilation-inline-body')).toBeNull();
  expect(within(card('nest')).queryByRole('textbox')).toBeNull();
  expect(card('nest')).not.toHaveTextContent('arrangement');
  // The note beside it still edits in place.
  await editorOf('notes/nb1/a.md');
  fireEvent.click(within(card('nest')).getByRole('button', { name: 'Inner' }));
  expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ path: inner.path }), expect.objectContaining({ title: 'Inner' }));
});
