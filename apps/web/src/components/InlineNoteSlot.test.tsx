// @vitest-environment jsdom
import { createElement, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { type CompilationEditing, CompilationEditingProvider, useCompilationEditing, useCompilationEditingContext } from '../lib/compilation-editing.js';
import { DocumentPanelProvider, useDocumentPanelOwner, useDocumentPanelRail } from '../lib/document-panel/rail.js';
import { InlineToolbarContext } from '../lib/inline-toolbar.js';
import { PanelProvider } from '../lib/panel-context.js';
import { InlineNoteSlot, type InlineNoteSlotParts } from './InlineNoteSlot.js';
import type { FlushOutcome } from '../lib/note-editing.js';

const saveEditors = vi.fn<(keys?: readonly string[]) => Promise<FlushOutcome>>();
const refreshNotes = vi.fn<() => Promise<void>>();
vi.mock('../lib/note-editing.js', () => ({ useNoteEditing: () => ({ saveEditors, refreshNotes }) }));
/** Which slots are near the part in view; all of them while `all` is on. */
const near = vi.hoisted(() => ({ all: true, slots: new Set<string>() }));
vi.mock('../lib/near-viewport.js', async importOriginal => ({ ...await importOriginal<typeof import('../lib/near-viewport.js')>(), useNearViewport: (element: HTMLElement | null) => Boolean(element) && (near.all || near.slots.has(element!.dataset.inlineSlot ?? '')) }));
const editorText = vi.hoisted(() => ({ value: 'body', loading: new Set<string>(), dirty: new Set<string>() }));
vi.mock('./NoteEditorHost.js', () => ({
  HostedNoteEditor: ({ path, claim, frame, actionsSlot, documentPanel, onSession }: { path: string; claim?: boolean; frame: string; actionsSlot?: HTMLElement | null; documentPanel?: { owns: boolean; target: HTMLElement | null; }; onSession?: (session: { content: string; title: string; dirty: boolean; locked: boolean; } | null) => void; }) => {
    const area = useRef<HTMLTextAreaElement>(null);
    const title = path === 'notes/a.md' ? 'Alpha, retitled' : 'Beta';
    const dirty = editorText.dirty.has(path);
    useEffect(() => {
      onSession?.({ content: 'body', title, dirty, locked: false });
    }, [onSession, title, dirty]);
    useEffect(() => () => onSession?.(null), [onSession]);
    if (editorText.loading.has(path)) return createElement('p', { className: 'note-editor-placeholder', role: 'status' }, 'Loading note…');
    // The note's toolbar exposes its binding for the test; Bold acts on this editor's selection.
    const bold = () => {
      const element = area.current!;
      const { selectionStart: from, selectionEnd: to, value } = element;
      element.value = `${value.slice(0, from)}**${value.slice(from, to)}**${value.slice(to)}`;
    };
    // The structure of the real editor: the note's source textarea sits in the Markdown editor, and cell editors live inside the live editor's own DOM.
    return createElement('div', { 'data-markdown-editor': '' }, createElement('div', { className: 'raw' }, createElement('div', { className: 'row' }, createElement('textarea', { 'ref': area, 'aria-label': 'Note content', 'data-claim': String(claim), 'data-frame': frame, 'data-actions': actionsSlot ? 'slot' : actionsSlot === null ? 'none' : 'own', 'data-rail': documentPanel?.owns ? 'owner' : undefined, 'defaultValue': editorText.value }))), createElement('div', { className: 'cm-content' }, createElement('textarea', { 'aria-label': 'Cell editor', 'defaultValue': 'cell' })), actionsSlot && createPortal(createElement('div', { 'role': 'toolbar', 'aria-label': `Toolbar of ${title}` }, createElement('button', { type: 'button', onMouseDown: (event: MouseEvent) => event.preventDefault(), onClick: bold }, 'Bold')), actionsSlot), documentPanel?.owns && documentPanel.target && createPortal(createElement('div', null, createElement('button', { type: 'button' }, `Rail entry of ${title}`), createElement('input', { 'aria-label': `Rail field of ${title}` })), documentPanel.target));
  },
}));

const phone = (on: boolean) => vi.stubGlobal('matchMedia', (query: string) => ({ matches: on && query.includes('max-width'), addEventListener() {}, removeEventListener() {} }));

beforeEach(() => {
  editorText.value = 'body';
  editorText.loading.clear();
  editorText.dirty.clear();
  near.all = true;
  near.slots.clear();
  saveEditors.mockReset().mockResolvedValue('saved');
  refreshNotes.mockReset().mockResolvedValue();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.getSelection()?.removeAllRanges();
});

const onOpenZoom = vi.fn();
beforeEach(() => onOpenZoom.mockClear());
/* eslint-disable react/no-children-prop -- The slot's render prop is its children prop, passed through createElement. */
const Slot = ({ slot, path, title, writable = true, layout = 'fill' }: { slot: string; path: string; title: string; writable?: boolean; layout?: 'grow' | 'fill'; }) => createElement(InlineNoteSlot, { slot, notebookId: 'nb', path, title, writable, layout, reading: createElement('div', null, createElement('p', null, `${title} reads here`), createElement('a', { href: '#x' }, 'a link')), onOpenZoom, children: ({ body, frameProps }: InlineNoteSlotParts) => createElement('article', { 'aria-label': `slot ${slot}`, ...frameProps }, createElement('header', null, createElement('button', { className: 'screen-card-title' }, title)), body) });
/* eslint-enable react/no-children-prop */
let editingRef: CompilationEditing;
/** The host as a Book or a lane is: its bar, and the toolbar bound to the slot that has or last had focus, else to `inView`. */
const Host = ({ children, inView = 'a' }: { children: ReactNode; inView?: string; }) => {
  const editing = useCompilationEditing();
  /* eslint-disable react/globals -- The test probe captures the hook's result for assertions after React commits. */
  editingRef = editing;
  /* eslint-enable react/globals */
  return createElement(CompilationEditingProvider, { value: editing }, createElement(Bar, { inView }, children));
};
const Bar = ({ children, inView }: { children?: ReactNode; inView: string; }) => {
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const { focused } = useCompilationEditingContext();
  const bound = focused?.slot ?? inView;
  const toolbar = useMemo(() => ({ target, bound }), [target, bound]);
  return createElement('div', null, createElement('div', { 'aria-label': 'book bar', 'ref': setTarget }), createElement(InlineToolbarContext.Provider, { value: toolbar }, children));
};
const two = (props: { writable?: boolean; } = {}) => createElement(Host, null, createElement(Slot, { slot: 'a', path: 'notes/a.md', title: 'Alpha', ...props }), createElement(Slot, { slot: 'b', path: 'notes/b.md', title: 'Beta', ...props }));
const frame = (slot: string) => screen.getByLabelText(`slot ${slot}`);
const bar = () => screen.getByLabelText('book bar');

it("is the note's editor at once, as in a Focus pane: no click, no Edit, no Done, and it claims nothing from another host", async () => {
  render(two());
  const editor = within(frame('b')).getByLabelText('Note content');
  expect(editor).toHaveAttribute('data-frame', 'inline');
  expect(editor).not.toHaveAttribute('data-claim', 'true');
  expect(within(frame('a')).getByLabelText('Note content')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^Edit / })).toBeNull();
  expect(screen.queryByRole('button', { name: /^Finish editing/ })).toBeNull();
  expect(frame('a')).not.toHaveAttribute('data-editing');
  // Typing goes straight into the editor: nothing has to start first.
  fireEvent.change(editor, { target: { value: 'typed' } });
  expect(editor).toHaveValue('typed');
  // Once the editor shows the note, the note as it reads is gone, and the heading follows the editor's title.
  await waitFor(() => expect(within(frame('a')).queryByText('Alpha reads here')).toBeNull());
  expect(within(frame('a')).getByRole('group', { name: 'Alpha, retitled' })).toHaveAttribute('data-layout', 'fill');
});

it('keeps the note as it reads in place until the editor has built the note, its editor hidden over it', async () => {
  editorText.loading.add('notes/a.md');
  const { rerender } = render(two());
  expect(within(frame('a')).getByText('Alpha reads here')).toBeInTheDocument();
  expect(within(frame('a')).getByRole('group', { name: 'Alpha, retitled' })).toHaveAttribute('data-pending');
  editorText.loading.clear();
  rerender(two());
  await waitFor(() => expect(within(frame('a')).queryByText('Alpha reads here')).toBeNull());
  expect(within(frame('a')).getByRole('group', { name: 'Alpha, retitled' })).not.toHaveAttribute('data-pending');
});

it('mounts editors only for slots near the part in view; the others read, and one that comes near becomes an editor', () => {
  near.all = false;
  near.slots.add('a');
  const { rerender } = render(two());
  expect(within(frame('a')).getByLabelText('Note content')).toBeInTheDocument();
  expect(within(frame('b')).queryByLabelText('Note content')).toBeNull();
  expect(within(frame('b')).getByText('Beta reads here')).toBeInTheDocument();
  near.slots.clear();
  near.slots.add('b');
  rerender(two());
  expect(within(frame('b')).getByLabelText('Note content')).toBeInTheDocument();
  expect(within(frame('a')).queryByLabelText('Note content')).toBeNull();
  expect(within(frame('a')).getByText('Alpha reads here')).toBeInTheDocument();
});

it('keeps the editor of a slot that holds focus or unsaved typing when it leaves the part in view', () => {
  near.all = false;
  near.slots.add('a').add('b');
  editorText.dirty.add('notes/b.md');
  const { rerender } = render(two());
  fireEvent.focus(within(frame('a')).getByLabelText('Note content'));
  near.slots.clear();
  rerender(two());
  expect(within(frame('a')).getByLabelText('Note content')).toBeInTheDocument();
  expect(within(frame('b')).getByLabelText('Note content')).toBeInTheDocument();
});

it("puts one toolbar in the host's bar, the slot in view's, and moves it to the slot focus moves to; its Bold acts on that slot's editor", async () => {
  editorText.value = 'word';
  render(two());
  expect(within(bar()).getByRole('toolbar', { name: 'Toolbar of Alpha, retitled' })).toBeInTheDocument();
  expect(within(frame('a')).getByLabelText('Note content')).toHaveAttribute('data-actions', 'slot');
  expect(within(frame('b')).getByLabelText('Note content')).toHaveAttribute('data-actions', 'none');
  const beta = within(frame('b')).getByLabelText('Note content') as HTMLTextAreaElement;
  act(() => beta.focus());
  await waitFor(() => expect(within(bar()).getByRole('toolbar', { name: 'Toolbar of Beta' })).toBeInTheDocument());
  expect(within(bar()).getAllByRole('toolbar')).toHaveLength(1);
  expect(within(frame('a')).getByLabelText('Note content')).toHaveAttribute('data-actions', 'none');
  beta.setSelectionRange(0, 4);
  fireEvent.click(within(bar()).getByRole('button', { name: 'Bold' }));
  expect(beta).toHaveValue('**word**');
  expect(within(frame('a')).getByLabelText('Note content')).toHaveValue('word');
  // Focus on the toolbar itself keeps it with the slot it serves.
  act(() => within(bar()).getByRole('button', { name: 'Bold' }).focus());
  expect(within(bar()).getByRole('toolbar', { name: 'Toolbar of Beta' })).toBeInTheDocument();
});

it('keeps the toolbar with the slot that last had focus once focus leaves it inside the compilation, and lets it go when focus leaves the compilation', async () => {
  render(two());
  act(() => within(frame('b')).getByLabelText('Note content').focus());
  await waitFor(() => expect(within(bar()).getByRole('toolbar', { name: 'Toolbar of Beta' })).toBeInTheDocument());
  act(() => (document.activeElement as HTMLElement).blur());
  expect(within(bar()).getByRole('toolbar', { name: 'Toolbar of Beta' })).toBeInTheDocument();
  act(() => editingRef.leave());
  expect(within(bar()).getByRole('toolbar', { name: 'Toolbar of Alpha, retitled' })).toBeInTheDocument();
});

// Owner request (0.61.0): 「合輯右側，如果我正在 edit 某篇，右邊能不能保留有 note editor 的 pane btn」.
it("hands the rail's document tools to the slot serving the toolbar, the one in view and then the one focus moves to; the note panel keeps them while open; a phone's slots and a host without slots leave the rail without them", async () => {
  let rail: ReturnType<typeof useDocumentPanelRail>;
  const Rail = () => {
    /* eslint-disable react/globals -- The test probe captures the hook's result for assertions after React commits. */
    rail = useDocumentPanelRail();
    /* eslint-enable react/globals */
    return null;
  };
  // The 合輯 page's note panel, claiming the rail over the book while it is open.
  const NotePanel = ({ open }: { open: boolean; }) => {
    useDocumentPanelOwner(open ? { rank: 'panel', note: { notebookId: 'nb', path: 'notes/c.md' } } : null);
    return null;
  };
  const page = (panel: boolean, book = two()) => createElement(PanelProvider, null, createElement(DocumentPanelProvider, null, createElement(Rail), createElement(NotePanel, { open: panel }), book));
  const owners = () => ['a', 'b'].map(slot => within(frame(slot)).getByLabelText('Note content').dataset.rail);
  const view = render(page(false));
  await waitFor(() => expect(owners()).toEqual(['owner', undefined]));
  expect(rail!).toEqual({ enabled: true, onContainer: expect.any(Function) });
  act(() => within(frame('b')).getByLabelText('Note content').focus());
  await waitFor(() => expect(owners()).toEqual([undefined, 'owner']));
  view.rerender(page(true));
  await waitFor(() => expect(owners()).toEqual([undefined, undefined]));
  view.rerender(page(false));
  await waitFor(() => expect(owners()).toEqual([undefined, 'owner']));
  view.rerender(page(false, createElement(Host, null)));
  expect(rail!).toBeUndefined();
  view.unmount();

  // A phone's slot edits after a double tap, with its Done bar only.
  phone(true);
  render(page(false));
  doubleTap(screen.getByText('Beta reads here'));
  await waitFor(() => expect(frame('b')).toHaveAttribute('data-editing'));
  expect(within(frame('b')).getByLabelText('Note content').dataset.rail).toBeUndefined();
  expect(rail!).toBeUndefined();
});

// Review F004: focus in the owner's tools in the rail is focus in its section, so scrolling away keeps the tools (and a field
// half typed in them) where they are.
it("keeps the rail's tools with the slot whose field in the rail holds focus, though another slot comes into view; an entry there leaves them following the view", async () => {
  const Rail = () => {
    const rail = useDocumentPanelRail();
    return rail ? createElement('div', { 'ref': rail.onContainer, 'aria-label': 'rail' }) : null;
  };
  const page = (inView: string) => createElement(PanelProvider, null, createElement(DocumentPanelProvider, null, createElement(Rail), createElement(Host, { inView } as { inView: string; children: ReactNode; }, createElement(Slot, { slot: 'a', path: 'notes/a.md', title: 'Alpha' }), createElement(Slot, { slot: 'b', path: 'notes/b.md', title: 'Beta' }))));
  const view = render(page('a'));
  // The outline's entries take focus as it opens: focus on one leaves the tools following the slot in view.
  act(() => screen.getByRole('button', { name: 'Rail entry of Alpha, retitled' }).focus());
  view.rerender(page('b'));
  await screen.findByLabelText('Rail field of Beta');
  view.rerender(page('a'));
  const field = await screen.findByLabelText('Rail field of Alpha, retitled');
  act(() => field.focus());
  view.rerender(page('b'));
  expect(screen.getByLabelText('Rail field of Alpha, retitled')).toBe(field);
  expect(field).toHaveFocus();
  expect(screen.queryByLabelText('Rail field of Beta')).toBeNull();
});

it('focuses the editor of a slot asked to take focus, with the text it names selected, mounting it though it is far', async () => {
  near.all = false;
  editorText.value = 'Start writing here';
  render(two());
  expect(within(frame('b')).queryByLabelText('Note content')).toBeNull();
  await act(async () => void await editingRef.start({ slot: 'b', key: 'nb:notes/b.md', select: 'writing' }));
  const area = within(frame('b')).getByLabelText('Note content') as HTMLTextAreaElement;
  await waitFor(() => expect(area).toHaveFocus());
  expect([area.selectionStart, area.selectionEnd]).toEqual([6, 13]);
  expect(within(bar()).getByRole('toolbar', { name: 'Toolbar of Beta' })).toBeInTheDocument();
  await waitFor(() => expect(editingRef.request).toBeNull());
});

it('saves every mounted editor when the compilation finishes, and lets the slot that had focus go', async () => {
  render(two());
  act(() => within(frame('b')).getByLabelText('Note content').focus());
  await waitFor(() => expect(editingRef.focused?.slot).toBe('b'));
  let saved = false;
  await act(async () => void (saved = await editingRef.finish()));
  expect(saved).toBe(true);
  expect(saveEditors).toHaveBeenCalledWith(['nb:notes/a.md', 'nb:notes/b.md']);
  expect(editingRef.focused).toBeNull();
  saveEditors.mockResolvedValue('failed');
  await act(async () => void (saved = await editingRef.finish()));
  expect(saved).toBe(false);
});

it('refits a Book source when wrapping changes with the available width, not on its own height change', async () => {
  const watches = new Map<Element, (width: number) => void>();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private callback: ResizeObserverCallback) {}
      observe(target: Element) {
        watches.set(target, width => this.callback([{ target, contentRect: { width } } as ResizeObserverEntry], this as unknown as ResizeObserver));
      }
      disconnect() {}
    },
  );
  render(createElement(Host, null, createElement(Slot, { slot: 'a', path: 'notes/a.md', title: 'Alpha', layout: 'grow' })));
  const area = within(frame('a')).getByLabelText('Note content');
  await waitFor(() => expect(watches.has(area)).toBe(true));
  const height = vi.fn(() => 220);
  Object.defineProperty(area, 'scrollHeight', { configurable: true, get: height });
  const resize = watches.get(area)!;
  act(() => resize(640));
  expect(area.style.height).toBe('220px');
  height.mockReturnValue(412);
  act(() => resize(320));
  expect(area.style.height).toBe('412px');
  height.mockClear();
  act(() => resize(320));
  expect(height).not.toHaveBeenCalled();
  height.mockReturnValue(220);
  act(() => resize(640));
  expect(area.style.height).toBe('220px');
});

it("sizes the source textarea of a Book section to its lines, and leaves a card's alone", async () => {
  let lines = 321;
  Object.defineProperty(HTMLTextAreaElement.prototype, 'scrollHeight', { configurable: true, get: () => lines });
  try {
    render(createElement(Host, null, createElement(Slot, { slot: 'a', path: 'notes/a.md', title: 'Alpha', layout: 'grow' }), createElement(Slot, { slot: 'b', path: 'notes/b.md', title: 'Beta', layout: 'fill' })));
    const area = within(frame('a')).getByLabelText('Note content');
    await waitFor(() => expect(area).toHaveStyle({ height: '321px' }));
    lines = 480;
    fireEvent.input(area);
    expect(area).toHaveStyle({ height: '480px' });
    // A cell or block editor inside the live editor is not the note's source, even in a Book section.
    expect(within(frame('a')).getByLabelText('Cell editor').style.height).toBe('');
    await act(async () => {});
    expect(within(frame('b')).getByLabelText('Note content').style.height).toBe('');
  } finally {
    Reflect.deleteProperty(HTMLTextAreaElement.prototype, 'scrollHeight');
  }
});

// On a phone a slot reads, as a phone's note does: a tap opens zoom and a double tap edits in place, with Done to end.
const tap = (element: Element) => {
  const touch = { clientX: 10, clientY: 10 };
  fireEvent.touchStart(element, { touches: [touch], changedTouches: [touch] });
  return fireEvent.touchEnd(element, { touches: [], changedTouches: [touch] });
};
const doubleTap = (element: Element) => {
  tap(element);
  fireEvent.pointerDown(element, { pointerType: 'touch' });
  fireEvent.click(element);
  return tap(element);
};

it('reads on a phone: a tap opens zoom, a link does not, and a double tap edits without the zoom', async () => {
  phone(true);
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    render(two());
    expect(screen.queryByLabelText('Note content')).toBeNull();
    fireEvent.pointerDown(screen.getByText('Alpha reads here'), { pointerType: 'touch' });
    fireEvent.click(screen.getByText('Alpha reads here'));
    await act(async () => void vi.advanceTimersByTime(500));
    expect(onOpenZoom).toHaveBeenCalledTimes(1);
    fireEvent.click(within(frame('a')).getByText('a link'), { pointerType: 'touch' });
    expect(onOpenZoom).toHaveBeenCalledTimes(1);
    // The second tap's touchend is cancelled, so the browser sends no click.
    expect(doubleTap(screen.getByText('Beta reads here'))).toBe(false);
    await waitFor(() => expect(frame('b')).toHaveAttribute('data-editing'));
    await act(async () => void vi.advanceTimersByTime(500));
    expect(onOpenZoom).toHaveBeenCalledTimes(1);
    const editor = within(frame('b')).getByLabelText('Note content');
    expect(editor).toHaveAttribute('data-claim', 'true');
    await waitFor(() => expect(editor).toHaveFocus());
  } finally {
    vi.useRealTimers();
  }
});

it("puts a phone's editing toolbar with Done in the host's bar, and Done or Escape save and return to reading", async () => {
  phone(true);
  render(two());
  doubleTap(screen.getByText('Alpha reads here'));
  const done = await within(bar()).findByRole('button', { name: 'Finish editing Alpha, retitled' });
  expect(within(frame('a')).getByLabelText('Note content')).toHaveAttribute('data-actions', 'slot');
  fireEvent.click(done);
  await waitFor(() => expect(frame('a')).not.toHaveAttribute('data-editing'));
  expect(saveEditors).toHaveBeenCalledWith(['nb:notes/a.md']);
  expect(within(frame('a')).getByRole('button', { name: 'Alpha' })).toHaveFocus();
  doubleTap(screen.getByText('Beta reads here'));
  const editor = await within(frame('b')).findByLabelText('Note content');
  await waitFor(() => expect(editor).toHaveFocus());
  fireEvent.keyDown(editor, { key: 'Escape' });
  await waitFor(() => expect(frame('b')).not.toHaveAttribute('data-editing'));
  expect(bar()).toBeEmptyDOMElement();
});

it('edits one slot at a time on a phone, and keeps the first when saving it fails (E6, E7)', async () => {
  phone(true);
  render(two());
  doubleTap(screen.getByText('Alpha reads here'));
  await within(frame('a')).findByLabelText('Note content');
  saveEditors.mockResolvedValue('failed');
  doubleTap(screen.getByText('Beta reads here'));
  await waitFor(() => expect(saveEditors).toHaveBeenCalled());
  await act(async () => {});
  expect(frame('a')).toHaveAttribute('data-editing');
  expect(frame('b')).not.toHaveAttribute('data-editing');
  saveEditors.mockResolvedValue('saved');
  doubleTap(screen.getByText('Beta reads here'));
  await waitFor(() => expect(frame('b')).toHaveAttribute('data-editing'));
  expect(frame('a')).not.toHaveAttribute('data-editing');
  expect(screen.getAllByLabelText('Note content')).toHaveLength(1);
});

const SOURCE = '# Title\n\nFirst para\n\nSecond **bold** text';
/* eslint-disable react/no-children-prop -- The slot's render prop is its children prop, passed through createElement. */
const SourceSlot = () => createElement(InlineNoteSlot, { slot: 's', notebookId: 'nb', path: 'notes/s.md', title: 'Sourced', writable: true, layout: 'grow', source: SOURCE, reading: createElement('div', null, createElement('h1', { 'data-source-line': '1' }, 'Title'), createElement('p', { 'data-source-line': '3' }, 'First para'), createElement('p', { 'data-source-line': '5' }, 'Second ', createElement('strong', null, 'bold'), ' text')), onOpenZoom, children: ({ body, frameProps }: InlineNoteSlotParts) => createElement('section', { 'aria-label': 'slot s', ...frameProps }, body) });
/* eslint-enable react/no-children-prop */

it('puts the caret where a double tap on a phone landed, at the start of the block where the browser cannot say which character', async () => {
  phone(true);
  editorText.value = SOURCE;
  const doc = document as unknown as { elementFromPoint?: (x: number, y: number) => Element | null; };
  const before = doc.elementFromPoint;
  doc.elementFromPoint = () => screen.getByText('First para');
  try {
    render(createElement(Host, null, createElement(SourceSlot)));
    doubleTap(screen.getByText('First para'));
    const area = await within(frame('s')).findByLabelText('Note content') as HTMLTextAreaElement;
    await waitFor(() => expect(area).toHaveFocus());
    expect(area.selectionStart).toBe(SOURCE.indexOf('First'));
  } finally {
    doc.elementFromPoint = before;
  }
});
