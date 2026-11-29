import { Tooltip } from './Tooltip.js';
import { type HTMLAttributes, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { EditorView } from '@codemirror/view';
import { Check } from 'lucide-react';
import { noteRefKey } from '@mygitnotes/core/note-query';
import { clickSourceOffset } from '../lib/click-source.js';
import { useCompilationEditingContext } from '../lib/compilation-editing.js';
import { attachDoubleTap, DOUBLE_TAP_GAP_MS } from '../lib/double-tap.js';
import { useInlineToolbarTarget } from '../lib/inline-toolbar.js';
import { useTranslation } from '../lib/i18n/index.js';
import type { NoteEditorSession } from './note-editor/types.js';
import { Button } from './Button.js';
import { HostedNoteEditor } from './NoteEditorHost.js';

/** Where a click on a note's body is meant for the thing clicked, not for the note: links, controls and embeds. */
const INTERACTIVE = 'a,button,input,select,textarea,summary,label,[role="button"],iframe,video,audio,.note-youtube-embed,.mermaid,[data-mermaid]';
/** How far a press may move and still be a click; further, it selects text. */
const CLICK_SLOP_PX = 4;
const EDITOR_TARGET = '.cm-content[contenteditable="true"],textarea';
/** The note's own source textarea, not the cell and block editors that live inside the Markdown editor. */
const SOURCE_TEXTAREA = '[data-markdown-editor] > div > div > textarea';

export interface InlineNoteSlotParts {
  /** While the slot edits and its host has no toolbar place of its own (a lane card): the editor's toolbar with Done, for the slot's top. */
  toolbar: ReactNode;
  /** The reading view, or the note's editor while the slot edits. */
  body: ReactNode;
  editing: boolean;
  /** The note's title, following the editor's while the slot edits. */
  title: string;
  /** Spread on the element that frames the slot. */
  frameProps: HTMLAttributes<HTMLElement> & { ref: (element: HTMLElement | null) => void; };
}

export interface InlineNoteSlotProps {
  /** The card or section id, unique among the compilation's slots. */
  slot: string;
  notebookId: string;
  path: string;
  title: string;
  /** Whether the host allows editing the note here. */
  writable: boolean;
  /** `grow`: the editor takes its content's height (a Book section). `fill`: it fills the card's content area and scrolls inside. */
  layout: 'grow' | 'fill';
  /** The note as it reads, rendered with `sourceLines` so a click maps to the Markdown. */
  reading: ReactNode;
  /** The Markdown `reading` renders, which a click on it maps into for the caret; without it editing starts at the top. */
  source?: string;
  /** Opens the note in zoom: the title, and a click on the body where editing is not offered. */
  onOpenZoom: () => void;
  children: (parts: InlineNoteSlotParts) => ReactNode;
}

/** The nearest ancestor that scrolls vertically, which keeps a Book section's heading still while its neighbours resize. */
function scroller(from: HTMLElement | null): HTMLElement | null {
  for (let element = from?.parentElement ?? null; element; element = element.parentElement) {
    const overflow = getComputedStyle(element).overflowY;
    if ((overflow === 'auto' || overflow === 'scroll') && element.scrollHeight > element.clientHeight) return element;
  }
  return null;
}

/**
 * A note slot of an open compilation, a Book section or a lane card: the note as it reads, or its editor in place.
 * The editor is the shared hosted editor, so drafts, autosave, conflicts and ownership hand-over are the editor's own;
 * the compilation's editing state keeps one slot editing at a time.
 */
export function InlineNoteSlot({ slot, notebookId, path, title, writable, layout, reading, source, onOpenZoom, children }: InlineNoteSlotProps) {
  const { t } = useTranslation();
  const { editing: current, start, finish } = useCompilationEditingContext();
  const toolbarTarget = useInlineToolbarTarget();
  const key = noteRefKey({ notebookId, path });
  const editing = current?.slot === slot;
  const [session, setSession] = useState<NoteEditorSession | null>(null);
  const [frame, setFrame] = useState<HTMLElement | null>(null);
  const [readingView, setReadingView] = useState<HTMLElement | null>(null);
  const [actions, setActions] = useState<HTMLElement | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  const press = useRef<{ device: string; x: number; y: number; } | null>(null);
  const top = useRef<number | null>(null);
  const refocus = useRef(false);
  /** Where in the note's Markdown the click that began editing landed, for the editor's caret once it mounts. */
  const caret = useRef(0);
  const zoomTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const shown = editing ? session?.title || title : title;

  const begin = async (at = 0) => {
    caret.current = at;
    top.current = frame?.getBoundingClientRect().top ?? null;
    if (!await start({ slot, key })) top.current = null;
  };
  const end = async () => {
    refocus.current = true;
    if (!await finish()) refocus.current = false;
  };
  /** The caret for a click at (`x`, `y`) on `target` in the reading view. */
  const offsetAt = (target: Element, x: number, y: number) => readingView && source !== undefined ? clickSourceOffset(readingView, source, target, x, y) : 0;

  // Entering edit mode keeps the heading where it was on screen, even when the section just left shrank above it.
  useLayoutEffect(() => {
    if (!editing || top.current === null) return;
    const delta = (frame?.getBoundingClientRect().top ?? top.current) - top.current;
    top.current = null;
    const parent = scroller(frame);
    if (parent && delta) parent.scrollTop += delta;
  }, [editing, frame]);

  // Back to reading after Done or Escape, focus sits on the slot's title, where its keys reach the note again.
  useEffect(() => {
    if (editing || !refocus.current) return;
    refocus.current = false;
    frame?.querySelector<HTMLElement>('.compilation-book-title, .screen-card-title')?.focus();
  }, [editing, frame]);

  // The editor mounts once its note has loaded and, after a hand-over, been claimed; focus it then with the caret where the click landed.
  // Editing begun from outside the slot (a note just inserted) selects the text it names, or puts the caret at the end, and brings the slot into view.
  const select = editing ? current?.select : undefined;
  useEffect(() => {
    const root = frame;
    if (!editing || !root) return;
    /** The selection in `text`: the clicked offset, or the text to select. */
    const range = (text: string): [number, number] => {
      if (select === undefined) return [Math.min(caret.current, text.length), Math.min(caret.current, text.length)];
      const from = text.indexOf(select);
      return from < 0 ? [text.length, text.length] : [from, from + select.length];
    };
    if (select !== undefined) root.scrollIntoView?.({ block: 'nearest' });
    const focusAt = () => {
      const target = root.querySelector<HTMLElement>(EDITOR_TARGET);
      if (!target) return false;
      if (target instanceof HTMLTextAreaElement) {
        const [from, to] = range(target.value);
        if (!target.contains(document.activeElement)) target.focus({ preventScroll: true });
        target.setSelectionRange(from, to);
        return true;
      }
      const view = EditorView.findFromDOM(target);
      if (view) {
        const [from, to] = range(view.state.doc.toString());
        view.dispatch({ selection: { anchor: from, head: to } });
        view.focus();
      } else if (!target.contains(document.activeElement)) target.focus({ preventScroll: true });
      return true;
    };
    if (focusAt()) return;
    const observer = new MutationObserver(() => {
      if (focusAt()) observer.disconnect();
    });
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['contenteditable'] });
    return () => observer.disconnect();
  }, [editing, frame, select]);

  // A plain-text note is a textarea, which does not grow with its text; a Book section sizes it to its lines so the book scrolls as one document.
  useEffect(() => {
    const root = frame;
    if (!editing || layout !== 'grow' || !root) return;
    const fit = (area: HTMLTextAreaElement) => {
      // Measuring needs the height released, which can pull a scrolled book up; the scroll position is put back.
      const parent = scroller(area);
      const top = parent?.scrollTop;
      area.style.height = 'auto';
      area.style.height = `${area.scrollHeight}px`;
      if (parent && top !== undefined) parent.scrollTop = top;
    };
    const fitAll = () => root.querySelectorAll<HTMLTextAreaElement>(SOURCE_TEXTAREA).forEach(fit);
    const onInput = (event: Event) => {
      if (event.target instanceof HTMLTextAreaElement && event.target.matches(SOURCE_TEXTAREA)) fit(event.target);
    };
    fitAll();
    root.addEventListener('input', onInput);
    // The textarea is added once the note has loaded.
    const observer = new MutationObserver(fitAll);
    observer.observe(root, { childList: true, subtree: true });
    return () => {
      root.removeEventListener('input', onInput);
      observer.disconnect();
    };
  }, [editing, layout, frame]);

  // A touch reads: one tap opens zoom, a double tap edits where it landed, as a phone's note does (the first tap's zoom waits to see).
  useEffect(() => {
    if (!readingView || !writable) return;
    const detach = attachDoubleTap(readingView, (x, y) => {
      clearTimeout(zoomTimer.current);
      const target = readingView.ownerDocument.elementFromPoint?.(x, y);
      void begin(target && readingView.contains(target) ? offsetAt(target, x, y) : 0);
    }, target => target instanceof Element && !target.closest(INTERACTIVE));
    return () => {
      detach();
      clearTimeout(zoomTimer.current);
    };
    // `begin` and `offsetAt` read the latest state when a tap runs them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readingView, writable]);

  const onBodyClick = (event: MouseEvent<HTMLElement>) => {
    const target = event.target as HTMLElement;
    if (target.closest(INTERACTIVE) || window.getSelection()?.toString()) return;
    const pressed = press.current;
    press.current = null;
    // A press that moved before it lifted selected text, or tried to: it is not a click to edit.
    if (pressed && Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > CLICK_SLOP_PX) return;
    const device = (event.nativeEvent as { pointerType?: string; }).pointerType || pressed?.device || '';
    if (writable && (device === 'mouse' || device === 'pen')) void begin(offsetAt(target, event.clientX, event.clientY));
    else if (writable && device === 'touch') {
      clearTimeout(zoomTimer.current);
      zoomTimer.current = setTimeout(onOpenZoom, DOUBLE_TAP_GAP_MS);
    } else onOpenZoom();
  };
  const onKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return;
    // The note's zoom borrows this slot's editor and is portalled elsewhere in the page, but its keys still bubble through React to the slot: only keys typed inside the slot or its toolbar end it.
    const inside = (node: Node) => event.currentTarget.contains(node) || Boolean(bar.current?.contains(node));
    if (!inside(event.target as Node)) return;
    // A selection in the source textarea is the editor's to collapse first; the live editor does this itself.
    const target = event.target;
    if (target instanceof HTMLTextAreaElement && target.selectionStart !== target.selectionEnd) {
      event.preventDefault();
      event.stopPropagation();
      target.setSelectionRange(target.selectionEnd, target.selectionEnd);
      return;
    }
    // Nothing inside the editor wanted this Escape (selection, completion, a panel): it leaves the slot, and no further.
    event.preventDefault();
    event.stopPropagation();
    void end();
  };

  const doneLabel = t('compilation.finishNote', { title: shown });
  // The note editor's own toolbar (mode, formatting, save state) goes in `actions`; Done ends it, as Escape does.
  const toolbar = editing
    ? (
      <div ref={bar} className='compilation-edit-toolbar' role='toolbar' aria-label={shown}>
        <div ref={setActions} className='compilation-edit-toolbar-editor' />
        <Tooltip label={doneLabel}>
          <Button size='small' variant='primary' className='compilation-edit-done' aria-label={doneLabel} onClick={() => void end()}>
            <Check aria-hidden='true' />
            <span>{t('editor.finishEditing')}</span>
          </Button>
        </Tooltip>
      </div>
    )
    : null;
  const body = editing
    ? (
      <div className='compilation-inline-editor' role='group' aria-label={shown} data-layout={layout}>
        <HostedNoteEditor notebookId={notebookId} path={path} frame='inline' active={false} claim actionsSlot={actions} onSession={setSession} />
        {toolbarTarget !== undefined && toolbarTarget && createPortal(toolbar, toolbarTarget)}
      </div>
    )
    : <div ref={setReadingView} className='compilation-inline-reading' onPointerDown={(event: PointerEvent<HTMLElement>) => void (press.current = { device: event.pointerType, x: event.clientX, y: event.clientY })} onClick={onBodyClick}>{reading}</div>;
  /* eslint-disable react/refs -- The render prop receives handlers that read refs only when an event runs, never while rendering. */
  return children({ toolbar: toolbarTarget === undefined ? toolbar : null, body, editing, title: shown, frameProps: { ref: setFrame, ...(editing ? { 'data-editing': '', 'data-key-scope': 'compilation-edit', 'onKeyDown': onKeyDown } : {}) } as InlineNoteSlotParts['frameProps'] });
  /* eslint-enable react/refs */
}
