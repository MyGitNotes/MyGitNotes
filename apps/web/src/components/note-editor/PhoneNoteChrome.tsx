import { Tooltip } from '../Tooltip.js';
import { type ReactNode, type Ref, type RefObject, useEffect, useRef, useState } from 'react';
import { ArrowLeft, BookOpen, BookPlus, Check, Code2, Copy, CornerDownRight, ExternalLink, Eye, FileText, FolderInput, LayoutTemplate, ListTree, MoreHorizontal, Pencil, PencilLine, Play, Printer, Save, ScrollText, Trash2, Type } from 'lucide-react';
import { withNoteStatus } from '@mygitnotes/core/note-status';
import '../phone-notes.css';
import { useTranslation } from '../../lib/i18n/index.js';
import { noteLanguageTag } from '../../lib/note-language.js';
import { downloadTextFile, printNoteAsPdf } from '../../lib/note-export.js';
import { titleAccepted } from '../../lib/new-card.js';
import { type PanelToolId, usePanelContext } from '../../lib/panel-context.js';
import { usePhoneNotes } from '../../lib/phone-notes.js';
import type { NoteItem } from '../../lib/types.js';
import type { MarkdownEditorMode } from '../MarkdownEditor.js';
import { AssistantDockToggle } from '../assistant/AssistantDockToggle.js';
import { FrontmatterInvalid, NoteStatusSelect } from '../NoteStatusSelect.js';
import { LiveBadge } from '../live/LiveBadge.js';
import { LiveCheckIn, LiveStatusBadge, type LiveToolbarState } from '../live/LiveToolbarControls.js';
import type { LiveLeaveGuard } from '../live/LiveLeavePrompt.js';
import { useLiveLock } from '../live/live-drafts.js';
import { PhoneSheet } from '../PhoneSheet.js';
import { PHONE_TOOLS } from './phone-tools.js';
import type { LiveDraftActions } from './NoteActionsMenu.js';
import { NoteRowTags } from './NoteRowTags.js';
import type { NoteDocumentPanelState } from './useNoteDocumentPanel.js';
import type { NoteEditorSessionState } from './useNoteEditorSession.js';

export interface PhoneNoteChromeProps {
  frame: 'zoom' | 'pane';
  note: NoteItem;
  session: NoteEditorSessionState;
  docPanel: NoteDocumentPanelState;
  isMarkdown: boolean;
  autoSave: boolean;
  readOnly: boolean;
  editorMode: MarkdownEditorMode;
  setEditorMode: (mode: MarkdownEditorMode) => void;
  showFormatToolbar: boolean;
  /** Present when the note offers a formatting toolbar: an editable Markdown note. */
  toggleFormatToolbar?: () => void;
  onAddToOutline?: () => void;
  /** 當成書本讀: an outline note shows as a book on the 合輯 page. */
  onReadAsBook?: () => void;
  /** 放進合輯, in the sheet beside 加入大綱. */
  onFileInto?: () => void;
  /** 接續這張卡: writes a card that continues the note. */
  onContinue?: () => void;
  /** Present for a slide note: plays it as a deck, or opens its speaker notes. */
  onPlaySlides?: (view: 'deck' | 'notes', opener?: HTMLElement) => void;
  onMove?: () => void;
  onRename?: (title: string) => Promise<void> | void;
  /** The note is a template file: the title bar says so. */
  template?: boolean;
  /** The note's frontmatter does not parse: a warning stands where its status and tags would. */
  frontmatterInvalid?: boolean;
  /** Copies the note into its notebook's templates; absent for a template and a read-only note. */
  onSaveAsTemplate?: () => void;
  statuses: string[];
  availableTags: string[];
  /** Whether the note has a history section to offer. */
  hasHistory: boolean;
  /** Refresh, Commit and Restore, which the footer carried before a phone had none. */
  quickActions: ReactNode;
  /** Reading versus editing: the title bar's toggle. Absent while the note cannot be edited. */
  phoneEditing?: { editing: boolean; onEdit: () => void; onDone: () => void; };
  /** The bar rides over the text and slides away while the text scrolls down; false keeps it in the page flow, above a notice or the formatting toolbar. */
  overlay: boolean;
  hidden: boolean;
  /** Whether to show the read-view badge. An open live session has its own status badge. */
  liveBadge?: boolean;
  /** The live editor is open over the read view: the sheet says nothing of the read view's words or save state. */
  liveEditing?: boolean;
  /** A pending live note: Rename sets where its check-in files it. */
  liveDraft?: LiveDraftActions;
  liveToolbar?: LiveToolbarState;
  checkInButton?: Ref<HTMLButtonElement>;
  beforeLeave?: LiveLeaveGuard;
}

/** A phone's note screen top: back to the list, the title, the status dot, edit or read, the assistant, and the "⋯" sheet that holds everything else. */
export function PhoneNoteChrome(props: PhoneNoteChromeProps) {
  const { t } = useTranslation();
  const { frame, session, autoSave, readOnly, statuses, phoneEditing, overlay, hidden, template, liveBadge = true, liveToolbar, checkInButton, beforeLeave } = props;
  const { back } = usePhoneNotes();
  const leave = async () => {
    const allowed = beforeLeave?.();
    if (!allowed || await allowed) back();
  };
  const [menuOpen, setMenuOpen] = useState(false);
  // The sheet's rows are gone once one is pressed; what they open returns the focus here.
  const trigger = useRef<HTMLButtonElement>(null);
  const title = session.title || t('editor.untitled');
  const editing = phoneEditing?.editing || props.liveEditing;
  return (
    <>
      <div className='phone-note-bar' role='group' aria-label={t('phone.noteBar')} data-editing={editing || undefined} data-overlay={overlay || undefined} data-hidden={hidden || undefined} {...(hidden ? { inert: '' } : {})}>
        {frame === 'zoom'
          ? (
            <Tooltip label={t('editor.closeNote')}>
              <button type='button' className='ui-icon-button' aria-label={t('editor.closeNote')} onClick={session.close}>
                <ArrowLeft aria-hidden='true' />
              </button>
            </Tooltip>
          )
          : (
            <Tooltip label={t('phone.back')}>
              <button type='button' className='ui-icon-button' aria-label={t('phone.back')} onClick={() => void leave()}>
                <ArrowLeft aria-hidden='true' />
              </button>
            </Tooltip>
          )}
        {template && (
          <Tooltip label={t('templates.labelHint')}>
            <span className='note-row-template'>{t('templates.label')}</span>
          </Tooltip>
        )}
        <Tooltip label={title}>
          <div className='phone-note-title'>
            <span>{title}</span>
            {editing && <small>{t('filters.liveEditing')}</small>}
          </div>
        </Tooltip>
        {liveBadge && <LiveBadge live={props.note.live} title={props.note.title} />}
        <LiveStatusBadge status={liveToolbar?.status} />
        {props.frontmatterInvalid ? <FrontmatterInvalid iconOnly announce /> : <NoteStatusSelect dotOnly status={String(session.metadata.status || '')} statuses={statuses} readOnly={session.locked} onChange={status => session.setMetadata(withNoteStatus(session.metadata, status))} label={t('editor.status')} />}
        {!autoSave && !readOnly && (
          <Tooltip label={t('editor.saveToGitHub')}>
            <button type='button' className='ui-icon-button' aria-label={t('editor.saveToGitHub')} disabled={session.locked || !session.hasUnsavedChanges} onClick={session.handleExplicitSave}>
              <Save aria-hidden='true' />
            </button>
          </Tooltip>
        )}
        {phoneEditing && (
          <Tooltip label={t(phoneEditing.editing ? 'editor.finishEditing' : 'editor.startEditing')}>
            <button type='button' className='ui-icon-button phone-note-edit' aria-pressed={phoneEditing.editing} aria-label={t(phoneEditing.editing ? 'editor.finishEditing' : 'editor.startEditing')} onClick={phoneEditing.editing ? phoneEditing.onDone : phoneEditing.onEdit}>{phoneEditing.editing ? <Check aria-hidden='true' /> : <Pencil aria-hidden='true' />}{t(phoneEditing.editing ? 'editor.finishEditing' : 'editor.startEditing')}</button>
          </Tooltip>
        )}
        <LiveCheckIn action={liveToolbar?.checkIn} buttonRef={checkInButton} iconOnly />
        <AssistantDockToggle />
        <Tooltip label={t('editor.moreActions')}>
          <button ref={trigger} type='button' className='ui-icon-button' aria-label={t('editor.moreActions')} aria-haspopup='dialog' aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}>
            <MoreHorizontal aria-hidden='true' />
          </button>
        </Tooltip>
      </div>
      {menuOpen && <PhoneNoteSheet {...props} title={title} trigger={trigger} onClose={() => setMenuOpen(false)} />}
    </>
  );
}

/** One row of the sheet: an icon, a name, and what it does when pressed. */
function SheetItem({ icon, label, onClick, disabled, pressed }: { icon: ReactNode; label: string; onClick: () => void; disabled?: boolean; pressed?: boolean; }) {
  return (
    <button type='button' className='phone-sheet-item' disabled={disabled} aria-pressed={pressed} onClick={onClick}>
      {icon}
      <span>{label}</span>
    </button>
  );
}

/** Renaming in the sheet: the title in a field, Enter or the button renames the note, its file name following (a card's stays). */
function RenameRow({ path, title, onRename, onDone }: { path: string; title: string; onRename: (title: string) => Promise<void> | void; onDone: () => void; }) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (draft === null) return <SheetItem icon={<PencilLine aria-hidden='true' />} label={t('files.rename')} onClick={() => setDraft(title)} />;
  const next = draft.trim();
  const valid = titleAccepted(path, next);
  const submit = async () => {
    if (!valid || busy) return;
    if (next === title) return onDone();
    setBusy(true);
    try {
      await onRename(next);
    } finally {
      setBusy(false);
      onDone();
    }
  };
  return (
    <form
      className='phone-sheet-rename'
      onSubmit={event => {
        event.preventDefault();
        void submit();
      }}
    >
      <input
        className='ui-control'
        aria-label={t('files.renameLabel')}
        value={draft}
        maxLength={100}
        autoFocus
        onFocus={event => event.target.select()}
        onChange={event => setDraft(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Escape') {
            event.stopPropagation();
            setDraft(null);
          }
        }}
      />
      <button type='submit' className='ui-button' disabled={!valid || busy}>{t('files.rename')}</button>
    </form>
  );
}

/** The "⋯" sheet: the note's status and tags, the tools the rail offered on a larger screen, and the actions that file or export it. */
function PhoneNoteSheet({ frame, note, session, docPanel, isMarkdown, readOnly, editorMode, setEditorMode, showFormatToolbar, toggleFormatToolbar, onAddToOutline, onReadAsBook, onFileInto, onContinue, onPlaySlides, onMove, onRename, onSaveAsTemplate, statuses, availableTags, frontmatterInvalid, hasHistory, quickActions, liveEditing, liveDraft, liveToolbar, title, trigger, onClose }: PhoneNoteChromeProps & { title: string; trigger: RefObject<HTMLButtonElement | null>; onClose: () => void; }) {
  const { t } = useTranslation();
  const panel = usePanelContext();
  const { changesCount, deleteNote, back } = usePhoneNotes();
  // A pending live note opens read-only, yet deleting discards it where its live editor can.
  const liveLock = useLiveLock();
  const discardable = !liveEditing && Boolean(note.live?.pending) && !liveLock(note, 'delete');
  const draftMovable = Boolean(note.live?.pending) && !liveLock(note, 'move');
  // Deleting asks for a second tap, which lapses if it is not given.
  const [deleteArmed, setDeleteArmed] = useState(false);
  useEffect(() => {
    if (!deleteArmed) return;
    const timer = setTimeout(() => setDeleteArmed(false), 4000);
    return () => clearTimeout(timer);
  }, [deleteArmed]);
  const words = session.content.trim().split(/\s+/).filter(Boolean).length;
  const filename = note.path.split('/').pop() || 'note.md';
  // A zoomed note covers the workspace tools; only the note's own sections are offered there.
  const tools = PHONE_TOOLS.filter(tool => (frame === 'pane' || !['calendar', 'todo', 'changes'].includes(tool.id)) && (tool.id !== 'outline' || isMarkdown) && (tool.id !== 'history' || hasHistory));
  const openTool = (id: PanelToolId) => {
    onClose();
    if (id === 'find') docPanel.openFind();
    else if (id === 'outline') docPanel.openOutline();
    else if (id === 'frontmatter' || id === 'view' || id === 'history' || id === 'links') docPanel.setNotePanel(id);
    else panel.openTool(id);
  };
  const act = (run: () => void) => () => {
    onClose();
    run();
  };
  return (
    <PhoneSheet title={title} onClose={onClose} className='phone-note-sheet'>
      {!liveEditing && <p className='phone-sheet-meta' role='status' aria-label={t('phone.saveState')}>{t('editor.words', { count: words })}{' · '}{session.editorStatus}</p>}
      <section className='phone-sheet-section' aria-label={t('phone.noteActions')}>
        {frontmatterInvalid ? <FrontmatterInvalid announce /> : (
          <>
            <div className='phone-sheet-field'>
              <span>{t('editor.status')}</span>
              <NoteStatusSelect
                status={String(session.metadata.status || '')}
                statuses={statuses}
                readOnly={session.locked}
                onChange={status => session.setMetadata(withNoteStatus(session.metadata, status))}
                label={t('editor.status')}
              />
            </div>
            <NoteRowTags metadata={session.metadata} setMetadata={session.setMetadata} availableTags={availableTags} locked={session.locked} />
          </>
        )}
      </section>
      <section className='phone-sheet-section' aria-label={t('phone.noteTools')}>
        <div className='phone-sheet-tools'>
          {tools.map(({ id, icon: Icon, label }) => (
            <button type='button' key={id} className='phone-sheet-tool' data-tool={id} onClick={() => openTool(id)}>
              <Icon aria-hidden='true' />
              {id === 'changes' && changesCount > 0 && <span className='phone-sheet-badge' aria-label={String(changesCount)}>{changesCount > 99 ? '99+' : changesCount}</span>}
              <span>{t(label)}</span>
            </button>
          ))}
        </div>
      </section>
      <section className='phone-sheet-section phone-sheet-list'>
        {onPlaySlides && <SheetItem icon={<Play aria-hidden='true' />} label={t('slides.playTitle')} onClick={act(() => onPlaySlides('deck', trigger.current ?? undefined))} />}
        {onPlaySlides && <SheetItem icon={<ScrollText aria-hidden='true' />} label={t('slides.notesViewTitle')} onClick={act(() => onPlaySlides('notes', trigger.current ?? undefined))} />}
        {isMarkdown && <SheetItem icon={editorMode === 'live' ? <Code2 aria-hidden='true' /> : <Eye aria-hidden='true' />} label={t(editorMode === 'live' ? 'editor.switchToSource' : 'editor.switchToLive')} onClick={act(() => setEditorMode(editorMode === 'live' ? 'raw' : 'live'))} />}
        {toggleFormatToolbar && <SheetItem icon={<Type aria-hidden='true' />} label={t('editor.formatToolbar')} pressed={showFormatToolbar} onClick={toggleFormatToolbar} />}
        <div className='phone-sheet-quick'>{quickActions}</div>
        {liveToolbar?.openInTab && (
          <a href={liveToolbar.openInTab} target='_blank' rel='noopener noreferrer' className='phone-sheet-item' onClick={onClose}>
            <ExternalLink aria-hidden='true' />
            <span>{t('live.openInTab')}</span>
          </a>
        )}
        {liveToolbar?.discard && (
          <div className='phone-sheet-danger'>
            <SheetItem icon={<Trash2 aria-hidden='true' />} label={t('live.discard')} disabled={liveToolbar.discard.disabled} onClick={act(liveToolbar.discard.run)} />
            {liveToolbar.discard.disabled && liveToolbar.discard.reason && <p className='phone-sheet-meta'>{t(liveToolbar.discard.reason)}</p>}
          </div>
        )}
        {onRename && <RenameRow path={note.path} title={session.title} onRename={onRename} onDone={onClose} />}
        {/* A live note's own rename, where the title cannot be renamed here: the title's rename runs it too, so one is offered. */}
        {liveDraft?.onRename && !onRename && <SheetItem icon={<Pencil aria-hidden='true' />} label={t('files.rename')} onClick={act(liveDraft.onRename)} />}
        {onMove && <SheetItem icon={<FolderInput aria-hidden='true' />} label={t('files.moveNote')} disabled={session.locked && !draftMovable && !liveDraft} onClick={act(onMove)} />}
        {onAddToOutline && <SheetItem icon={<ListTree aria-hidden='true' />} label={t('outline.add')} disabled={session.locked} onClick={act(onAddToOutline)} />}
        {onReadAsBook && <SheetItem icon={<BookOpen aria-hidden='true' />} label={t('outlineBook.readAsBook')} onClick={act(onReadAsBook)} />}
        {onFileInto && <SheetItem icon={<BookPlus aria-hidden='true' />} label={t('filing.action')} onClick={act(onFileInto)} />}
        {onContinue && <SheetItem icon={<CornerDownRight aria-hidden='true' />} label={t('continue.action')} onClick={act(onContinue)} />}
        {onSaveAsTemplate && <SheetItem icon={<LayoutTemplate aria-hidden='true' />} label={t('templates.saveAs')} onClick={act(onSaveAsTemplate)} />}
        <SheetItem icon={<Copy aria-hidden='true' />} label={t(session.copyState === 'copied' ? 'editor.noteCopied' : session.copyState === 'error' ? 'editor.noteCopyFailed' : 'editor.exportCopy')} onClick={() => void session.copyNote()} />
        <SheetItem icon={<FileText aria-hidden='true' />} label={t('editor.exportMarkdown')} onClick={act(() => downloadTextFile(filename, session.content, 'text/markdown;charset=utf-8'))} />
        <SheetItem icon={<Printer aria-hidden='true' />} label={t('editor.exportPdf')} onClick={act(() => void printNoteAsPdf(session.title || filename, session.content, note.path, t('mermaid.error'), note.notebookId, t, noteLanguageTag(session.metadata)))} />
        {deleteNote && (!readOnly || discardable || liveDraft?.onDelete) && (
          <SheetItem
            icon={<Trash2 aria-hidden='true' />}
            label={t(deleteArmed ? 'notes.confirmDelete' : 'notes.delete')}
            pressed={deleteArmed}
            onClick={() => {
              if (!deleteArmed) return setDeleteArmed(true);
              onClose();
              const leave = () => (frame === 'pane' ? back() : void session.close());
              // A collab-first note is checked in first; the screen stays on it when the check-in is refused.
              if (liveDraft?.onDelete) return void liveDraft.onDelete().then(deleted => deleted && leave());
              deleteNote(note);
              leave();
            }}
          />
        )}
      </section>
    </PhoneSheet>
  );
}
