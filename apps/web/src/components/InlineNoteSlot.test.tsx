// @vitest-environment jsdom
import { createElement, type ReactNode, useEffect, useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { CompilationEditingProvider, useCompilationEditing } from '../lib/compilation-editing.js';
import { InlineToolbarTarget } from '../lib/inline-toolbar.js';
import { InlineNoteSlot, type InlineNoteSlotParts } from './InlineNoteSlot.js';

const flushEditors = vi.fn<(keys?: readonly string[]) => Promise<boolean>>();
const refreshNotes = vi.fn<() => Promise<void>>();
vi.mock('../lib/note-editing.js', () => ({ useNoteEditing: () => ({ flushEditors, refreshNotes }) }));
const editorText = vi.hoisted(() => ({ value: 'body' }));
vi.mock('./NoteEditorHost.js', () => ({
  HostedNoteEditor: ({ path, claim, frame, actionsSlot, onSession }: { path: string; claim?: boolean; frame: string; actionsSlot?: HTMLElement | null; onSession?: (session: { content: string; title: string; dirty: boolean; locked: boolean; } | null) => void; }) => {
    useEffect(() => {
      onSession?.({ content: 'body', title: path === 'notes/a.md' ? 'Alpha, retitled' : 'Beta', dirty: false, locked: false });
      return () => onSession?.(null);
    }, [onSession, path]);
    // The structure of the real editor: the note's source textarea sits in the Markdown editor, and cell editors live inside the live editor's own DOM.
    return createElement('div', { 'data-markdown-editor': '' }, createElement('div', { className: 'raw' }, createElement('div', { className: 'row' }, createElement('textarea', { 'aria-label': 'Note content', 'data-claim': String(claim), 'data-frame': frame, 'data-actions': actionsSlot ? 'slot' : 'none', 'defaultValue': editorText.value }))), createElement('div', { className: 'cm-content' }, createElement('textarea', { 'aria-label': 'Cell editor', 'defaultValue': 'cell' })));
  },
}));

beforeEach(() => {
  editorText.value = 'body';
  flushEditors.mockReset().mockResolvedValue(true);
  refreshNotes.mockReset().mockResolvedValue();
});
afterEach(() => {
  cleanup();
  window.getSelection()?.removeAllRanges();
});

const onOpenZoom = vi.fn();
beforeEach(() => onOpenZoom.mockClear());
/* eslint-disable react/no-children-prop -- The slot's render prop is its children prop, passed through createElement. */
const Slot = ({ slot, path, title, writable = true, layout = 'fill' }: { slot: string; path: string; title: string; writable?: boolean; layout?: 'grow' | 'fill'; }) => createElement(InlineNoteSlot, { slot, notebookId: 'nb', path, title, writable, layout, reading: createElement('div', null, createElement('p', null, `${title} reads here`), createElement('a', { href: '#x' }, 'a link')), onOpenZoom, children: ({ toolbar, body, frameProps }: InlineNoteSlotParts) => createElement('article', { 'aria-label': `slot ${slot}`, ...frameProps }, toolbar, createElement('header', null, createElement('button', { className: 'screen-card-title' }, title)), body) });
/* eslint-enable react/no-children-prop */
const Harness = ({ children }: { children: ReactNode; }) => createElement(CompilationEditingProvider, { value: useCompilationEditing() }, children);
const two = (props: { writable?: boolean; } = {}) => createElement(Harness, null, createElement(Slot, { slot: 'a', path: 'notes/a.md', title: 'Alpha', ...props }), createElement(Slot, { slot: 'b', path: 'notes/b.md', title: 'Beta', ...props }));
const frame = (slot: string) => screen.getByLabelText(`slot ${slot}`);
const click = (element: Element, pointerType = 'mouse') => {
  fireEvent.pointerDown(element, { pointerType });
  fireEvent.click(element, { pointerType });
};

it('offers no Edit button: the body is what a click edits', () => {
  render(two());
  expect(screen.queryByRole('button', { name: /^Edit / })).toBeNull();
  expect(screen.queryByRole('button', { name: /^Finish editing/ })).toBeNull();
});

it("turns the slot into the note's editor in place, focused at the start, with Done in its toolbar", async () => {
  render(two());
  click(within(frame('a')).getByText('Alpha reads here'));
  await waitFor(() => expect(frame('a')).toHaveAttribute('data-editing'));
  const editor = within(frame('a')).getByLabelText('Note content');
  expect(editor).toHaveAttribute('data-frame', 'inline');
  expect(editor).toHaveAttribute('data-claim', 'true');
  // The heading takes the editor's title once the editor reports it, as the E10 test below waits for too.
  expect(await within(frame('a')).findByRole('group', { name: 'Alpha, retitled' })).toHaveAttribute('data-layout', 'fill');
  await waitFor(() => expect(editor).toHaveFocus());
  expect((editor as HTMLTextAreaElement).selectionStart).toBe(0);
  expect(within(frame('a')).queryByText('Alpha reads here')).toBeNull();
  expect(frame('b')).not.toHaveAttribute('data-editing');
});

it("follows the editor's title while it edits (E10)", async () => {
  render(two());
  click(within(frame('a')).getByText('Alpha reads here'));
  expect(await within(frame('a')).findByRole('button', { name: 'Finish editing Alpha, retitled' })).toHaveTextContent('Done');
});

it('edits on a mouse or pen click of the body, but opens zoom for a touch tap, a link, a selection or a read-only note', async () => {
  render(two());
  click(screen.getByText('Alpha reads here'), 'touch');
  // A tap's zoom waits to see whether a second tap makes it a double tap.
  await waitFor(() => expect(onOpenZoom).toHaveBeenCalledTimes(1));
  expect(frame('a')).not.toHaveAttribute('data-editing');
  click(within(frame('a')).getByText('a link'), 'mouse');
  expect(onOpenZoom).toHaveBeenCalledTimes(1);
  expect(frame('a')).not.toHaveAttribute('data-editing');
  const range = document.createRange();
  range.selectNodeContents(screen.getByText('Alpha reads here'));
  window.getSelection()?.addRange(range);
  click(screen.getByText('Alpha reads here'));
  expect(frame('a')).not.toHaveAttribute('data-editing');
  window.getSelection()?.removeAllRanges();
  click(screen.getByText('Alpha reads here'), 'pen');
  await waitFor(() => expect(frame('a')).toHaveAttribute('data-editing'));
});

it('opens zoom for a mouse click on the body of a note that cannot be edited (E2)', () => {
  onOpenZoom.mockClear();
  render(two({ writable: false }));
  click(screen.getByText('Beta reads here'));
  expect(onOpenZoom).toHaveBeenCalledTimes(1);
  expect(frame('b')).not.toHaveAttribute('data-editing');
});

it('saves and returns to reading on Done, leaving focus on the title', async () => {
  render(two());
  click(within(frame('a')).getByText('Alpha reads here'));
  fireEvent.click(await within(frame('a')).findByRole('button', { name: /^Finish editing/ }));
  await waitFor(() => expect(frame('a')).not.toHaveAttribute('data-editing'));
  expect(flushEditors).toHaveBeenCalledWith(['nb:notes/a.md']);
  expect(within(frame('a')).getByText('Alpha reads here')).toBeInTheDocument();
  expect(within(frame('a')).getByRole('button', { name: 'Alpha' })).toHaveFocus();
});

it('leaves the slot on an Escape nothing in the editor wanted, and stops there (K2)', async () => {
  const outer = vi.fn();
  document.addEventListener('keydown', outer);
  render(two());
  click(within(frame('a')).getByText('Alpha reads here'));
  const editor = await within(frame('a')).findByLabelText('Note content');
  await waitFor(() => expect(editor).toHaveFocus());
  fireEvent.keyDown(editor, { key: 'Escape' });
  await waitFor(() => expect(frame('a')).not.toHaveAttribute('data-editing'));
  expect(within(frame('a')).getByRole('button', { name: 'Alpha' })).toHaveFocus();
  // The key ends at the slot: the zoomed compilation's own Escape listener never sees it, so a second Escape closes the compilation.
  expect(outer).not.toHaveBeenCalled();
  document.removeEventListener('keydown', outer);
});

it('keeps an Escape the editor used for itself, and one that confirms an IME composition', async () => {
  render(two());
  click(within(frame('a')).getByText('Alpha reads here'));
  const editor = await within(frame('a')).findByLabelText('Note content');
  editor.addEventListener('keydown', event => event.preventDefault(), { once: true });
  fireEvent.keyDown(editor, { key: 'Escape' });
  fireEvent.keyDown(editor, { key: 'Escape', isComposing: true });
  await act(async () => {});
  expect(frame('a')).toHaveAttribute('data-editing');
  expect(flushEditors).not.toHaveBeenCalled();
});

it('stays in edit mode when the note cannot be saved (E7)', async () => {
  render(two());
  click(within(frame('a')).getByText('Alpha reads here'));
  const done = await within(frame('a')).findByRole('button', { name: /^Finish editing/ });
  flushEditors.mockResolvedValue(false);
  fireEvent.click(done);
  await waitFor(() => expect(flushEditors).toHaveBeenCalled());
  await act(async () => {});
  expect(frame('a')).toHaveAttribute('data-editing');
  expect(within(frame('a')).getByLabelText('Note content')).toBeInTheDocument();
});

it('edits at most one slot at a time: opening another saves the first and moves editing (E6)', async () => {
  render(two());
  click(within(frame('a')).getByText('Alpha reads here'));
  await within(frame('a')).findByLabelText('Note content');
  click(within(frame('b')).getByText('Beta reads here'));
  await waitFor(() => expect(frame('b')).toHaveAttribute('data-editing'));
  expect(flushEditors).toHaveBeenCalledWith(['nb:notes/a.md']);
  expect(frame('a')).not.toHaveAttribute('data-editing');
  expect(screen.getAllByLabelText('Note content')).toHaveLength(1);
});

it('keeps the first slot when saving it fails, so the second does not open', async () => {
  render(two());
  click(within(frame('a')).getByText('Alpha reads here'));
  await within(frame('a')).findByLabelText('Note content');
  flushEditors.mockResolvedValue(false);
  click(within(frame('b')).getByText('Beta reads here'));
  await waitFor(() => expect(flushEditors).toHaveBeenCalled());
  await act(async () => {});
  expect(frame('a')).toHaveAttribute('data-editing');
  expect(frame('b')).not.toHaveAttribute('data-editing');
});

/* eslint-disable react/no-children-prop -- The slot's render prop is its children prop, passed through createElement. */
it('keeps the heading where it was on screen when it begins editing, whatever resized above it (E1)', async () => {
  // jsdom has no layout: the frame reports where its heading is, 200px higher once the sections above have shrunk.
  const SlotWithLayout = () =>
    createElement(InlineNoteSlot, {
      slot: 'a',
      notebookId: 'nb',
      path: 'notes/a.md',
      title: 'Alpha',
      writable: true,
      layout: 'grow',
      reading: createElement('p', null, 'Alpha reads here'),
      onOpenZoom,
      children: ({ toolbar, body, frameProps }: InlineNoteSlotParts) =>
        createElement(
          'article',
          {
            'aria-label': 'slot a',
            ...frameProps,
            'ref': (element: HTMLElement | null) => {
              frameProps.ref(element);
              if (element) element.getBoundingClientRect = () => ({ top: element.hasAttribute('data-editing') ? 100 : 300 }) as DOMRect;
            },
          },
          toolbar,
          body,
        ),
    });
  const { container } = render(createElement(Harness, null, createElement('div', { 'data-testid': 'scroller', 'style': { overflowY: 'auto' } }, createElement(SlotWithLayout))));
  const scroller = screen.getByTestId('scroller');
  Object.defineProperty(scroller, 'scrollHeight', { value: 2000, configurable: true });
  Object.defineProperty(scroller, 'clientHeight', { value: 500, configurable: true });
  scroller.scrollTop = 700;
  click(within(container).getByText('Alpha reads here'));
  await waitFor(() => expect(screen.getByLabelText('slot a')).toHaveAttribute('data-editing'));
  expect(scroller.scrollTop).toBe(500);
});
/* eslint-enable react/no-children-prop */

it("sizes the source textarea of a Book section to its lines, and leaves a card's alone", async () => {
  let lines = 321;
  Object.defineProperty(HTMLTextAreaElement.prototype, 'scrollHeight', { configurable: true, get: () => lines });
  try {
    render(createElement(Harness, null, createElement(Slot, { slot: 'a', path: 'notes/a.md', title: 'Alpha', layout: 'grow' }), createElement(Slot, { slot: 'b', path: 'notes/b.md', title: 'Beta', layout: 'fill' })));
    click(within(frame('a')).getByText('Alpha reads here'));
    const area = await within(frame('a')).findByLabelText('Note content');
    await waitFor(() => expect(area).toHaveStyle({ height: '321px' }));
    lines = 480;
    fireEvent.input(area);
    expect(area).toHaveStyle({ height: '480px' });
    // A cell or block editor inside the live editor is not the note's source, even in a Book section.
    expect(within(frame('a')).getByLabelText('Cell editor').style.height).toBe('');
    click(within(frame('b')).getByText('Beta reads here'));
    const card = await within(frame('b')).findByLabelText('Note content');
    await act(async () => {});
    expect(card.style.height).toBe('');
  } finally {
    Reflect.deleteProperty(HTMLTextAreaElement.prototype, 'scrollHeight');
  }
});

it('collapses a selection in the source textarea on Escape before it leaves the slot (K2)', async () => {
  render(two());
  click(within(frame('a')).getByText('Alpha reads here'));
  const area = (await within(frame('a')).findByLabelText('Note content')) as HTMLTextAreaElement;
  area.setSelectionRange(0, 4);
  fireEvent.keyDown(area, { key: 'Escape' });
  expect(area.selectionStart).toBe(area.selectionEnd);
  expect(frame('a')).toHaveAttribute('data-editing');
  expect(flushEditors).not.toHaveBeenCalled();
  fireEvent.keyDown(area, { key: 'Escape' });
  await waitFor(() => expect(frame('a')).not.toHaveAttribute('data-editing'));
});

const SOURCE = '# Title\n\nFirst para\n\nSecond **bold** text';
/* eslint-disable react/no-children-prop -- The slot's render prop is its children prop, passed through createElement. */
const SourceSlot = () => createElement(InlineNoteSlot, { slot: 's', notebookId: 'nb', path: 'notes/s.md', title: 'Sourced', writable: true, layout: 'grow', source: SOURCE, reading: createElement('div', null, createElement('h1', { 'data-source-line': '1' }, 'Title'), createElement('p', { 'data-source-line': '3' }, 'First para'), createElement('p', { 'data-source-line': '5' }, 'Second ', createElement('strong', null, 'bold'), ' text')), onOpenZoom, children: ({ toolbar, body, frameProps }: InlineNoteSlotParts) => createElement('section', { 'aria-label': 'slot s', ...frameProps }, toolbar, body) });
/* eslint-enable react/no-children-prop */

it('puts the caret at the start of the clicked block where the browser cannot say which character', async () => {
  editorText.value = SOURCE;
  render(createElement(Harness, null, createElement(SourceSlot)));
  click(screen.getByText('First para'));
  const area = await within(frame('s')).findByLabelText('Note content') as HTMLTextAreaElement;
  await waitFor(() => expect(area).toHaveFocus());
  expect(area.selectionStart).toBe(SOURCE.indexOf('First'));
});

it('puts the caret at the clicked character, past the Markdown around it', async () => {
  editorText.value = SOURCE;
  const doc = document as unknown as { caretRangeFromPoint?: (x: number, y: number) => Range; };
  doc.caretRangeFromPoint = () => {
    const range = document.createRange();
    range.setStart(screen.getByText('bold').firstChild!, 2);
    return range;
  };
  try {
    render(createElement(Harness, null, createElement(SourceSlot)));
    click(screen.getByText('bold'));
    const area = await within(frame('s')).findByLabelText('Note content') as HTMLTextAreaElement;
    await waitFor(() => expect(area).toHaveFocus());
    expect(area.selectionStart).toBe(SOURCE.indexOf('bold') + 2);
  } finally {
    delete doc.caretRangeFromPoint;
  }
});

it('does not edit after a press that dragged to select text', async () => {
  render(two());
  const text = screen.getByText('Alpha reads here');
  fireEvent.pointerDown(text, { pointerType: 'mouse', clientX: 0, clientY: 0 });
  fireEvent.click(text, { pointerType: 'mouse', clientX: 40, clientY: 0 });
  await act(async () => {});
  expect(frame('a')).not.toHaveAttribute('data-editing');
  expect(onOpenZoom).not.toHaveBeenCalled();
});

it('edits on a double tap of the body, without the single tap opening zoom', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    render(two());
    const text = screen.getByText('Alpha reads here');
    const tap = () => {
      const touch = { clientX: 10, clientY: 10 };
      fireEvent.touchStart(text, { touches: [touch], changedTouches: [touch] });
      return fireEvent.touchEnd(text, { touches: [], changedTouches: [touch] });
    };
    // The first tap sends its click; the second's touchend is cancelled, so the browser sends none.
    tap();
    click(text, 'touch');
    expect(tap()).toBe(false);
    await waitFor(() => expect(frame('a')).toHaveAttribute('data-editing'));
    await act(async () => void vi.advanceTimersByTime(500));
    expect(onOpenZoom).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it("puts the editor's toolbar with Done where the host keeps it, and ends there on Done or Escape", async () => {
  const Host = () => {
    const [target, setTarget] = useState<HTMLElement | null>(null);
    return createElement(Harness, null, createElement('div', { 'aria-label': 'book bar', 'ref': setTarget }), createElement(InlineToolbarTarget.Provider, { value: target }, createElement(Slot, { slot: 'a', path: 'notes/a.md', title: 'Alpha' }), createElement(Slot, { slot: 'b', path: 'notes/b.md', title: 'Beta' })));
  };
  render(createElement(Host));
  click(screen.getByText('Alpha reads here'));
  const bar = screen.getByLabelText('book bar');
  const done = await within(bar).findByRole('button', { name: /^Finish editing/ });
  expect(within(frame('a')).queryByRole('button', { name: /^Finish editing/ })).toBeNull();
  await waitFor(() => expect(within(frame('a')).getByLabelText('Note content')).toHaveAttribute('data-actions', 'slot'));
  fireEvent.keyDown(done, { key: 'Escape' });
  await waitFor(() => expect(frame('a')).not.toHaveAttribute('data-editing'));
  expect(bar).toBeEmptyDOMElement();
  click(screen.getByText('Beta reads here'));
  fireEvent.click(await within(bar).findByRole('button', { name: /^Finish editing/ }));
  await waitFor(() => expect(frame('b')).not.toHaveAttribute('data-editing'));
});
