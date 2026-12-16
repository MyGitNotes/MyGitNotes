import { Tooltip } from './Tooltip.js';
import { type FocusEvent, type HTMLAttributes, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { EditorView } from '@codemirror/view';
import { Check } from 'lucide-react';
import { noteRefKey } from '@mygitnotes/core/note-query';
import { clickSourceOffset } from '../lib/click-source.js';
import { useCompilationEditingContext } from '../lib/compilation-editing.js';
import { useDocumentPanelOwner } from '../lib/document-panel/rail.js';
import { attachDoubleTap, DOUBLE_TAP_GAP_MS } from '../lib/double-tap.js';
import { useInlineToolbar } from '../lib/inline-toolbar.js';
import { isEditableTarget } from '../lib/keyboard/context.js';
import { useLaidOut } from '../lib/laid-out.js';
import { scrollerOf, useNearViewport } from '../lib/near-viewport.js';
import { useTranslation } from '../lib/i18n/index.js';
import type { NoteRowProps } from './note-editor/NoteRow.js';
import type { NoteEditorSession } from './note-editor/types.js';
import { Button } from './Button.js';
import { HostedNoteEditor } from './NoteEditorHost.js';
import { useBookSectionAgent } from '../lib/pi-agent/book-target.js';

/** Where a click on a note's body is meant for the thing clicked, not for the note: links, controls and embeds. */
const INTERACTIVE = 'a,button,input,select,textarea,summary,label,[role="button"],iframe,video,audio,.note-youtube-embed,.mermaid,[data-mermaid]';
const EDITOR_TARGET = '.cm-content[contenteditable],textarea';
/** The note's own source textarea, alone or in split's source pane; not the cell and block editors that live inside the Markdown editor. */
const SOURCE_TEXTAREA = '[data-markdown-editor] > div > div > textarea, [data-markdown-editor] > .note-split-view > .note-split-pane > div > div > textarea';
/** What says the editor has built the note (or why it cannot): until then the slot keeps showing the note as it reads. */
const EDITOR_READY = `${EDITOR_TARGET},.note-preview,.note-editor-placeholder[role="alert"],.note-live-edit`;
/** How long a slot waits for its editor before it shows whatever the editor shows. */
const READY_TIMEOUT_MS = 3000;

export interface InlineNoteSlotParts {
  /** The note's editor, or how it reads until the editor is there (and, on a phone, until it is asked to edit). */
  body: ReactNode;
  /** On a phone, whether the slot edits; where every slot is an editor, always false. */
  editing: boolean;
  /** The note's title, following its editor's. */
  title: string;
  /** The current page editor's session and controls for its title row. Null while reading or without usable frontmatter. */
  pageRow: NoteRowProps | null;
  /** Spread on the element that frames the slot. */
  frameProps: HTMLAttributes<HTMLElement> & { 'ref': (element: HTMLElement | null) => void; 'data-inline-slot': string; 'data-inline-key': string; };
}

export interface InlineNoteSlotProps {
  /** The card or section id, unique among the compilation's slots. */
  slot: string;
  notebookId: string;
  path: string;
  title: string;
  /** On a phone, whether the host allows editing the note here; elsewhere the editor itself knows whether the note is read-only. */
  writable: boolean;
  /** `grow`: the editor takes its content's height (a Book section). `fill`: it fills the card's content area and scrolls inside. */
  layout: 'grow' | 'fill';
  /** A paged book's page: the note's editor is the one a Focus pane shows, not a section's continuous one. */
  page?: boolean;
  /** The note as it reads, rendered with `sourceLines` so a double tap maps to the Markdown. */
  reading: ReactNode;
  /** The Markdown `reading` renders, which a phone's double tap on it maps into for the caret; without it editing starts at the top. */
  source?: string;
  /** Opens the note in zoom: a phone's tap on the body, where a double tap may still follow. */
  onOpenZoom: () => void;
  children: (parts: InlineNoteSlotParts) => ReactNode;
}

/**
 * Focuses the note's editor inside `root` once it is there, selecting `select` (or putting the caret at the end where it is
 * not found), or putting the caret at `caret`; with neither the editor keeps its selection. Returns the clean-up.
 */
function focusEditorWhenReady(root: HTMLElement, { select, caret }: { select?: string; caret?: number; }, done?: () => void) {
  const range = (text: string): [number, number] | null => {
    if (select !== undefined) {
      const from = text.indexOf(select);
      return from < 0 ? [text.length, text.length] : [from, from + select.length];
    }
    return caret === undefined ? null : [Math.min(caret, text.length), Math.min(caret, text.length)];
  };
  const focusAt = () => {
    const target = root.querySelector<HTMLElement>(EDITOR_TARGET);
    if (!target) return false;
    if (target instanceof HTMLTextAreaElement) {
      const at = range(target.value);
      if (!target.contains(document.activeElement)) target.focus({ preventScroll: true });
      if (at) target.setSelectionRange(...at);
    } else {
      const view = EditorView.findFromDOM(target);
      if (view) {
        const at = range(view.state.doc.toString());
        if (at) view.dispatch({ selection: { anchor: at[0], head: at[1] } });
        view.focus();
      } else if (!target.contains(document.activeElement)) target.focus({ preventScroll: true });
    }
    done?.();
    return true;
  };
  if (focusAt()) return () => {};
  const observer = new MutationObserver(() => {
    if (focusAt()) observer.disconnect();
  });
  observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['contenteditable'] });
  return () => observer.disconnect();
}

/** A Book section fits its source textarea to the wrapped text so the book scrolls as one document. */
function useFittedTextarea(root: HTMLElement | null, on: boolean) {
  useEffect(() => {
    if (!on || !root) return;
    const fit = (area: HTMLTextAreaElement) => {
      // Measuring needs the height released, which can pull a scrolled book up; the scroll position is put back.
      const parent = scrollerOf(area);
      const top = parent?.scrollTop;
      area.style.height = 'auto';
      area.style.height = `${area.scrollHeight}px`;
      if (parent && top !== undefined) parent.scrollTop = top;
    };
    // A divider or a folded column changes wrapping without input. Ignore the height change caused by fit itself.
    const widths = new WeakMap<HTMLTextAreaElement, number>();
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(entries => {
      for (const { target, contentRect } of entries) {
        if (!(target instanceof HTMLTextAreaElement) || widths.get(target) === contentRect.width) continue;
        widths.set(target, contentRect.width);
        fit(target);
      }
    });
    const fitAll = () => {
      resize?.disconnect();
      for (const area of root.querySelectorAll<HTMLTextAreaElement>(SOURCE_TEXTAREA)) {
        fit(area);
        resize?.observe(area);
      }
    };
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
      resize?.disconnect();
    };
  }, [on, root]);
}

/**
 * A Book section that changes height while it lies wholly above the part of the book in view (an editor that mounts or goes,
 * a note that loads) moves the book's scroll position by as much, so what the reader looks at stays put. Browsers that anchor
 * scrolling themselves already do this.
 */
function useKeptScroll(frame: HTMLElement | null, on: boolean) {
  useEffect(() => {
    if (!on || !frame || typeof ResizeObserver === 'undefined' || globalThis.CSS?.supports?.('overflow-anchor', 'auto')) return;
    let height = frame.getBoundingClientRect().height;
    const observer = new ResizeObserver(() => {
      const box = frame.getBoundingClientRect();
      const delta = box.height - height;
      height = box.height;
      const parent = scrollerOf(frame);
      if (!delta || !parent) return;
      if (box.bottom - Math.max(delta, 0) <= parent.getBoundingClientRect().top) parent.scrollTop += delta;
    });
    observer.observe(frame);
    return () => observer.disconnect();
  }, [frame, on]);
}

/**
 * A note slot wider than a phone: the note's editor, as in a Focus pane, with no reading or editing state. Only a slot near
 * the part of the compilation in view mounts its editor (and one that holds focus, was asked for it, or has unsaved typing
 * keeps it); the others show the note as it reads, which stays until the editor has built the note, so nothing jumps. The
 * slot that has or last had focus (else the one in view, which the host decides) puts its toolbar in the host's toolbar.
 */
function EditorSlot({ slot, notebookId, path, title, layout, page = false, reading, children }: InlineNoteSlotProps) {
  const { focused, request, enter, leave, served, mount } = useCompilationEditingContext();
  const toolbar = useInlineToolbar();
  const key = noteRefKey({ notebookId, path });
  const [frame, setFrame] = useState<HTMLElement | null>(null);
  const [holder, setHolder] = useState<HTMLElement | null>(null);
  const [readingView, setReadingView] = useState<HTMLElement | null>(null);
  const [session, setSession] = useState<NoteEditorSession | null>(null);
  const [pageRow, setPageRow] = useState<NoteRowProps | null>(null);
  const near = useNearViewport(frame);
  const asked = request?.slot === slot ? request : null;
  const editor = near || focused?.slot === slot || Boolean(asked) || Boolean(session?.dirty);
  const [ready, setReady] = useState(false);
  if (!editor && ready) setReady(false);
  const shown = session?.title || title;
  const agentSection = useBookSectionAgent(slot, notebookId, path, editor);

  useEffect(() => editor ? mount(key) : undefined, [editor, mount, key]);
  // A slot that goes (its item removed, its page turned) no longer holds the toolbar or the order.
  const holdsFocus = useRef(false);
  useEffect(() => {
    holdsFocus.current = focused?.slot === slot;
  });
  useEffect(() => () => {
    if (holdsFocus.current) leave();
  }, [leave]);
  // The note as it reads stays in place until the editor shows the note, a notice, or a while has passed.
  useEffect(() => {
    if (!editor || ready || !holder) return;
    const check = () => {
      if (!holder.querySelector(EDITOR_READY)) return false;
      setReady(true);
      return true;
    };
    if (check()) return;
    const observer = new MutationObserver(check);
    observer.observe(holder, { childList: true, subtree: true });
    const timer = setTimeout(() => setReady(true), READY_TIMEOUT_MS);
    return () => {
      observer.disconnect();
      clearTimeout(timer);
    };
  }, [editor, ready, holder]);
  // A slot asked to take focus comes into view for a new note, then focuses its editor, selecting the placeholder.
  useEffect(() => {
    if (!asked || !ready || !holder) return;
    if (asked.select !== undefined) frame?.scrollIntoView?.({ block: 'nearest' });
    return focusEditorWhenReady(holder, { select: asked.select }, () => served(slot));
  }, [asked, ready, holder, frame, served, slot]);
  useFittedTextarea(holder, editor && layout === 'grow');
  useKeptScroll(frame, layout === 'grow');
  useLaidOut(readingView, layout === 'grow');

  const actionsSlot = toolbar ? toolbar.bound === slot ? toolbar.target : null : undefined;
  // The section serving the book's toolbar shows its document tools in the rail too, unless a host of a higher rank holds it
  // (the 合輯 page's note panel, the Focus holding the book); the toolbar and the tools follow it to another section.
  const documentPanel = useDocumentPanelOwner(editor && toolbar?.bound === slot ? { rank: 'section', note: { notebookId, path } } : null);
  const body = (
    <div className='compilation-inline-body' data-layout={layout}>
      {!(editor && ready) && <div ref={setReadingView} className='compilation-inline-reading'>{reading}</div>}
      {editor && (
        <div ref={setHolder} className='compilation-inline-editor' role='group' aria-label={shown} data-layout={layout} data-pending={ready ? undefined : ''}>
          <HostedNoteEditor notebookId={notebookId} path={path} frame='inline' continuous={!page} active={false} actionsSlot={actionsSlot} documentPanel={documentPanel} agentSection={agentSection} onSession={setSession} onPageRow={page ? setPageRow : undefined} />
        </div>
      )}
    </div>
  );
  const onFocus = (event: FocusEvent<HTMLElement>) => {
    // The toolbar is the slot's own in React's tree, portalled into the host's bar; focus there is not in the slot itself. Its
    // document tools in the rail are portalled too, and focus in a field there is: it keeps the toolbar and the tools with the
    // slot while the reader types, where the outline's entries, which take focus as it opens, leave them following the view.
    const target = event.target as Node;
    if (event.currentTarget.contains(target) || (documentPanel.target?.contains(target) && isEditableTarget(target))) enter({ slot, key });
  };
  return children({ body, pageRow: page && editor ? pageRow : null, editing: false, title: pageRow?.session.title || shown, frameProps: { 'ref': setFrame, 'onFocus': onFocus, 'data-inline-slot': slot, 'data-inline-key': key } });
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
 * A note slot on a phone: the note as it reads, where a tap opens zoom and a double tap edits in place with the caret where
 * it landed, as a phone's note does; the compilation's editing state keeps one slot editing at a time, and Done or Escape
 * returns it to reading. The editor is the shared hosted editor, so drafts, autosave, conflicts and ownership hand-over are
 * the editor's own.
 */
function ReadingSlot({ slot, notebookId, path, title, writable, layout, page = false, reading, source, onOpenZoom, children }: InlineNoteSlotProps) {
  const { t } = useTranslation();
  const { editing: current, start, finish } = useCompilationEditingContext();
  const toolbarTarget = useInlineToolbar()?.target;
  const key = noteRefKey({ notebookId, path });
  const editing = current?.slot === slot;
  const [pageRow, setPageRow] = useState<NoteRowProps | null>(null);
  const documentPanel = useDocumentPanelOwner(page && editing ? { rank: 'section', note: { notebookId, path } } : null);
  const [session, setSession] = useState<NoteEditorSession | null>(null);
  const [frame, setFrame] = useState<HTMLElement | null>(null);
  const [readingView, setReadingView] = useState<HTMLElement | null>(null);
  const [actions, setActions] = useState<HTMLElement | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  /** The kind of pointer of the last press on the reading view, for a browser whose click does not say. */
  const device = useRef('');
  const top = useRef<number | null>(null);
  const refocus = useRef(false);
  /** Where in the note's Markdown the double tap that began editing landed, for the editor's caret once it mounts. */
  const caret = useRef(0);
  const zoomTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const shown = editing ? session?.title || title : title;
  const agentSection = useBookSectionAgent(slot, notebookId, path, editing);

  const begin = async (at = 0) => {
    caret.current = at;
    top.current = frame?.getBoundingClientRect().top ?? null;
    if (!await start({ slot, key })) top.current = null;
  };
  const end = async () => {
    refocus.current = true;
    if (!await finish()) refocus.current = false;
  };
  /** The caret for a tap at (`x`, `y`) on `target` in the reading view. */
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
    // A page's stable heading takes focus when its editable row goes away.
    (frame?.querySelector<HTMLElement>(page ? '[data-book-anchor]' : '.compilation-book-title, .screen-card-title'))?.focus();
  }, [editing, frame, page]);

  // The editor mounts once its note has loaded and, after a hand-over, been claimed; focus it then with the caret where the tap landed.
  // Editing begun from outside the slot (a note just inserted) selects the text it names, or puts the caret at the end, and brings the slot into view.
  const select = editing ? current?.select : undefined;
  useEffect(() => {
    if (!editing || !frame) return;
    if (select !== undefined) frame.scrollIntoView?.({ block: 'nearest' });
    return focusEditorWhenReady(frame, select === undefined ? { caret: caret.current } : { select });
  }, [editing, frame, select]);
  useFittedTextarea(frame, editing && layout === 'grow');
  useLaidOut(readingView, layout === 'grow');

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
    const pointer = (event.nativeEvent as { pointerType?: string; }).pointerType || device.current;
    device.current = '';
    if (writable && pointer === 'touch') {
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
  // The phone editor places its mode and formatting controls beside Done.
  const toolbar = (
    <div ref={bar} className='compilation-edit-toolbar' role='toolbar' aria-label={shown}>
      <div ref={setActions} className='compilation-edit-toolbar-editor' />
      <Tooltip label={doneLabel}>
        <Button size='small' variant='primary' className='compilation-edit-done' aria-label={doneLabel} onClick={() => void end()}>
          <Check aria-hidden='true' />
          <span>{t('editor.finishEditing')}</span>
        </Button>
      </Tooltip>
    </div>
  );
  const body = editing
    ? (
      <div className='compilation-inline-body' data-layout={layout}>
        <div className='compilation-inline-editor' role='group' aria-label={shown} data-layout={layout}>
          <HostedNoteEditor notebookId={notebookId} path={path} frame='inline' continuous={!page} active={false} documentPanel={documentPanel} onPageRow={page ? setPageRow : undefined} claim actionsSlot={toolbarTarget === undefined ? undefined : actions} agentSection={agentSection} onSession={setSession} />
          {toolbarTarget && createPortal(toolbar, toolbarTarget)}
        </div>
      </div>
    )
    : (
      <div className='compilation-inline-body' data-layout={layout}>
        <div ref={setReadingView} className='compilation-inline-reading' onPointerDown={event => void (device.current = event.pointerType)} onClick={onBodyClick}>{reading}</div>
      </div>
    );
  const frameProps = { 'ref': setFrame, 'data-inline-slot': slot, 'data-inline-key': key, ...(editing ? { 'data-editing': '', 'data-key-scope': 'compilation-edit', 'onKeyDown': onKeyDown } : {}) };
  return children({ body, pageRow: page && editing ? pageRow : null, editing, title: pageRow?.session.title || shown, frameProps });
}

/**
 * A note slot of an open compilation, a Book section or a lane card. Wider than a phone it is the note's editor, as a Focus
 * pane is; on a phone it reads, and edits in place after a double tap.
 */
export function InlineNoteSlot(props: InlineNoteSlotProps) {
  const { everyEditor } = useCompilationEditingContext();
  return everyEditor ? <EditorSlot {...props} /> : <ReadingSlot {...props} />;
}
