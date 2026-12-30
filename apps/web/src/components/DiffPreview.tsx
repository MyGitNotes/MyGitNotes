import { FileDiff } from 'lucide-react';
import { useTranslation } from '../lib/i18n/index.js';
import { parseDiffPreview } from '../lib/diff-preview.js';
import type { FileChange } from '../lib/types.js';
import { blockedKey } from '../lib/working-notes.js';
import { EditorNotice } from './EditorNotice.js';
import { LoadingStatus } from './LoadingStatus.js';
import { DiffStats } from './DiffStats.js';

/** `title` and `emptyText` name the preview and its no-difference state when it shows something other than a changed file. */
export function DiffPreview({ diff, file, loading = false, error = '', title, emptyText }: { diff: string; file?: FileChange; loading?: boolean; error?: string; title?: string; emptyText?: string; }) {
  const { t } = useTranslation();
  const preview = parseDiffPreview(diff);
  const reason = file?.unavailableReason || (file?.kind === 'conflict' ? 'conflict' : 'unsupported');
  const code = <pre tabIndex={0} className='diff-code'>{preview.lines.filter(line => line.kind !== 'header' || !/^(diff --git |index |--- |\+\+\+ )/.test(line.text)).map((line, index) => <span key={index} className={`diff-line diff-${line.kind}`}><span className="diff-line-number" data-number={line.oldLine} aria-hidden="true" /><span className="diff-line-number" data-number={line.newLine} aria-hidden="true" /><span className="diff-line-text">{line.text}{'\n'}</span></span>)}</pre>;
  return (
    <section className='changes-preview' aria-label={t('commit.diffPreview')} aria-busy={loading}>
      <h4>
        <FileDiff aria-hidden='true' />
        <span>{file?.path || title || t('commit.diffPreview')}</span>
        {diff && !preview.notice && <DiffStats stats={preview} />}
      </h4>
      {error ? <EditorNotice tone='error'>{error}</EditorNotice> : loading ? <LoadingStatus className='diff-empty'>{t('agent.loadingDocument')}</LoadingStatus> : file?.available === false
        ? (
          <>
            <EditorNotice>
              <strong>{t(`changes.reason.${reason}`)}</strong>
              <p>{t(file.blocked ? blockedKey(file.blocked, file.path) : `changes.help.${reason}`)}</p>
            </EditorNotice>
            {/* Discarding is the only way out of this state, so show what it would throw away. */}
            {diff && !preview.notice && code}
          </>
        )
        : preview.notice
        ? (
          <div className='diff-empty'>
            <FileDiff aria-hidden='true' />
            <strong>{t(preview.notice === 'binary' ? 'changes.binary' : 'changes.tooLarge')}</strong>
            <p>{t('changes.previewOnly')}</p>
          </div>
        )
        : !diff
        ? <p className='diff-empty'>{emptyText ?? t(file ? 'changes.identical' : 'changes.noDiff')}</p>
        : code}
    </section>
  );
}
