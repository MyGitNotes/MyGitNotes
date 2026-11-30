import { Tooltip } from './Tooltip.js';
import { Fragment, type HTMLAttributes, type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { useDroppable } from '@dnd-kit/core';
import { horizontalListSortingStrategy, SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Plus, X } from 'lucide-react';
import { type CompilationHeadingItem, type CompilationItem, type CompilationRow, contentItems } from '@mygitnotes/core/compilation';
import { type NotebookFacets, noteRefKey } from '@mygitnotes/core/note-query';
import type { FolderItem, NotebookConfig } from '../lib/types.js';
import { useLaneNotes } from '../lib/compilation-queries.js';
import type { StudyController } from '../lib/use-study-workspace.js';
import { compilationRowItems, studyRowItems } from '../lib/compilation-content.js';
import { dragChapters } from '../lib/compilation-drag.js';
import { type Movable, type MoveAxis, moveShortcuts, moveStep, moveTarget, useCompilationMove, useKeptFocus } from '../lib/compilation-move.js';
import { useTranslation } from '../lib/i18n/index.js';
import { Button } from './Button.js';
import { CompilationHeader, shownView } from './CompilationHeader.js';
import { type CompilationListActions, CompilationListControls } from './CompilationListControls.js';
import { BookDrawer, ListButton } from './BookDrawer.js';
import { listEntries } from '../lib/compilation-list-entries.js';
import { CompilationCard, type CompilationContentProps, compilationItemTitle, noteCardHtml } from './CompilationCard.js';
import { useIdleWork } from '../lib/idle-work.js';
import { RENDERED_NOTE_LIMIT } from '../lib/rendered-note-cache.js';
import { NoteListSentinel } from './NoteListSentinel.js';
import { useAltWheelHorizontalScroll } from '../lib/use-alt-wheel-horizontal-scroll.js';
import { useHoldScroll } from '../lib/use-hold-scroll.js';
import { useLaneOrientation } from '../lib/use-lane-orientation.js';
import { LoadingStatus } from './LoadingStatus.js';
import { InsertEnd, InsertGap } from './CompilationInsert.js';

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

/** Moves a card or divider one place with Alt and the arrows along the lane's axis, through the drop's reorder. */
interface LaneMove {
  axis: MoveAxis;
  order: readonly Movable[];
  titles: ReadonlyMap<string, string>;
  keep: (element: HTMLElement) => void;
}

function useMoveByKey(id: string, title: string, lane: LaneMove, enabled: boolean) {
  const move = useCompilationMove();
  if (!enabled || !move) return undefined;
  return {
    shortcuts: moveShortcuts(lane.axis),
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      const step = moveStep(event, lane.axis);
      if (!step) return;
      event.preventDefault();
      const target = moveTarget(lane.order, id, step);
      if (!target) return;
      if (document.activeElement instanceof HTMLElement) lane.keep(document.activeElement);
      move({ id, target: target.id, title, targetTitle: lane.titles.get(target.id) ?? target.id, after: step > 0 });
    },
  };
}

function MovableCard({ item, row, dragDisabled, chapterId, remove, lane, loading, ...content }: CompilationContentProps & { item: CompilationItem; row: CompilationRow; dragDisabled: boolean; chapterId?: string; remove?: () => void; lane: LaneMove; loading: boolean; }) {
  const { t } = useTranslation();
  const canDrag = !dragDisabled;
  const title = compilationItemTitle(item, content.notes, content.assets);
  const sort = useSortable({ id: item.id, disabled: { draggable: !canDrag, droppable: !canDrag }, data: { chapterId, title } });
  const keys = useMoveByKey(item.id, title, lane, canDrag);
  /* eslint-disable react/refs -- dnd-kit sortable bindings are callback refs and render state, forwarded to the card and its header. */
  return (
    <div ref={sort.setNodeRef} className='screen-card-slot' data-dragging={sort.isDragging || undefined} style={{ transform: CSS.Transform.toString(sort.transform), transition: sort.transition, opacity: sort.isDragging ? .3 : undefined }}>
      <CompilationCard
        {...content}
        item={item}
        view={row.view}
        loading={loading}
        drag={canDrag ? { ref: sort.setActivatorNodeRef, listeners: sort.listeners, ...keys } : undefined}
        controls={remove && (
          <Button type='button' size='icon' className='screen-remove' aria-label={`${t('screen.unpin')}: ${title}`} onClick={remove}>
            <X size={12} />
          </Button>
        )}
      />
    </div>
  );
  /* eslint-enable react/refs */
}

/** A chapter heading in the strip: a narrow full-height column beside the cards, a header row when they list top to bottom. It names nothing to open. */
function ChapterDivider({ item, controls, ...props }: HTMLAttributes<HTMLDivElement> & { item: CompilationHeadingItem; controls?: ReactNode; }) {
  return (
    <div {...props} className='screen-chapter-divider' data-screen-heading={item.id}>
      {controls}
      <Tooltip label={item.title}>
        <h4 className='screen-chapter-title'>{item.title}</h4>
      </Tooltip>
    </div>
  );
}

/** A custom divider moves alone, dragged by itself, shifting the chapter boundary. Removing it removes only the heading. */
function MovableDivider({ item, dragDisabled, remove, lane }: { item: CompilationHeadingItem; dragDisabled: boolean; remove?: () => void; lane: LaneMove; }) {
  const { t } = useTranslation();
  const sort = useSortable({ id: item.id, disabled: { draggable: dragDisabled, droppable: dragDisabled }, data: { title: item.title } });
  const keys = useMoveByKey(item.id, item.title, lane, !dragDisabled);
  /* eslint-disable react/refs -- dnd-kit sortable bindings are callback refs and render state, forwarded to the divider. */
  return (
    <div ref={sort.setNodeRef} className='screen-card-slot screen-chapter-slot' data-dragging={sort.isDragging || undefined} style={{ transform: CSS.Transform.toString(sort.transform), transition: sort.transition, opacity: sort.isDragging ? .3 : undefined }}>
      <ChapterDivider
        item={item}
        {...!dragDisabled && { ...sort.listeners, 'role': 'group', 'tabIndex': 0, 'aria-label': `${t('compilation.moveChapter')}: ${item.title}`, 'aria-keyshortcuts': keys?.shortcuts, 'onKeyDown': keys?.onKeyDown, 'data-drag': '' }}
        controls={remove && (
          <span className='screen-chapter-controls'>
            <Tooltip label={t('compilation.removeChapter')}>
              <Button type='button' size='icon' className='screen-remove' aria-label={`${t('compilation.removeChapter')}: ${item.title}`} onClick={remove}>
                <X size={12} />
              </Button>
            </Tooltip>
          </span>
        )}
      />
    </div>
  );
  /* eslint-enable react/refs */
}

export function CompilationLane({ row, nesting, dragDisabled, disabled, study, facets, notebooks, assets, folders = [], onOpen, onStudyChange, onView, onSort, onEditOrder, onRename, onAdd, onRemove, onCreateNote, onArrange, readOnly, menu, trailing }: Omit<CompilationContentProps, 'notes'> & Omit<CompilationListActions, 'onCreateInSource'> & { /** The compilation's ⋯, and the lone pane's controls for the header. */ menu?: ReactNode; trailing?: ReactNode; facets?: Record<string, NotebookFacets>; /** Names and orders the chapters of a dynamic compilation grouped by folder. */ folders?: FolderItem[]; row: CompilationRow; dragDisabled?: boolean; disabled: boolean; study: StudyController; readOnly?: boolean; onView?: (view: CompilationRow['view']) => void; onRemove?: (id: string) => void; onRename?: () => void; onCreateNote?: (context?: { notebookId?: string; folder?: string; tag?: string; }) => void; }) {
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
  const canDrag = editable && !row.study?.status && !dragDisabled;
  const custom = row.kind === 'custom';
  const chapters = dragChapters(items, !custom && row.group === 'folder');
  const drop = useDroppable({ id: `lane:${row.id}`, disabled: !canDrag || !custom, data: { empty: custom && !row.items.length } });
  const remove = (id: string) => editable && custom && !row.study?.status && onRemove ? () => onRemove(id) : undefined;
  // A narrow compilation lists its cards top to bottom: nothing scrolls sideways, and cards sort along the column.
  const vertical = useLaneOrientation(host) === 'vertical';
  useAltWheelHorizontalScroll(host, strip, undefined, !vertical);
  // A keyboard move goes one place along the movable items: a dynamic lane's folder headings stay put.
  const order: Movable[] = canDrag ? items.filter(item => custom || item.kind !== 'heading').map(item => ({ id: item.id, chapterId: chapters.get(item.id) })) : [];
  const keep = useKeptFocus(items.map(item => item.id).join('\n'));
  const laneMove: LaneMove = { axis: vertical ? 'vertical' : 'horizontal', order, titles: new Map(items.map(item => [item.id, compilationItemTitle(item, content.notes, content.assets)])), keep };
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
  return (
    <section id={`screen-lane-${row.id}`} ref={host} data-orientation={vertical ? 'vertical' : 'horizontal'} className={`screen-lane screen-view-${view} ${row.kind === 'dynamic' ? 'screen-lane-dynamic' : ''}`} aria-label={row.name}>
      <CompilationHeader row={row} count={count} disabled={disabled} readOnly={readOnly} onView={onView} onRename={onRename} menu={menu} trailing={trailing} listButton={<ListButton kind='list' compact buttonRef={opener} expanded={Boolean(drawer)} onClick={() => setDrawer(host.current)} />} scrollButton={vertical ? undefined : scrollButton} />
      <div ref={readOnly ? undefined : drop.setNodeRef} className={!readOnly && drop.isOver ? 'screen-drop-target' : ''}>
        <div ref={strip} className='screen-lane-strip' tabIndex={0} aria-label={`${row.name} · ${t('screen.items')}`}>
          <SortableContext items={items.map(item => item.id)} strategy={vertical ? verticalListSortingStrategy : horizontalListSortingStrategy}>
            {/* An insertion line between neighbouring cards and dividers, along the lane's axis. */}
            {items.map((item, index) => (
              <Fragment key={item.id}>
                {index > 0 && <InsertGap at={{ before: item.id }} axis={vertical ? 'vertical' : 'horizontal'} />}
                {item.kind === 'heading'
                  ? custom ? <MovableDivider item={item} dragDisabled={!canDrag} remove={remove(item.id)} lane={laneMove} /> : (
                    <div className='screen-card-slot screen-chapter-slot'>
                      <ChapterDivider item={item} />
                    </div>
                  )
                  : <MovableCard {...content} item={item} row={row} dragDisabled={!canDrag} chapterId={chapters.get(item.id)} remove={remove(item.id)} lane={laneMove} loading={laneNotes.loading} />}
              </Fragment>
            ))}
          </SortableContext>
          {items.length > 0 && !laneNotes.loading && <InsertEnd place='lane' />}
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
      {drawer && <BookDrawer kind='list' container={drawer} title={row.name} count={count} controls={<CompilationListControls row={row} disabled={disabled} readOnly={readOnly} notebooks={content.notebooks} facets={facets} onAction={() => setDrawer(null)} onStudyChange={onStudyChange} onSort={onSort} onEditOrder={onEditOrder} onArrange={onArrange} onAdd={onAdd} onCreateInSource={handleCreateInLane} />} entries={listEntries(items, content.notes, content.assets)} active={null} hasMore={laneNotes.hasMore} loadingMore={laneNotes.loadingMore} onLoadMore={laneNotes.loadMore} onJump={reveal} onClose={closeDrawer} />}
    </section>
  );
}
