// @vitest-environment jsdom
import { createElement, type ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DndContext } from '@dnd-kit/core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import type { CompilationRow } from '@mygitnotes/core/compilation';
import { CompilationMoveContext } from '../lib/compilation-move.js';
import { type CompilationInsert, CompilationInsertContext } from '../lib/compilation-insert.js';
import { emptyStudyWorkspace } from '@mygitnotes/core/study';
import type { NotebookConfig } from '../lib/types.js';
import { setNoteQueryScope } from '../lib/use-note-queries.js';
import type { StudyController } from '../lib/use-study-workspace.js';
import { renderNote } from '../lib/markdown.js';
import { publishMdxComponents } from '../lib/mdx-components/availability.js';
import { CompilationLane } from './CompilationLane.js';
import { chooseDisplay, chooseListOption } from './compilation-test-helpers.js';
import type { FlushOutcome } from '../lib/note-editing.js';

/** Which note slots are near the part in view; every one unless a test says otherwise. */
const nearSlots = vi.hoisted(() => ({ all: true, slots: new Set<string>() }));
vi.mock('../lib/near-viewport.js', async importOriginal => ({ ...await importOriginal<typeof import('../lib/near-viewport.js')>(), useNearViewport: (element: HTMLElement | null) => Boolean(element) && (nearSlots.all || nearSlots.slots.has(element!.dataset.screenItem ?? '')) }));
/** Markdown rendering, watched: what a lane renders and when. */
vi.mock('../lib/markdown.js', async importOriginal => {
  const actual = await importOriginal<typeof import('../lib/markdown.js')>();
  return { ...actual, renderNote: vi.fn(actual.renderNote) };
});
/** A component frame, were a card to mount one: a lane's cards never do. */
const mountFrame = vi.hoisted(() => vi.fn(() => ({ reload() {}, destroy() {} })));
vi.mock('../lib/mdx-components/frame.js', () => ({ mountComponentFrame: mountFrame }));
const saveEditors = vi.fn<(keys?: readonly string[]) => Promise<FlushOutcome>>();
const refreshNotes = vi.fn<() => Promise<void>>();
const editorProps = vi.fn<(note: { notebookId: string; }) => { readOnly: boolean; }>();
vi.mock('../lib/note-editing.js', () => ({ useNoteEditing: () => ({ saveEditors, refreshNotes, editorProps }) }));
/** A note editor, were a card to mount one: a lane's cards never do. */
vi.mock('./NoteEditorHost.js', () => ({ HostedNoteEditor: ({ path }: { path: string; }) => createElement('textarea', { 'aria-label': `Editor ${path}`, 'defaultValue': 'body' }) }));

const REVISION = 'e'.repeat(40);
let client: QueryClient;

const notebooks: NotebookConfig[] = [{ id: 'nb1', title: 'NB1', root: 'notes/nb1' }];
const itemA = { id: 'item-1', kind: 'note', notebookId: 'nb1', path: 'notes/nb1/a.md' } as const;
const itemB = { id: 'item-2', kind: 'note', notebookId: 'nb1', path: 'notes/nb1/b.md' } as const;
const row: CompilationRow = { id: 'row-1', path: 'notes/nb1/pinned.compilation.yml', name: 'Pinned', view: 'thumbnail', notebookId: 'nb1', kind: 'custom', items: [itemA] };
const two: CompilationRow = { ...row, view: 'small', items: [itemA, itemB] };
const study: StudyController = { study: emptyStudyWorkspace(), save: async () => false, action: async () => false, reload: async () => {}, loading: false, saving: false, error: '', writable: false };

/** Idle callbacks the page asked for, run by the test one at a time with as much of the idle period left as it says. */
function idleCallbacks() {
  const callbacks = new Map<number, IdleRequestCallback>();
  let id = 0;
  vi.stubGlobal('requestIdleCallback', (run: IdleRequestCallback) => {
    callbacks.set(++id, run);
    return id;
  });
  vi.stubGlobal('cancelIdleCallback', (handle: number) => callbacks.delete(handle));
  const runNext = (left: number) => {
    const [handle, run] = [...callbacks][0];
    callbacks.delete(handle);
    act(() => run({ didTimeout: false, timeRemaining: () => left }));
  };
  return { callbacks, runNext };
}
/** The page's idle callbacks: none runs unless a test runs it, so the lane's background work never races a test. */
let idle: ReturnType<typeof idleCallbacks>;
let resizeCallbacks: ResizeObserverCallback[];
beforeEach(() => {
  nearSlots.all = true;
  nearSlots.slots.clear();
  saveEditors.mockReset().mockResolvedValue('saved');
  refreshNotes.mockReset().mockResolvedValue();
  editorProps.mockReset().mockReturnValue({ readOnly: false });
  resizeCallbacks = [];
  idle = idleCallbacks();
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

const wrapper = ({ children }: { children: ReactNode; }) => createElement(QueryClientProvider, { client }, children);

const lane = (props: Partial<Parameters<typeof CompilationLane>[0]> = {}) => createElement(CompilationLane, { row, nesting: 0, disabled: false, study, notebooks, assets: [], onOpen: () => {}, ...props });

/** A phone's viewport. */
const phone = () => vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('max-width'), addEventListener() {}, removeEventListener() {} }));

it('read-only: renders cards and scroll buttons but no editing controls', async () => {
  render(lane({ readOnly: true }), { wrapper });
  await waitFor(() => expect(screen.getByText('Note A')).toBeInTheDocument());
  expect(screen.getByLabelText('Scroll left: Pinned')).toBeInTheDocument();
  expect(screen.getByLabelText('Scroll right: Pinned')).toBeInTheDocument();
  expect(screen.queryByRole('combobox', { name: 'Display: Pinned' })).not.toBeInTheDocument();
  // Its list opens for looking, without the controls that change it.
  fireEvent.click(screen.getByRole('button', { name: 'Show list' }));
  expect(within(screen.getByRole('dialog', { name: 'List' })).getByRole('button', { name: 'Note A' })).toBeInTheDocument();
  expect(screen.queryByRole('group', { name: /^List controls/ })).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Add item: Pinned')).not.toBeInTheDocument();
  expect(document.querySelector('.screen-card-header[data-drag]')).toBeNull();
  expect(screen.queryByLabelText('Remove from compilation: Note A')).not.toBeInTheDocument();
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
  await screen.findByText('Note A');
  expect(screen.queryByLabelText(/Edit order/)).not.toBeInTheDocument();
  await chooseListOption('Live', 'Edit order');
  expect(onEditOrder).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('dialog', { name: 'List' })).not.toBeInTheDocument();
  rerender(lane({ row: dynamic, onEditOrder, readOnly: true }));
  fireEvent.click(screen.getByRole('button', { name: 'Show list' }));
  expect(screen.queryByRole('button', { name: 'List options: Live' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Close list' }));
  rerender(lane({ onEditOrder }));
  fireEvent.click(screen.getByRole('button', { name: 'Show list' }));
  expect(screen.queryByRole('button', { name: 'List options: Pinned' })).not.toBeInTheDocument();
});

const compilationView = (width: string, props: Partial<Parameters<typeof CompilationLane>[0]> = {}) => createElement('div', { className: 'compilation-view', style: { width } }, lane(props));
const resizeTo = (width: number) => act(() => resizeCallbacks.forEach(callback => callback([{ contentRect: { width } } as ResizeObserverEntry], {} as ResizeObserver)));
const altWheel = (target: Element) => {
  const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 120, altKey: true });
  target.dispatchEvent(event);
  return event.defaultPrevented;
};

it('keeps the strip, its scroll buttons and Alt+wheel at 560px of compilation width', async () => {
  render(compilationView('560px'), { wrapper });
  await waitFor(() => expect(screen.getByText('Note A')).toBeInTheDocument());
  expect(document.querySelector('.screen-lane')).toHaveAttribute('data-orientation', 'horizontal');
  expect(screen.getByLabelText('Scroll left: Pinned')).toBeInTheDocument();
  expect(screen.getByLabelText('Scroll right: Pinned')).toBeInTheDocument();
  expect(altWheel(document.querySelector('.screen-lane-strip')!)).toBe(true);
});

it('lists cards top to bottom under 560px: no scroll buttons, no Alt+wheel', async () => {
  render(compilationView('559px'), { wrapper });
  await waitFor(() => expect(screen.getByText('Note A')).toBeInTheDocument());
  expect(document.querySelector('.screen-lane')).toHaveAttribute('data-orientation', 'vertical');
  expect(screen.queryByLabelText('Scroll left: Pinned')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Scroll right: Pinned')).not.toBeInTheDocument();
  expect(altWheel(document.querySelector('.screen-lane-strip')!)).toBe(false);
});

it('switches layout when the compilation is resized across 560px without writing anything', async () => {
  const onView = vi.fn(), onSort = vi.fn(), onRemove = vi.fn(), onStudyChange = vi.fn();
  render(compilationView('900px', { onView, onSort, onRemove, onStudyChange }), { wrapper });
  await waitFor(() => expect(screen.getByText('Note A')).toBeInTheDocument());
  const requests = vi.mocked(fetch).mock.calls.length;
  resizeTo(400);
  expect(document.querySelector('.screen-lane')).toHaveAttribute('data-orientation', 'vertical');
  expect(screen.queryByLabelText('Scroll right: Pinned')).not.toBeInTheDocument();
  resizeTo(560);
  expect(document.querySelector('.screen-lane')).toHaveAttribute('data-orientation', 'horizontal');
  expect(screen.getByLabelText('Scroll right: Pinned')).toBeInTheDocument();
  expect(screen.getByText('Note A')).toBeInTheDocument();
  for (const callback of [onView, onSort, onRemove, onStudyChange]) expect(callback).not.toHaveBeenCalled();
  expect(vi.mocked(fetch).mock.calls.slice(requests).filter(([, init]) => init?.method && init.method !== 'GET')).toEqual([]);
});

it('offers the whiteboard in the display Select where it offered the graph', async () => {
  const onView = vi.fn();
  render(lane({ row, onView }), { wrapper });
  expect(screen.getByRole('combobox', { name: 'Display: Pinned' })).toHaveTextContent('Cards · Thumbnail');
  await chooseDisplay('Pinned', 'Whiteboard');
  expect(onView).toHaveBeenCalledWith('board');
});

const card = (title: string) => document.querySelector<HTMLElement>(`[data-screen-item="${title}"]`)!;
const mouseClick = (element: Element, pointerType = 'mouse') => {
  fireEvent.pointerDown(element, { pointerType });
  fireEvent.click(element, { pointerType });
};

// Lane simplified (spec): cards are for looking. Owner report (0.51.0): 「切換卡片模式則是非常卡頓」 — every card near the view mounted a note editor.
it('shows every note card as it reads, with no editor on any device, and opens the note from a click on its body or title', async () => {
  const onOpen = vi.fn();
  render(lane({ row: two, onOpen }), { wrapper });
  expect(await within(card('item-1')).findByText('Body of A')).toBeInTheDocument();
  expect(within(card('item-2')).getByText('Body of B')).toBeInTheDocument();
  expect(screen.queryByLabelText(/^Editor /)).toBeNull();
  expect(document.querySelector('[data-inline-slot], .compilation-inline-body')).toBeNull();
  expect(screen.queryByRole('toolbar')).toBeNull();
  fireEvent.click(within(card('item-1')).getByText('Body of A'));
  expect(onOpen).toHaveBeenCalledTimes(1);
  expect(onOpen.mock.calls[0][0]).toMatchObject({ id: 'item-1' });
  fireEvent.click(within(card('item-2')).getByRole('button', { name: 'Note B' }));
  expect(onOpen).toHaveBeenCalledTimes(2);
  expect(onOpen.mock.calls[1][0]).toMatchObject({ id: 'item-2' });
  cleanup();
  phone();
  render(lane({ row: two, onOpen }), { wrapper });
  expect(await within(card('item-1')).findByText('Body of A')).toBeInTheDocument();
  expect(screen.queryByLabelText(/^Editor /)).toBeNull();
});

it('renders a note only on the cards near the part of the lane in view; the others show its opening words until they come near', async () => {
  nearSlots.all = false;
  nearSlots.slots.add('item-1');
  const markdown = (path: string, title: string, body: string) => ({ id: title, path, notebookId: 'nb1', title, content: body, tags: [], metadata: {} });
  vi.mocked(fetch).mockImplementation(async () => new Response(JSON.stringify({ revision: REVISION, notes: [markdown('notes/nb1/a.md', 'Note A', '# A\n\nBody of **A**'), markdown('notes/nb1/b.md', 'Note B', '# B\n\nBody of **B**')] }), { headers: { 'Content-Type': 'application/json' } }));
  render(lane({ row: two }), { wrapper });
  await waitFor(() => expect(card('item-1').querySelector('.screen-markdown strong')).toHaveTextContent('A'));
  expect(card('item-2').querySelector('.screen-markdown')).toBeNull();
  expect(within(card('item-2')).getByText('Body of B')).toHaveClass('screen-summary');
});

// Owner report (0.53.0): 「lazy 感覺確實有做，但是滾輪後面還沒 render 的部分卻變得顯示不出來了，背景 loading 好像也沒在跑」.
it('hands Alt+wheel over ordinary Markdown to the horizontal strip, but scrolls a wide table first', async () => {
  render(lane({ row: two }), { wrapper });
  const text = await within(card('item-1')).findByText('Body of A');
  const strip = document.querySelector<HTMLElement>('.screen-lane-strip')!;
  fireEvent.wheel(text, { altKey: true, deltaY: 800 });
  expect(strip.scrollLeft).toBe(800);
  const table = text.appendChild(document.createElement('span'));
  table.style.overflowX = 'auto';
  Object.defineProperty(table, 'scrollWidth', { value: 600 });
  fireEvent.wheel(table, { altKey: true, deltaY: 100 });
  expect(table.scrollLeft).toBe(100);
  expect(strip.scrollLeft).toBe(800);
});

it('makes the notes of the cards past the view in idle time, a few at a time, so a card that comes near shows its note without rendering it then, and mounts no editor', async () => {
  nearSlots.all = false;
  // Bodies no other test renders, so the kept renderings hold none of them yet.
  const three: CompilationRow = { ...two, items: [itemA, itemB, { id: 'item-3', kind: 'note', notebookId: 'nb1', path: 'notes/nb1/c.md' }] };
  vi.mocked(fetch).mockImplementation(async () => new Response(JSON.stringify({ revision: REVISION, notes: ['a', 'b', 'c'].map(name => ({ id: name, path: `notes/nb1/${name}.md`, notebookId: 'nb1', title: `Note ${name}`, content: `Ahead **${name}**`, tags: [], metadata: {} })) }), { headers: { 'Content-Type': 'application/json' } }));
  const rendered = () => vi.mocked(renderNote).mock.calls.filter(([content]) => content.startsWith('Ahead')).map(([content]) => content);
  const { rerender } = render(lane({ row: three }), { wrapper });
  await waitFor(() => expect(idle.callbacks.size).toBe(1));
  expect(rendered()).toEqual([]);
  expect(within(card('item-2')).getByText('Ahead b')).toHaveClass('screen-summary');
  // A busy browser gives an idle period with no time left: one note, and the rest wait for the next one.
  idle.runNext(0);
  expect(rendered()).toEqual(['Ahead **a**']);
  idle.runNext(10);
  expect(rendered()).toEqual(['Ahead **a**', 'Ahead **b**', 'Ahead **c**']);
  expect(idle.callbacks.size).toBe(0);
  // Far cards keep their opening words; one that comes near shows the rendering made for it.
  expect(document.querySelectorAll('.screen-markdown')).toHaveLength(0);
  nearSlots.slots.add('item-2');
  rerender(lane({ row: three }));
  expect(card('item-2').querySelector('.screen-markdown strong')).toHaveTextContent('b');
  expect(rendered()).toHaveLength(3);
  expect(screen.queryByLabelText(/^Editor /)).toBeNull();
});

it('stops making renderings once the lane goes, and makes none for thumbnails', async () => {
  nearSlots.all = false;
  const shown = render(lane({ row: two }), { wrapper });
  await waitFor(() => expect(idle.callbacks.size).toBe(1));
  idle.runNext(0);
  expect(idle.callbacks.size).toBe(1);
  shown.unmount();
  expect(idle.callbacks.size).toBe(0);
  render(lane({ row }), { wrapper });
  await within(card('item-1')).findByText('Body of A');
  expect(idle.callbacks.size).toBe(0);
});

it('says a note card is loading while the lane reads its notes, not that the note moved or was deleted', async () => {
  let answer: (response: Response) => void = () => {};
  vi.mocked(fetch).mockImplementation(() => new Promise<Response>(resolve => answer = resolve));
  render(lane({ row: two }), { wrapper });
  await waitFor(() => expect(within(card('item-1')).getByText('Loading notes…')).toBeInTheDocument());
  expect(screen.queryByText('This item may have moved or been deleted.')).toBeNull();
  answer(new Response(JSON.stringify({ revision: REVISION, notes: [] }), { headers: { 'Content-Type': 'application/json' } }));
  expect(await within(card('item-1')).findByText('This item may have moved or been deleted.')).toBeInTheDocument();
});

/** Intersection observers the page makes, with what they watch and from where; `notify` says the target came within the margin. */
function watchedObservers() {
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
  return observers;
}

it("reads a dynamic compilation's next members while the end of the lane is still two lane widths away, not once the reader is there", async () => {
  const observers = watchedObservers();
  const scrolls = document.head.appendChild(document.createElement('style'));
  scrolls.textContent = '.screen-lane-strip { overflow-x: auto; }';
  const dynamic: CompilationRow = { id: 'row-2', path: 'notes/nb1/live.compilation.yml', name: 'Live', view: 'small', notebookId: 'nb1', kind: 'dynamic', source: { kind: 'folder', path: 'notes/nb1', recursive: true, notebookId: 'nb1' } };
  const page = (name: string, nextCursor?: string) => new Response(JSON.stringify({ revision: REVISION, total: 2, nextCursor, notes: [{ id: name, path: `notes/nb1/${name}.md`, notebookId: 'nb1', title: `Note ${name}`, content: `Body of ${name}`, tags: [], metadata: {} }] }), { headers: { 'Content-Type': 'application/json' } });
  vi.mocked(fetch).mockImplementation(async input => String(input).includes('cursor=next') ? page('b') : page('a', 'next'));
  try {
    render(lane({ row: dynamic }), { wrapper });
    await screen.findByText('Note a');
    const sentinel = await waitFor(() => observers.find(observer => observer.target.matches('.screen-lane-sentinel'))!);
    expect(sentinel.root).toBe(document.querySelector('.screen-lane-strip'));
    expect(sentinel.margin).toBe('200% 200% 200% 200%');
    expect(screen.queryByText('Note b')).toBeNull();
    act(() => sentinel.notify());
    expect(await screen.findByText('Note b')).toBeInTheDocument();
  } finally {
    scrolls.remove();
  }
});

it('keeps asset cards as they are (E14)', async () => {
  const mixed: CompilationRow = { ...two, items: [{ id: 'asset-1', kind: 'asset', notebookId: 'nb1', path: 'notes/nb1/x.pdf' }, { id: 'item-1', kind: 'note', notebookId: 'nb1', path: 'notes/nb1/a.md' }] };
  render(lane({ row: mixed, assets: [{ notebookId: 'nb1', path: 'notes/nb1/x.pdf', name: 'x.pdf', size: 2048, rawUrl: '/x.pdf' } as never] }), { wrapper });
  await within(card('item-1')).findByText('Body of A');
  expect(card('asset-1').querySelector('.screen-file')).toHaveTextContent('x.pdf');
  expect(within(card('asset-1')).queryByRole('textbox')).toBeNull();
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

const altArrow = (target: Element, key: string) => fireEvent.keyDown(target, { key, code: key, altKey: true });

// Spec slice 20 (lane simplified): the lane is a display only. Order and chapters are edited in the contents column and the book, and new
// cards come from the contents column and the note panel, so no card or divider drags, moves by key or has an insertion line beside it,
// even inside the drag, move and insert contexts the compilation view gives its displays.
it('is a display only: no insertion line, end row, drag handle or keyboard move, inside every context the view gives it', async () => {
  const move = vi.fn(), choose = vi.fn();
  const insert: CompilationInsert = { gaps: true, dragging: false, choices: ['note', 'existing', 'chapter', 'asset'], choose, draftChapter: null, saveChapter: vi.fn(), cancelChapter: vi.fn() };
  const onRemove = vi.fn();
  render(createElement(DndContext, null, createElement(CompilationMoveContext.Provider, { value: move }, createElement(CompilationInsertContext.Provider, { value: insert }, lane({ row: chaptered, onRemove })))), { wrapper });
  await waitFor(() => expect(screen.getByText('Note A')).toBeInTheDocument());
  expect(screen.queryAllByRole('button', { name: 'Insert here' })).toHaveLength(0);
  expect(screen.queryByRole('button', { name: 'Add a section' })).not.toBeInTheDocument();
  expect(document.querySelector('.compilation-insert-gap, .compilation-insert-end')).toBeNull();
  expect(document.querySelector('[data-drag], [aria-keyshortcuts], [aria-roledescription="sortable"]')).toBeNull();
  expect(screen.queryByRole('group', { name: /^Move chapter heading:/ })).not.toBeInTheDocument();
  const title = screen.getByRole('button', { name: 'Note A' });
  title.focus();
  altArrow(title, 'ArrowRight');
  altArrow(title, 'ArrowDown');
  fireEvent.pointerDown(card('item-1').querySelector('.screen-card-header')!, { isPrimary: true, button: 0, clientX: 10, clientY: 10 });
  fireEvent.pointerMove(document, { isPrimary: true, clientX: 60, clientY: 10 });
  fireEvent.pointerUp(document, { isPrimary: true });
  expect(move).not.toHaveBeenCalled();
  expect(choose).not.toHaveBeenCalled();
  // A card and a divider keep their remove from the compilation.
  fireEvent.click(screen.getByRole('button', { name: 'Remove from compilation: Note A' }));
  expect(onRemove).toHaveBeenCalledWith('item-1');
  fireEvent.click(screen.getByRole('button', { name: 'Remove chapter heading (items stay): Internal meetings' }));
  expect(onRemove).toHaveBeenCalledWith('h1');
});

// The host's onOpen is the page's onOpenNote: the note panel on the 合輯 page, another pane in a Focus pane, the note screen on a phone.
it('opens a note card with its item and note from a click on its header, body or title, on a phone as on a desktop', async () => {
  const onOpen = vi.fn();
  render(lane({ row: two, onOpen }), { wrapper });
  fireEvent.click(await within(card('item-1')).findByText('Body of A'));
  fireEvent.click(card('item-1').querySelector('.screen-card-header')!);
  fireEvent.click(within(card('item-2')).getByRole('button', { name: 'Note B' }));
  expect(onOpen.mock.calls.map(([item, note]) => [item.id, note?.path])).toEqual([['item-1', 'notes/nb1/a.md'], ['item-1', 'notes/nb1/a.md'], ['item-2', 'notes/nb1/b.md']]);
  cleanup();
  phone();
  onOpen.mockClear();
  render(lane({ row: two, onOpen }), { wrapper });
  fireEvent.click(await within(card('item-2')).findByText('Body of B'));
  expect(onOpen.mock.calls.map(([item, note]) => [item.id, note?.path])).toEqual([['item-2', 'notes/nb1/b.md']]);
});

it('offers Arrange contents on a writable custom compilation', async () => {
  const onArrange = vi.fn();
  const { rerender } = render(lane({ row: chaptered, onArrange }), { wrapper });
  await screen.findByText('Note A');
  expect(screen.queryByRole('button', { name: /Arrange contents/ })).not.toBeInTheDocument();
  await chooseListOption('Pinned', 'Arrange contents');
  expect(onArrange).toHaveBeenCalledTimes(1);
  rerender(lane({ row: chaptered, onArrange, readOnly: true }));
  fireEvent.click(screen.getByRole('button', { name: 'Show list' }));
  expect(screen.queryByRole('button', { name: 'List options: Pinned' })).not.toBeInTheDocument();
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

it("shows the title of an anchored titled block once on its card: the block's own, the card's kept for keyboard and screen reader", async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ revision: REVISION, notes: [{ id: 'w', path: 'notes/nb1/weekly.md', notebookId: 'nb1', title: 'Weekly', content: ':::sidebar{title="## Utility"}\nDefined here.\n:::', tags: [], metadata: {} }] }), { headers: { 'Content-Type': 'application/json' } })));
  const onOpen = vi.fn();
  const items = [{ id: 't1', kind: 'note', notebookId: 'nb1', path: 'notes/nb1/weekly.md', anchor: 'Utility' } as const];
  render(lane({ row: { ...row, view: 'small', items }, onOpen }), { wrapper });
  await waitFor(() => expect(screen.getByText('Defined here.')).toBeInTheDocument());
  const title = card('t1').querySelector('.screen-card-title')!;
  expect(title).toHaveClass('sr-only', 'focus-visible:not-sr-only');
  fireEvent.click(title);
  expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ anchor: 'Utility' }), expect.objectContaining({ path: 'notes/nb1/weekly.md' }));
  // A thumbnail draws no block, so the card's title is the one drawn.
  cleanup();
  render(lane({ row: { ...row, view: 'thumbnail', items } }), { wrapper });
  await waitFor(() => expect(card('t1').querySelector('.screen-card-title')).toHaveTextContent('Utility'));
  expect(card('t1').querySelector('.screen-card-title')).not.toHaveClass('sr-only');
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
  // The note beside it still reads as a card, with no editor either.
  expect(card(itemA.id)).toHaveTextContent('Note A');
  expect(within(card(itemA.id)).queryByRole('textbox')).toBeNull();
  fireEvent.click(within(card('nest')).getByRole('button', { name: 'Inner' }));
  expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ path: inner.path }), expect.objectContaining({ title: 'Inner' }));
});

// Owner decision 10 (2026-11-30): a compilation tab in a Focus pane is a nested level, so a compilation among its items is a reference
// card naming it and its display; it reads nothing of what that compilation holds, not even its count.
it('shows a compilation item of a lane in a Focus pane (level 1) as a reference card naming it and its display, reading none of its members', async () => {
  const inner = { id: 'inner', path: 'notes/nb1/inner.compilation.yml', notebookId: 'nb1', title: 'Inner', content: 'version: 1\nid: inner\ntitle: Inner\narrangement: lane\nsize: medium\nsource: { kind: tag, tag: music }\n', tags: [], metadata: {} };
  const requests = vi.fn(async (_input: string) => Response.json({ revision: REVISION, notes: [{ id: 'a', path: 'notes/nb1/a.md', notebookId: 'nb1', title: 'Note A', content: 'Body of A', tags: [], metadata: {} }, inner] }));
  vi.stubGlobal('fetch', requests);
  const onOpen = vi.fn();
  const nested = { ...two, items: [itemA, { id: 'nest', kind: 'note' as const, notebookId: 'nb1', path: inner.path }] };
  const view = render(lane({ row: nested, nesting: 1, onOpen }), { wrapper });
  await waitFor(() => expect(card('nest').querySelector('.screen-nested-summary')).toHaveAttribute('data-display', 'medium'));
  expect(card('nest').querySelector('.screen-nested-summary')).toHaveAttribute('data-reference', '');
  expect(card('nest').querySelector('.screen-nested-summary')).toHaveTextContent(/^Medium$/);
  expect(requests.mock.calls.some(([url]) => String(url).includes('select=paths'))).toBe(false);
  fireEvent.click(within(card('nest')).getByRole('button', { name: 'Inner' }));
  expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ path: inner.path }), expect.objectContaining({ title: 'Inner' }));
  view.unmount();
  // At level 0 (zoom, until the 合輯 page) the same card counts its members.
  render(lane({ row: nested, nesting: 0 }), { wrapper });
  await waitFor(() => expect(requests.mock.calls.some(([url]) => String(url).includes('select=paths'))).toBe(true));
  expect(card('nest').querySelector('.screen-nested-summary')).not.toHaveAttribute('data-reference');
});

it('shows a component block on a card as its chip and children, and runs no frame there even where the deployment runs components', async () => {
  publishMdxComponents({ on: true, revision: 'r1' });
  const content = 'import Chart from \'./components/Chart.tsx\'\n\n<Chart title="π">\nUnder the **chart**.\n</Chart>\n\n## Later\n\n<Chart title="e" />\n';
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ revision: REVISION, notes: [{ id: 'm', path: 'notes/nb1/m.mdx', notebookId: 'nb1', title: 'Chart note', content, tags: [], metadata: {} }] })));
  try {
    render(lane({ row: { ...two, items: [{ id: 'mdx', kind: 'note', notebookId: 'nb1', path: 'notes/nb1/m.mdx' }, { id: 'later', kind: 'note', notebookId: 'nb1', path: 'notes/nb1/m.mdx', anchor: 'Later' }] } }), { wrapper });
    await waitFor(() => expect(card('mdx').querySelector('.mdx-component .mdx-component-tag')).toHaveTextContent('Chart'));
    expect(card('mdx').querySelector('.mdx-component-children strong')).toHaveTextContent('chart');
    // A heading's section names the components the whole note imports.
    expect(card('later').querySelector('.mdx-component[data-mdx-file="notes/nb1/components/Chart.tsx"] .mdx-component-tag')).toHaveTextContent('Chart');
    expect(document.querySelector('iframe')).toBeNull();
    expect(mountFrame).not.toHaveBeenCalled();
  } finally {
    publishMdxComponents({ on: false, revision: '' });
  }
});
