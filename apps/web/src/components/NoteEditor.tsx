import { createPortal } from 'react-dom';
import { Tooltip } from './Tooltip.js';
import { EditorFooter } from './EditorFooter.js';
import { useOutlineActions, useOutlineInsertion } from '../lib/outline-actions.js';
import { useContinueAction, useFilingActions } from '../lib/filing-actions.js';
import { useMentionLinking, useMentionLinks } from '../lib/mention-links.js';
import type { EditorWriteState } from '../lib/editor-write.js';
import { useTranslation } from '../lib/i18n/index.js';
import { NoteQuickActions } from './note-editor/NoteQuickActions.js';
import { forwardRef, type ReactNode, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { parseNoteFile } from '@mygitnotes/core/note-file';
import { isOutlinePath } from '@mygitnotes/core/outline';
import type { NoteMetadata } from '@mygitnotes/core';
import type { NoteRef } from '@mygitnotes/core/note-query';
import { currentNoteFile } from '../lib/current-note-file.js';
import { noteLanguageTag } from '../lib/note-language.js';
import type { LiveEditorCarry, LiveMarkdownHandle } from './LiveMarkdownEditor.js';
import { MarkdownEditor, type MarkdownEditorHandle, type MarkdownEditorMode } from './MarkdownEditor.js';
import type { NoteItem } from '../lib/types.js';
import { usePanelContext } from '../lib/panel-context.js';
import type { DocumentPanelSeat } from '../lib/document-panel/rail.js';
import { usePhone } from '../lib/use-phone.js';
import { useDoubleTap } from '../lib/double-tap.js';
import { type NoteEditorSessionState, useNoteEditorSession } from './note-editor/useNoteEditorSession.js';
import { useNoteDocumentPanel } from './note-editor/useNoteDocumentPanel.js';
import { useInlineToolbar } from '../lib/inline-toolbar.js';
import { EditorModeGroup } from './note-editor/EditorModeGroup.js';
import { NoteActions, NoteEditorToolbar } from './note-editor/NoteEditorToolbar.js';
import type { NoteRowProps } from './note-editor/NoteRow.js';
import { PublishPageRow } from './note-editor/PublishPageRow.js';
import { NoteEditorDocumentPanel } from './note-editor/NoteEditorDocumentPanel.js';
import { NoteEditorLeader } from './note-editor/NoteEditorLeader.js';
import { useVimCommands } from './note-editor/useVimCommands.js';
import { hasEditorNotices, NoteEditorNotices } from './note-editor/NoteEditorNotices.js';
import { usePhoneBarHidden } from './note-editor/usePhoneBarHidden.js';
import { FileManagerDialog } from './files/index.js';
import { today, type VersionText } from '../lib/history-api.js';
import { useNoteDiffStats } from './note-editor/useNoteDiffStats.js';
import { noteViewStyle, useNoteViewPreferences, useToolbarPreferences } from '../lib/editor-preferences.js';
import type { NoteEditorSession, NoteEditorSharedProps } from './note-editor/types.js';
import { createCaretStore } from '../lib/pi-agent/caret-store.js';
import type { BookSectionAgent } from '../lib/pi-agent/book-target.js';
import { usePublishAgentTarget } from '../lib/pi-agent/session.js';
import { usePublishPreviewTarget } from '../lib/typst-preview/preview-target.js';
import { isSlideNote } from '../lib/slides/note.js';
import { SlideDeck, type SlideDeckView } from './slides/SlideDeck.js';
import { Pencil } from 'lucide-react';
import { Button } from './Button.js';
import { LiveEditorFrame } from './live/LiveEditorFrame.js';
import type { LiveLeaveGuard } from './live/LiveLeavePrompt.js';
import type { LiveToolbarState } from './live/LiveToolbarControls.js';
import { useEditorModeRoute } from '../app/editor-mode-route.js';
import { shownEditorMode } from '../lib/editor-mode-url.js';
import { LiveCollabEditor, type LiveSession } from './live/LiveCollabEditor.js';
import { replaceLiveText, useLiveText, writeLiveFrontmatter, writeLiveTitle, writeLiveYaml } from './live/live-frontmatter.js';
import { LiveRestoreDialog } from './live/LiveRestoreDialog.js';
import { useLiveEdit, useLiveTheme } from './live/useLiveEdit.js';
import { useZoomToggle } from './note-editor/useZoomToggle.js';
import { useOverviewRail } from './overview-rail/useOverviewRail.js';
import type { SendNote } from '../lib/edition-commit.js';
import { useWorkspaceLinks } from './WorkspaceLinks.js';

export interface NoteEditorHandle {
  /** Inserts `text` at `at`, or at the caret; no-op while the session is locked. */
  insert: (text: string, at?: number) => void;
}

/**
 * Where the editor sits, and so where its document tools show. `zoom` fills the full-screen dialog and keeps its own document
 * panel; `pane` sits in a Focus pane or the 合輯 page's note panel, and `inline` is a continuous editor in a compilation's card or
 * Book section: their host hands them its seat at the right rail's document tools (`useDocumentPanelOwner`), and while the host
 * owns the rail the rail chooses the section and hosts it, otherwise the editor shows none.
 */
export type NoteEditorFrame = { frame: 'zoom'; documentPanel?: undefined; } | { frame: 'pane' | 'inline'; documentPanel: DocumentPanelSeat; };

export type NoteEditorProps = NoteEditorBaseProps & NoteEditorFrame;

export interface NoteEditorBaseProps extends NoteEditorSharedProps {
  note: NoteItem;
  /** Whether the text reads as one continuous column, without page cards and breaks; an inline editor does unless it is false. */
  continuous?: boolean;
  /** The active editor answers document-level shortcuts and Escape. */
  active: boolean;
  /** Zoom frame: saves, then leaves zoom. */
  onClose?: () => void;
  /** Opens the folder picker that moves the note; absent when its notebook is read-only. */
  onMove?: () => void;
  /** Renames the note to the typed title, its file name following; absent when its notebook is read-only. */
  onRename?: (title: string) => Promise<void> | void;
  /** Pane frame: where the Focus pane's tab bar takes the editor's actions; without it they sit above the note row. */
  actionsSlot?: HTMLElement | null;
  /** Pane frame: a lone Focus pane's menu and close button, which follow the editor's actions. */
  paneControls?: ReactNode;
  /** Reports the session whenever it changes, and null when the editor unmounts. */
  onSession?: (session: NoteEditorSession | null) => void;
  /** A paged book puts the editor's note row in its sticky heading. */
  onPageRow?: (row: NoteRowProps | null) => void;
  onCaret?: (position: number) => void;
  /**
   * Inline frame: set while the book names this editor's note to the agent panel as the section being read, with the
   * compilation it is read in and whether its caret goes too (only once the person has put it there).
   */
  agentSection?: BookSectionAgent;
}

/** The footer's actions: Refresh unless zoom shows it beside the title, and Commit and Restore for an editable dirty note. */
function footerActions({ frame, readOnly, session, refresh, canCommit }: { frame: NoteEditorProps['frame']; readOnly: boolean; session: NoteEditorSessionState; refresh?: () => Promise<void>; canCommit: boolean; }) {
  const editable = !readOnly && session.isDirty;
  return { onRefresh: frame === 'zoom' ? undefined : refresh, onCommit: editable && canCommit && !session.blocked ? async () => void await session.commitNote() : undefined, onRestore: editable ? session.restoreNote : undefined };
}

/** A note's editing session: content, frontmatter, drafts, autosave, conflicts, crash recovery and the document panel. */
/** How long after the last frontmatter change of a live note the lists read it again: its typing reaches the server first. */
const LIST_REFETCH_MS = 500;

export const NoteEditor = forwardRef<NoteEditorHandle, NoteEditorProps>(({ note, frame, continuous, active, documentPanel, actionsSlot, paneControls, onClose, onMove, onRename, onSession, onPageRow, onCaret, agentSection, statuses, metadataFields, readOnly: givenReadOnly = false, autoSave = true, draftMode = false, remoteBase, conflictReason, onMarkConflict, onSave, onReadRemote, onMoved, onRestoreFile, onCommitFile, readDiff, isDirty: propIsDirty = false, availableTags = [], beforeFileChange, onFilesChanged, branch, draftScope, template = false, onSaveAsTemplate, live, zoomNavigation }, ref) => {
  const isMarkdown = /\.(md|markdown|mdx)$/i.test(note.path);
  // A note of a repository with a live editor is read here and edited there; `refresh` is declared below and read only after render.
  const inline = frame === 'inline';
  const phone = usePhone();
  const hostToolbar = useInlineToolbar();
  const [sectionFocused, setSectionFocused] = useState(false);
  const liveSection = inline && !phone && live?.editor.kind === 'builtin';
  const liveEdit = useLiveEdit({ note, live, frame, sectionFocused: liveSection ? sectionFocused : undefined, refetch: () => void refresh?.(), hasDraft: () => Boolean(sessionRef.current?.isDirty) });
  const liveTheme = useLiveTheme();
  // A pending live note is read here, yet where its live editor can retarget it the app hands it move and rename (it is
  // movable then), which set where its check-in files it. A collab-first note's own editor moves, renames and deletes it
  // after checking it in (A7).
  const own = givenReadOnly ? undefined : liveEdit.fileActions;
  const liveDraft = liveEdit.active && note.live?.pending && !givenReadOnly && onMove ? { onRename: onRename && frame === 'zoom' ? () => void onRename(note.title) : undefined } : own ? { onRename: own.rename && (() => void own.rename!()), onDelete: own.remove } : undefined;
  const moveNote = own?.move ? () => void own.move!() : givenReadOnly || template ? undefined : onMove;
  // Offline, the direct editor writes nothing over the note's conflict draft, its one draft slot (cf16-F002).
  const readOnly = givenReadOnly || liveEdit.active || liveEdit.conflictHold;
  const { setHasOpenNote } = usePanelContext();
  // The workspace rail hides only behind zoom; a pane editor shares the page with it. It hides before the
  // first paint, so zoom opens at its final width instead of widening once the rail has gone.
  useLayoutEffect(() => {
    if (frame !== 'zoom') return;
    setHasOpenNote(true);
    return () => setHasOpenNote(false);
  }, [frame, setHasOpenNote]);

  // A phone has no room for line numbers, and its notes have no card frame: whatever this device chose for a larger screen stays stored.
  // Zoom, Focus and a compilation's note slots take their mode from the URL and offer the same modes, so every editor of the page
  // switches together; an editor outside the page's router keeps its own.
  const modeRoute = useEditorModeRoute();
  const [ownMode, setOwnMode] = useState<MarkdownEditorMode>('live');
  const editorMode = shownEditorMode(modeRoute?.mode ?? ownMode, phone);
  const setEditorMode = modeRoute?.setMode ?? setOwnMode;
  const editorModes: MarkdownEditorMode[] = phone ? ['live', 'raw'] : ['live', 'raw', 'split'];
  const { showLineNumbers, toggleLineNumbers, showFormatToolbar, toggleFormatToolbar } = useToolbarPreferences(note.notebookId);
  const viewPreferences = useNoteViewPreferences();
  const lineNumbersShown = showLineNumbers && !phone;
  const [toolbarSlot, setToolbarSlot] = useState<HTMLDivElement | null>(null);
  const editorRef = useRef<MarkdownEditorHandle>(null);
  // The editor's view is rebuilt when the note moves between frames, as a zoom borrows it from a card or a Book section; this hands its caret and undo history over.
  const carry = useRef<LiveEditorCarry | null>(null);
  const [caret] = useState(createCaretStore);
  const trackCaret = (position: number, end?: number) => {
    caret.set(position, end);
    onCaret?.(position);
  };

  const liveLeave = useRef<LiveLeaveGuard>(null);
  const beforeLeave = useCallback(() => liveLeave.current?.(), []);
  const directSession = useNoteEditorSession({ note, readOnly, autoSave, draftMode, remoteBase, conflictReason, onMarkConflict, onSave, onReadRemote, onMoved, onRestoreFile, onCommitFile, propIsDirty, branch, draftScope, onClose, onSession, beforeLeave });
  // A note in the built-in collab editor: its row and document panel read and write the live text (collab-frontmatter).
  const [liveSession, setLiveSession] = useState<LiveSession | null>(null);
  const collabShown = Boolean(live && liveEdit.checkout && live.editor.kind === 'builtin');
  const shared = collabShown ? liveSession : null;
  const { text: liveText, frontmatter: liveFrontmatter } = useLiveText(shared?.text ?? null);
  const collabEditorRef = useRef<LiveMarkdownHandle>(null);
  const toggleZoom = useZoomToggle({ navigation: zoomNavigation, note, frame, active, mode: editorMode, editor: editorRef, collabEditor: collabEditorRef, collabShown });
  const checkInButton = useRef<HTMLButtonElement>(null);
  const liveBody = shared ? liveText.slice(liveFrontmatter.bodyStart) : '';
  const liveTitle = useMemo(() => (shared ? parseNoteFile(liveText.slice(0, liveFrontmatter.bodyStart) + liveBody, note.path).title : ''), [shared, liveText, liveFrontmatter.bodyStart, liveBody, note.path]);
  const liveLocked = !shared?.online || !liveFrontmatter.valid;
  const liveShared = useRef<{ text: LiveSession['text'] | null; metadata: NoteMetadata; }>({ text: null, metadata: {} });
  useEffect(() => {
    liveShared.current = { text: shared?.text ?? null, metadata: liveFrontmatter.metadata };
  });
  // The lists and their counts read a live note from the server, which parses its live text: once a frontmatter change,
  // anyone's, is in, they read it again; typing in the body leaves them be (VQ P1-b).
  const liveYaml = shared ? liveFrontmatter.yaml : null;
  const listedYaml = useRef<string | null>(null);
  const refetchLists = useRef(live?.onRefetch);
  useEffect(() => {
    refetchLists.current = live?.onRefetch;
  });
  // The lists count this tab among the note's editors once its socket has joined the live document, which the checkout
  // they read on opening came before: each session's first sync has them read it again (VQ P3, a renamed note's row
  // lost 「編輯中 · 1」 until someone else joined).
  const joined = useRef<LiveSession['text'] | null>(null);
  const joinedText = shared?.online ? shared.text : null;
  useEffect(() => {
    if (!joinedText || joined.current === joinedText) return;
    joined.current = joinedText;
    refetchLists.current?.();
  }, [joinedText]);
  // Someone opened or left the note: the server tells the tab once their presence is stored, and the lists, which count
  // the same people, read it again rather than at their next minute (lm-visual5, a closed note kept 「編輯中 · 1」).
  const people = shared?.online ? shared.people : null;
  const counted = useRef<{ text: LiveSession['text']; people: number; } | null>(null);
  useEffect(() => {
    if (!joinedText || people === null) return;
    const before = counted.current;
    counted.current = { text: joinedText, people };
    if (before?.text === joinedText && before.people !== people) refetchLists.current?.();
  }, [joinedText, people]);
  useEffect(() => {
    if (liveYaml === null) {
      listedYaml.current = null;
      return;
    }
    if (listedYaml.current === null) listedYaml.current = liveYaml;
    if (listedYaml.current === liveYaml) return;
    const timer = setTimeout(() => {
      listedYaml.current = liveYaml;
      refetchLists.current?.();
    }, LIST_REFETCH_MS);
    return () => clearTimeout(timer);
  }, [liveYaml]);
  /** Writes the keys the control changed into the live text; the YAML view writes its text over what it showed. Nothing while offline (Q2). */
  const sharedText = shared?.text ?? null;
  const shownMetadata = liveFrontmatter.metadata;
  const setLiveMetadata = useCallback((next: Record<string, unknown>, yaml?: string, shown?: string) => {
    if (!sharedText) return;
    if (yaml !== undefined) writeLiveYaml(sharedText, yaml, shown);
    else writeLiveFrontmatter(sharedText, shownMetadata, next as NoteMetadata);
  }, [sharedText, shownMetadata]);
  const session: NoteEditorSessionState = shared ? { ...directSession, content: liveBody, metadata: liveFrontmatter.metadata, title: liveTitle, locked: liveLocked, setMetadata: setLiveMetadata as NoteEditorSessionState['setMetadata'] } : directSession;
  const noteLang = noteLanguageTag(session.metadata);
  // Read when the browser is back online: a direct editor opened offline gives way to the collab editor only with nothing typed.
  const sessionRef = useRef(session);
  useEffect(() => {
    sessionRef.current = session;
  });
  const outlines = useOutlineActions();
  const mentionLinks = useMentionLinks();
  const addToOutline = !template && outlines?.canAdd(note.notebookId) && !session.locked ? () => outlines.add({ ...note, title: session.title, content: session.content }) : undefined;
  // An outline reads as a book on the 合輯 page (當成書本讀).
  const readAsBook = isOutlinePath(note.path) && outlines?.readAsBook ? () => outlines.readAsBook?.(note) : undefined;
  const filing = useFilingActions();
  // 放進合輯 reads the note's tags and status as the editor holds them: a dynamic compilation's membership turns on them.
  const filed = { ...note, title: session.title, metadata: session.metadata, tags: Array.isArray(session.metadata.tags) ? session.metadata.tags.map(String) : note.tags };
  const fileInto = !template && filing?.canFile(note.notebookId) ? () => filing.open([filed]) : undefined;
  // 接續這張卡: a card after this note, in the 合輯 page's open compilation or a custom compilation holding it.
  const continuation = useContinueAction(filed);
  const continueCard = !template && isMarkdown ? continuation : undefined;
  // An inline note has no footer to show the counts in.
  const { t } = useTranslation();
  const changes = useNoteDiffStats(frame === 'inline' ? undefined : readDiff, session.isDirty, !session.isSaving && !session.hasUnsavedChanges);
  const refresh = onReadRemote && !session.blocked ? session.pullLatest : undefined;
  // The panel's find and outline speak in body positions and lines; the collab editor holds the whole file, frontmatter included.
  const liveOffsets = useRef({ on: false, bodyStart: 0, lines: 0 });
  useEffect(() => {
    liveOffsets.current = { on: Boolean(shared), bodyStart: liveFrontmatter.bodyStart, lines: liveFrontmatter.lineOffset };
  });
  const panelEditorRef = useRef<MarkdownEditorHandle>(null);
  /* eslint-disable react/refs -- A stable handle that forwards to whichever editor shows the note. */
  if (!panelEditorRef.current) {
    const collabEditor = () => (liveOffsets.current.on ? collabEditorRef.current : null);
    (panelEditorRef as React.MutableRefObject<MarkdownEditorHandle>).current = {
      insert: (text, at) => editorRef.current?.insert(text, at),
      insertAnnotated: line => editorRef.current?.insertAnnotated(line),
      revealRange: (from, to, focus) => {
        const collab = collabEditor();
        if (!collab) return editorRef.current?.revealRange(from, to, focus);
        collab.revealRange(from + liveOffsets.current.bodyStart, to + liveOffsets.current.bodyStart, focus);
      },
      goToLine: (line, options) => {
        const collab = collabEditor();
        if (!collab) return editorRef.current?.goToLine(line, options);
        collab.goToLine(line + liveOffsets.current.lines, options);
      },
      getCurrentLine: () => {
        const collab = collabEditor();
        return collab ? Math.max(1, collab.getCurrentLine() - liveOffsets.current.lines) : editorRef.current?.getCurrentLine() ?? 1;
      },
      getSelection: () => {
        const collab = collabEditor();
        if (!collab) return editorRef.current?.getSelection() ?? null;
        const selection = collab.getSelection();
        const start = liveOffsets.current.bodyStart;
        return selection && { from: Math.max(0, selection.from - start), to: Math.max(0, selection.to - start) };
      },
      ready: () => Boolean(collabEditor()?.ready() ?? editorRef.current?.ready()),
      focus: () => (collabEditor() ?? editorRef.current)?.focus(),
    };
  }
  /* eslint-enable react/refs */
  const actions = footerActions({ frame, readOnly, session, refresh, canCommit: Boolean(onCommitFile) });
  // The editor's root, which a phone's title bar and the document panel's keys read.
  const [rootElement, setRootElement] = useState<HTMLElement | null>(null);
  const docPanel = useNoteDocumentPanel({
    active,
    isMarkdown,
    content: session.content,
    editorMode,
    setEditorMode,
    documentPanel,
    editorRef: panelEditorRef,
    metadata: session.metadata,
    notePath: note.path,
    branch,
    draftScope,
    readOnly,
    scope: rootElement,
    // Save commits a zoomed note or a Focus pane's; a section leaves it to the browser.
    onCommitShortcut: inline ? undefined : () => {
      if (givenReadOnly) return;
      // The live button owns availability and check-in; click() on a disabled button is a no-op.
      if (liveEdit.checkout) checkInButton.current?.click();
      else if (!session.isSaving) void actions.onCommit?.();
    },
  });
  // Find reads the note's body; the collab editor's text has the frontmatter's lines before it.
  const overviewRail = useOverviewRail(frame, session.content, docPanel.isFindOpen ? docPanel.matches : null, shared ? liveFrontmatter.lineOffset : 0);
  // The active editor is the file the agent panel names to Pi, with the line its caret is on.
  const contentRef = useRef(session.content);
  useEffect(() => {
    contentRef.current = session.content;
  }, [session.content]);
  const lineNumberOffset = session.baseNote.lineNumberOffset || 0;
  // A book's section names itself when the book says it is the one being read.
  const section = frame === 'inline' ? agentSection : undefined;
  const agentTarget = useMemo(() => section && !section.caret ? { notebookId: note.notebookId, path: note.path, compilation: section.compilation, rank: 'section' as const } : { notebookId: note.notebookId, path: note.path, caret, content: () => contentRef.current, lineNumberOffset, focusEditor: () => editorRef.current?.focus(), ...(section ? { compilation: section.compilation, rank: 'section' as const } : {}) }, [note.notebookId, note.path, caret, lineNumberOffset, editorRef, section]);
  usePublishAgentTarget(agentTarget, (active && (frame === 'zoom' || frame === 'pane')) || section !== undefined);
  // The same editor is the note the Typst preview follows.
  const previewNote = useMemo(() => ({ notebookId: note.notebookId, path: note.path }), [note.notebookId, note.path]);
  usePublishPreviewTarget(previewNote, active && (frame === 'zoom' || frame === 'pane'));

  // A phone opens every note for reading: a long press then only selects text instead of raising the keyboard,
  // whose resize moved the page under the selection. Editing starts from the toolbar's Edit button.
  const [editing, setEditing] = useState(false);
  // While a live editor shows a checked-out note it is the one edited: the direct editor is gone, and its reading and
  // editing are not offered or switched (the note toolbar offers Live check-in instead).
  const directShown = !liveEdit.checkout;
  const reading = phone && !inline && directShown && !editing && !session.locked;
  const finishEditing = () => {
    setEditing(false);
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  };
  // An insert made while reading switches to editing first; the editor drops inserts while it is read-only,
  // so the text waits until the editor has become writable.
  const pendingInserts = useRef<(() => void)[]>([]);
  const insert = (text: string, at?: number, to?: number) => {
    if (session.locked) return;
    if (!reading) return editorRef.current?.insert(text, at, to);
    pendingInserts.current.push(() => editorRef.current?.insert(text, at, to));
    setEditing(true);
  };
  useEffect(() => {
    if (!reading) { for (const flush of pendingInserts.current.splice(0)) flush(); }
  }, [reading]);
  // 加入大綱 and 加連結 edit through `insert`, so a phone's note opened for reading turns to editing first.
  const insertRef = useRef(insert);
  useEffect(() => {
    insertRef.current = insert;
  });
  const directWriter = useRef({ ready: () => Boolean(editorRef.current?.ready()), insert: (text: string, at?: number, to?: number) => insertRef.current(text, at, to) });
  // The collab editor holds the whole file: an edit at offsets of the body lands after the frontmatter.
  const collabWriter = useRef({
    ready: () => Boolean(collabEditorRef.current?.ready()),
    insert: (text: string, at?: number, to?: number) => {
      const start = liveOffsets.current.bodyStart;
      collabEditorRef.current?.insert(text, at === undefined ? at : at + start, to === undefined ? to : to + start);
    },
  });
  // 加入大綱 and 加連結 edit the live text in the collab editor once the note is checked out and its text synced; a note
  // framed in another live editor, or checked in to one, is not written here.
  const writeStateNow = (): EditorWriteState => {
    if (givenReadOnly || (live && live.editor.kind !== 'builtin' && liveEdit.active)) return { kind: 'readOnly' };
    if (collabShown) {
      if (!shared?.online) return { kind: 'wait' };
      return liveFrontmatter.valid ? { kind: 'write', content: liveBody } : { kind: 'readOnly' };
    }
    if (liveEdit.editorShown || !session.ready || session.recoveredDraft) return { kind: 'wait' };
    return readOnly || session.locked ? { kind: 'readOnly' } : { kind: 'write', content: session.content };
  };
  const writeState = writeStateNow(), bodyEditor = collabShown ? collabWriter : directWriter;
  const awaitingRecovery = useOutlineInsertion(note, writeState, bodyEditor, Boolean(session.recoveredDraft));
  useMentionLinking(note, writeState, bodyEditor);
  // The toolbar's Edit on a phone, or for a live note that is not checked out, its 編輯.
  const phoneEditing = phone && directShown && !session.locked ? { editing, onEdit: () => setEditing(true), onDone: finishEditing } : liveEdit.edit ? { editing: false, onEdit: liveEdit.edit, onDone: liveEdit.edit } : undefined;
  // On a phone a double tap on the text does what Edit does. The direct editor turns writable with the caret where the
  // second tap landed and takes focus inside that tap's touch, which is what raises iOS's keyboard; a live note's 編輯
  // checks it out over the network, so its editor opens without the keyboard, as after the button.
  const [body, setBody] = useState<HTMLDivElement | null>(null);
  useDoubleTap(
    body,
    !inline && phone && phoneEditing && !phoneEditing.editing
      ? (x, y) => {
        if (reading) editorRef.current?.editAt?.(x, y);
        phoneEditing.onEdit();
      }
      : undefined,
  );

  useImperativeHandle(ref, () => ({ insert }));

  const historyTarget = useMemo(() => ({ path: note.path, notebookId: note.notebookId }), [note.path, note.notebookId]);
  // The history compares and keeps the note as saving it would write the file; a restored file goes back into the editor's fields.
  const { content: sessionContent, metadata: sessionMetadata, setContent: setSessionContent, setMetadata: setSessionMetadata } = session;
  const [stampFallback] = useState(() => new Date());
  const currentFile = useCallback((latest: string | null) => currentNoteFile(note.path, sessionMetadata, sessionContent, latest, stampFallback), [note.path, sessionContent, sessionMetadata, stampFallback]);
  const restoreFile = useCallback((text: string) => {
    const parsed = parseNoteFile(text, note.path);
    setSessionContent(parsed.content);
    setSessionMetadata(parsed.metadata);
  }, [note.path, setSessionContent, setSessionMetadata]);

  const liveCurrent = useCallback(() => liveShared.current.text?.toString() ?? '', []);
  /** The history version waiting for the 「取代即時內容」 answer. */
  const [restoring, setRestoring] = useState<string | null>(null);
  const restoreLive = useCallback((text: string) => setRestoring(text), []);
  const answerRestore = (replace: boolean) => {
    const shared = liveShared.current.text;
    if (replace && shared && restoring !== null) replaceLiveText(shared, restoring);
    setRestoring(null);
  };

  // The formatting toolbar's Insert image opens the notebook's assets; a chosen image goes in at the caret.
  const [imagePickerOpen, setImagePickerOpen] = useState(false);
  /** Whether the image being picked becomes an annotate block. */
  const [pickAnnotated, setPickAnnotated] = useState(false);
  const insertImage = (ref: string) => {
    setImagePickerOpen(false);
    if (!pickAnnotated) return insert(`\n${ref}\n`);
    if (session.locked) return;
    if (!reading) return editorRef.current?.insertAnnotated(ref);
    pendingInserts.current.push(() => editorRef.current?.insertAnnotated(ref));
    setEditing(true);
  };

  // A slide note plays as a deck over the window, from the text as it is now; the toolbar offers it for a Markdown note only.
  const [deck, setDeck] = useState<{ view: SlideDeckView; opener?: HTMLElement; } | null>(null);
  const slideDeck = isMarkdown && isSlideNote(session.metadata) ? (view: SlideDeckView, opener?: HTMLElement) => setDeck({ view, opener }) : undefined;

  // Vim's `:w` does what the footer's Commit does, or the toolbar's Save where the note saves by hand; with nothing to
  // write it succeeds, so `:wq` still closes. `:q` closes a zoomed note the way its back button does.
  const canCommitNow = Boolean(actions.onCommit);
  const vimRoot = useVimCommands({ write: async () => canCommitNow ? session.commitNote() : !autoSave && !readOnly && session.hasUnsavedChanges ? session.handleExplicitSave() : true, quit: frame === 'zoom' && onClose ? session.close : undefined });
  // A phone's note screen: the title bar rides over the text and slides away while it scrolls down, unless a notice, the formatting toolbar or the live editor needs the room the bar would cover.
  const rootRef = useCallback((node: HTMLElement | null) => {
    vimRoot(node);
    setRootElement(node);
  }, [vimRoot]);
  const formatToolbarShown = showFormatToolbar && !reading;
  const barOverlay = phone && !hasEditorNotices(session) && !formatToolbarShown && !liveEdit.checkout && !liveEdit.hasNotices;
  const barHidden = usePhoneBarHidden(rootElement, barOverlay);

  // On a phone a section still opens zoom for live editing.
  const liveEditButton = liveEdit.edit && (
    <div className='note-live-edit'>
      <Tooltip label={t('live.editor')}>
        <Button size='small' onClick={liveEdit.edit}>
          <Pencil size={13} aria-hidden='true' />
          {t('editor.startEditing')}
        </Button>
      </Tooltip>
    </div>
  );

  const liveHistory = { target: historyTarget, dirty: true, current: liveCurrent, onRestore: shared?.online ? restoreLive : undefined };
  // A pending note takes its title in its live text, heading included, so the title counts as content at check-in (設了標題就算有內容).
  // A title is not written into a live text whose block cannot be read (the panel says why); it is fixed in the text first.
  const liveRename = givenReadOnly || template || (shared && !liveFrontmatter.valid) ? undefined : liveEdit.checkout?.pending ? (title: string) => void (sharedText && writeLiveTitle(sharedText, liveFrontmatter.metadata, title, liveTitle)) : own?.rename ? (title: string) => void own.rename!(title) : undefined;
  const quickActions = <NoteQuickActions {...actions} changes={changes} disabled={session.isSaving} />;
  const history = { target: historyTarget, dirty: session.isDirty, current: currentFile, onRestore: readOnly || session.locked ? undefined : restoreFile, onCommitVersion: onCommitFile && !readOnly ? async (text: VersionText) => void await session.commitNote({ path: note.path, today: today(), ...text }) : undefined };
  // A file whose block cannot be read is all body here, block included: its metadata, title and status are not written
  // (a block put in front would leave two) until the block is fixed in the text.
  const unreadable = Boolean(session.baseNote.frontmatterInvalid);
  // 連到這裡 opens a note where a link followed in this note would: this pane, the 合輯 page's note panel, or zoom.
  // 加連結 opens the mentioning note the same way; its editor then links the mention (`useMentionLinking`), so a reader is offered none.
  const { notebooks, openNote } = useWorkspaceLinks();
  const target = { notebookId: note.notebookId, path: note.path, title: session.title };
  const onLinkMention = mentionLinks && !givenReadOnly && !template ? (ref: NoteRef) => mentionLinks.request(ref, target, rootElement ?? undefined) : undefined;
  const links = openNote ? { title: session.title, notebooks: notebooks ?? [], onOpen: (ref: NoteRef) => openNote(ref, rootElement ?? undefined), onLinkMention } : undefined;
  const directPanel = { ...docPanel, isMarkdown, history, links, onRename: readOnly || template || unreadable ? undefined : onRename, notePath: note.path, content: session.content, lineNumberOffset: session.baseNote.lineNumberOffset || 0, metadata: session.metadata, setMetadata: session.setMetadata, statuses, metadataFields, availableTags, locked: session.locked || unreadable, notebookId: note.notebookId, readOnly, ...(unreadable ? { frontmatterInvalid: '' } : {}), ...(draftMode && onCommitFile && !readOnly ? { commitThrough: (send: SendNote) => session.commitNote(undefined, send), readLatest: refresh } : {}) };
  // In the collab editor: the live text's history (read against the live text, restored into it after a confirm), the
  // title per Q3 (a filed note renames after checking in, a pending one writes `title:`), the Gist read-only (Q4).
  // The YAML view stays writable while the block does not parse, so it can be fixed there; the form is disabled by `frontmatterInvalid`.
  const panel = shared ? { ...directPanel, history: liveHistory, onRename: liveRename, lineNumberOffset: liveFrontmatter.lineOffset, readOnly: false, locked: !shared.online, yamlSource: liveFrontmatter.yaml, frontmatterInvalid: liveFrontmatter.valid ? undefined : liveFrontmatter.error ?? '', liveNote: true } : directPanel;
  const actionProps = { frame: inline ? 'pane' as const : frame, note, session, docPanel, isMarkdown, autoSave, readOnly, editorMode, setEditorMode, editorModes, showLineNumbers: lineNumbersShown, toggleLineNumbers, showFormatToolbar, toggleFormatToolbar: isMarkdown && !session.locked ? toggleFormatToolbar : undefined, phoneEditing: liveSection && !sectionFocused ? undefined : phoneEditing, onRefresh: refresh, onClose, toggleZoom, hasZoomNavigation: Boolean(zoomNavigation), onMove: moveNote, onAddToOutline: addToOutline, onReadAsBook: readAsBook, onFileInto: fileInto, onContinue: continueCard, onPlaySlides: slideDeck, onSaveAsTemplate: readOnly || template || !onSaveAsTemplate ? undefined : () => onSaveAsTemplate({ title: session.title, metadata: session.metadata, content: session.content }), liveDraft, checkInButton, paneControls };
  const row = { onRename: shared ? liveRename : directPanel.onRename, frontmatterInvalid: shared ? !liveFrontmatter.valid : unreadable, template, statuses, availableTags };
  const toolbar = (liveToolbar?: LiveToolbarState) => {
    if (!inline) return <NoteEditorToolbar {...actionProps} {...row} liveToolbar={liveToolbar} beforeLeave={beforeLeave} actionsSlot={actionsSlot} phoneChrome={phone ? { quickActions, hasHistory: Boolean(history), overlay: barOverlay, hidden: barHidden, liveBadge: liveEdit.badgeShown, liveEditing: Boolean(liveEdit.checkout) } : undefined} />;
    if (!actionsSlot) return null;
    // A phone's double-tap editor keeps its mode buttons beside Done, not desktop pane actions.
    const controls = phone ? isMarkdown ? <EditorModeGroup mode={editorMode} modes={editorModes} onChange={setEditorMode} /> : null : <NoteActions {...actionProps} liveToolbar={liveToolbar} />;
    return createPortal(controls, actionsSlot);
  };
  const formatTarget = inline ? actionsSlot && (phone ? actionsSlot : hostToolbar?.formatTarget) : toolbarSlot;
  const renderToolbar = (liveToolbar?: LiveToolbarState) => (
    <>
      {toolbar(liveToolbar)}
      {awaitingRecovery && (
        <p role='status'>
          {t('outline.recoveryPending')}{' '}
          <button
            type='button'
            className='ui-button'
            onClick={() => outlines?.cancel()}
          >
            {t('common.cancel')}
          </button>
        </p>
      )}
    </>
  );
  return (
    <div ref={rootRef} className='note-editor' data-frame={frame} data-source-notebook={note.notebookId} data-phone-bar={phone && !inline ? barOverlay ? 'overlay' : 'flow' : undefined} data-bar-hidden={barHidden || undefined} style={noteViewStyle(viewPreferences)}>
      {inline && onPageRow && session.ready && !row.frontmatterInvalid && <PublishPageRow row={{ ...row, path: note.path, session, docPanel, panelUnavailable: !documentPanel.owns }} publish={onPageRow} />}
      {/* The live editor holds the note: the direct editor beneath it is read-only, and what it says of a browser draft is the live editor's to say. */}
      {!liveEdit.editorShown && <NoteEditorNotices session={session} notePath={note.path} />}
      {inline && phone ? liveEditButton : <div className='editor-notices'>{liveEdit.notices}</div>}
      {live && liveEdit.checkout ? live.editor.kind === 'builtin' ? <LiveCollabEditor renderToolbar={renderToolbar} beforeLeaveRef={liveLeave} checkout={liveEdit.checkout} editor={live.editor} title={session.title} scope={draftScope} onRefetch={liveEdit.refetch} onDismissRecovery={liveEdit.close} onCheckedIn={liveEdit.checkedIn} onReleased={liveEdit.released} onDiscarded={liveEdit.discarded} onMergeConflict={live.onMergeConflict} onUnsavedChange={liveEdit.unsavedChange} onLive={setLiveSession} editorRef={collabEditorRef} slides={isSlideNote(session.metadata)} noteLang={noteLang} showLineNumbers={lineNumbersShown} overviewRail={overviewRail} mode={isMarkdown ? editorMode : 'raw'} body={liveBody}>{shared && <NoteEditorDocumentPanel seat={documentPanel} notePanel={docPanel.notePanel} panel={panel} />}</LiveCollabEditor> : <LiveEditorFrame renderToolbar={renderToolbar} beforeLeaveRef={liveLeave} checkout={liveEdit.checkout} editor={live.editor} theme={liveTheme} title={session.title} onRefetch={liveEdit.refetch} onCheckedIn={liveEdit.checkedIn} onDiscarded={liveEdit.discarded} /> : renderToolbar()}
      {!inline && formatToolbarShown && !liveEdit.checkout && <div ref={setToolbarSlot} className='note-format-toolbar' />}
      {!liveEdit.checkout && (
        <div
          ref={setBody}
          className='note-editor-body'
          tabIndex={liveSection && !sectionFocused ? 0 : undefined}
          onFocus={liveSection && !sectionFocused
            ? event => {
              if (event.currentTarget.contains(event.target)) setSectionFocused(true);
            }
            : undefined}
        >
          <MarkdownEditor
            ref={editorRef}
            continuous={continuous ?? inline}
            compact={inline}
            content={session.content}
            path={note.path}
            notebookId={note.notebookId}
            mode={editorMode}
            readOnly={session.locked || reading}
            onChange={session.setContent}
            onCaret={trackCaret}
            toolbarSlot={(inline && phone) || showFormatToolbar ? formatTarget ?? null : null}
            ariaLabel='Note content'
            showLineNumbers={lineNumbersShown}
            lineNumberOffset={session.baseNote.lineNumberOffset}
            onInsertImage={session.locked ? undefined : options => {
              setPickAnnotated(Boolean(options?.annotated));
              setImagePickerOpen(true);
            }}
            carry={carry}
            slides={isSlideNote(session.metadata)}
            noteLang={noteLang}
            overviewRail={overviewRail}
          />
          <NoteEditorDocumentPanel seat={documentPanel} notePanel={docPanel.notePanel} panel={panel} />
        </div>
      )}
      {!inline && !phone && !liveEdit.checkout && <EditorFooter content={session.content} path={note.path} state={session.editorState} status={session.editorStatus} actions={quickActions} />}
      {docPanel.isEditorLeaderOpen && <NoteEditorLeader docPanel={docPanel} isMarkdown={isMarkdown} />}
      {deck && <SlideDeck content={session.content} path={note.path} notebookId={note.notebookId} noteLang={noteLang} title={session.title} lineNumberOffset={session.baseNote.lineNumberOffset || 0} view={deck.view} opener={deck.opener} onClose={() => setDeck(null)} />}
      {restoring !== null && <LiveRestoreDialog onAnswer={answerRestore} />}
      {imagePickerOpen && <FileManagerDialog notebookId={note.notebookId} writable={!readOnly} mode='pick-image' onInsert={session.locked ? undefined : insertImage} beforeChange={beforeFileChange} onChanged={onFilesChanged} onClose={() => setImagePickerOpen(false)} />}
    </div>
  );
});
NoteEditor.displayName = 'NoteEditor';
