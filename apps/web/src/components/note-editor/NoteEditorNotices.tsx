import { Tooltip } from '../Tooltip.js';
import { X } from 'lucide-react';
import { CrashRecoveryBanner } from '../CrashRecoveryBanner.js';
import { EditorNotice } from '../EditorNotice.js';
import { Button } from '../Button.js';
import { KeptDraftNotice } from '../KeptDraftNotice.js';
import { type TranslationKey, useTranslation } from '../../lib/i18n/index.js';
import { blockedKey } from '../../lib/working-notes.js';
import type { BlockReason, NoteEditorSessionState } from './useNoteEditorSession.js';

/** Whether the editor shows any notice, which sits above the text. */
export function hasEditorNotices(session: NoteEditorSessionState): boolean {
  return Boolean((session.recoveredDraft && !session.blocked) || session.saveError || session.blocked || session.showRemoteNotice || session.showConflictDraftNotice);
}

/** What a blocked session's one notice says. */
function blockText(reason: BlockReason | null, t: ReturnType<typeof useTranslation>['t']): string {
  switch (reason?.kind) {
    case 'moved':
      return t('editor.noteMovedTo', { path: reason.to });
    case 'deleted':
      return t('editor.noteDeletedRemotely');
    case 'gone':
      return t('editor.remoteNoteMovedOrDeleted');
    case 'other':
      return t(blockedKey(reason.reason));
    default:
      return t('editor.remoteConflict');
  }
}

/**
 * The editor's notices: crash recovery, a failed write or read, and the remote change or conflict notice. A blocked
 * session says why in one notice, with what can be done first: open the note where it moved, compare a conflicting
 * remote version with the person's own and take it over, copy or download the draft it kept.
 */
export function NoteEditorNotices({ session, notePath }: { session: NoteEditorSessionState; notePath: string; }) {
  const { t } = useTranslation();
  const { recoveredDraft, blocked, blockReason } = session;
  const download = (blocked || session.conflictDraft) && <Button size='small' onClick={session.downloadConflictDraft}>{t('editor.downloadMyDraft')}</Button>;
  const dismiss = (
    <Tooltip label={t('editor.dismissNotice')}>
      <button type='button' aria-label={t('editor.dismissNotice')} onClick={session.dismissNotice} className='ui-icon-button'>
        <X aria-hidden='true' />
      </button>
    </Tooltip>
  );
  const shown = { content: session.content, metadata: session.metadata };
  const gone = blockReason?.kind === 'moved' || blockReason?.kind === 'deleted' || blockReason?.kind === 'gone';
  return (
    <div className='editor-notices'>
      {/* Crash recovery banner if draft differs from disk */}
      {recoveredDraft && !blocked && <CrashRecoveryBanner draft={{ path: notePath, content: recoveredDraft.content, metadata: recoveredDraft.metadata, savedAt: recoveredDraft.savedAt }} onRestore={session.handleRestoreDraft} onDiscard={session.handleDiscardDraft} />}
      {session.saveError && <EditorNotice tone='error'>{t(session.saveError as TranslationKey, session.saveErrorParams)}</EditorNotice>}
      {blocked && gone && <EditorNotice actions={<>{session.openMoved && <Button size='small' variant='primary' onClick={session.openMoved}>{t('editor.openNewLocation')}</Button>}{download}</>}>{blockText(blockReason, t)}</EditorNotice>}
      {blocked && !gone && (
        <KeptDraftNotice
          key='conflict'
          path={notePath}
          mine={session.draftText(shown)}
          theirs={session.readRemoteText}
          actions={
            <>
              <Button size='small' disabled={session.isSaving} onClick={session.refreshRemote}>{t('editor.refreshRemote')}</Button>
              {download}
            </>
          }
        >
          {blockText(blockReason, t)}
          {blockReason?.kind === 'conflict' && <>{' '}{t('editor.remoteConflictHelp')}</>}
        </KeptDraftNotice>
      )}
      {!blocked && (session.showRemoteNotice || session.showConflictDraftNotice) && (session.conflictDraft ? <KeptDraftNotice key='kept' path={notePath} mine={session.draftText(session.conflictDraft)} theirs={session.draftText(shown)} actions={<>{download}{dismiss}</>}>{session.showRemoteNotice ? t(session.remoteNotice as TranslationKey) : t('editor.localChangesPreserved')}{!session.conflictDraftStored && <>{' '}{t(session.newerCopyStored ? 'editor.newerDraftStored' : 'editor.draftNotStored')}</>}</KeptDraftNotice> : <EditorNotice actions={dismiss}>{t(session.remoteNotice as TranslationKey)}</EditorNotice>)}
    </div>
  );
}
