import { Tooltip } from './Tooltip.js';
import { Fragment, type ReactNode, useMemo, useState } from 'react';
import { ExternalLink, FileText, Pencil, Play } from 'lucide-react';
import { type CompilationItem, isCompilationItem, nestedItemShows } from '@mygitnotes/core/compilation';
import type { NoteListItem } from '@mygitnotes/core/note-query';
import type { BookChapter as Chapter, BookEntry } from '../lib/book-chapters.js';
import { BOOK_SCOPE_ALL, BookScopeProvider, isScopePage, scopeShows, useBookScope } from '../lib/book-scope-context.js';
import { useTranslation } from '../lib/i18n/index.js';
import { BookEntryNotes } from './BookEntryNotes.js';
import { BookFolder } from './BookFolder.js';
import { BookNested } from './BookNested.js';
import { NestedReference } from './NestedCompilation.js';
import { BookSection } from './BookSection.js';
import { InsertGap } from './CompilationInsert.js';
import type { CompilationAsset } from './CompilationCard.js';
import { LoadingStatus } from './LoadingStatus.js';
import { Button } from './Button.js';
import { NoteHtml } from './NoteHtml.js';
import { wholeNoteItem } from '../lib/compilation-content.js';
import { renderNote } from '../lib/markdown.js';
import { withComponentImports } from '../lib/mdx-components/imports.js';
import { noteLanguageTag } from '../lib/note-language.js';
import { youtubeLabels } from '../lib/youtube-embed.js';
import { useNoteEditing } from '../lib/note-editing.js';
import type { NestingLevel } from '../lib/nested-compilation.js';
import type { FolderItem, NotebookConfig } from '../lib/types.js';

export interface BookChapterProps {
  chapter: Chapter;
  /** The book's nesting level, which says whether its compilation items expand. */
  nesting: NestingLevel;
  assets: CompilationAsset[];
  writable: boolean;
  onOpen: (item: CompilationItem, note?: NoteListItem) => void;
  onLiveTitle: (anchor: string, title: string | undefined) => void;
  onEntries: (chapterId: string, entries: BookEntry[], leaving?: boolean) => void;
  /** The item's heading level: 2 for a chapter, 3 for an item under a chapter heading, 4 for a subsection. */
  level?: BookLevel;
  /** Where a nested compilation's items come from, and the folders that name its chapters by folder. */
  notebooks?: readonly NotebookConfig[];
  folders?: FolderItem[];
}

/** A book's heading levels: chapter, book section, subsection; the contents never go deeper. */
export type BookLevel = 2 | 3 | 4;
const HEADINGS = { 2: 'h2', 3: 'h3', 4: 'h4' } as const;

const IMAGE = /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i;

/** A chapter that is not a note section: a heading with the title, then what the item shows; as a paged book's page, without the section's frame. */
function ChapterFrame({ chapter, level, page, onOpen, children }: { chapter: Chapter; level: BookLevel; page?: boolean; onOpen: BookChapterProps['onOpen']; children: ReactNode; }) {
  const { t } = useTranslation();
  const { item, title, anchor } = chapter;
  const Heading = HEADINGS[level];
  return (
    <section className='compilation-book-section' data-level={level} data-kind={item.kind} data-page={page || undefined}>
      <div className='compilation-book-heading-row'>
        <Heading className='compilation-book-heading' data-book-anchor={anchor} tabIndex={-1}>
          <Tooltip label={title}>
            <button type='button' className='compilation-book-title' onClick={() => onOpen(item, chapter.note)}>{title}</button>
          </Tooltip>
        </Heading>
        {item.kind !== 'note' && (
          <button type='button' className='screen-open ui-icon-button' aria-label={`${t('links.open')}: ${title}`} onClick={() => onOpen(item, chapter.note)}>
            <ExternalLink size={13} />
          </button>
        )}
      </div>
      <BookEntryNotes chapter={chapter} onOpen={onOpen} />
      <div className='compilation-book-content'>{children}</div>
    </section>
  );
}

function YouTubeChapter({ item, title }: { item: Extract<CompilationItem, { kind: 'youtube'; }>; title: string; }) {
  const { t } = useTranslation();
  const [playing, setPlaying] = useState(false);
  return playing ? <iframe title={title} src={`https://www.youtube-nocookie.com/embed/${item.videoId}?start=${item.start}&playsinline=1&autoplay=1&rel=0`} allow='accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share' allowFullScreen referrerPolicy='strict-origin-when-cross-origin' /> : (
    <button type='button' className='screen-youtube-poster' onClick={() => setPlaying(true)} aria-label={`${t('screen.play')}: ${title}`}>
      <img src={`https://i.ytimg.com/vi/${item.videoId}/hqdefault.jpg`} alt='' loading='lazy' />
      <span>
        <Play fill='currentColor' />
        {t('screen.play')}
      </span>
    </button>
  );
}

/**
 * A heading-anchored note: its heading's section only, titled with the heading as the note has it. It never edits in
 * place (one note, one draft, one editor): Edit and the title open the whole note in zoom at the heading, and a click on
 * the body does nothing. A heading that is gone shows the missing notice and a way to open the whole note.
 */
function AnchoredChapter({ chapter, level, page, writable, onOpen }: Pick<BookChapterProps, 'chapter' | 'writable' | 'onOpen'> & { level: BookLevel; page?: boolean; }) {
  const { t } = useTranslation();
  const { editorProps } = useNoteEditing();
  const { item, note, section, title, anchor } = chapter;
  const tableLabel = t('preview.scrollableTable');
  // A titled block draws the section's heading itself; an entry titled with its own words (an outline's) repeats nothing.
  const repeated = Boolean(section?.titled && !chapter.fixedTitle);
  // The section names the components the whole note imports, so its blocks run as they do in the note.
  const html = useMemo(() => {
    if (!section || !note) return '';
    const drawn = renderNote(withComponentImports(note.content ?? '', section.body, note.path), note.path, tableLabel, youtubeLabels(t), note.notebookId, { noteLang: noteLanguageTag(note.metadata) });
    // The first heading is the block's title, which the overview rail already lists as the entry.
    return repeated ? drawn.replace(/<h([1-6])(?=[\s>])/, '<h$1 data-entry-title') : drawn;
  }, [section, note, tableLabel, t, repeated]);
  if (item.kind !== 'note' || !note) return null;
  const Heading = HEADINGS[level];
  const label = t('compilation.editNote', { title });
  const editable = writable && section && !editorProps({ ...note, content: note.content ?? '' }).readOnly;
  return (
    <section className='compilation-book-section' data-level={level} data-kind='note' data-anchored data-page={page || undefined}>
      <div className={repeated ? 'compilation-book-heading-row justify-end' : 'compilation-book-heading-row'}>
        {/* A repeated title is not drawn: the heading stays for the contents, jumps, the rail and a screen reader. */}
        <Heading className={repeated ? 'compilation-book-heading sr-only' : 'compilation-book-heading'} data-book-anchor={anchor} tabIndex={-1}>
          {repeated ? title : (
            <Tooltip label={title}>
              <button
                type='button'
                className='compilation-book-title'
                onClick={() => onOpen(item, note)}
              >
                {title}
              </button>
            </Tooltip>
          )}
        </Heading>
        {repeated && !editable && (
          <button type='button' className='screen-open ui-icon-button' aria-label={`${t('screen.openWholeNote')}: ${title}`} onClick={() => onOpen(item, note)}>
            <ExternalLink size={13} />
          </button>
        )}
        {editable && (
          <Tooltip label={label}>
            <Button size='small' className='compilation-edit-toggle' aria-label={label} onClick={() => onOpen(item, note)}>
              <Pencil aria-hidden='true' />
              <span>{t('editor.startEditing')}</span>
            </Button>
          </Tooltip>
        )}
      </div>
      <BookEntryNotes chapter={chapter} onOpen={onOpen} />
      <div className='compilation-book-content'>
        {section ? <NoteHtml className='prose-custom screen-markdown' html={html} notebookId={note.notebookId} components /> : typeof note.content !== 'string' ? <LoadingStatus className='screen-summary'>{t('notes.loading')}</LoadingStatus> : (
          <div className='screen-heading-missing'>
            <p className='screen-missing'>{t('screen.headingMissing')}</p>
            <Button onClick={() => onOpen(wholeNoteItem(item), note)}>{t('screen.openWholeNote')}</Button>
          </div>
        )}
      </div>
    </section>
  );
}

/** The level of the chapters under one at `level`: one deeper, never deeper than a subsection. */
const below = (level: BookLevel): BookLevel => Math.min(4, level + 1) as BookLevel;

/**
 * A chapter heading: its title as plain text, nothing to open, then its items one level down, or a notice when it has none.
 * Outside the scope it draws only what its items draw: a paged book's page among them, or nothing.
 */
function HeadingChapter({ chapter, ...props }: BookChapterProps) {
  const { t } = useTranslation();
  const scope = useBookScope();
  const members = chapter.members ?? [];
  const level = props.level ?? 2;
  if (!scopeShows(scope, chapter.anchor)) return <>{members.map(member => <BookChapter key={member.id} {...props} chapter={member} level={below(level)} />)}</>;
  const page = isScopePage(scope, chapter.anchor);
  const Heading = HEADINGS[level];
  const section = (
    <section className={level === 2 ? 'compilation-book-section compilation-book-chapter' : 'compilation-book-section'} data-level={level} data-kind='heading' data-page={page || undefined}>
      <div className='compilation-book-heading-row'>
        <Heading className='compilation-book-heading' data-book-anchor={chapter.anchor} tabIndex={-1}>
          <Tooltip label={chapter.title}>
            <span className='compilation-book-title'>{chapter.title}</span>
          </Tooltip>
        </Heading>
      </div>
      <BookEntryNotes chapter={chapter} onOpen={props.onOpen} />
      {
        /* An insertion line before each item; an empty chapter's adds right after its heading. A heading that holds no items at all (an
          outline item with neither links nor children) is its title alone. */
      }
      {chapter.members && (
        <div className='compilation-book-chapter-items'>
          {members.length
            ? members.map(member => (
              <Fragment key={member.id}>
                <InsertGap at={{ before: member.id }} />
                <BookChapter {...props} chapter={member} level={below(level)} />
              </Fragment>
            ))
            : (
              <>
                <InsertGap at={{ after: chapter.id }} />
                <p className='screen-summary'>{t('book.emptyChapter')}</p>
              </>
            )}
        </div>
      )}
    </section>
  );
  // A heading that is the page itself shows all it has (an empty chapter's notice).
  return page ? <BookScopeProvider value={BOOK_SCOPE_ALL}>{section}</BookScopeProvider> : section;
}

/**
 * An item with chapters under it: the item as it draws alone, then its chapters one level down. Outside the scope it draws only
 * what they draw.
 */
function ItemWithMembers({ chapter, ...props }: BookChapterProps & { chapter: Chapter & { members: Chapter[]; }; }) {
  const scope = useBookScope();
  const level = props.level ?? 2;
  const members = chapter.members.map(member => <BookChapter key={member.id} {...props} chapter={member} level={below(level)} />);
  return (
    <>
      <BookChapter {...props} chapter={{ ...chapter, members: undefined }} />
      {scopeShows(scope, chapter.anchor) ? <div className='compilation-book-chapter-items' data-level={below(level)}>{members}</div> : members}
    </>
  );
}

/** One chapter of the book, by kind: a chapter heading with its items, a note section, an asset, a video, a folder's note sections, a nested compilation's items, or a missing notice in place. */
export function BookChapter(props: BookChapterProps) {
  const { chapter, assets, writable, onOpen, onLiveTitle, onEntries, level = 2 } = props;
  const { t } = useTranslation();
  const scope = useBookScope();
  const { item, note, asset, title, anchor } = chapter;
  if (item.kind === 'heading') return <HeadingChapter {...props} />;
  if (chapter.members?.length) return <ItemWithMembers {...props} chapter={{ ...chapter, members: chapter.members }} />;
  // In a book that is itself nested (a tab in a Focus pane), a compilation item is a reference that opens it.
  const reference = isCompilationItem(item) && !chapter.missing && nestedItemShows(props.nesting) === 'reference';
  // Elsewhere a compilation item expands in place, one level: its items are drawn as this book draws items.
  if (isCompilationItem(item) && note && level < 4 && !reference) {
    return <BookNested chapter={{ ...chapter, note }} nesting={props.nesting + 1} level={level as 2 | 3} notebooks={props.notebooks ?? []} folders={props.folders ?? []} assets={assets} onOpen={onOpen} onEntries={onEntries} renderItem={(inner, at, report) => <BookChapter {...props} chapter={inner} level={at} onEntries={report} />} />;
  }
  // A folder stays mounted outside the scope, so the contents keep its notes.
  if (item.kind === 'folder' && !chapter.missing) {
    const folder = <BookFolder item={item} anchor={anchor} title={title} level={level} assets={assets} writable={writable} onOpen={onOpen} onLiveTitle={onLiveTitle} onEntries={onEntries} />;
    return scopeShows(scope, anchor) ? <section className='compilation-book-section' data-level={level} data-kind='folder' data-page={isScopePage(scope, anchor) || undefined}>{folder}</section> : folder;
  }
  if (!scopeShows(scope, anchor)) return null;
  const page = isScopePage(scope, anchor);
  if (reference) return <NestedReference anchor={anchor} title={title} level={level} page={page} onOpen={() => onOpen(item, note)} />;
  if (item.kind === 'note' && note && item.anchor) return <AnchoredChapter chapter={chapter} level={level} page={page} writable={writable} onOpen={onOpen} />;
  if (item.kind === 'note' && note) {
    return <BookSection anchor={anchor} slot={item.id} level={level} page={page} note={note} writable={writable} title={chapter.fixedTitle ? title : undefined} aside={<BookEntryNotes chapter={chapter} onOpen={onOpen} />} onOpenZoom={() => onOpen(item, note)} onLiveTitle={onLiveTitle} />;
  }
  return (
    <ChapterFrame chapter={chapter} level={level} page={page} onOpen={onOpen}>
      {item.kind === 'note' && !chapter.missing ? <LoadingStatus className='screen-summary'>{t('notes.loading')}</LoadingStatus> : item.kind === 'asset' && asset
        ? IMAGE.test(asset.name)
          ? (
            <button type='button' className='screen-image-button' onClick={() => onOpen(item)} aria-label={`${t('screen.preview')}: ${title}`}>
              <img src={asset.rawUrl} alt={asset.name} loading='lazy' />
            </button>
          )
          : (
            <div className='screen-file'>
              <FileText size={38} />
              <p>{asset.name}</p>
              <small>{Math.ceil(asset.size / 1024)}{' KB'}</small>
            </div>
          )
        : item.kind === 'youtube'
        ? <YouTubeChapter item={item} title={title} />
        : <p className='screen-missing'>{t('screen.missing')}</p>}
    </ChapterFrame>
  );
}
