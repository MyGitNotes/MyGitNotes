import { Tooltip } from './Tooltip.js';
import { type KeyboardEvent, type ReactNode, useMemo, useState } from 'react';
import type { useSortable } from '@dnd-kit/sortable';
import { ExternalLink, FileText, Folder, Image as ImageIcon, Play, Youtube } from 'lucide-react';
import { type CompilationItem, type CompilationRow, isCompilationItem, isFileItem, nestedItemShows } from '@mygitnotes/core/compilation';
import type { NoteListItem } from '@mygitnotes/core/note-query';
import type { AssetItem, NotebookConfig } from '../lib/types.js';
import { itemSection, noteSummary, wholeNoteItem } from '../lib/compilation-content.js';
import { outsideNotebook } from '../lib/compilation-rows.js';
import { renderNoteKept } from '../lib/rendered-note-cache.js';
import { withComponentImports } from '../lib/mdx-components/imports.js';
import { noteLanguageTag } from '../lib/note-language.js';
import { isSlideNote } from '../lib/slides/note.js';
import { type I18nContextValue, useTranslation } from '../lib/i18n/index.js';
import { youtubeLabels } from '../lib/youtube-embed.js';
import { useNoteList } from '../lib/use-note-queries.js';
import { useNearViewport } from '../lib/near-viewport.js';
import { NoteListSentinel } from './NoteListSentinel.js';
import { LoadingStatus } from './LoadingStatus.js';
import { NoteHtml } from './NoteHtml.js';
import { NestedDisplayIcon, NestedSummary } from './NestedCompilation.js';
import { nestedCompilation, type NestingLevel } from '../lib/nested-compilation.js';

export type CompilationAsset = AssetItem & { notebookId: string; };
export interface CompilationContentProps {
  /** The compilation's nesting level, which says whether its compilation items expand. */
  nesting: NestingLevel;
  notebooks: NotebookConfig[];
  notes: NoteListItem[];
  assets: CompilationAsset[];
  onOpen: (item: CompilationItem, note?: NoteListItem) => void;
}
export function compilationItemTitle(item: CompilationItem, notes: NoteListItem[], assets: CompilationAsset[]): string {
  if (item.kind === 'youtube') return item.title || 'YouTube';
  if (item.kind === 'heading') return item.title;
  // A heading-anchored note is titled with its heading as the note has it now, or the stored anchor while it has not loaded or the heading is gone.
  if (item.kind === 'note' && item.anchor) return itemSection(item, notes.find(note => note.path === item.path && note.notebookId === item.notebookId))?.heading ?? item.anchor;
  return notes.find(note => note.path === item.path && note.notebookId === item.notebookId)?.title || assets.find(asset => asset.path === item.path && asset.notebookId === item.notebookId)?.name || item.path.split('/').pop() || item.path;
}

/** A movable card is dragged by its header row, and its title takes Alt+arrows to move it one place. */
export interface CardDrag {
  ref: (element: HTMLElement | null) => void;
  listeners: ReturnType<typeof useSortable>['listeners'];
  shortcuts?: string;
  onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void;
}

/** Where a click on a note card opens the note: anywhere but a control or a link. */
const CHROME_SKIPPED = 'a,button,input,select,textarea,summary,[role="button"]';

/** What a note card renders of `note`: the heading's section for a heading-anchored item, else the whole note; nothing for a nested compilation, a thumbnail, or a note not loaded. */
function noteCardSource(item: CompilationItem, note: NoteListItem | undefined, view: CompilationRow['view']): string | undefined {
  if (!note || view === 'thumbnail' || isCompilationItem(item)) return undefined;
  if (item.kind !== 'note' || !item.anchor) return note.content;
  // A heading's section names the components the whole note imports, so its blocks show their chips as they do in the note.
  const body = itemSection(item, note)?.body;
  return body === undefined ? undefined : withComponentImports(note.content ?? '', body, note.path);
}

/** The HTML a note card shows of `note`, or '' where it shows none; kept, so a lane can make it ahead of the card in idle time. */
export function noteCardHtml(item: CompilationItem, note: NoteListItem | undefined, view: CompilationRow['view'], t: I18nContextValue['t']): string {
  const source = noteCardSource(item, note, view);
  if (!source || !note) return '';
  const anchored = item.kind === 'note' && Boolean(item.anchor);
  return renderNoteKept(source, note.path, t('preview.scrollableTable'), youtubeLabels(t), note.notebookId, { slides: isSlideNote(note.metadata) ? 'preview' : undefined, noteLang: noteLanguageTag(note.metadata), sourceLines: !anchored });
}

/**
 * A card of a lane: a note as it reads (its excerpt in a thumbnail), an asset, a video or a folder's notes. A card is for looking, never
 * an editor; a click on a note card opens the note where the host opens notes. A note card renders its note only once it is near the part
 * of the lane in view, so a long lane opens at once; farther cards show the note's opening words in the card's size meanwhile, and the
 * lane makes their renderings in idle time (`noteCardHtml`), so a card that comes near shows its note at once. While the lane's notes
 * load, a note card says so.
 */
export function CompilationCard({ item, view, controls, drag, loading = false, ...content }: CompilationContentProps & { item: CompilationItem; view: CompilationRow['view']; controls?: ReactNode; drag?: CardDrag; loading?: boolean; }) {
  const { t } = useTranslation();
  const [playing, setPlaying] = useState(false);
  const [frame, setFrame] = useState<HTMLElement | null>(null);
  const near = useNearViewport(frame);
  const note = item.kind === 'note' ? content.notes.find(note => note.path === item.path && note.notebookId === item.notebookId) : undefined;
  const asset = item.kind === 'asset' ? content.assets.find(asset => asset.path === item.path && asset.notebookId === item.notebookId) : undefined;
  const notebook = isFileItem(item) ? content.notebooks.find(nb => nb.id === item.notebookId) : undefined;
  const title = compilationItemTitle(item, content.notes, content.assets);
  // A heading-anchored note shows its heading's section only, rendered from the note's own path so its links and images resolve.
  const anchored = item.kind === 'note' && Boolean(item.anchor);
  // A compilation item is one card naming it, its display and its count; its YAML is not a note to read or edit here.
  const nested = note && isCompilationItem(item) ? note : undefined;
  const section = itemSection(item, note);
  const source = nested ? undefined : anchored ? section?.body : note?.content;
  /* eslint-disable react/preserve-manual-memoization -- Memoization follows the note, its item and the display the renderer reads. */
  const html = useMemo(() => near ? noteCardHtml(item, note, view, t) : '', [near, item, note, view, t]);
  /* eslint-enable react/preserve-manual-memoization */
  const icon = nested ? <NestedDisplayIcon row={nestedCompilation(nested, content.notebooks)?.row} size={16} /> : item.kind === 'note' ? <FileText /> : item.kind === 'folder' ? <Folder /> : item.kind === 'asset' ? <ImageIcon /> : <Youtube />;
  // A folder outside its notebook's root is missing, not queried: it would list nothing, or the whole notebook.
  const outside = outsideNotebook(item, content.notebooks);
  // A pinned folder lists its visible notes straight from the server, a page at a time.
  const folderNotes = useNoteList(item.kind === 'folder' && !outside ? { notebookId: item.notebookId, folders: [item.path], descendants: true, sort: 'title', order: 'asc' } : null, { limit: 200 });
  const members = item.kind === 'folder' ? [...folderNotes.uncommitted, ...folderNotes.notes] : [];
  const memberAssets = item.kind === 'folder' ? content.assets.filter(asset => asset.notebookId === item.notebookId && asset.path.startsWith(`${item.path}/`)) : [];
  const reading = note
    ? typeof note.content !== 'string' ? <LoadingStatus className='screen-summary'>{t('notes.loading')}</LoadingStatus> : anchored && !section
      ? (
        <div className='screen-heading-missing'>
          <p className='screen-missing'>{t('screen.headingMissing')}</p>
          {item.kind === 'note' && <button type='button' className='ui-button' onClick={() => content.onOpen(wholeNoteItem(item), note)}>{t('screen.openWholeNote')}</button>}
        </div>
      )
      : view === 'thumbnail' || !html
      ? <p className='screen-summary'>{noteSummary(source ?? '')}</p>
      : <NoteHtml className='prose-custom screen-markdown' html={html} notebookId={note.notebookId} />
    : null;
  return (
    <article
      ref={setFrame}
      className={`screen-card screen-item-${item.kind}`}
      data-screen-item={item.id}
      onClick={event => {
        if (note && !(event.target as HTMLElement).closest(CHROME_SKIPPED) && !window.getSelection()?.toString()) content.onOpen(item, note);
      }}
    >
      <header ref={drag?.ref} {...drag?.listeners} className='screen-card-header' data-drag={drag ? '' : undefined} onKeyDown={drag?.onKeyDown}>
        {controls}
        {icon}
        <Tooltip label={title}>
          <button type='button' className='screen-card-title' aria-keyshortcuts={drag?.shortcuts} onClick={() => content.onOpen(item, note)}>{title}</button>
        </Tooltip>
        {item.kind !== 'note' && (
          <button type='button' className='screen-open ui-icon-button' aria-label={`${t('links.open')}: ${title}`} onClick={() => content.onOpen(item, note)}>
            <ExternalLink size={13} />
          </button>
        )}
      </header>
      <div className='screen-card-content' tabIndex={0} aria-label={title}>
        {nested ? <NestedSummary parsed={nestedCompilation(nested, content.notebooks)} reference={nestedItemShows(content.nesting) === 'reference'} /> : note ? reading : item.kind === 'folder' && !outside
          ? (
            <div className='screen-folder-list'>
              {folderNotes.error && <p role='alert' className='screen-missing'>{folderNotes.error}</p>}
              {folderNotes.loading && <LoadingStatus className='screen-summary'>{t('notes.loading')}</LoadingStatus>}
              {members.length
                ? members.map(note => (
                  <button key={note.path} type='button' onClick={() => content.onOpen({ id: item.id, kind: 'note', notebookId: note.notebookId, path: note.path }, note)}>
                    <FileText size={14} />
                    <span>{note.title}</span>
                  </button>
                ))
                : !memberAssets.length && !folderNotes.loading && !folderNotes.error && <p className='screen-summary'>{t('screen.emptyFolder')}</p>}
              {memberAssets.map(asset => (
                <button key={asset.path} type='button' onClick={() => content.onOpen({ id: item.id, kind: 'asset', notebookId: asset.notebookId, path: asset.path })}>
                  <ImageIcon size={14} />
                  <span>{asset.name}</span>
                </button>
              ))}
              <NoteListSentinel hasMore={folderNotes.hasMore} loading={folderNotes.loadingMore} error={folderNotes.error} onLoadMore={folderNotes.loadMore} />
            </div>
          )
          : item.kind === 'asset' && asset
          ? /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i.test(asset.name)
            ? (
              <button type='button' className='screen-image-button' onClick={() => content.onOpen(item)} aria-label={`${t('screen.preview')}: ${title}`}>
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
          ? playing ? <iframe title={title} src={`https://www.youtube-nocookie.com/embed/${item.videoId}?start=${item.start}&playsinline=1&autoplay=1&rel=0`} allow='accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share' allowFullScreen referrerPolicy='strict-origin-when-cross-origin' /> : (
            <button type='button' className='screen-youtube-poster' onClick={() => setPlaying(true)} aria-label={`${t('screen.play')}: ${title}`}>
              <img src={`https://i.ytimg.com/vi/${item.videoId}/hqdefault.jpg`} alt='' loading='lazy' />
              <span>
                <Play fill='currentColor' />
                {t('screen.play')}
              </span>
            </button>
          )
          : item.kind === 'note' && loading
          ? <LoadingStatus className='screen-summary'>{t('notes.loading')}</LoadingStatus>
          : <p className='screen-missing'>{t('screen.missing')}</p>}
      </div>
      <Tooltip label={item.kind === 'youtube' ? item.videoId : isFileItem(item) ? item.path : undefined}>
        <footer className='screen-card-footer'>
          <span>{notebook?.title || (item.kind === 'youtube' ? 'YouTube' : t('screen.missing'))}</span>
        </footer>
      </Tooltip>
    </article>
  );
}
