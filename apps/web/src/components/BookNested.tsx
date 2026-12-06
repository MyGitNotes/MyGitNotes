import { Tooltip } from './Tooltip.js';
import { Fragment, type ReactNode, useCallback, useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { type CompilationItem, isCompilationItem, nestedItemShows } from '@mygitnotes/core/compilation';
import type { NoteListItem } from '@mygitnotes/core/note-query';
import { type BookChapter as Chapter, bookEntries, type BookEntry, nestedChapters } from '../lib/book-chapters.js';
import { BOOK_SCOPE_ALL, BookScopeProvider, isScopePage, scopeShows, useBookScope } from '../lib/book-scope-context.js';
import { compilationRowItems } from '../lib/compilation-content.js';
import { useHeldNotes, useHeldOrder } from '../lib/compilation-editing.js';
import { useLaneNotes } from '../lib/compilation-queries.js';
import { useTranslation } from '../lib/i18n/index.js';
import { nestedCompilation } from '../lib/nested-compilation.js';
import type { FolderItem, NotebookConfig } from '../lib/types.js';
import type { CompilationAsset } from './CompilationCard.js';
import { LoadingStatus } from './LoadingStatus.js';
import { NestedReference } from './NestedCompilation.js';
import { NoteListSentinel } from './NoteListSentinel.js';

type EntriesReport = (chapterId: string, entries: BookEntry[], leaving?: boolean) => void;

export interface BookNestedProps {
  /** The outer book's chapter for the compilation item, its note loaded with the file's YAML. */
  chapter: Chapter & { note: NoteListItem; };
  /** The nested compilation's own level, one below the book's: its compilation items expand only where `nestedItemShows` says so. */
  nesting: number;
  /** 2 when the compilation stands before the first heading, a chapter; 3 inside a chapter, a book section. */
  level: 2 | 3;
  notebooks: readonly NotebookConfig[];
  folders: FolderItem[];
  assets: CompilationAsset[];
  onOpen: (item: CompilationItem, note?: NoteListItem) => void;
  /** Reports the nested compilation's entries for the contents, at levels relative to its own entry (its items at 1). */
  onEntries: EntriesReport;
  /** One of its items in the book at a heading level, as the outer book draws items; `onEntries` takes a folder's notes. */
  renderItem: (chapter: Chapter, level: 3 | 4, onEntries: EntriesReport) => ReactNode;
}

/** The heading of a chapter of the nested compilation, one level down: plain text, nothing to open. */
function NestedHeading({ chapter, level }: { chapter: Chapter; level: 3 | 4; }) {
  const scope = useBookScope();
  const Heading = level === 3 ? 'h3' : 'h4';
  if (!scopeShows(scope, chapter.anchor)) return null;
  return (
    <section className='compilation-book-section' data-level={level} data-kind='heading'>
      <div className='compilation-book-heading-row'>
        <Heading className='compilation-book-heading' data-book-anchor={chapter.anchor} tabIndex={-1}>
          <Tooltip label={chapter.title}>
            <span className='compilation-book-title'>{chapter.title}</span>
          </Tooltip>
        </Heading>
      </div>
    </section>
  );
}

/**
 * A compilation that is an item of the book: before the first heading a chapter titled with its title whose book
 * sections are its items, inside a chapter a book section whose items are subsections. Its own headings sit one
 * level down, and nothing goes deeper than a subsection. Its compilation items are references that never expand,
 * whatever its default display: Focus is top-level only, so a Focus compilation reads here as a book too.
 */
export function BookNested({ chapter, nesting, level, notebooks, folders, assets, onOpen, onEntries, renderItem }: BookNestedProps) {
  const { t } = useTranslation();
  const scope = useBookScope();
  const { item, note, anchor, title } = chapter;
  const parsed = nestedCompilation(note, notebooks);
  const row = parsed?.row;
  const lane = useLaneNotes(row, { content: true });
  // While one of its sections edits, its autosaves must not move or drop anything, as in the outer book.
  const notes = useHeldNotes(lane.notes);
  const items = useHeldOrder(row ? compilationRowItems(row, notes, [...assets], [...notebooks], folders) : []);
  const inner = nestedChapters(chapter, items, notes, assets, lane.loading, notebooks);
  // The note sections its folders list, by the folder's id, for the contents.
  const [sections, setSections] = useState<ReadonlyMap<string, readonly BookEntry[]>>(new Map());
  const onInnerEntries = useCallback<EntriesReport>((id, next) => {
    setSections(current => {
      if (!next.length && !current.has(id)) return current;
      const copy = new Map(current);
      if (next.length) copy.set(id, next);
      else copy.delete(id);
      return copy;
    });
  }, []);
  const entries = bookEntries(inner, sections).map(entry => ({ ...entry, level: Math.min(2, entry.level + 1) as BookEntry['level'] }));
  const signature = entries.map(entry => [entry.anchor, entry.title, entry.level, entry.note?.status ?? '', entry.missing ? 'missing' : '', entry.heading ? 'heading' : ''].join('\t')).join('\n');
  useEffect(() => {
    onEntries(chapter.id, entries);
    return () => onEntries(chapter.id, [], true);
    // The signature stands for the entries: they are rebuilt from it, not from the objects' identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chapter.id, signature, onEntries]);
  const one = (level + 1) as 3 | 4;
  const shown = (part: Chapter, at: 3 | 4) => isCompilationItem(part.item) && nestedItemShows(nesting) === 'reference' ? scopeShows(scope, part.anchor) && <NestedReference anchor={part.anchor} title={part.title} level={at} onOpen={() => onOpen(part.item, part.note)} /> : renderItem(part, at, onInnerEntries);
  const Heading = level === 2 ? 'h2' : 'h3';
  const open = () => onOpen(item, note);
  const parts = inner.map(part => <Fragment key={part.id}>{part.members ? <NestedHeading chapter={part} level={one} /> : shown(part, one)} {part.members?.map(member => <Fragment key={member.id}>{shown(member, 4)}</Fragment>)}</Fragment>);
  // Outside the scope it draws only a paged book's page among its items, or nothing, and still reports its items for the contents.
  if (!scopeShows(scope, anchor)) return <>{parts}</>;
  const nested = (
    <section className='compilation-book-section compilation-book-nested' data-level={level} data-kind='compilation' data-page={isScopePage(scope, anchor) || undefined}>
      <div className='compilation-book-heading-row'>
        <Heading className='compilation-book-heading' data-book-anchor={anchor} tabIndex={-1}>
          <Tooltip label={title}>
            <button type='button' className='compilation-book-title' onClick={open}>{title}</button>
          </Tooltip>
        </Heading>
        <button type='button' className='screen-open ui-icon-button' aria-label={`${t('compilation.openNested')}: ${title}`} onClick={open}>
          <ExternalLink size={13} />
        </button>
      </div>
      <div className='compilation-book-chapter-items'>
        {!parsed ? <LoadingStatus className='screen-summary'>{t('notes.loading')}</LoadingStatus> : !row ? <p className='screen-missing'>{t('compilation.invalid')}</p> : parts}
        {lane.error && <p role='alert' className='screen-missing'>{lane.error}</p>}
        {row && lane.loading && <LoadingStatus className='screen-summary'>{t('notes.loading')}</LoadingStatus>}
        <NoteListSentinel hasMore={lane.hasMore} loading={lane.loadingMore} error={lane.error} onLoadMore={lane.loadMore} />
        {row && !inner.length && !lane.loading && !lane.error && <p className='screen-summary'>{t(row.kind === 'custom' ? 'screen.emptyCustom' : 'screen.emptyDynamic')}</p>}
      </div>
    </section>
  );
  // A compilation that is the page itself (its items not known yet, or none) shows all it has.
  return isScopePage(scope, anchor) ? <BookScopeProvider value={BOOK_SCOPE_ALL}>{nested}</BookScopeProvider> : nested;
}
