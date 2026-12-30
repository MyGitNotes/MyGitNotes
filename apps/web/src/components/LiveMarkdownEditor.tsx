import { forwardRef, type MutableRefObject, useContext, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Compartment, EditorState, type Extension, Facet, Prec, StateEffect, StateField, Transaction } from '@codemirror/state';
import { type DecorationSet, drawSelection, EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from '@codemirror/view';
import { yUndoManagerKeymap } from 'y-codemirror.next';
import { autocompletion } from '@codemirror/autocomplete';
import { history, historyField, isolateHistory } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { codeMirrorTokenTheme, tokenHighlightStyle } from '../lib/codemirror-theme.js';
import { tags } from '@lezer/highlight';
import { AddressedNoteContext } from '../lib/addressed-note.js';
import { fragmentOffset } from '../lib/note-navigation.js';
import { headingJumpOf } from '../lib/routes.js';
import { useLocation } from 'react-router-dom';
import { useWorkspaceLinks } from './WorkspaceLinks.js';
import { componentFileOpener } from './LiveMarkdownComponent.js';
import { useTranslation } from '../lib/i18n/index.js';
import { useQueryClient } from '@tanstack/react-query';
import { fetchNoteCandidates, noteCompletionAt } from '../lib/note-completion.js';
import { useNoteQueryScope } from '../lib/use-note-queries.js';
import { linkNotebooksOf, noteLinkHref } from '../lib/workspace-links.js';
import { TASK_TOKEN_ICON_SVG } from '../lib/task-icons.js';
import { LiveMarkdownTable, tableUIState } from './LiveMarkdownTable.js';
import { infographicDrafts } from './infographic-editor/drafts.js';
import { infographicEditorRequest, openInfographicEditor } from './infographic-editor/open-request.js';
import { annotateRequest, openAnnotateMode } from './annotate-editor/open-request.js';
import { chipEditState } from './live-markdown/chip-editing.js';
import { atCompletionSource } from './live-markdown/at-completion-source.js';
import { cjkEmphasis } from './live-markdown/cjk-emphasis.js';
import { anchorMermaidSwap } from './live-markdown/mermaid-scroll.js';
import { inlineIconAtomicRanges } from './live-markdown/inline-icons.js';
import { liveDecorations } from './live-markdown/decorations.js';
import { collabFrontmatterGuard, frontmatterEnd, withFrontmatter } from './live-markdown/collab-frontmatter.js';
import { citationLibrary } from './live-markdown/citations.js';
import { slideNote } from './live-markdown/slide-structure.js';
import { citationCompletionSource } from './live-markdown/citation-completion-source.js';
import { useCitationLibrary } from '../lib/typst-preview/use-citation-library.js';
import { gutterWidth, theme } from './live-markdown/theme.js';
import { attachGutterLineCopy, blockWidgetLineNumbers } from './live-markdown/gutter-line-copy.js';
import { collabHeadingGutter, headingGutter } from './live-markdown/heading-gutter.js';
import { caretPlacedIn, restingCaret } from './live-markdown/resting-caret.js';
import { tableBoundaries } from './live-markdown/table-boundaries.js';
import { useNoteViewPreferences } from '../lib/editor-preferences.js';
import { getVimMode, useVimMode } from '../lib/vim-mode.js';
import { vimCompartment } from './live-markdown/vim.js';
import { applyMarkdownFormat, formatKeymap } from './live-markdown/format-commands.js';
import { markdownEditorKeymap } from './live-markdown/editor-keymap.js';
import type { MarkdownFormat } from '../lib/markdown-format.js';
import { isOutlinePath } from '@mygitnotes/core/outline';
import { applyOutlineCommand, outlineKeymap } from './live-markdown/outline-commands.js';
import { outlineDrag } from './live-markdown/outline-drag.js';
import { scrollbarPressGuard } from './live-markdown/scrollbar-press.js';
import { useAltWheelHorizontalScroll } from '../lib/use-alt-wheel-horizontal-scroll.js';
import type { OutlineCommand } from '../lib/outline-editing.js';
import { textChange } from '../lib/text-change.js';
import { blockInsertion } from '../lib/directive-editing.js';
import { codeMirrorRail } from './overview-rail/codemirror-adapter.js';
import { OverviewRail, type OverviewRailOptions } from './overview-rail/OverviewRail.js';

export interface LiveMarkdownHandle {
  /** Inserts `text` at `at`, in place of `at` to `to` when given, or in place of the selection. */
  insert: (text: string, at?: number, to?: number) => void;
  /**
   * Puts `block` in place of the selection as a block of its own, with exactly one blank line on either side.
   * With `openEditor`, the block is an infographic and its data editor opens; with `annotate`, it is an annotate block and its widget starts in annotate mode.
   */
  insertBlock: (block: string, options?: { openEditor?: boolean; annotate?: boolean; }) => void;
  revealRange: (from: number, to: number, focus?: boolean) => void;
  goToLine: (line: number, options?: { focus?: boolean; }) => void;
  getCurrentLine: () => number;
  getSelection: () => { from: number; to: number; } | null;
  ready: () => boolean;
  focus: () => void;
  /**
   * Makes a read-only view editable at once, puts the caret at the text nearest the viewport point, and focuses it, all
   * before returning, so that a touch handler calling it raises a phone's keyboard; the `readOnly` prop that follows
   * keeps it editable. A view that is always editable leaves it out.
   */
  editAt?: (x: number, y: number) => void;
  format: (format: MarkdownFormat) => void;
  outline: (command: OutlineCommand) => void;
}
/**
 * An editor's text, selection and undo history as it was when its view went away. A note's editor moves between frames (a card or a Book
 * section, a pane, zoom) that render different trees, so each frame builds its own view; the one that leaves hands this to the next
 * so the caret and the history carry over.
 */
export interface LiveEditorCarry {
  doc: string;
  state: unknown;
}
interface Props {
  content: string;
  notePath: string;
  /** The note's notebook, so rendered assets reach its repository. */
  notebookId?: string;
  noteLang?: string;
  readOnly: boolean;
  ariaLabel?: string;
  onChange: (content: string) => void;
  /** The caret, and the other end of the selection when text is selected. */
  onCaret?: (position: number, end?: number) => void;
  showLineNumbers?: boolean;
  lineNumberOffset?: number;
  onCopyLines?: (firstLine: number, lastLine?: number) => void;
  /** The note as it reads, in a column with no page: no paper behind the text, no page breaks or page numbers. */
  continuous?: boolean;
  /** Where the view leaves its state for the next view of the same note to start from; used once, and only while the text is unchanged. */
  carry?: MutableRefObject<LiveEditorCarry | null>;
  /**
   * Set for a `type: slide` note: each `---` is labelled with the block it ends and each `##` and `###` with the slide and page it heads,
   * and the slide directives draw as a deck reads them.
   */
  slides?: boolean;
  /**
   * The built-in live editor's mode: `extension` is the Yjs binding (`yCollab`), which owns the text and its undo, and
   * `text` the synced text the view starts from. The view then keeps no CodeMirror history, takes no text from
   * `content`, and carries nothing to or from another view. Read once, when the view is created.
   */
  collab?: { extension: Extension; text: string; };
  /** Shows the scroll overview in place of the scrollbar, with find's matches; left out, there is none. */
  overviewRail?: OverviewRailOptions;
}
const focusChanged = StateEffect.define<boolean>();
const languageTag = Facet.define<string | undefined, string | undefined>({ combine: values => values[0] });
let youtubeEditorSequence = 0;
/** An outline note's keys and drag handles; nothing for any other note. */
const outlineExtensions = (path: string, t: ReturnType<typeof useTranslation>['t']): Extension => isOutlinePath(path) ? [outlineKeymap, outlineDrag({ move: t('outline.move'), before: t('outline.dropBefore'), after: t('outline.dropAfter'), child: t('outline.dropChild') })] : [];

export const LiveMarkdownEditor = forwardRef<LiveMarkdownHandle, Props>(({ content, notePath, notebookId, noteLang, readOnly, onChange, onCaret, ariaLabel = 'Note content', showLineNumbers = true, lineNumberOffset = 0, onCopyLines, continuous = false, carry: givenCarry, slides, collab, overviewRail }, ref) => {
  // The shared text is the binding's: a carried state would hold another text and another history.
  const carry = collab ? undefined : givenCarry;
  const { t } = useTranslation();
  const linkLabel = t('links.open');
  const tableLabel = t('preview.scrollableTable'), pageLabel = t('editor.page');
  const location = useLocation();
  // A component block's error box opens its file in Files through the workspace's opener, which waits for the open editors to save, as
  // the read surfaces' error box does; outside the workspace it has no open button.
  const { openComponentFile: workspaceOpener } = useWorkspaceLinks();
  const openComponentFile = useRef(workspaceOpener);
  /* eslint-disable react/refs -- The persistent CodeMirror view reads current callbacks and options through refs. */
  openComponentFile.current = workspaceOpener;
  /* eslint-enable react/refs */
  const host = useRef<HTMLDivElement>(null);
  // Alt+wheel scrolls a drawn block's sideways scroller (a table, a diagram) and never the note up or down.
  useAltWheelHorizontalScroll(host, host, '.cm-content *', true, '.cm-editor');
  const editor = useRef<EditorView>();
  const youtubeOwner = useRef('');
  /* eslint-disable react/refs -- The persistent CodeMirror view reads current callbacks and options through refs. */
  if (!youtubeOwner.current) youtubeOwner.current = `youtube-editor-${++youtubeEditorSequence}`;
  /* eslint-enable react/refs */
  const callback = useRef(onChange);
  /* eslint-disable react/refs -- The persistent CodeMirror view reads current callbacks and options through refs. */
  callback.current = onChange;
  /* eslint-enable react/refs */
  const queryClient = useQueryClient();
  const scope = useNoteQueryScope();
  const completionSource = useRef({ queryClient, scope });
  /* eslint-disable react/refs -- The persistent CodeMirror view reads current callbacks and options through refs. */
  completionSource.current = { queryClient, scope };
  /* eslint-enable react/refs */
  const caretCallback = useRef(onCaret);
  /* eslint-disable react/refs -- The persistent CodeMirror view reads current callbacks and options through refs. */
  caretCallback.current = onCaret;
  /* eslint-enable react/refs */
  const permission = useRef(new Compartment());
  const lineNumberGutter = useRef(new Compartment());
  // The bibliography of the note's thesis-toolkit project, when it is in one; it arrives after the editor opens.
  const citations = useRef(new Compartment());
  const library = useCitationLibrary(notebookId, notePath);
  const currentLibrary = useRef(library);
  /* eslint-disable react/refs -- The persistent CodeMirror view reads current callbacks and options through refs. */
  currentLibrary.current = library;
  /* eslint-enable react/refs */
  const slideMode = useRef(new Compartment());
  const figureLanguage = useRef(new Compartment());
  const currentSlides = useRef(slides);
  /* eslint-disable react/refs -- The persistent CodeMirror view reads current callbacks and options through refs. */
  currentSlides.current = slides;
  /* eslint-enable react/refs */
  const vimBindings = useRef(vimCompartment());
  const copyLinesCallback = useRef(onCopyLines);
  /* eslint-disable react/refs -- The persistent CodeMirror view reads current callbacks and options through refs. */
  copyLinesCallback.current = onCopyLines;
  /* eslint-enable react/refs */
  const addressedNote = useContext(AddressedNoteContext);
  const appliedAnchor = useRef<{ target: string; jump?: number; } | null>(null);
  const lineOffset = useRef(lineNumberOffset);
  /* eslint-disable react/refs -- The persistent CodeMirror view reads current callbacks and options through refs. */
  lineOffset.current = lineNumberOffset;
  /* eslint-enable react/refs */
  // The note's path, which its links, completions and outline commands read. A collab view is one view of the shared text
  // wherever the note lies: followed to another path (another person moved or renamed it, §20.4), it stays, with the
  // person's caret, selection, scroll and focus, and reads the new path from then on. A direct view is built again.
  const currentPath = useRef(notePath);
  /* eslint-disable react/refs -- The persistent CodeMirror view reads current callbacks and options through refs. */
  currentPath.current = notePath;
  /* eslint-enable react/refs */
  const outlineMode = useRef(new Compartment());
  // The overview rail hears every view this editor builds; its labels are read when it reads the note.
  const railLabels = useRef({ page: pageLabel, block: (key: Parameters<typeof t>[0], params: Record<string, number>) => t(key, params) });
  /* eslint-disable react/refs -- The persistent CodeMirror view reads current callbacks and options through refs. */
  railLabels.current = { page: pageLabel, block: (key, params) => t(key, params) };
  /* eslint-enable react/refs */
  const [rail] = useState(() => codeMirrorRail({ labels: () => railLabels.current, bodyFrom: state => collab ? frontmatterEnd(state) : 0 }));
  const viewPath = collab ? '' : notePath;
  useImperativeHandle(ref, () => ({
    ready: () => Boolean(editor.current),
    focus: () => editor.current?.focus(),
    editAt(x, y) {
      const view = editor.current;
      if (!view) return;
      const anchor = view.posAtCoords({ x, y }, false);
      // The attributes follow the update at once: the content is `contenteditable` before it takes focus.
      view.dispatch({ effects: permission.current.reconfigure([EditorState.readOnly.of(false), EditorView.editable.of(true)]), selection: { anchor } });
      view.focus();
    },
    getSelection: () => {
      const selection = editor.current?.state.selection.main;
      return selection ? { from: selection.from, to: selection.to } : null;
    },
    insert(text, at, to) {
      const view = editor.current;
      if (!view || view.state.readOnly) return;
      const from = at === undefined ? undefined : Math.max(0, Math.min(at, view.state.doc.length));
      const end = from === undefined || to === undefined ? from : Math.max(from, Math.min(to, view.state.doc.length));
      const inserted = view.state.toText(text);
      view.dispatch(from === undefined ? view.state.replaceSelection(inserted) : { changes: { from, to: end, insert: inserted }, selection: { anchor: from + inserted.length } }, { scrollIntoView: true, userEvent: 'input', annotations: isOutlinePath(notePath) ? isolateHistory.of('full') : undefined });
      view.focus();
    },
    insertBlock(block, options) {
      const view = editor.current;
      if (!view || view.state.readOnly) return;
      const { from, to } = view.state.selection.main;
      const edit = blockInsertion(view.state.doc.toString(), from, to, block);
      // The block ends one character before the cursor, which waits at the start of the next line.
      const start = edit.cursor - 1 - block.replace(/^\n+|\n+$/g, '').length;
      view.dispatch({ changes: { from: edit.from, to: edit.to, insert: edit.insert }, selection: { anchor: edit.cursor }, effects: options?.openEditor ? openInfographicEditor.of(start) : options?.annotate ? openAnnotateMode.of(start) : undefined, scrollIntoView: true, userEvent: 'input', annotations: isOutlinePath(notePath) ? isolateHistory.of('full') : undefined });
      view.focus();
    },
    revealRange(from, to, focus = false) {
      const view = editor.current;
      if (!view) return;
      const start = Math.max(0, Math.min(from, view.state.doc.length));
      const end = Math.max(start, Math.min(to, view.state.doc.length));
      view.dispatch({ selection: { anchor: start, head: end }, effects: EditorView.scrollIntoView(start, { y: 'center' }) });
      if (focus) view.focus();
    },
    goToLine(line, options = {}) {
      const view = editor.current;
      if (!view) return;
      const target = view.state.doc.line(Math.max(1, Math.min(line, view.state.doc.lines))).from;
      // CodeMirror only measures the blocks it has rendered, so a scroll offset read from the height map
      // is an estimate that moves once the target region is measured, and that shift cancels a smooth
      // scroll mid-flight. Its own scrollIntoView re-applies the offset through the measure cycle until
      // the line really sits where it was asked to.
      view.dispatch({ selection: { anchor: target }, effects: EditorView.scrollIntoView(target, { y: 'start', yMargin: 20 }) });
      if (options.focus !== false) view.focus();
    },
    getCurrentLine() {
      const view = editor.current;
      if (!view) return 1;
      const atEnd = view.scrollDOM.scrollTop + view.scrollDOM.clientHeight >= view.scrollDOM.scrollHeight - 2;
      return atEnd ? view.state.doc.lines : view.state.doc.lineAt(view.viewport.from).number;
    },
    format(format) {
      if (editor.current) applyMarkdownFormat(editor.current, format);
    },
    outline(command) {
      if (editor.current && isOutlinePath(notePath)) {
        applyOutlineCommand(editor.current, command);
        editor.current.focus();
      }
    },
  }), [notePath]);
  /* eslint-disable react-hooks/exhaustive-deps -- CodeMirror owns selection, focus and undo history; content, read-only and gutter changes have separate view updates and must not recreate it. */
  useEffect(() => {
    // The collab editor holds the whole file: its leading frontmatter is drawn as frontmatter, not as Markdown.
    const decorate = (state: EditorState, focused: boolean) => {
      const decorations = liveDecorations(state, focused, currentPath.current, linkLabel, tableLabel, pageLabel, youtubeOwner.current, t, notebookId, continuous, collab ? frontmatterEnd(state) : 0, state.facet(languageTag));
      return collab ? withFrontmatter(state, decorations) : decorations;
    };
    const field = StateField.define<{ decorations: DecorationSet; focused: boolean; }>({
      create(state) {
        return { decorations: decorate(state, false), focused: false };
      },
      update(value, tr) {
        let focused = value.focused;
        for (const effect of tr.effects) if (effect.is(focusChanged)) focused = effect.value;
        return { focused, decorations: decorate(tr.state, focused) };
      },
      provide: field => EditorView.decorations.from(field, value => value.decorations),
    });
    // A view of the same note that went away just before hands over its caret and undo history, unless the text changed since.
    const carried = carry?.current;
    if (carry) carry.current = null;
    const startState = (config: { extensions: Extension; }) => collab ? EditorState.create({ doc: collab.text, ...config }) : carried && carried.doc === content ? EditorState.fromJSON(carried.state, config, { history: historyField }) : EditorState.create({ doc: content, ...config });
    const view = new EditorView({
      parent: host.current!,
      dispatchTransactions: anchorMermaidSwap,
      state: startState({
        extensions: [
          vimBindings.current.of(getVimMode()),
          markdown({ base: markdownLanguage, extensions: [cjkEmphasis] }),
          collab ? [collab.extension, Prec.high(keymap.of(yUndoManagerKeymap))] : history(),
          outlineMode.current.of(outlineExtensions(currentPath.current, t)),
          tableBoundaries,
          formatKeymap,
          markdownEditorKeymap(),
          drawSelection(),
          restingCaret,
          continuous ? [] : [gutterWidth, highlightActiveLine()],
          collab ? collabHeadingGutter : headingGutter,
          lineNumberGutter.current.of(
            showLineNumbers
              ? [lineNumbers({ formatNumber: number => String(number + lineOffset.current) }), blockWidgetLineNumbers(lineOffset), highlightActiveLineGutter()]
              : [],
          ),
          EditorView.lineWrapping,
          syntaxHighlighting(tokenHighlightStyle),
          syntaxHighlighting(HighlightStyle.define([{ tag: tags.url, class: 'live-md-url' }, { tag: tags.contentSeparator, class: 'live-md-hr' }])),
          codeMirrorTokenTheme,
          theme,
          tableUIState,
          infographicEditorRequest,
          annotateRequest,
          infographicDrafts,
          chipEditState,
          field,
          autocompletion({
            icons: false,
            addToOptions: [{
              position: 20,
              render: completion => {
                const icon = completion.type && TASK_TOKEN_ICON_SVG[completion.type];
                if (!icon) return null;
                const span = document.createElement('span');
                span.className = 'live-md-completion-icon';
                span.replaceChildren(new DOMParser().parseFromString(icon, 'image/svg+xml').documentElement);
                return span;
              },
            }],
            override: [citationCompletionSource, atCompletionSource, async context => {
              const text = context.state.doc.toString(), match = noteCompletionAt(text, context.pos);
              if (!match || context.state.readOnly) return null;
              // Typing must not send one query per character; a superseded completion is dropped.
              await new Promise(resolve => setTimeout(resolve, 150));
              if (context.aborted) return null;
              const { queryClient: client, scope: current } = completionSource.current;
              const path = currentPath.current;
              const notes = await fetchNoteCandidates(client, current, match.query, path, isOutlinePath(path) ? notebookId : undefined);
              if (context.aborted) return null;
              return { from: match.from, to: match.to, filter: false, options: notes.map(note => ({ label: note.title, detail: `${note.notebookId} · ${note.path}`, apply: noteLinkHref(path, note.path, linkNotebooksOf(path, notebookId)) + (text[context.pos] === ')' ? '' : ')') })) };
            }],
          }),
          inlineIconAtomicRanges(view => view.state.field(field).decorations),
          EditorView.atomicRanges.of(view => view.state.field(field).decorations.update({ filter: (_from, _to, decoration) => decoration.spec.widget instanceof LiveMarkdownTable })),
          scrollbarPressGuard,
          rail.extension,
          collab
            ? collabFrontmatterGuard(view => view.state.field(field).decorations)
            : [],
          permission.current.of([EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]),
          citations.current.of(citationLibrary.of(currentLibrary.current)),
          slideMode.current.of(slideNote.of(Boolean(currentSlides.current))),
          figureLanguage.current.of(languageTag.of(noteLang)),
          openComponentFile.current
            ? componentFileOpener.of((notebook, file) => openComponentFile.current?.(notebook, file))
            : [],
          EditorView.contentAttributes.of({ 'aria-label': ariaLabel, 'role': 'textbox', 'aria-multiline': 'true', 'data-key-scope': 'markdown-editor' }),
          EditorView.domEventHandlers({
            focus: (_event, view) => {
              view.dispatch({ effects: focusChanged.of(true) });
            },
            blur: (_event, view) => {
              view.dispatch({ effects: focusChanged.of(false) });
            },
          }),
          EditorView.updateListener.of(update => {
            if (update.docChanged) callback.current(update.state.doc.toString());
            // An edit while focus is elsewhere (the agent writing into the note) moves the resting caret, so its new place is reported too.
            if ((update.selectionSet || update.docChanged || update.focusChanged) && update.view.hasFocus || update.docChanged && caretPlacedIn(update.state)) caretCallback.current?.(update.state.selection.main.head, update.state.selection.main.anchor);
          }),
        ],
      }),
    });
    const detachGutterLineCopy = attachGutterLineCopy(view, { lineOffset, onCopyLines: copyLinesCallback });
    editor.current = view;
    return () => {
      detachGutterLineCopy();
      if (carry) carry.current = { doc: view.state.doc.toString(), state: view.state.toJSON({ history: historyField }) };
      view.destroy();
      editor.current = undefined;
    };
  }, [viewPath, notebookId, ariaLabel, linkLabel, tableLabel, pageLabel, continuous, t]);
  /* eslint-enable react-hooks/exhaustive-deps */
  const collabMode = Boolean(collab);
  // A collab view whose note was followed elsewhere draws its links from there, and takes the outline's keys if it is one now.
  useEffect(() => {
    if (collabMode) editor.current?.dispatch({ effects: outlineMode.current.reconfigure(outlineExtensions(notePath, t)) });
  }, [collabMode, notePath, t]);
  useEffect(() => {
    const view = editor.current;
    // The binding brings every change of a shared text; `content` is only read back from it.
    if (collabMode) return;
    // Only the changed span is replaced, so an outside edit keeps the scroll position, caret and selection.
    const change = view && textChange(view.state.doc.toString(), content);
    if (view && change) view.dispatch({ changes: change, annotations: Transaction.addToHistory.of(false) });
  }, [content, collabMode]);
  useEffect(() => {
    editor.current?.dispatch({ effects: permission.current.reconfigure([EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]) });
  }, [readOnly]);
  useEffect(() => {
    editor.current?.dispatch({ effects: citations.current.reconfigure(citationLibrary.of(library)) });
  }, [library]);
  useEffect(() => {
    editor.current?.dispatch({ effects: slideMode.current.reconfigure(slideNote.of(Boolean(slides))) });
  }, [slides]);
  useEffect(() => {
    const view = editor.current;
    if (view && view.state.facet(languageTag) !== noteLang) view.dispatch({ effects: figureLanguage.current.reconfigure(languageTag.of(noteLang)) });
  }, [noteLang]);
  // The host editor applies the view preferences as CSS variables; CodeMirror caches line heights and the
  // content box, so it re-measures once the new size and width are in the DOM.
  const viewPreferences = useNoteViewPreferences();
  useEffect(() => {
    editor.current?.requestMeasure();
  }, [viewPreferences]);
  const vimEnabled = useVimMode();
  useEffect(() => {
    editor.current?.dispatch({ effects: vimBindings.current.reconfigure(vimEnabled) });
  }, [vimEnabled]);
  useEffect(() => {
    editor.current?.dispatch({ effects: lineNumberGutter.current.reconfigure(showLineNumbers ? [lineNumbers({ formatNumber: number => String(number + lineNumberOffset) }), blockWidgetLineNumbers(lineOffset), highlightActiveLineGutter()] : []) });
  }, [showLineNumbers, lineNumberOffset]);
  useEffect(() => {
    const target = notePath + location.hash, jump = headingJumpOf(location.state), applied = appliedAnchor.current;
    // The heading is of the note the address names: a note in another pane stays where it is.
    if (!location.hash || (addressedNote !== null && addressedNote !== notePath) || (applied?.target === target && (!jump || applied.jump === jump))) return;
    let fragment: string;
    try {
      fragment = decodeURIComponent(location.hash.slice(1));
    } catch {
      return;
    }
    const frame = requestAnimationFrame(() => {
      const view = editor.current;
      // CodeMirror renders only the lines around the viewport, so a heading or book page below it has no DOM
      // node to scroll to; it is located in the document text and the editor scrolls to its line. The
      // anchor applies once per note, and once more for each link followed to it, so that later edits leave the reader where they are.
      const at = view && fragmentOffset(view.state.doc.toString(), fragment);
      if (!view || at === undefined) return;
      appliedAnchor.current = { target, jump };
      view.dispatch({ effects: EditorView.scrollIntoView(at, { y: 'start', yMargin: 20 }) });
    });
    return () => cancelAnimationFrame(frame);
  }, [location.hash, location.state, addressedNote, notePath, content]);
  return (
    <>
      <div ref={host} className='flex-1 min-h-0 min-w-0 overflow-hidden' data-live-markdown data-continuous={continuous || undefined} />
      {overviewRail && <OverviewRail adapter={rail.adapter} matches={overviewRail.matches} />}
    </>
  );
});
