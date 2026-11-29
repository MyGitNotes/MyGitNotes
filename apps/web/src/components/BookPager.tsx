import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { PageStep } from '../lib/book-paging.js';
import { useTranslation } from '../lib/i18n/index.js';

export interface BookPagerProps {
  /** `section`: continuous reading turns a part; `page`: paged reading turns a note. */
  unit: 'section' | 'page';
  /** The title of the part or page before the one shown, `null` at the start. */
  previous: string | null;
  /** The title of the one after, `null` at the end. */
  next: string | null;
  /** More of a dynamic compilation can still be loaded, so the last one shown is not the end yet. */
  more: boolean;
  onStep: (step: PageStep) => void;
}

/**
 * The end of what a book shows, as an ordinary document ends: the previous and the next section or note, each with its title,
 * and nothing to press at the start or the end.
 */
export function BookPager({ unit, previous, next, more, onStep }: BookPagerProps) {
  const { t } = useTranslation();
  const paged = unit === 'page';
  const side = (step: PageStep, title: string | null) => {
    const label = t(step === 'previous' ? paged ? 'book.previousPage' : 'book.previousSection' : paged ? 'book.nextPage' : 'book.nextSection');
    const Icon = step === 'previous' ? ChevronLeft : ChevronRight;
    return (
      <button type='button' className='compilation-book-turn' data-step={step} disabled={title === null && (step === 'previous' || !more)} aria-keyshortcuts={paged ? step === 'previous' ? 'ArrowLeft' : 'ArrowRight' : undefined} onClick={() => onStep(step)}>
        <span className='compilation-book-turn-label'>
          {step === 'previous' && <Icon size={14} aria-hidden='true' />}
          <span>{label}</span>
          {step === 'next' && <Icon size={14} aria-hidden='true' />}
        </span>
        {title !== null && <span className='compilation-book-turn-title'>{title}</span>}
      </button>
    );
  };
  return <nav className='compilation-book-pager' aria-label={t(paged ? 'book.pages' : 'book.sections')}>{side('previous', previous)} {side('next', next)}</nav>;
}
