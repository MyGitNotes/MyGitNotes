import { BookOpen, Columns2, Columns3, ExternalLink, LayoutGrid, type LucideIcon, Presentation } from 'lucide-react';
import type { CompilationRow } from '@mygitnotes/core/compilation';
import type { ParsedCompilation } from '../lib/compilation-rows.js';
import { useTranslation } from '../lib/i18n/index.js';
import { nestedCardDisplay, useNestedCount } from '../lib/nested-compilation.js';
import { LoadingStatus } from './LoadingStatus.js';

const DISPLAY_ICONS: Record<ReturnType<typeof nestedCardDisplay>, LucideIcon> = { thumbnail: LayoutGrid, small: Columns3, medium: Columns2, book: BookOpen, board: Presentation };

/** The icon of a display a compilation opens in: the book, the board or a lane size. */
export function DisplayIcon({ display, size = 14 }: { display: ReturnType<typeof nestedCardDisplay>; size?: number; }) {
  const Icon = DISPLAY_ICONS[display];
  return <Icon size={size} aria-hidden='true' />;
}

/** The icon of the display a nested compilation opens in. */
export function NestedDisplayIcon({ row, size = 14 }: { row: CompilationRow | undefined; size?: number; }) {
  return <DisplayIcon display={row ? nestedCardDisplay(row) : 'book'} size={size} />;
}

/**
 * What a card of a nested compilation shows under its title: its display and how many items it has, or why its file does not open. A
 * `reference` (a compilation one level down from a nested one) names its display alone: nothing of what it holds is read, not even its count.
 */
export function NestedSummary({ parsed, reference = false, className = 'screen-summary' }: { /** The file as `nestedCompilation` reads it; undefined while its content loads. */ parsed: ParsedCompilation | undefined; reference?: boolean; className?: string; }) {
  const { t } = useTranslation();
  const row = parsed?.row;
  const { count, loading } = useNestedCount(reference ? undefined : row);
  if (!parsed) return <LoadingStatus className={className}>{t('notes.loading')}</LoadingStatus>;
  if (!row) return <span className={`${className} screen-missing`}>{t('compilation.invalid')}</span>;
  return (
    <span className={`${className} screen-nested-summary`} data-display={nestedCardDisplay(row)} data-reference={reference ? '' : undefined}>
      <NestedDisplayIcon row={row} />
      <span>{t(`screen.${nestedCardDisplay(row)}`)}</span>
      {loading ? <span>{t('notes.loading')}</span> : count !== undefined && <span>{t('compilation.nestedCount', { count: String(count) })}</span>}
    </span>
  );
}

const REFERENCE_HEADINGS = { 2: 'h2', 3: 'h3', 4: 'h4' } as const;

/**
 * A compilation inside a nested compilation, or in a book that is itself nested (a tab in a Focus pane): one row naming it, which opens
 * it as its own compilation. It never expands, so a file that nests deeper or forms a cycle stops here. As a paged book's page, `page`.
 */
export function NestedReference({ anchor, title, level, page, onOpen }: { anchor: string; title: string; level: 2 | 3 | 4; page?: boolean; onOpen: () => void; }) {
  const { t } = useTranslation();
  const Heading = REFERENCE_HEADINGS[level];
  return (
    <section className='compilation-book-section compilation-book-reference' data-level={level} data-kind='compilation' data-page={page || undefined}>
      <div className='compilation-book-heading-row'>
        <Heading className='compilation-book-heading' data-book-anchor={anchor} tabIndex={-1}>
          <button type='button' className='compilation-book-title' onClick={onOpen}>{title}</button>
        </Heading>
        <button type='button' className='screen-open ui-icon-button' aria-label={`${t('compilation.openNested')}: ${title}`} onClick={onOpen}>
          <ExternalLink size={13} />
        </button>
      </div>
    </section>
  );
}
