import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { WritingComment } from '../../../lib/pi-agent/document-drafts.js';
import { useTranslation } from '../../../lib/i18n/index.js';
import { Button } from '../../Button.js';

/** The space between the box, its passage and the edge of the reading area. */
const GAP = 8;

/** Where the commented passage stands in the page. */
export interface PassagePlace {
  left: number;
  top: number;
  bottom: number;
}

/**
 * The box a comment is typed in: under its passage, or over it where the reading area ends too soon, or, without a place, docked above
 * the document's footer with the passage quoted.
 */
export function CommentComposer({ writing, at, onChange, onCancel, onAdd }: { writing: WritingComment; at?: PassagePlace; onChange: (text: string) => void; onCancel: () => void; onAdd: () => void; }) {
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null), field = useRef<HTMLTextAreaElement>(null);
  const docked = !at;
  const place = useRef(at);
  useLayoutEffect(() => {
    place.current = at;
  });
  const [above, setAbove] = useState(false);
  // Its side is chosen once for each passage, so it does not jump while the person types or scrolls.
  useLayoutEffect(() => {
    const own = box.current!, view = own.closest('.agent-document-scroll'), at = place.current;
    if (!at || !view) return;
    const from = view.getBoundingClientRect().top - own.parentElement!.getBoundingClientRect().top, to = from + view.clientHeight;
    const height = own.offsetHeight + 2 * GAP;
    const below = at.bottom >= from && at.bottom + height <= to, over = at.top <= to && at.top - height >= from;
    setAbove(!below && over);
    if (below || over) return;
    const missing = at.bottom + height - to;
    view.scrollTop += missing > 0 ? missing : at.top - GAP - from;
  }, [docked, writing.id, writing.quote, writing.start]);
  // Another passage is another comment, so the caret goes there.
  useEffect(() => {
    field.current?.focus({ preventScroll: true });
  }, [docked, writing.id, writing.quote, writing.start]);
  return (
    <div ref={box} className='agent-document-composer' data-docked={docked || undefined} data-above={at && above || undefined} style={at && { top: above ? at.top - GAP : at.bottom + GAP, left: `max(0px, min(${at.left}px, 100% - 380px))` }} role='group' aria-label={t('agentDocument.comment')}>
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
