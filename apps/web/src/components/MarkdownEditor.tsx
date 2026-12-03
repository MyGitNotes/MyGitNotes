import { Tooltip } from './Tooltip.js';
import { Select } from './Select.js';
import { bookmarkOriginalRange, normalizeBookmarkBody } from '@mygitnotes/core/bookmark-anchor';
import React, { forwardRef, type MutableRefObject, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Bold, ChartColumn, ChevronRight, Code, Code2, Eye, Heading1, Heading2, Heading3, ImageIcon, IndentDecrease, IndentIncrease, Italic, Link, Link2, List, ListOrdered, ListTodo, ListTree, type LucideIcon, MessageSquarePlus, Plus, QrCode, Quote, SeparatorHorizontal, Shapes, Square, SquareCode, Strikethrough, Table2, Underline } from 'lucide-react';
import type { LiveEditorCarry, LiveMarkdownHandle } from './LiveMarkdownEditor.js';
import { type TranslationKey, useTranslation } from '../lib/i18n/index.js';
import { noteCompletionAt, useNoteCandidates } from '../lib/note-completion.js';
import { linkNotebooksOf, noteLinkHref, noteMarkdownLink } from '../lib/workspace-links.js';
import type { NoteListItem } from '@mygitnotes/core/note-query';
import { blockInsertion, DIRECTIVE_TEMPLATES, GRID_COLUMN_OPTIONS, localizedDirectiveSnippet } from '../lib/directive-editing.js';
import { wrapImage } from '../lib/annotations/edit.js';
import { INFOGRAPHIC_MENU, infographicTemplate } from '../lib/infographics/templates.js';
import type { GridInfographicKind } from '../lib/infographics/model.js';
import { kindLabel, kindPurpose } from './infographic-editor/labels.js';
import './note-completion.css';
import { copyLinePrompt } from '../lib/line-prompt-copy.js';
import { attachLineGutterGesture } from '../lib/line-gutter-gesture.js';
import { LoadingStatus } from './LoadingStatus.js';
import { listenForFormats } from '../lib/format-request.js';
import { applyEdits, formatMarkdown, type MarkdownFormat } from '../lib/markdown-format.js';
import { indentLines } from '../lib/markdown-indent.js';
import { isOutlinePath } from '@mygitnotes/core/outline';
import { editOutline, type OutlineCommand } from '../lib/outline-editing.js';
import { OutlineRawHistory, type OutlineRawSnapshot } from '../lib/outline-raw-history.js';
import { textChange } from '../lib/text-change.js';
import { textareaOffsetAt } from '../lib/textarea-caret.js';
import { formatKeys } from '../lib/keyboard/keys.js';
import { bindingsFor, keymapEntry, matchesCommand } from '../lib/keyboard/keymap.js';
import { keyEnvironment } from '../lib/keyboard/platform.js';
import { IconPickerDialog } from './IconPickerDialog.js';
import { SplitView } from './SplitView.js';
import type { EditorMode } from '../lib/editor-mode-url.js';
import type { OverviewRailOptions } from './overview-rail/OverviewRail.js';
import { SourceOverviewRail } from './overview-rail/SourceOverviewRail.js';

const LiveMarkdownEditor = React.lazy(() => import('./LiveMarkdownEditor.js').then(module => ({ default: module.LiveMarkdownEditor })));
/** `split` is the source editor beside the rendered note, for a Markdown note; any other file shows its source. */
export type MarkdownEditorMode = EditorMode;
export interface MarkdownEditorHandle {
  /** Inserts `text` at `at`, in place of `at` to `to` when given (offsets in `content`), or in place of the selection. */
  insert: (text: string, at?: number, to?: number) => void;
  /** Puts an image (its `![alt](ref)` line) in as an annotate block of its own; in the live editor the block starts in annotate mode. */
  insertAnnotated: (imageLine: string) => void;
  revealRange: (from: number, to: number, focus?: boolean) => void;
  goToLine: (line: number, options?: { focus?: boolean; smooth?: boolean; }) => void;
  getCurrentLine: () => number;
  getSelection: () => { from: number; to: number; } | null;
  ready: () => boolean;
  /** Puts the cursor in the editor where its selection already is, without scrolling to it. */
  focus: () => void;
  /**
   * Turns a read-only editor writable before returning, puts the caret at the text nearest the viewport point and
   * focuses it: a phone's double tap calls it from its touch, which a focus must happen in to raise the keyboard. The
   * `readOnly` prop the caller then sets to false keeps it writable.
   */
  editAt?: (x: number, y: number) => void;
}
interface Props {
  content: string;
  path: string;
  /** The note's notebook, so rendered assets reach its repository. */
  notebookId?: string;
  noteLang?: string;
  mode: MarkdownEditorMode;
  readOnly: boolean;
  onChange: (content: string) => void;
  ariaLabel?: string;
  /** The caret, and the other end of the selection when text is selected. */
  onCaret?: (position: number, end?: number) => void;
  compact?: boolean;
  /** Live mode shows the note in a column with no page, as it reads in a card or a Book section. */
  continuous?: boolean;
  /** The element that hosts the formatting toolbar; null hides it, and without one it sits in a row above the content. */
  toolbarSlot?: HTMLElement | null;
  showLineNumbers?: boolean;
  lineNumberOffset?: number;
  /** Opens the notebook's image picker; the toolbar's Insert group offers it only when present. `annotated` asks for the picked image to become an annotate block. */
  onInsertImage?: (options?: { annotated?: boolean; }) => void;
  /** Keeps the live editor's caret and undo history across this editor being rebuilt in another frame of the same note. */
  carry?: MutableRefObject<LiveEditorCarry | null>;
  /** Set for a `type: slide` note: the live editor draws its `---`, its headings and its slide directives as a deck reads them. */
  slides?: boolean;
  /** Shows the scroll overview in place of the scrollbar in live and source modes alike; left out, there is none. */
  overviewRail?: OverviewRailOptions;
}

/** The formatting toolbar's groups; a format with a KEYMAP entry shows its key in the button's label. */
const FORMAT_GROUPS: { format: MarkdownFormat; icon: LucideIcon; command?: string; }[][] = [[{ format: 'heading1', icon: Heading1 }, { format: 'heading2', icon: Heading2 }, { format: 'heading3', icon: Heading3 }], [{ format: 'bold', icon: Bold, command: 'format.bold' }, { format: 'italic', icon: Italic, command: 'format.italic' }, { format: 'underline', icon: Underline, command: 'format.underline' }, { format: 'strikethrough', icon: Strikethrough }, { format: 'code', icon: Code }], [{ format: 'bulletList', icon: List }, { format: 'orderedList', icon: ListOrdered }, { format: 'taskList', icon: ListTodo }, { format: 'quote', icon: Quote }], [{ format: 'codeBlock', icon: SquareCode }, { format: 'link', icon: Link }, { format: 'qrcode', icon: QrCode, command: 'format.qrcode' }, { format: 'horizontalRule', icon: SeparatorHorizontal }]];
const SHORTCUT_FORMATS: readonly (readonly [string, MarkdownFormat])[] = [['format.bold', 'bold'], ['format.italic', 'italic'], ['format.underline', 'underline'], ['format.qrcode', 'qrcode']];
const commandKeyLabel = (command: string) => {
  const [keys] = bindingsFor(keymapEntry(command));
  return keys ? formatKeys(keys, keyEnvironment).join(' ') : '';
};

export function MarkdownEditorModeSwitch({ mode, onChange }: { mode: MarkdownEditorMode; onChange: (mode: MarkdownEditorMode) => void; }) {
  const { t } = useTranslation();

  return (
    <div className='editor-mode-switch flex items-center bg-line/70 p-0.5 rounded-lg text-xs font-medium' role='group' aria-label='Editor mode'>
      <Select className='editor-mode-select' aria-label='Editor mode' value={mode} onValueChange={value => onChange(value as MarkdownEditorMode)} options={[{ value: 'live', label: t('editor.live') }, { value: 'raw', label: t('editor.source') }]} />
      {([['live', t('editor.livePreview'), Eye], ['raw', t('editor.source'), Code2]] as const).map(([value, label, Icon]) => (
        <button className={`editor-mode-button flex items-center gap-1 px-3 py-1.5 rounded-md transition ${mode === value ? 'bg-surface shadow-sm hover:opacity-90' : 'text-muted hover:text-fg hover:bg-fg/5'}`} key={value} aria-pressed={mode === value} onClick={() => onChange(value)} style={mode === value ? { color: 'var(--color-primary)' } : undefined}>
          <Icon className='w-3.5 h-3.5' />
          {label}
        </button>
      ))}
    </div>
  );
}

export const MarkdownEditor = forwardRef<MarkdownEditorHandle, Props>(({ content, path, notebookId, noteLang, mode, readOnly, onChange, onCaret, compact = false, continuous = false, toolbarSlot, ariaLabel = 'Document content', showLineNumbers = true, lineNumberOffset = 0, onInsertImage, carry, slides, overviewRail }, ref) => {
  const { t } = useTranslation();
  const [caret, setCaret] = useState<number | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [choice, setChoice] = useState(0);
  const [picker, setPicker] = useState(false), [query, setQuery] = useState('');
  const [iconPicker, setIconPicker] = useState(false);
  // A chosen block keeps the editor's focus instead of returning it to the menu trigger.
  const directiveInserted = useRef(false);
  const infographicInserted = useRef(false);

  const live = useRef<LiveMarkdownHandle>(null);
  const source = useRef<HTMLTextAreaElement>(null);
  const sourceLineNumbers = useRef<HTMLDivElement>(null);
  const [activeSourceLine, setActiveSourceLine] = useState(1);
  const [draggedSourceRange, setDraggedSourceRange] = useState<[number, number] | null>(null);
  const [sourceGutter, setSourceGutter] = useState<HTMLDivElement | null>(null);
  const [lineCopyFeedback, setLineCopyFeedback] = useState<{ ok: boolean; start: number; end: number; } | null>(null);
  const lineCopyTimer = useRef<ReturnType<typeof setTimeout>>();
  const root = useRef<HTMLDivElement>(null);
  const [formatRefused, setFormatRefused] = useState(false);
  const formatRefusedTimer = useRef<ReturnType<typeof setTimeout>>();
  const isMarkdown = /\.(md|markdown|mdx)$/i.test(path);
  const sourceLineCount = content.split('\n').length;
  const outline = isOutlinePath(path);
  const rawHistory = useRef(new OutlineRawHistory());
  const rawBeforeInput = useRef<OutlineRawSnapshot | null>(null);
  const tabEscape = useRef(false);
  const pendingRawSelection = useRef<OutlineRawSnapshot | null>(null);
  // The source textarea's last selection and scroll, so content written elsewhere (an agent, another editor)
  // can replace the text without moving the reader; edits made here set their own selection instead.
  const rawView = useRef<{ start: number; end: number; scrollTop: number; } | null>(null);
  const rawContent = useRef(content);
  const localRawEdit = useRef(false);
  const noteRawView = (target: HTMLTextAreaElement) => {
    rawView.current = { start: target.selectionStart, end: target.selectionEnd, scrollTop: target.scrollTop };
  };
  useLayoutEffect(() => {
    rawHistory.current = new OutlineRawHistory();
    rawBeforeInput.current = null;
    pendingRawSelection.current = null;
    tabEscape.current = false;
    rawView.current = null;
  }, [path, notebookId, mode]);
  useLayoutEffect(() => {
    // Textarea offsets count a CRLF as one character, so the change is measured on the text it shows.
    const previous = rawContent.current.replace(/\r\n?/g, '\n'), local = localRawEdit.current, saved = rawView.current, target = source.current;
    rawContent.current = content;
    localRawEdit.current = false;
    const change = !local && target && saved ? textChange(previous, content.replace(/\r\n?/g, '\n')) : null;
    if (!change || !target || !saved) return;
    const shift = change.insert.length - (change.to - change.from);
    const map = (position: number) => position <= change.from ? position : position >= change.to ? position + shift : change.from + change.insert.length;
    target.setSelectionRange(map(saved.start), map(saved.end));
    // Lines added or removed above the first visible line move the text under the reader; follow them.
    const lineHeight = parseFloat(getComputedStyle(target).lineHeight) || 22.75;
    const changedLine = previous.slice(0, change.from).split('\n').length - 1;
    const lineShift = change.insert.split('\n').length - previous.slice(change.from, change.to).split('\n').length;
    target.scrollTop = saved.scrollTop + (changedLine < Math.floor(saved.scrollTop / lineHeight) ? lineShift * lineHeight : 0);
    noteRawView(target);
  }, [content]);
  const updateActiveSourceLine = (target: HTMLTextAreaElement) => {
    noteRawView(target);
    setActiveSourceLine(target.value.slice(0, target.selectionStart).split('\n').length);
    setCaret(target.selectionStart);
    onCaret?.(target.selectionStart, target.selectionEnd);
  };
  const rawSnapshot = (): OutlineRawSnapshot => {
    const range = bookmarkOriginalRange(content, { from: source.current?.selectionStart ?? 0, to: source.current?.selectionEnd ?? 0 });
    return { content, anchor: range.from, head: range.to };
  };
  const restoreRawSelection = (snapshot: OutlineRawSnapshot) => {
    pendingRawSelection.current = snapshot;
  };
  useLayoutEffect(() => {
    const snapshot = pendingRawSelection.current, target = source.current;
    if (!snapshot || !target || snapshot.content !== content) return;
    pendingRawSelection.current = null;
    const { offsets } = normalizeBookmarkBody(snapshot.content);
    target.focus();
    target.setSelectionRange(offsets.indexOf(snapshot.anchor), offsets.indexOf(snapshot.head));
    updateActiveSourceLine(target);
  });
  const changeSource = (next: string, selection?: { anchor: number; head: number; }, before = rawSnapshot(), restore = true) => {
    if (outline) rawHistory.current.record(before, { content: next, anchor: selection?.anchor ?? before.anchor, head: selection?.head ?? before.head });
    localRawEdit.current = true;
    onChange(next);
    if (outline && selection && restore) restoreRawSelection({ content: next, ...selection });
  };
  const rawUndo = (redo: boolean) => {
    const snapshot = redo ? rawHistory.current.redo(content) : rawHistory.current.undo(content);
    if (snapshot) {
      localRawEdit.current = true;
      onChange(snapshot.content);
      restoreRawSelection(snapshot);
    }
  };
  const applyOutline = (command: OutlineCommand): boolean => {
    if (!outline || readOnly) return false;
    if (mode === 'live') {
      live.current?.outline(command);
      return true;
    }
    const before = rawSnapshot();
    const result = editOutline(content, before.anchor, before.head, command);
    if (!result) return false;
    if (result.changes.length) changeSource(applyEdits(content, result.changes), result, before);
    return true;
  };

  const copyLines = async (firstBodyLine: number, lastBodyLine = firstBodyLine) => {
    const firstBody = Math.min(firstBodyLine, lastBodyLine), lastBody = Math.max(firstBodyLine, lastBodyLine);
    const start = firstBody + lineNumberOffset, end = lastBody + lineNumberOffset;
    const ok = await copyLinePrompt(path, start, end, content.split('\n').slice(firstBody - 1, lastBody).join('\n'));
    setLineCopyFeedback({ ok, start, end });
    clearTimeout(lineCopyTimer.current);
    lineCopyTimer.current = setTimeout(() => setLineCopyFeedback(null), 2000);
  };
  useEffect(() => () => clearTimeout(lineCopyTimer.current), []);
  const copyLinesRef = useRef(copyLines);
  // eslint-disable-next-line react-hooks/refs -- The gesture is attached once per gutter element and must call the latest copy handler.
  copyLinesRef.current = copyLines;
  useEffect(() => {
    const textarea = source.current;
    if (!sourceGutter || !textarea) return;
    return attachLineGutterGesture({
      gutter: sourceGutter,
      scroller: textarea,
      lineFromTarget: target => {
        const line = Number(target.closest<HTMLElement>('[data-line-number]')?.dataset.bodyLine);
        return Number.isFinite(line) ? line : null;
      },
      lineAtY: y => {
        const lineHeight = parseFloat(getComputedStyle(textarea).lineHeight) || 22.75;
        const top = textarea.getBoundingClientRect().top + (parseFloat(getComputedStyle(textarea).paddingTop) || 0);
        return Math.min(Math.max(Math.floor((y - top + textarea.scrollTop) / lineHeight) + 1, 1), textarea.value.split('\n').length);
      },
      lineHeight: () => parseFloat(getComputedStyle(textarea).lineHeight) || 22.75,
      // Scrolling repeats the same range every frame; returning the previous state skips the re-render.
      onPreview: range => setDraggedSourceRange(previous => previous?.[0] === range?.[0] && previous?.[1] === range?.[1] ? previous : range),
      onCopy: (first, last) => void copyLinesRef.current(first, last),
    });
  }, [sourceGutter]);

  const [sourceIdentity, setSourceIdentity] = useState({ path, mode });
  if (sourceIdentity.path !== path || sourceIdentity.mode !== mode) {
    setSourceIdentity({ path, mode });
    setActiveSourceLine(1);
  }
  const match = !readOnly && mode !== 'live' && !dismissed && caret !== null ? noteCompletionAt(content, caret) : null;
  const suggestions = useNoteCandidates(match ? match.query : null, path, isOutlinePath(path) ? notebookId : undefined);
  const pickerCandidates = useNoteCandidates(picker ? query : null, path, isOutlinePath(path) ? notebookId : undefined);
  const accept = (note: NoteListItem) => {
    if (!match) return;
    const insert = noteLinkHref(path, note.path, linkNotebooksOf(path, notebookId)) + (content[match.to] === ')' ? '' : ')');
    changeSource(content.slice(0, match.from) + insert + content.slice(match.to));
    setDismissed(true);
    requestAnimationFrame(() => {
      const pos = match.from + insert.length;
      source.current?.focus();
      source.current?.setSelectionRange(pos, pos);
    });
  };
  const insertPicked = (note: NoteListItem) => {
    const text = noteMarkdownLink(path, note.path, note.title, linkNotebooksOf(path, notebookId));
    if (mode === 'live') live.current?.insert(text);
    else {
      const position = source.current?.selectionStart ?? content.length;
      changeSource(content.slice(0, position) + text + content.slice(position));
    }
    setPicker(false);
  };

  /** Puts `block` in as a block of its own at the caret; in the live editor, `openEditor` also opens an infographic's data editor. */
  const insertBlockSource = (block: string, openEditor = false) => {
    if (mode === 'live') {
      live.current?.insertBlock(block, { openEditor });
      return;
    }
    const target = source.current;
    const edit = blockInsertion(content, target?.selectionStart ?? content.length, target?.selectionEnd ?? content.length, block);
    changeSource(content.slice(0, edit.from) + edit.insert + content.slice(edit.to));
    requestAnimationFrame(() => {
      source.current?.focus();
      source.current?.setSelectionRange(edit.cursor, edit.cursor);
    });
  };
  const insertDirective = (type = 'info', cols?: number) => insertBlockSource(localizedDirectiveSnippet(type, t, { cols }));
  const insertInfographic = (kind: GridInfographicKind) => insertBlockSource(infographicTemplate(kind, t), true);
  const insertArgumentMap = () => insertBlockSource(t('argumentMap.template'));

  const insertTable = () => {
    const text = `\n\n| ${t('table.column')} 1 | ${t('table.column')} 2 |\n| --- | --- |\n|  |  |\n\n`;
    if (mode === 'live') live.current?.insert(text);
    else {
      const position = source.current?.selectionStart ?? content.length;
      changeSource(content.slice(0, position) + text + content.slice(position));
    }
  };
  /** Puts an `:icon{…}` directive in at the caret, or in place of the selection in live mode, and returns the caret to the editor. */
  const insertIcon = (directive: string) => {
    setIconPicker(false);
    if (mode === 'live') {
      live.current?.insert(directive);
      // The modal dialog still holds focus until it unmounts.
      requestAnimationFrame(() => live.current?.focus());
      return;
    }
    const target = source.current;
    const position = target?.selectionStart ?? content.length;
    changeSource(content.slice(0, position) + directive + content.slice(position));
    requestAnimationFrame(() => {
      source.current?.focus();
      source.current?.setSelectionRange(position + directive.length, position + directive.length);
    });
  };
  /** Says, for a moment, that the format could not be applied (a string a QR code directive cannot carry). */
  const refuseFormat = () => {
    setFormatRefused(true);
    clearTimeout(formatRefusedTimer.current);
    formatRefusedTimer.current = setTimeout(() => setFormatRefused(false), 4000);
  };
  const applyFormat = (format: MarkdownFormat) => {
    if (readOnly) return;
    if (mode === 'live') {
      live.current?.format(format);
      return;
    }
    const target = source.current;
    if (!target) return;
    const selection = outline ? rawSnapshot() : { anchor: target.selectionStart, head: target.selectionEnd };
    const result = formatMarkdown(content, selection.anchor, selection.head, format);
    if (result.refused) {
      refuseFormat();
      return;
    }
    changeSource(applyEdits(content, result.changes), result);
    if (outline) return;
    requestAnimationFrame(() => {
      target.focus();
      target.setSelectionRange(result.anchor, result.head);
      updateActiveSourceLine(target);
    });
  };
  /** Tab and Shift+Tab in the source textarea: one level more or less on every line the selection touches. */
  const indentSource = (direction: 'more' | 'less') => {
    const target = source.current;
    if (!target) return;
    const selection = outline ? rawSnapshot() : { anchor: target.selectionStart, head: target.selectionEnd };
    const result = indentLines(content, selection.anchor, selection.head, direction);
    if (!result.changes.length) return;
    changeSource(applyEdits(content, result.changes), result);
    if (outline) return;
    requestAnimationFrame(() => {
      target.setSelectionRange(result.anchor, result.head);
      updateActiveSourceLine(target);
    });
  };
  const applyFormatRef = useRef(applyFormat);
  // eslint-disable-next-line react-hooks/refs -- The wrapper's listener is attached once and must apply with the latest content and mode.
  applyFormatRef.current = applyFormat;
  const formattable = isMarkdown && !readOnly;
  // A command outside the editor (the palette) asks for a format on the editor around the focused text; a key reports a refusal the same way.
  useEffect(() => {
    const wrapper = root.current;
    if (!wrapper) return;
    return listenForFormats(wrapper, { request: format => (formattable ? (applyFormatRef.current(format), true) : false), refused: refuseFormat });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refuseFormat only sets state and a timer.
  }, [formattable]);
  useEffect(() => () => clearTimeout(formatRefusedTimer.current), []);
  const toolbar = isMarkdown && !readOnly && (!compact || toolbarSlot)
    ? (
      <div className='markdown-format-toolbar' role='toolbar' aria-label={t('editor.formatToolbar')}>
        {FORMAT_GROUPS.map((group, index) => (
          <div className='markdown-format-group' key={index}>
            {group.map(({ format, icon: Icon, command }) => {
              const label = t(`format.${format}` as TranslationKey);
              return (
                <Tooltip key={format} label={label} detail={command && commandKeyLabel(command)}>
                  <button
                    type='button'
                    className='ui-icon-button toolbar-icon-button'
                    aria-label={label}
                    onMouseDown={event => event.preventDefault()}
                    onClick={() => applyFormat(format)}
                  >
                    <Icon aria-hidden='true' />
                  </button>
                </Tooltip>
              );
            })}
          </div>
        ))}
        {outline && (
          <div className='markdown-format-group'>
            {([['outdent', IndentDecrease], ['indent', IndentIncrease]] as const).map(([command, Icon]) => (
              <Tooltip key={command} label={t(`outline.${command}`)}>
                <button
                  type='button'
                  className='ui-icon-button toolbar-icon-button'
                  aria-label={t(`outline.${command}`)}
                  onMouseDown={event => event.preventDefault()}
                  onClick={() => applyOutline(command)}
                >
                  <Icon aria-hidden='true' />
                </button>
              </Tooltip>
            ))}
          </div>
        )}
        <div className='markdown-format-group'>
          <Tooltip label={t('editor.linkToNote')}>
            <button
              type='button'
              className='ui-icon-button toolbar-icon-button insert-icon-button'
              aria-label={t('editor.linkToNote')}
              aria-expanded={picker}
              onMouseDown={event => event.preventDefault()}
              onClick={() => {
                setPicker(value => !value);
                setQuery('');
              }}
            >
              <Link2 aria-hidden='true' />
              <span className='insert-plus-badge' aria-hidden='true'>
                <Plus />
              </span>
            </button>
          </Tooltip>
          {onInsertImage && (
            <Tooltip label={t('editor.notebookAssets')}>
              <button type='button' className='ui-icon-button toolbar-icon-button insert-icon-button' aria-label={t('editor.notebookAssets')} onMouseDown={event => event.preventDefault()} onClick={() => onInsertImage()}>
                <ImageIcon aria-hidden='true' />
                <span className='insert-plus-badge' aria-hidden='true'>
                  <Plus />
                </span>
              </button>
            </Tooltip>
          )}
          {onInsertImage && (
            <Tooltip label={t('imageAnnotation.insert')}>
              <button type='button' className='ui-icon-button toolbar-icon-button insert-icon-button' aria-label={t('imageAnnotation.insert')} onMouseDown={event => event.preventDefault()} onClick={() => onInsertImage({ annotated: true })}>
                <MessageSquarePlus aria-hidden='true' />
                <span className='insert-plus-badge' aria-hidden='true'>
                  <Plus />
                </span>
              </button>
            </Tooltip>
          )}
          <Tooltip label={t('table.insert')}>
            <button type='button' className='ui-icon-button toolbar-icon-button insert-icon-button' aria-label={t('table.insert')} onClick={insertTable}>
              <Table2 aria-hidden='true' />
              <span className='insert-plus-badge' aria-hidden='true'>
                <Plus />
              </span>
            </button>
          </Tooltip>
          <Tooltip label={t('icon.insert')}>
            <button type='button' className='ui-icon-button toolbar-icon-button insert-icon-button' aria-label={t('icon.insert')} aria-haspopup='dialog' onClick={() => setIconPicker(true)}>
              <Shapes aria-hidden='true' />
              <span className='insert-plus-badge' aria-hidden='true'>
                <Plus />
              </span>
            </button>
          </Tooltip>
          <DropdownMenu.Root>
            <Tooltip label={t('directive.insert')}>
              <DropdownMenu.Trigger className='ui-icon-button toolbar-icon-button insert-icon-button' aria-label={t('directive.insert')}>
                <Square aria-hidden='true' />
                <span className='insert-plus-badge' aria-hidden='true'>
                  <Plus />
                </span>
              </DropdownMenu.Trigger>
            </Tooltip>
            <DropdownMenu.Portal>
              <DropdownMenu.Content
                className='markdown-insert-menu'
                align='end'
                sideOffset={4}
                collisionPadding={8}
                aria-label={t('directive.selectFormat')}
                onEscapeKeyDown={event => event.stopPropagation()}
                onCloseAutoFocus={event => {
                  if (directiveInserted.current) event.preventDefault();
                  directiveInserted.current = false;
                }}
              >
                {DIRECTIVE_TEMPLATES.map(tpl =>
                  tpl.type === 'grid'
                    ? (
                      <DropdownMenu.Sub key={tpl.type}>
                        <DropdownMenu.SubTrigger className='markdown-insert-submenu-trigger'>
                          {t(`directive.${tpl.type}` as TranslationKey)}
                          <ChevronRight aria-hidden='true' />
                        </DropdownMenu.SubTrigger>
                        <DropdownMenu.Portal>
                          <DropdownMenu.SubContent className='markdown-insert-menu' sideOffset={4} collisionPadding={8}>
                            {GRID_COLUMN_OPTIONS.map(cols => (
                              <DropdownMenu.Item
                                key={cols}
                                onSelect={() => {
                                  directiveInserted.current = true;
                                  insertDirective(tpl.type, cols);
                                }}
                              >
                                {t('directive.grid.columns', { count: cols })}
                              </DropdownMenu.Item>
                            ))}
                          </DropdownMenu.SubContent>
                        </DropdownMenu.Portal>
                      </DropdownMenu.Sub>
                    )
                    : (
                      <DropdownMenu.Item
                        key={tpl.type}
                        onSelect={() => {
                          directiveInserted.current = true;
                          insertDirective(tpl.type);
                        }}
                      >
                        {t(`directive.${tpl.type}` as TranslationKey)}
                      </DropdownMenu.Item>
                    )
                )}
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
          <DropdownMenu.Root>
            <Tooltip label={t('infographic.insert')}>
              <DropdownMenu.Trigger className='ui-icon-button toolbar-icon-button insert-icon-button' aria-label={t('infographic.insert')}>
                <ChartColumn aria-hidden='true' />
                <span className='insert-plus-badge' aria-hidden='true'>
                  <Plus />
                </span>
              </DropdownMenu.Trigger>
            </Tooltip>
            <DropdownMenu.Portal>
              <DropdownMenu.Content
                className='markdown-insert-menu infographic-insert-menu'
                align='end'
                sideOffset={4}
                collisionPadding={8}
                aria-label={t('infographic.selectKind')}
                onEscapeKeyDown={event => event.stopPropagation()}
                onCloseAutoFocus={event => {
                  if (infographicInserted.current) event.preventDefault();
                  infographicInserted.current = false;
                }}
              >
                {INFOGRAPHIC_MENU.map(kind => (
                  <DropdownMenu.Item
                    key={kind}
                    onSelect={() => {
                      infographicInserted.current = true;
                      insertInfographic(kind);
                    }}
                  >
                    <span className='infographic-insert-name'>{kindLabel(t, kind)}</span>
                    <span className='infographic-insert-purpose'>{kindPurpose(t, kind)}</span>
                  </DropdownMenu.Item>
                ))}
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
          <Tooltip label={t('argumentMap.insert')}>
            <button type='button' className='ui-icon-button toolbar-icon-button insert-icon-button' aria-label={t('argumentMap.insert')} onClick={insertArgumentMap}>
              <ListTree aria-hidden='true' />
              <span className='insert-plus-badge' aria-hidden='true'>
                <Plus />
              </span>
            </button>
          </Tooltip>
        </div>
      </div>
    )
    : null;

  useImperativeHandle(ref, () => ({
    ready: () => mode === 'live' && isMarkdown ? Boolean(live.current?.ready()) : Boolean(source.current),
    focus() {
      if (mode === 'live' && isMarkdown) live.current?.focus();
      else source.current?.focus({ preventScroll: true });
    },
    editAt(x, y) {
      if (mode === 'live' && isMarkdown) return live.current?.editAt?.(x, y);
      const area = source.current;
      if (!area) return;
      const at = textareaOffsetAt(area, x, y);
      area.readOnly = false;
      // iOS raises no keyboard for a focus on the element that already has it, as a read-only textarea a tap focused does.
      if (area.ownerDocument.activeElement === area) area.blur();
      area.focus({ preventScroll: true });
      if (at !== null) area.setSelectionRange(at, at);
    },
    getSelection() {
      if (mode === 'live' && isMarkdown) {
        const range = live.current?.getSelection();
        return range ? bookmarkOriginalRange(content, range) : null;
      }
      return source.current ? bookmarkOriginalRange(content, { from: source.current.selectionStart, to: source.current.selectionEnd }) : null;
    },
    insert(text, at, to) {
      if (readOnly) return;
      if (mode === 'live' && isMarkdown) {
        // A range is given in the body's offsets, mapped to the live document's as revealRange maps them (a CRLF is one character there).
        const { offsets } = normalizeBookmarkBody(content);
        live.current?.insert(text, to === undefined ? at : offsets.indexOf(at ?? to), to === undefined ? undefined : offsets.indexOf(to));
        return;
      }
      const start = at ?? source.current?.selectionStart ?? content.length;
      const end = to ?? at ?? source.current?.selectionEnd ?? content.length;
      changeSource(content.slice(0, start) + text + content.slice(end));
      requestAnimationFrame(() => {
        source.current?.focus();
        source.current?.setSelectionRange(start + text.length, start + text.length);
      });
    },
    insertAnnotated(imageLine) {
      if (readOnly) return;
      if (mode === 'live' && isMarkdown) live.current?.insertBlock(wrapImage(imageLine), { annotate: true });
      else insertBlockSource(wrapImage(imageLine));
    },
    revealRange(from, to, focus = false) {
      if (mode === 'live' && isMarkdown) {
        const { offsets } = normalizeBookmarkBody(content);
        live.current?.revealRange(offsets.indexOf(from), offsets.indexOf(to), focus);
        return;
      }
      const target = source.current;
      if (!target) return;
      // Textareas normalize CRLF on assignment, just like the live editor's document.
      const { offsets } = normalizeBookmarkBody(content);
      const start = Math.max(0, Math.min(offsets.indexOf(from), target.value.length));
      const end = Math.max(start, Math.min(offsets.indexOf(to), target.value.length));
      target.setSelectionRange(start, end);
      const line = target.value.slice(0, start).split('\n').length;
      setActiveSourceLine(line);
      target.scrollTop = Math.max(0, (line - 1) * 22.75 - target.clientHeight / 2);
      if (focus) target.focus();
    },
    goToLine(line, options = {}) {
      if (mode === 'live' && isMarkdown) {
        live.current?.goToLine(line, options);
        return;
      }
      const target = source.current;
      if (!target) return;
      const targetLine = Math.max(1, Math.min(line, target.value.split('\n').length));
      let from = 0;
      for (let currentLine = 1; currentLine < targetLine; currentLine += 1) from = target.value.indexOf('\n', from) + 1;
      target.setSelectionRange(from, from);
      setActiveSourceLine(targetLine);
      target.scrollTo({ top: Math.max(0, (targetLine - 1) * 22.75 - 16), behavior: options.smooth ? 'smooth' : 'auto' });
      if (options.focus !== false) target.focus();
    },
    getCurrentLine() {
      if (mode === 'live' && isMarkdown) return live.current?.getCurrentLine() ?? 1;
      const target = source.current;
      if (!target) return 1;
      const lineCount = target.value.split('\n').length;
      if (target.scrollTop + target.clientHeight >= target.scrollHeight - 2) return lineCount;
      const lineHeight = Number.parseFloat(getComputedStyle(target).lineHeight) || 22.75;
      return Math.max(1, Math.min(Math.floor(target.scrollTop / lineHeight) + 1, lineCount));
    },
  }));

  // In split the source takes its pane's ground, which sets it apart from the preview; alone it sits on the surface.
  const sourceFill = mode === 'split' && isMarkdown ? 'bg-transparent' : 'bg-surface';
  const rawEditor = (
    <div className={`flex-1 flex flex-col min-h-0 ${sourceFill}`}>
      {!compact && (
        <div className='note-source-heading px-3 py-1 bg-sidebar border-b border-line text-[11px] font-semibold text-muted uppercase tracking-wider flex items-center justify-between gap-4'>
          <span>{isMarkdown ? t('editor.rawSource') : t('editor.plainTextSource')}</span>
          <span className='font-mono truncate'>{path}</span>
        </div>
      )}
      <div key={path} className='relative flex-1 flex min-h-0 overflow-hidden'>
        {suggestions.length > 0 && (
          <div role='listbox' aria-label={t('editor.findNoteToLink')} className='note-source-completions'>
            {suggestions.map((note, index) => (
              <button
                type='button'
                role='option'
                aria-selected={index === choice % suggestions.length}
                key={`${note.notebookId}:${note.path}`}
                onMouseDown={event => event.preventDefault()}
                onClick={() => accept(note)}
              >
                {note.title}
                <small>{note.notebookId}{' · '}{note.path}</small>
              </button>
            ))}
          </div>
        )}
        {showLineNumbers && (
          <div ref={setSourceGutter} data-source-line-numbers aria-hidden='true' className='w-12 shrink-0 overflow-hidden border-r border-line/70 bg-sidebar/60 text-muted/70 touch-none select-none'>
            <div ref={sourceLineNumbers} className='py-4 pr-3 text-right font-mono text-xs tabular-nums' style={{ lineHeight: '1.421875rem' }}>
              {Array.from({ length: sourceLineCount }, (_, index) => {
                const line = index + 1;
                const rangeStart = draggedSourceRange ? Math.min(...draggedSourceRange) : -1;
                const rangeEnd = draggedSourceRange ? Math.max(...draggedSourceRange) : -1;
                const inDraggedRange = line >= rangeStart && line <= rangeEnd;
                return <div key={index} data-line-number data-body-line={line} data-active-line={line === activeSourceLine ? 'true' : undefined} data-line-copy-selected={inDraggedRange ? 'true' : undefined} className={`cursor-default select-none transition-[background-color,color] duration-150 ${inDraggedRange ? 'bg-fg/10 text-fg' : ''} ${line === activeSourceLine ? 'font-semibold text-muted' : ''}`}>{line + lineNumberOffset}</div>;
              })}
            </div>
          </div>
        )}
        <textarea
          ref={source}
          readOnly={readOnly}
          aria-label={ariaLabel}
          value={content}
          onBeforeInput={() => {
            if (outline && !readOnly) rawBeforeInput.current = rawSnapshot();
          }}
          onChange={event => {
            setDismissed(false);
            setChoice(0);
            updateActiveSourceLine(event.currentTarget);
            changeSource(event.target.value, { anchor: event.currentTarget.selectionStart, head: event.currentTarget.selectionEnd }, rawBeforeInput.current ?? rawSnapshot(), false);
            rawBeforeInput.current = null;
          }}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return;
            const shortcut = SHORTCUT_FORMATS.find(([command]) => matchesCommand(event.nativeEvent, command))?.[1];
            if (shortcut && isMarkdown && !readOnly) {
              event.preventDefault();
              applyFormat(shortcut);
              return;
            }
            const redo = matchesCommand(event.nativeEvent, 'editor.redo');
            if (outline && !readOnly && (redo || matchesCommand(event.nativeEvent, 'editor.undo'))) {
              event.preventDefault();
              rawUndo(redo);
              return;
            }
            const escaped = tabEscape.current;
            tabEscape.current = event.key === 'Escape';
            if (outline && !readOnly && !event.altKey && !event.metaKey && !event.ctrlKey && !(event.key === 'Tab' && escaped)) {
              const command = event.key === 'Enter' ? event.shiftKey ? 'annotation' : suggestions.length ? null : 'sibling' : event.key === 'Tab' ? event.shiftKey ? 'outdent' : 'indent' : null;
              if (command && applyOutline(command)) {
                event.preventDefault();
                return;
              }
            }
            // Tab indents the lines of the selection and Shift+Tab outdents them, as in the live editor; Escape, then Tab, leaves the editor.
            if (event.key === 'Tab' && !readOnly && !escaped && !event.altKey && !event.metaKey && !event.ctrlKey) {
              event.preventDefault();
              indentSource(event.shiftKey ? 'less' : 'more');
              return;
            }
            if (!suggestions.length) return;
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              setChoice(value => (value + (event.key === 'ArrowDown' ? 1 : suggestions.length - 1)) % suggestions.length);
            }
            if (event.key === 'Enter' && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) {
              event.preventDefault();
              accept(suggestions[choice % suggestions.length]);
            }
            if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              setDismissed(true);
            }
          }}
          onFocus={event => updateActiveSourceLine(event.currentTarget)}
          onSelect={event => updateActiveSourceLine(event.currentTarget)}
          onScroll={event => {
            noteRawView(event.currentTarget);
            if (sourceLineNumbers.current) sourceLineNumbers.current.style.transform = `translateY(-${event.currentTarget.scrollTop}px)`;
          }}
          wrap='off'
          className={`flex-1 min-w-0 min-h-0 px-4 py-4 font-mono text-sm text-fg ${sourceFill} resize-none focus:outline-none`}
          style={{ lineHeight: '1.421875rem', paddingRight: overviewRail ? 'calc(1rem + var(--overview-rail-space, 0px))' : undefined }}
          spellCheck={false}
        />
        {overviewRail && <SourceOverviewRail area={source} slides={Boolean(slides)} content={content} matches={overviewRail.matches} />}
      </div>
    </div>
  );

  return (
    <div ref={root} className='relative flex-1 flex flex-col min-h-0 min-w-0 overflow-hidden' data-markdown-editor>
      {toolbar && (toolbarSlot === undefined ? <div className='markdown-insert-toolbar'>{toolbar}</div> : toolbarSlot && createPortal(toolbar, toolbarSlot))}
      {outline && !readOnly && !compact && <p className='px-3 py-1 text-xs text-muted' data-outline-hint>{t('outline.keys')}</p>}
      {iconPicker && <IconPickerDialog onPick={insertIcon} onClose={() => setIconPicker(false)} />}
      {picker && (
        <div className='note-link-picker'>
          <input
            autoFocus
            type='search'
            aria-label={t('editor.findNoteToLink')}
            placeholder={t('editor.findNoteToLink')}
            value={query}
            onChange={event => setQuery(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Escape') setPicker(false);
            }}
          />
          {pickerCandidates.map(note => (
            <button
              type='button'
              key={`${note.notebookId}:${note.path}`}
              onClick={() => insertPicked(note)}
            >
              {note.title}
              <small>{note.notebookId}{' · '}{note.path}</small>
            </button>
          ))}
        </div>
      )}
      {mode === 'live' && isMarkdown
        ? (
          <React.Suspense fallback={<LoadingStatus className='p-6 text-sm text-muted'>{t('editor.loadingEditor')}</LoadingStatus>}>
            <LiveMarkdownEditor key={path} ref={live} content={content} notePath={path} notebookId={notebookId} readOnly={readOnly} onChange={onChange} onCaret={onCaret} ariaLabel={ariaLabel} showLineNumbers={showLineNumbers} lineNumberOffset={lineNumberOffset} onCopyLines={copyLines} continuous={continuous} carry={carry} slides={slides} noteLang={noteLang} overviewRail={overviewRail} />
          </React.Suspense>
        )
        : mode === 'split' && isMarkdown
        ? <SplitView source={rawEditor} sourceScroller={source} content={content} path={path} notebookId={notebookId} slides={slides} noteLang={noteLang} />
        : rawEditor}
      {formatRefused && <div role='status' data-format-refused className='pointer-events-none absolute bottom-4 left-1/2 z-20 max-w-[90%] -translate-x-1/2 rounded-md px-3 py-1.5 text-xs font-medium shadow-sm' style={{ backgroundColor: 'var(--color-text)', color: 'var(--color-bg)' }}>{t('editor.qrcodeRefused')}</div>}
      {lineCopyFeedback && <div role='status' data-line-copy-feedback data-state={lineCopyFeedback.ok ? 'copied' : 'error'} className='pointer-events-none absolute bottom-4 left-1/2 z-20 -translate-x-1/2 rounded-md px-3 py-1.5 text-xs font-medium shadow-sm' style={{ backgroundColor: 'var(--color-text)', color: 'var(--color-bg)' }}>{lineCopyFeedback.ok ? t(lineCopyFeedback.start === lineCopyFeedback.end ? 'editor.lineCopied' : 'editor.linesCopied', { start: lineCopyFeedback.start, end: lineCopyFeedback.end }) : t('editor.lineCopyFailed')}</div>}
    </div>
  );
});
