import { Tooltip } from './Tooltip.js';
import { Fragment, type HTMLAttributes, type KeyboardEvent, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useDroppable } from '@dnd-kit/core';
import { horizontalListSortingStrategy, SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Plus, X } from 'lucide-react';
import { type CompilationHeadingItem, type CompilationItem, type CompilationRow, type CompilationSort, contentItems } from '@mygitnotes/core/compilation';
import type { NotebookFacets } from '@mygitnotes/core/note-query';
import type { FolderItem, NotebookConfig } from '../lib/types.js';
import { useCompilationEditingContext, useHeldNotes, useHeldOrder } from '../lib/compilation-editing.js';
import { useLaneNotes } from '../lib/compilation-queries.js';
import { InlineToolbarContext, useCompilationPaneActions, useModesClaim } from '../lib/inline-toolbar.js';
import { useSlotInView } from '../lib/near-viewport.js';
import type { StudyController } from '../lib/use-study-workspace.js';
import { compilationRowItems, studyRowItems } from '../lib/compilation-content.js';
import { dragChapters } from '../lib/compilation-drag.js';
import { type Movable, type MoveAxis, moveShortcuts, moveStep, moveTarget, useCompilationMove, useKeptFocus } from '../lib/compilation-move.js';
import { useTranslation } from '../lib/i18n/index.js';
import { Button } from './Button.js';
import { CompilationHeader, shownView } from './CompilationHeader.js';
import { CompilationCard, type CompilationContentProps, compilationItemTitle } from './CompilationCard.js';
import { NoteListSentinel } from './NoteListSentinel.js';
import { useAltWheelHorizontalScroll } from '../lib/use-alt-wheel-horizontal-scroll.js';
import { useHoldScroll } from '../lib/use-hold-scroll.js';
import { useLaneOrientation } from '../lib/use-lane-orientation.js';
import { LoadingStatus } from './LoadingStatus.js';
import { InsertEnd, InsertGap } from './CompilationInsert.js';

export { compilationViewTabs } from './CompilationHeader.js';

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

function MovableCard({ item, row, dragDisabled, chapterId, editable, remove, lane, ...content }: CompilationContentProps & { item: CompilationItem; row: CompilationRow; dragDisabled: boolean; chapterId?: string; /** Whether its note can edit in place. */ editable: boolean; remove?: () => void; lane: LaneMove; }) {
  const { t } = useTranslation();
  // A card that edits stays out of the sortable list, so a drag cannot start from inside its editor (E12).
  const editing = useCompilationEditingContext().editing?.slot === item.id;
  const canDrag = !dragDisabled && !editing;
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
        writable={editable}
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

export function CompilationLane({ row, dragDisabled, disabled, study, facets, notebooks, assets, folders = [], onOpen, onStudy, onStudyChange, onView, onSort, onEditOrder, onRename, onAdd, onRemove, onCreateNote, onArrange, readOnly, extra }: Omit<CompilationContentProps, 'notes'> & { extra?: ReactNode; facets?: Record<string, NotebookFacets>; /** Names and orders the chapters of a dynamic compilation grouped by folder. */ folders?: FolderItem[]; row: CompilationRow; dragDisabled?: boolean; disabled: boolean; study: StudyController; readOnly?: boolean; onStudy?: () => void; onView?: (view: CompilationRow['view']) => void; onAdd?: () => void; onRemove?: (id: string) => void; onSort?: (sort: CompilationSort) => void; onEditOrder?: () => void; onArrange?: () => void; onRename?: () => void; onStudyChange?: (study: NonNullable<CompilationRow['study']>) => void; onCreateNote?: (context?: { notebookId?: string; folder?: string; tag?: string; }) => void; }) {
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
  // While a card edits, its autosaves must not move or drop anything: the notes keep the copies they had (a note that leaves the loaded page stays a note card), the items their order (E11).
  const notes = useHeldNotes(laneNotes.notes);
  const content: CompilationContentProps = { notebooks, assets, onOpen, notes };
  const ordinaryRow = { ...row, study: { ...row.study, filter: 'all' as const, dueFirst: false } };
  const items = useHeldOrder(studyRowItems(compilationRowItems(row, content.notes, content.assets, content.notebooks, folders), ordinaryRow, content.notes, study.study, clock));
  const editable = !readOnly && !disabled;
  const canDrag = editable && !row.study?.status && !dragDisabled;
  const custom = row.kind === 'custom';
  const chapters = dragChapters(items, !custom && row.group === 'folder');
  const drop = useDroppable({ id: `lane:${row.id}`, disabled: !canDrag || !custom, data: { empty: custom && !row.items.length } });
  const remove = (id: string) => editable && custom && !row.study?.status && onRemove ? () => onRemove(id) : undefined;
  // A narrow compilation lists its cards top to bottom: nothing scrolls sideways, and cards sort along the column.
  const vertical = useLaneOrientation(host) === 'vertical';
  useAltWheelHorizontalScroll(host, strip, undefined, !vertical);
  // Crossing the width threshold only changes CSS and the sorting strategy, so a card that edits keeps its editor and unsaved text; it is scrolled back into view (L7).
  const { everyEditor, editing, focused } = useCompilationEditingContext();
  const editingSlot = editing?.slot;
  // The card a phone edits, or the one that holds focus, which keeps its editor.
  const keptSlot = editingSlot ?? focused?.slot;
  const seenVertical = useRef(vertical);
  useLayoutEffect(() => {
    if (seenVertical.current === vertical) return;
    seenVertical.current = vertical;
    const card = [...strip.current?.querySelectorAll<HTMLElement>('[data-screen-item]') ?? []].find(element => element.dataset.screenItem === keptSlot);
    card?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [vertical, keptSlot]);
  // A keyboard move goes one place along the movable items: a dynamic lane's folder headings stay put, and an editing card is out of the order (E12).
  const order: Movable[] = canDrag ? items.filter(item => item.id !== editingSlot && (custom || item.kind !== 'heading')).map(item => ({ id: item.id, chapterId: chapters.get(item.id) })) : [];
  const keep = useKeptFocus(items.map(item => item.id).join('\n'));
  const laneMove: LaneMove = { axis: vertical ? 'vertical' : 'horizontal', order, titles: new Map(items.map(item => [item.id, compilationItemTitle(item, content.notes, content.assets)])), keep };
  const scrollButton = useHoldScroll(strip);
  // One toolbar for every card, at the top of the lane: the card that has or last had focus, else the first in view, puts its editor's toolbar there.
  const [headerTarget, setToolbarTarget] = useState<HTMLElement | null>(null);
  const toolbarTarget = useCompilationPaneActions() ?? headerTarget;
  const [formatTarget, setFormatTarget] = useState<HTMLDivElement | null>(null);
  const [stripElement, setStripElement] = useState<HTMLDivElement | null>(null);
  const inView = useSlotInView(stripElement);
  const { claimModes } = useModesClaim();
  const bound = focused?.slot ?? inView;
  const toolbar = useMemo(() => ({ target: toolbarTarget, formatTarget, bound, claimModes }), [toolbarTarget, formatTarget, bound, claimModes]);
  const handleCreateInLane = () => {
    const context = createLaneNoteContext(row, content.notebooks);
    if (context) onCreateNote?.(context);
  };
  return (
    <section id={`screen-lane-${row.id}`} ref={host} data-orientation={vertical ? 'vertical' : 'horizontal'} className={`screen-lane screen-view-${view} ${row.kind === 'dynamic' ? 'screen-lane-dynamic' : ''}`} aria-label={row.name}>
      <CompilationHeader row={row} count={contentItems(items).length} disabled={disabled} readOnly={readOnly} notebooks={content.notebooks} facets={facets} extra={extra} onStudy={onStudy} onView={onView} onAdd={onAdd} onSort={onSort} onEditOrder={onEditOrder} onArrange={onArrange} onRename={onRename} onStudyChange={onStudyChange} onCreateInSource={handleCreateInLane} scrollButton={vertical ? undefined : scrollButton} noteActions={everyEditor && <div ref={setToolbarTarget} className='focus-pane-note-actions' />} />
      {everyEditor ? <div ref={setFormatTarget} className='note-format-toolbar' /> : <div ref={setToolbarTarget} className='compilation-lane-toolbar' />}
      <div ref={readOnly ? undefined : drop.setNodeRef} className={!readOnly && drop.isOver ? 'screen-drop-target' : ''}>
        <div
          ref={element => {
            strip.current = element;
            setStripElement(element);
          }}
          className='screen-lane-strip'
          tabIndex={0}
          aria-label={`${row.name} · ${t('screen.items')}`}
        >
          <InlineToolbarContext.Provider value={toolbar}>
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
                    : <MovableCard {...content} item={item} row={row} editable={editable} dragDisabled={!canDrag} chapterId={chapters.get(item.id)} remove={remove(item.id)} lane={laneMove} />}
                </Fragment>
              ))}
            </SortableContext>
          </InlineToolbarContext.Provider>
          {items.length > 0 && !laneNotes.loading && <InsertEnd place='lane' />}
          {laneNotes.error && <p role='alert' className='screen-error'>{laneNotes.error}</p>}
          {laneNotes.loading && <LoadingStatus className='screen-lane-empty'>{t('notes.loading')}</LoadingStatus>}
          <NoteListSentinel hasMore={laneNotes.hasMore} loading={laneNotes.loadingMore} error={laneNotes.error} onLoadMore={laneNotes.loadMore} className='screen-lane-sentinel' />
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
    </section>
  );
}
