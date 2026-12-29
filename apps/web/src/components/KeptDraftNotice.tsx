import { type ReactNode, useState } from 'react';
import { ApiError, isNetworkFailure } from '../lib/api.js';
import { copyToClipboard } from '../lib/clipboard.js';
import { useTranslation } from '../lib/i18n/index.js';
import { createUnifiedDiff } from '../lib/unified-diff.js';
import { Button } from './Button.js';
import { EditorNotice } from './EditorNotice.js';

/** Why the note could not be read to compare with, in the person's language: the server's own words are English. */
function readFailure(error: unknown, t: ReturnType<typeof useTranslation>['t']): string {
  if (isNetworkFailure(error)) return t('editor.compareUnreachable');
  if (!(error instanceof ApiError) || error.status !== 404) return t('editor.compareFailed');
  return error.movedTo ? t('editor.noteMovedTo', { path: error.movedTo }) : t('editor.noteDeletedRemotely');
}

/**
 * The notice of a note whose text here conflicts with the note elsewhere, or did: `mine`, the person's text kept as a
 * draft, to compare with the note as it is now (`theirs`, or a read of it made as the comparison opens; left out,
 * there is nothing to compare with) and to copy. `actions` follow, and `children` say what happened.
 */
export function KeptDraftNotice({ path, mine, theirs, actions, children }: { path: string; mine: string; theirs?: string | (() => Promise<string>); actions?: ReactNode; children: ReactNode; }) {
  const { t } = useTranslation();
  const [comparing, setComparing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [read, setRead] = useState<{ text: string; } | { error: string; } | null>(null);
  const compare = () => {
    setComparing(!comparing);
    if (comparing || typeof theirs !== 'function') return;
    setRead(null);
    theirs().then(text => setRead({ text }), error => setRead({ error: readFailure(error, t) }));
  };
  const other = typeof theirs === 'string' ? theirs : read && 'text' in read ? read.text : undefined;
  return (
    <EditorNotice
      actions={
        <>
          {theirs !== undefined && <Button size='small' aria-expanded={comparing} onClick={compare}>{t(comparing ? 'live.hideCompare' : 'live.compare')}</Button>}
          <Button
            size='small'
            onClick={() => void copyToClipboard(mine).then(setCopied)}
          >
            {t(copied ? 'live.copied' : 'live.copyMine')}
          </Button>
          {actions}
        </>
      }
    >
      {children}
      {comparing && read && 'error' in read && <p>{read.error}</p>}
      {comparing && other !== undefined && <pre className='live-merge-diff' aria-label={t('live.mergeDiff')}>{createUnifiedDiff(path, path, other, mine)}</pre>}
    </EditorNotice>
  );
}
