import { useContext, useId, useLayoutEffect } from 'react';
import { Tooltip } from '../Tooltip.js';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { AlertTriangle, BookOpen, BookPlus, Check, CornerDownRight, ExternalLink, FolderInput, LayoutTemplate, ListTree, MoreHorizontal, PencilLine, Trash2 } from 'lucide-react';
import { useTranslation } from '../../lib/i18n/index.js';
import { NoteExportItems } from '../NoteExportMenu.js';
import { type HostedNoteMenu, type NoteMenuHost, NoteMenuHostContext } from './note-menu-host.js';
import type { LiveToolbarState } from '../live/LiveToolbarControls.js';

/** What a live note's editor offers though the note is read-only there; see `liveDraft`. */
export interface LiveDraftActions {
  onRename?: () => void;
  /** A collab-first note's own editor: checks the note in, then deletes it; true once it was deleted. */
  onDelete?: () => Promise<boolean>;
}

export interface NoteActionsMenuProps {
  path: string;
  notebookId?: string;
  noteLang?: string;
  title: string;
  content: string;
  copyState: 'idle' | 'copied' | 'error';
  onCopy: () => void;
  locked: boolean;
  onAddToOutline?: () => void;
  /** 當成書本讀: an outline note shows as a book on the 合輯 page. */
  onReadAsBook?: () => void;
  /** Files the note into a compilation (放進合輯): opens the dialog that lists them. */
  onFileInto?: () => void;
  /** 接續這張卡: writes a card that continues the note, right after it where a compilation holds it. */
  onContinue?: () => void;
  /** Moves the note to another folder of its notebook. */
  onMove?: () => void;
  /** Copies the note into its notebook's `.templates/` folder as a template named after it. */
  onSaveAsTemplate?: () => void;
  /**
   * A live note read-only here yet movable: a pending one (未歸檔) where its live editor can retarget it, whose `onRename`
   * opens the dialog that names the file its check-in files it as, or a collab-first note's own editor, whose move and
   * `onRename` check the note in first. Move is not locked.
   */
  liveDraft?: LiveDraftActions;
  liveToolbar?: LiveToolbarState;
  className: string;
}

/** How the ⋯ says that the note was copied, or was not; null while it has nothing to say. */
export function noteCopyFeedback(copyState: NoteActionsMenuProps['copyState'] | undefined) {
  if (copyState === 'copied') return { label: 'editor.noteCopied', Icon: Check } as const;
  return copyState === 'error' ? { label: 'editor.noteCopyFailed', Icon: AlertTriangle } as const : null;
}

/** The note's actions as menu items: file it — add it to an outline or a compilation, move it — and take it out of the editor — export or copy it. */
export function NoteActionItems({ path, notebookId, noteLang, title, content, onCopy, locked, onAddToOutline, onReadAsBook, onFileInto, onContinue, onMove, onSaveAsTemplate, liveDraft, liveToolbar }: Omit<HostedNoteMenu, 'copyState'>) {
  const { t } = useTranslation();
  const { discard, openInTab } = liveToolbar ?? {};
  return (
    <>
      {onAddToOutline && (
        <DropdownMenu.Item disabled={locked} onSelect={onAddToOutline}>
          <ListTree size={14} aria-hidden='true' />
          <span>{t('outline.add')}</span>
        </DropdownMenu.Item>
      )}
      {onReadAsBook && (
        <DropdownMenu.Item onSelect={onReadAsBook}>
          <BookOpen size={14} aria-hidden='true' />
          <span>{t('outlineBook.readAsBook')}</span>
        </DropdownMenu.Item>
      )}
      {onFileInto && (
        <DropdownMenu.Item onSelect={onFileInto}>
          <BookPlus size={14} aria-hidden='true' />
          <span>{t('filing.action')}</span>
        </DropdownMenu.Item>
      )}
      {onContinue && (
        <DropdownMenu.Item onSelect={onContinue}>
          <CornerDownRight size={14} aria-hidden='true' />
          <span>{t('continue.action')}</span>
        </DropdownMenu.Item>
      )}
      {onMove && (
        <DropdownMenu.Item disabled={locked && !liveDraft} onSelect={onMove}>
          <FolderInput size={14} aria-hidden='true' />
          <span>{t('files.moveNote')}</span>
        </DropdownMenu.Item>
      )}
      {liveDraft?.onRename && (
        <DropdownMenu.Item onSelect={liveDraft.onRename}>
          <PencilLine size={14} aria-hidden='true' />
          <span>{t('files.rename')}</span>
        </DropdownMenu.Item>
      )}
      {onSaveAsTemplate && (
        <DropdownMenu.Item onSelect={onSaveAsTemplate}>
          <LayoutTemplate size={14} aria-hidden='true' />
          <span>{t('templates.saveAs')}</span>
        </DropdownMenu.Item>
      )}
      {openInTab && (
        <DropdownMenu.Item asChild>
          <a href={openInTab} target='_blank' rel='noopener noreferrer'>
            <ExternalLink aria-hidden='true' />
            <span>{t('live.openInTab')}</span>
          </a>
        </DropdownMenu.Item>
      )}
      {discard && (
        <Tooltip label={t(discard.reason ?? 'live.discardHint')}>
          <DropdownMenu.Item className='focus-menu-danger' disabled={discard.disabled} onSelect={discard.run}>
            <Trash2 aria-hidden='true' />
            <span>{t('live.discard')}</span>
          </DropdownMenu.Item>
        </Tooltip>
      )}
      {(onAddToOutline || onReadAsBook || onFileInto || onContinue || onMove || onSaveAsTemplate || liveDraft?.onRename || openInTab || discard) && <DropdownMenu.Separator />}
      <NoteExportItems path={path} notebookId={notebookId} noteLang={noteLang} title={title} content={content} onCopy={onCopy} />
    </>
  );
}

/** Hands the note's actions to the compilation's ⋯ while its toolbar serves this note. */
function PublishedNoteMenu({ host, menu }: { host: NoteMenuHost; menu: HostedNoteMenu; }) {
  const owner = useId();
  useLayoutEffect(() => host.publish(owner, menu));
  useLayoutEffect(() => () => host.withdraw(owner), [host, owner]);
  return null;
}

/** The note editor's "⋯" button with the note's actions; none in a book whose own ⋯ lists them. */
export function NoteActionsMenu({ className, ...menu }: NoteActionsMenuProps) {
  const { t } = useTranslation();
  const host = useContext(NoteMenuHostContext);
  if (host) return <PublishedNoteMenu host={host} menu={menu} />;
  const { copyState, ...items } = menu;
  const feedback = noteCopyFeedback(copyState);
  const label = t(feedback?.label ?? 'editor.moreActions');
  const Icon = feedback?.Icon ?? MoreHorizontal;
  return (
    <DropdownMenu.Root>
      <Tooltip label={label}>
        <DropdownMenu.Trigger className={className} aria-label={label}>
          <Icon aria-hidden='true' />
        </DropdownMenu.Trigger>
      </Tooltip>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className='focus-menu' align='end' sideOffset={4} collisionPadding={8} aria-label={t('editor.moreActions')} onEscapeKeyDown={event => event.stopPropagation()}>
          <NoteActionItems {...items} />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
