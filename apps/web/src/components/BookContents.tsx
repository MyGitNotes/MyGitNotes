import { Tooltip } from './Tooltip.js';
import { type KeyboardEvent, type ReactNode, useEffect, useRef } from 'react';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { AlertCircle, CornerDownRight, MoreHorizontal, X } from 'lucide-react';
import type { BookEntry } from '../lib/book-chapters.js';
import type { ContentsDragItem } from '../lib/book-contents.js';
import { moveShortcuts, moveStep, moveTarget, useCompilationMove, useKeptFocus } from '../lib/compilation-move.js';
import { useTranslation } from '../lib/i18n/index.js';
import { useOptionalCompilationActions } from '../lib/compilation-actions.js';
import { useLiveLock } from './live/live-drafts.js';
import { NoteStatusSelect } from './NoteStatusSelect.js';
import { Button } from './Button.js';
import { InsertEnd } from './CompilationInsert.js';

export interface BookContentsProps {
  entries: readonly BookEntry[];
  /** A contents anchor maps to an item only when that row can move; folder note sections have no item of their own. */
  dragItems?: ReadonlyMap<string, ContentsDragItem>;
  /** The anchor of the entry in view. */
  active: string | null;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
  onJump: (anchor: string) => void;
  /** Whether the list ends with 「＋ 新增一節」; a whiteboard's list has no body to put a new section in. */
  addRow?: boolean;
  /** The 「＋ 新增一節」 row titles a chapter added at the end itself, where no book body beside the list does. */
  chapterTitle?: boolean;
  /** The rows that may leave the compilation, by anchor, naming the item each removes; `onRemove` removes it. */
  removable?: ReadonlyMap<string, string>;
  onRemove?: (id: string) => void;
  /** The note rows whose ⋯ offers 接續這張卡, by anchor, naming the item each continues; `refused` says why it is disabled. */
  continuing?: { items: ReadonlyMap<string, string>; run: (id: string, title: string) => void; refused?: string; };
}

/** A note row's ⋯: 接續這張卡, which writes a card right after the row's note, or why the compilation takes none now. */
function RowMenu({ title, refused, onContinue }: { title: string; refused?: string; onContinue: () => void; }) {
  const { t } = useTranslation();
  const label = t('continue.rowMenu', { title });
  return (
    <DropdownMenu.Root modal={false}>
      <Tooltip label={label}>
        <DropdownMenu.Trigger className='ui-icon-button compilation-book-row-menu' aria-label={label}>
          <MoreHorizontal size={14} aria-hidden='true' />
        </DropdownMenu.Trigger>
      </Tooltip>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className='focus-menu compilation-insert-menu' align='end' sideOffset={4} collisionPadding={8} onEscapeKeyDown={event => event.stopPropagation()}>
          <DropdownMenu.Item disabled={Boolean(refused)} onSelect={onContinue}>
            <CornerDownRight size={14} aria-hidden='true' />
            <span className='compilation-insert-choice'>
              <span>{t('continue.action')}</span>
              {refused && <small>{refused}</small>}
            </span>
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** A movable row and the plain rows it carries: a folder's note sections move with their folder. */
interface ContentsGroup {
  entry: BookEntry;
  dragItem?: ContentsDragItem;
  sections: BookEntry[];
}

function contentsGroups(entries: readonly BookEntry[], dragItems: ReadonlyMap<string, ContentsDragItem> | undefined): ContentsGroup[] {
  const groups: ContentsGroup[] = [];
  for (const entry of entries) {
    const owner = groups.at(-1);
    if (owner?.dragItem && entry.anchor.startsWith(`${owner.entry.anchor}/`)) owner.sections.push(entry);
    else groups.push({ entry, dragItem: dragItems?.get(entry.anchor), sections: [] });
  }
  return groups;
}

/**
 * The contents keep the entry in view visible. Each entry jumps to its section; an orderable entry is dragged by its
 * whole row once the pointer moves (a long press on touch), or moved one place with Alt+Up/Down.
 */
export function BookContents({ entries, dragItems, active, hasMore, loadingMore, onLoadMore, onJump, addRow = true, chapterTitle = false, removable, onRemove, continuing }: BookContentsProps) {
  const { t } = useTranslation();
  const actions = useOptionalCompilationActions();
  const liveLock = useLiveLock();
  const nav = useRef<HTMLElement>(null);
  const move = useCompilationMove();
  const order = dragItems ? [...dragItems.values()] : [];
  const keep = useKeptFocus(order.map(item => item.id).join('\n'));
  // The list scrolls itself, not the page, to keep the highlighted entry visible.
  useEffect(() => {
    const list = nav.current;
    const current = list?.querySelector<HTMLElement>('[aria-current="location"]');
    if (!list || !current) return;
    const bounds = list.getBoundingClientRect(), entry = current.getBoundingClientRect();
    if (entry.top < bounds.top) list.scrollTop -= bounds.top - entry.top;
    else if (entry.bottom > bounds.bottom) list.scrollTop += entry.bottom - bounds.bottom;
  }, [active]);
  const titles = new Map(entries.flatMap(entry => {
    const item = dragItems?.get(entry.anchor);
    return item ? [[item.id, entry.title] as const] : [];
  }));
  const moveByKey = (event: KeyboardEvent<HTMLElement>, item: ContentsDragItem) => {
    const step = moveStep(event, 'vertical');
    if (!step || !move) return;
    event.preventDefault();
    const target = moveTarget(order, item.id, step);
    if (!target) return;
    keep(event.currentTarget);
    move({ id: item.id, target: target.id, title: titles.get(item.id) ?? item.id, targetTitle: titles.get(target.id) ?? target.id, after: step > 0 });
  };
  const jump = (entry: BookEntry, item?: ContentsDragItem) => {
    const removed = onRemove && removable?.get(entry.anchor);
    const { note } = entry, status = actions?.noteStatus;
    const continued = continuing?.items.get(entry.anchor);
    // A heading leaves alone, its items staying in the chapter before; an item leaves the compilation, its note staying where it is.
    const removeLabel = `${t(entry.heading ? 'compilation.removeChapter' : 'compilation.removeItem')}: ${entry.title}`;
    return (
      <>
        {/* A note's row leads with its status, the notes list's own control: the dot, which opens the menu that sets it. */}
        {note && <NoteStatusSelect unreadable={note.frontmatterInvalid} dotOnly statuses={[...status?.statuses(note.notebookId) ?? []]} status={note.status} readOnly={!status || !actions?.canWrite(note.notebookId)} lockedReason={liveLock(note, 'other')} label={t('notes.statusFor', { title: entry.title })} onChange={value => void status?.update(note, value)} />}
        <Tooltip label={entry.title}>
          <button type='button' className='compilation-book-jump' aria-current={entry.anchor === active ? 'location' : undefined} aria-keyshortcuts={item && move ? moveShortcuts('vertical') : undefined} onClick={() => onJump(entry.anchor)} onKeyDown={item ? event => moveByKey(event, item) : undefined}>
            <span>{entry.title}</span>
            {entry.missing && <AlertCircle size={13} role='img' aria-label={t('screen.missing')} />}
          </button>
        </Tooltip>
        {continued && continuing && <RowMenu title={entry.title} refused={continuing.refused} onContinue={() => continuing.run(continued, entry.title)} />}
        {removed && (
          <Tooltip label={removeLabel}>
            <button type='button' className='ui-icon-button compilation-book-remove' aria-label={removeLabel} onClick={() => onRemove(removed)}>
              <X size={14} aria-hidden='true' />
            </button>
          </Tooltip>
        )}
      </>
    );
  };
  return (
    <nav ref={nav} className='compilation-book-contents' aria-label={t('book.contents')}>
      <SortableContext items={order.map(item => item.id)} strategy={verticalListSortingStrategy}>
        <ol>{contentsGroups(entries, dragItems).map(({ entry, dragItem, sections }) => dragItem ? <SortableContentsRow key={entry.anchor} entry={entry} dragItem={dragItem} sections={sections} render={jump} /> : <li key={entry.anchor} data-level={entry.level} data-heading={entry.heading || undefined}>{jump(entry)}</li>)}</ol>
      </SortableContext>
      {hasMore && <Button type='button' className='compilation-book-load-more' disabled={loadingMore} onClick={onLoadMore}>{t('book.loadMore')}</Button>}
      {addRow && <InsertEnd place='contents' titled={chapterTitle} />}
    </nav>
  );
}

/** The whole row is the drag activator; rows shift to open the gap, and a folder's note sections travel with their row. */
function SortableContentsRow({ entry, dragItem, sections, render }: { entry: BookEntry; dragItem: ContentsDragItem; sections: readonly BookEntry[]; render: (entry: BookEntry, item?: ContentsDragItem) => ReactNode; }) {
  const { id, chapterId } = dragItem;
  const sort = useSortable({ id, data: { chapterId, title: entry.title } });
  const style = { transform: CSS.Translate.toString(sort.transform), transition: sort.transition };
  const dragging = sort.isDragging || undefined;
  /* eslint-disable react/refs -- dnd-kit exposes callback refs and render state, not values read from refs. */
  return (
    <>
      <li ref={sort.setNodeRef} {...sort.listeners} className='compilation-book-movable' style={style} data-level={entry.level} data-heading={entry.heading || undefined} data-dragging={dragging}>{render(entry, dragItem)}</li>
      {sections.map(section => <li key={section.anchor} style={style} data-level={section.level} data-dragging={dragging}>{render(section)}</li>)}
    </>
  );
  /* eslint-enable react/refs */
}
