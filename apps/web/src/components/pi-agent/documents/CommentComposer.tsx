import { type CSSProperties, useEffect, useRef } from 'react';
import type { WritingComment } from '../../../lib/pi-agent/document-drafts.js';
import { useTranslation } from '../../../lib/i18n/index.js';
import { Button } from '../../Button.js';

/** The box a comment is typed in: under its passage, or, docked, above the document's footer with the passage quoted. */
export function CommentComposer({ writing, docked, style, onChange, onCancel, onAdd }: { writing: WritingComment; docked: boolean; style?: CSSProperties; onChange: (text: string) => void; onCancel: () => void; onAdd: () => void; }) {
  const { t } = useTranslation();
  const field = useRef<HTMLTextAreaElement>(null);
  // Another passage is another comment, so the caret goes there.
  useEffect(() => {
    field.current?.focus({ preventScroll: docked });
  }, [docked, writing.id, writing.quote, writing.start]);
  return (
    <div className='agent-document-composer' data-docked={docked || undefined} style={style} role='group' aria-label={t('agentDocument.comment')}>
      {docked && writing.quote && <p className='agent-document-quote'>{writing.quote}</p>}
      <textarea
        ref={field}
        rows={2}
        value={writing.text}
        aria-label={t('agentDocument.commentText')}
        onChange={event => onChange(event.target.value)}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            onAdd();
          } else if (event.key === 'Escape') {
            // What was typed is only dropped by the cancel button.
            event.preventDefault();
            event.stopPropagation();
            if (!writing.text.trim()) onCancel();
          }
        }}
      />
      <div className='agent-document-composer-actions'>
        <Button className='agent-document-plain' onClick={onCancel}>{t('common.cancel')}</Button>
        <Button variant='primary' disabled={!writing.text.trim()} onClick={onAdd}>{t(writing.id ? 'agentDocument.saveComment' : 'agentDocument.addComment')}</Button>
      </div>
    </div>
  );
}
