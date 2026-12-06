import { Tooltip } from './Tooltip.js';
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { NoteListItem } from '@mygitnotes/core/note-query';
import { useTranslation } from '../lib/i18n/index.js';
import { useNoteEditing } from '../lib/note-editing.js';
import { renderNoteKept } from '../lib/rendered-note-cache.js';
import { noteLanguageTag } from '../lib/note-language.js';
import { isSlideNote } from '../lib/slides/note.js';
import { youtubeLabels } from '../lib/youtube-embed.js';
import { InlineNoteSlot, type InlineNoteSlotParts } from './InlineNoteSlot.js';
import { LoadingStatus } from './LoadingStatus.js';
import { NoteHtml } from './NoteHtml.js';
import { NoteRow } from './note-editor/NoteRow.js';
import { NoteStatusSelect } from './NoteStatusSelect.js';

export interface BookSectionProps {
  /** The heading's anchor in the book body. */
  anchor: string;
  /** The compilation's editing slot id for this section. */
  slot: string;
  /** 2 for a chapter, 3 for an item under a chapter heading or a note listed under a folder chapter, 4 for a note of a folder under a chapter heading. */
  level: 2 | 3 | 4;
  /** The note is a paged book's page: it reads as a Focus pane's note does, under the pane's title row and with no section frame. */
  page?: boolean;
  note: NoteListItem;
  /** Whether the compilation can be edited; the note's own repository must allow it too. */
  writable: boolean;
  /** The entry's own title, shown in place of the note's (an outline item's text beside its link); the contents keep it while the note edits. */
  title?: string;
  /** What shows under the heading, before the note: an outline item's 註記 and link rows. */
  aside?: ReactNode;
  /** The title of the note in zoom, from the section heading or the body where editing is not offered. */
  onOpenZoom: () => void;
  /** Reports the editor's current title where it differs from the note's, and `undefined` once it does not, for the contents list. */
  onLiveTitle: (anchor: string, title: string | undefined) => void;
}

/** The frame of a section: its heading row, then the note. It reports the live title upward, which a render prop cannot do. */
function SectionFrame({ anchor, level, page, parts, noteTitle, status, title: fixed, aside, onOpenZoom, onLiveTitle }: Pick<BookSectionProps, 'anchor' | 'level' | 'page' | 'title' | 'aside' | 'onOpenZoom' | 'onLiveTitle'> & { parts: InlineNoteSlotParts; noteTitle: string; status?: string; }) {
  const { t } = useTranslation();
  const { body, frameProps } = parts;
  const title = fixed ?? parts.title;
  const live = fixed !== undefined || title === noteTitle ? undefined : title;
  useEffect(() => {
    onLiveTitle(anchor, live);
    return () => onLiveTitle(anchor, undefined);
  }, [anchor, live, onLiveTitle]);
  const Heading = (['h2', 'h3', 'h4'] as const)[level - 2];
  const head = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = head.current, book = el?.closest<HTMLElement>('.compilation-book');
    if (!page || !el || !book) return;
    // Tags and narrow or touch layouts can take another line; scroll targets clear the actual sticky row.
    const measure = () => book.style.setProperty('--book-page-head-height', `${el.offsetHeight}px`);
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(el);
    return () => {
      observer?.disconnect();
      book.style.removeProperty('--book-page-head-height');
    };
  }, [page]);
  // Keep the section's shape either way, so turning a section into a page keeps its editor mounted.
  return (
    <section className='compilation-book-section' data-level={level} data-page={page ? '' : undefined} {...frameProps}>
      {page
        ? (
          <div ref={head} className='compilation-book-page-head px-4 py-2 border-b border-line'>
            <Heading className={`compilation-book-heading note-title font-semibold text-fg text-sm${parts.pageRow ? ' sr-only' : ''}`} data-book-anchor={anchor} tabIndex={-1}>
              <Tooltip label={title}>
                <span>{title}</span>
              </Tooltip>
            </Heading>
            {parts.pageRow ? <NoteRow {...parts.pageRow} /> : status && <NoteStatusSelect status={status} statuses={[]} readOnly onChange={() => {}} label={t('editor.status')} />}
          </div>
        )
        : (
          <div className='compilation-book-heading-row'>
            <Heading className='compilation-book-heading' data-book-anchor={anchor} tabIndex={-1}>
              <Tooltip label={title}>
                <button type='button' className='compilation-book-title' onClick={onOpenZoom}>{title}</button>
              </Tooltip>
            </Heading>
          </div>
        )}
      {aside}
      {body}
    </section>
  );
}

/** A note as a section of the book: its editor in place, or on a phone its Markdown as it renders elsewhere until it edits. */
export function BookSection({ anchor, slot, level, page = false, note, writable, title, aside, onOpenZoom, onLiveTitle }: BookSectionProps) {
  const { t } = useTranslation();
  const { editorProps } = useNoteEditing();
  const tableLabel = t('preview.scrollableTable');
  /* eslint-disable react/preserve-manual-memoization -- Memoization follows the note content/path and display inputs used by the renderer. */
  const slides = isSlideNote(note.metadata);
  const noteLang = noteLanguageTag(note.metadata);
  const html = useMemo(() => typeof note.content === 'string' ? renderNoteKept(note.content, note.path, tableLabel, youtubeLabels(t), note.notebookId, { slides: slides ? 'preview' : undefined, noteLang, sourceLines: true }) : '', [note.content, note.path, note.notebookId, tableLabel, t, slides, noteLang]);
  /* eslint-enable react/preserve-manual-memoization */
  const reading = typeof note.content === 'string' ? <NoteHtml className='prose-custom screen-markdown' html={html} notebookId={note.notebookId} components /> : <LoadingStatus className='screen-summary'>{t('notes.loading')}</LoadingStatus>;
  return <InlineNoteSlot slot={slot} notebookId={note.notebookId} path={note.path} title={note.title} writable={writable && !editorProps({ ...note, content: note.content ?? '' }).readOnly} layout='grow' page={page} reading={reading} source={note.content} onOpenZoom={onOpenZoom}>{parts => <SectionFrame anchor={anchor} level={level} page={page} parts={parts} noteTitle={note.title} status={note.status} title={title} aside={aside} onOpenZoom={onOpenZoom} onLiveTitle={onLiveTitle} />}</InlineNoteSlot>;
}
