import { Tooltip } from './Tooltip.js';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { type CompilationHeadingItem, type CompilationItem, type CompilationRow, contentItems } from '@mygitnotes/core/compilation';
import { type NotebookFacets, noteRefKey } from '@mygitnotes/core/note-query';
import type { FolderItem, NotebookConfig } from '../lib/types.js';
import { useLaneNotes } from '../lib/compilation-queries.js';
import type { StudyController } from '../lib/use-study-workspace.js';
import { compilationRowItems, studyRowItems } from '../lib/compilation-content.js';
import { useTranslation } from '../lib/i18n/index.js';
import { Button } from './Button.js';
import { CompilationHeader, shownView } from './CompilationHeader.js';
import { type CompilationListActions, CompilationListControls } from './CompilationListControls.js';
import { BookDrawer, ListButton } from './BookDrawer.js';
import { CompilationCard, type CompilationContentProps, compilationItemTitle, noteCardHtml } from './CompilationCard.js';
import { useIdleWork } from '../lib/idle-work.js';
import { RENDERED_NOTE_LIMIT } from '../lib/rendered-note-cache.js';
import { NoteListSentinel } from './NoteListSentinel.js';
import { useAltWheelHorizontalScroll } from '../lib/use-alt-wheel-horizontal-scroll.js';
import { useHoldScroll } from '../lib/use-hold-scroll.js';
import { useLaneOrientation } from '../lib/use-lane-orientation.js';
import { LoadingStatus } from './LoadingStatus.js';
import { useContentsColumn } from '../lib/contents-column.js';
import { ColumnContents } from './compilations/ColumnContents.js';
import { displayContents } from '../lib/book-contents.js';

export function createLaneNoteContext(row: CompilationRow, notebooks: NotebookConfig[]): { notebookId?: string; folder?: string; tag?: string; } | null {
  if (row.kind !== 'dynamic') return null;
  if (row.source.kind === 'tag') {
    return { tag: row.source.tag, notebookId: row.source.notebookId };
  }
  if (row.source.kind === 'folder') {
    const nb = notebooks.find(n => n.id === row.source.notebookId);
    const root = nb?.root || '';
    const relativeFolder = row.source.path === root || !row.source.path.startsWith(`${root}/`) ? '' : row.source.path.slice(root.length + 1);
    return { notebookId: row.source.notebookId, folder: relativeFolder };
  }
  return null;
}

/** A chapter heading in the strip: a narrow full-height column beside the cards, a header row when they list top to bottom. It names nothing to open. */
function ChapterDivider({ item, controls }: { item: CompilationHeadingItem; controls?: ReactNode; }) {
  return (
    <div className='screen-chapter-divider' data-screen-heading={item.id}>
      {controls}
      <Tooltip label={item.title}>
        <h4 className='screen-chapter-title'>{item.title}</h4>
      </Tooltip>
    </div>
  );
}

/** Removing a card takes its item out of the compilation, never the note. */
function CardRemove({ title, remove }: { title: string; remove: () => void; }) {
  const { t } = useTranslation();
  return (
    <Button type='button' size='icon' className='screen-remove' aria-label={`${t('compilation.removeItem')}: ${title}`} onClick={remove}>
      <X size={12} />
    </Button>
  );
}

/** Removing a divider removes only the heading; its items stay. */
function DividerRemove({ item, remove }: { item: CompilationHeadingItem; remove: () => void; }) {
  const { t } = useTranslation();
  return (
    <span className='screen-chapter-controls'>
      <Tooltip label={t('compilation.removeChapter')}>
        <Button type='button' size='icon' className='screen-remove' aria-label={`${t('compilation.removeChapter')}: ${item.title}`} onClick={remove}>
          <X size={12} />
        </Button>
      </Tooltip>
    </span>
  );
}

export function CompilationLane({ row, nesting, disabled, study, facets, notebooks, assets, folders = [], onOpen, onStudyChange, onView, onSort, onEditOrder, onRename, onAdd, onRemove, onCreateNote, onArrange, onEditFilter, readOnly, dragDisabled = false, menu, trailing }: Omit<CompilationContentProps, 'notes'> & Omit<CompilationListActions, 'onCreateInSource'> & { /** The compilation's ⋯, and the lone pane's controls for the header. */ menu?: ReactNode; trailing?: ReactNode; facets?: Record<string, NotebookFacets>; /** Names and orders the chapters of a dynamic compilation grouped by folder. */ folders?: FolderItem[]; row: CompilationRow; disabled: boolean; study: StudyController; readOnly?: boolean; /** The order cannot be changed now (a folder source's assets are still read). */ dragDisabled?: boolean; onView?: (view: CompilationRow['view']) => void; onRemove?: (id: string) => void; onRename?: () => void; onCreateNote?: (context?: { notebookId?: string; folder?: string; tag?: string; }) => void; }) {
  const { t } = useTranslation();
  const host = useRef<HTMLElement>(null), strip = useRef<HTMLDivElement | null>(null);
  const [clock, setClock] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setClock(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);
  const view = shownView(row.view);
  // Cards show a body, so the lane's page is read with content.
  const laneNotes = useLaneNotes(row, { content: true });
  const content: CompilationContentProps = { nesting, notebooks, assets, onOpen, notes: laneNotes.notes };
  const ordinaryRow = { ...row, study: { ...row.study, filter: 'all' as const, dueFirst: false } };
  const items = studyRowItems(compilationRowItems(row, content.notes, content.assets, content.notebooks, folders), ordinaryRow, content.notes, study.study, clock);
  // Past the cards near the view, the lane makes the renderings of the rest of its notes while the browser is idle, a few at a time,
  // so a card that comes near shows its note at once. Only as many as the kept renderings hold, so the first cards' are not pushed out
  // by the last; thumbnails show excerpts and need none.
  const notesByKey = new Map(content.notes.map(note => [noteRefKey(note), note]));
  const noteOf = (item: CompilationItem) => item.kind === 'note' ? notesByKey.get(noteRefKey(item)) : undefined;
  const ahead = row.view === 'thumbnail' ? [] : items.filter(item => typeof noteOf(item)?.content === 'string').slice(0, RENDERED_NOTE_LIMIT / 2).map(item => item.id);
  useIdleWork(ahead, id => {
    const item = items.find(candidate => candidate.id === id);
    if (item) noteCardHtml(item, noteOf(item), row.view, t);
  });
  const editable = !readOnly && !disabled;
  const custom = row.kind === 'custom';
  // The lane is a display only: order and chapters are edited in the contents and the book. A card or divider keeps its remove.
  const remove = (id: string) => editable && custom && !row.study?.status && onRemove ? () => onRemove(id) : undefined;
  // A narrow compilation lists its cards top to bottom: nothing scrolls sideways.
  const vertical = useLaneOrientation(host) === 'vertical';
  useAltWheelHorizontalScroll(host, strip, undefined, !vertical);
  const scrollButton = useHoldScroll(strip);
  const handleCreateInLane = () => {
    const context = createLaneNoteContext(row, content.notebooks);
    if (context) onCreateNote?.(context);
  };
  // The lane's list is a drawer over it, with the list's controls, as a book's contents are in a Focus tab: a row brings its card into view.
  const [drawer, setDrawer] = useState<HTMLElement | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const closeDrawer = () => {
    setDrawer(null);
    opener.current?.focus();
  };
  const reveal = (id: string) => {
    setDrawer(null);
    const element = [...host.current?.querySelectorAll<HTMLElement>('[data-screen-item]') ?? []].find(candidate => candidate.dataset.screenItem === id) ?? [...host.current?.querySelectorAll<HTMLElement>('[data-screen-heading]') ?? []].find(candidate => candidate.dataset.screenHeading === id);
    if (!element) return;
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    element.scrollIntoView?.({ behavior: reduced ? 'auto' : 'smooth', block: 'nearest', inline: 'start' });
    (element.querySelector<HTMLElement>('.screen-card-title') ?? element).focus({ preventScroll: true });
  };
  const count = contentItems(items).length;
  const listControls = (onAction?: () => void) => <CompilationListControls row={row} disabled={disabled} readOnly={readOnly} notebooks={content.notebooks} facets={facets} onAction={onAction} onStudyChange={onStudyChange} onSort={onSort} onEditOrder={onEditOrder} onEditFilter={onEditFilter} onArrange={onArrange} onAdd={onAdd} onCreateInSource={handleCreateInLane} />;
  // On the 合輯 page the list is the contents column; elsewhere a drawer over the lane.
  const column = useContentsColumn();
  // The list, in the column or the drawer, is the book's contents of these items: where the 卡片盒's order and chapters are edited.
  // eslint-disable-next-line react/refs -- A row's jump reads the lane's element when it is chosen, never while rendering.
  const contents = { ...displayContents({ row, items, notes: content.notes, assets: content.assets, notebooks: content.notebooks, loading: laneNotes.loading, movable: editable && !dragDisabled, onReveal: item => reveal(item.id), onOpen, onRemove: editable ? onRemove : undefined }), hasMore: laneNotes.hasMore, loadingMore: laneNotes.loadingMore, onLoadMore: laneNotes.loadMore };
  return (
    <section id={`screen-lane-${row.id}`} ref={host} data-orientation={vertical ? 'vertical' : 'horizontal'} className={`screen-lane screen-view-${view} ${row.kind === 'dynamic' ? 'screen-lane-dynamic' : ''}`} aria-label={row.name}>
      <CompilationHeader row={row} count={count} disabled={disabled} readOnly={readOnly} onView={onView} onRename={onRename} menu={menu} trailing={trailing} listButton={<ListButton kind='list' compact buttonRef={opener} expanded={Boolean(drawer)} onClick={() => setDrawer(host.current)} />} scrollButton={vertical ? undefined : scrollButton} />
      {/* The strip's frame: a lane filling the view stretches it under the header. */}
      <div>
        <div ref={strip} className='screen-lane-strip' tabIndex={0} aria-label={`${row.name} · ${t('screen.items')}`}>
          {items.map(item => <div key={item.id} className={item.kind === 'heading' ? 'screen-card-slot screen-chapter-slot' : 'screen-card-slot'}>{item.kind === 'heading' ? <ChapterDivider item={item} controls={remove(item.id) && <DividerRemove item={item} remove={remove(item.id)!} />} /> : <CompilationCard {...content} item={item} view={row.view} loading={laneNotes.loading} controls={remove(item.id) && <CardRemove title={compilationItemTitle(item, content.notes, content.assets)} remove={remove(item.id)!} />} />}</div>)}
          {laneNotes.error && <p role='alert' className='screen-error'>{laneNotes.error}</p>}
          {laneNotes.loading && <LoadingStatus className='screen-lane-empty'>{t('notes.loading')}</LoadingStatus>}
          <NoteListSentinel hasMore={laneNotes.hasMore} loading={laneNotes.loadingMore} error={laneNotes.error} onLoadMore={laneNotes.loadMore} className='screen-lane-sentinel' ahead />
          {!contentItems(items).length && !laneNotes.loading && (
            <div className='screen-lane-empty'>
              {t(row.kind === 'custom' ? 'screen.emptyCustom' : 'screen.emptyDynamic')}
              {!readOnly && !disabled && (
                <Button onClick={row.kind === 'custom' ? onAdd : handleCreateInLane}>
                  <Plus size={14} />
                  {t(row.kind === 'custom' ? 'screen.addItem' : 'screen.createNoteInLane')}
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
      {drawer && <BookDrawer kind='list' container={drawer} title={row.name} count={count} controls={listControls(() => setDrawer(null))} {...contents} onClose={closeDrawer} />}
      {column && <ColumnContents row={row} notebooks={content.notebooks} controls={listControls()} {...contents} />}
    </section>
  );
}
