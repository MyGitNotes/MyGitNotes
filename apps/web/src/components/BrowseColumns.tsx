import './browse-columns.css';
import { type ReactNode, useId, useLayoutEffect, useRef, useState } from 'react';
import type { BrowsePresentation, SidebarStage } from '../lib/browse-columns.js';
import { useTranslation } from '../lib/i18n/index.js';
import { KanbanFocusSplit } from './KanbanFocusSplit.js';

export const SIDEBAR_ID = 'browse-sidebar';
export const LIST_COLUMN_ID = 'browse-list';

export interface BrowseColumnsProps {
  /** The whole sidebar is hidden. */
  collapsed: boolean;
  /** The note list is the sidebar's second stage (`notesStageAvailable`); else it is the main content, the table or the board. */
  available: boolean;
  /** The stage the sidebar shows; the folders wherever the list is not a stage of it. */
  stage: SidebarStage;
  /** The folders show only under a note being dragged from the list, which stays drawn so the drag goes on. */
  peeking: boolean;
  presentation: BrowsePresentation;
  /** The board takes the whole width unless there is a note in the Focus. */
  focusOpen: boolean;
  /** The search and the folders (`NotebookColumn`). */
  sidebar: ReactNode;
  /** The note list (`NoteListColumn`). */
  list: ReactNode;
  /** The Focus. */
  note: ReactNode;
  /** At the note column's left edge while the sidebar is collapsed: the list's notes. */
  restore?: ReactNode;
  /** At the note column's top left while the board stands beside it: what folds the board into the list. */
  fold?: ReactNode;
}

/** Whether `element` no longer takes focus where it is: removed from the page, or inside a part that is hidden. */
const lost = (element: Element | null) => !element || !element.isConnected || Boolean(element.closest('[hidden], [inert]'));

/**
 * The Notes page: the sidebar, the note list and the note. Their elements stay the same whatever the person opens, closes, switches or
 * collapses; only their content and their place in the grid follow (browse-columns.css). The sidebar shows one stage at a time, the folders or
 * the note list over them; a stage that does not show stays laid out, so the list keeps its scroll, but out of reach. When the focused control
 * goes, the keyboard moves to its counterpart: the back button or the chosen folder, and the header's button when the sidebar collapses.
 */
export function BrowseColumns({ collapsed, available, stage, peeking, presentation, focusOpen, sidebar, list, note, restore, fold }: BrowseColumnsProps): JSX.Element {
  const { t } = useTranslation();
  const root = useRef<HTMLDivElement | null>(null);
  const focused = useRef<Element | null>(null);
  const focusId = useId();
  // Folded beside the Focus, the board is the list's status list and the page behaves as for the list.
  const board = presentation === 'kanban' && !available;
  const split = board && focusOpen;
  const browsing = presentation === 'list' && !available;
  // Only a change of stage in an open sidebar slides: a note opening, a view changing or the sidebar coming back shows its stage at once.
  const [shown, setShown] = useState({ available, stage, collapsed });
  const [slide, setSlide] = useState(false);
  if (shown.available !== available || shown.stage !== stage || shown.collapsed !== collapsed) {
    setShown({ available, stage, collapsed });
    setSlide(shown.available && available && !shown.collapsed && !collapsed && shown.stage !== stage);
  }
  useLayoutEffect(() => {
    const was = focused.current;
    const page = root.current;
    if (!was || !lost(was) || !page) return;
    focused.current = null;
    // The person moved on to something else meanwhile.
    if (document.activeElement && document.activeElement !== was && document.activeElement !== document.body) return;
    const find = (selector: string) => page.querySelector<HTMLElement>(selector);
    const toggle = document.querySelector<HTMLElement>('[data-sidebar-toggle]');
    const counterparts = collapsed ? [toggle] : [stage === 'notes' ? find('[data-stage-back]') : null, split ? find('[data-board-fold]') : null, find('.browse-stage-folders .nav-tree-entry[aria-current="location"]'), find('.browse-search input'), toggle];
    counterparts.find(element => !lost(element))?.focus();
  }, [collapsed, available, stage, split]);
  const listHidden = available && (collapsed || (stage === 'folders' && !peeking));
  return (
    <div
      ref={root}
      className='browse-columns'
      data-collapsed={collapsed || undefined}
      data-list={available ? 'sidebar' : 'main'}
      data-stage={stage}
      data-browsing={browsing || undefined}
      data-slide={slide || undefined}
      onFocus={event => {
        focused.current = event.target;
      }}
      onBlur={event => {
        if (!event.relatedTarget || !root.current?.contains(event.relatedTarget as Node)) focused.current = event.relatedTarget ? null : focused.current;
      }}
    >
      <aside id={SIDEBAR_ID} className='browse-column browse-column-sidebar' aria-label={t('browse.sidebar')} {...(collapsed ? { inert: '' } : {})}>{sidebar}</aside>
      <KanbanFocusSplit board={board} split={split} focusId={focusId} list={<section id={LIST_COLUMN_ID} className='browse-column browse-column-list' aria-label={t('browse.listColumn')} data-peek={peeking || undefined} {...(listHidden ? { inert: '' } : {})}>{list}</section>} focus={<div id={focusId} className='browse-column browse-column-note' hidden={browsing || (board && !split)}>{collapsed && available && restore && <div className='browse-column-restore'>{restore}</div>}{split && fold && <div className='browse-column-restore'>{fold}</div>}{(!board || split) && <div className='browse-column-note-body'>{note}</div>}</div>} />
    </div>
  );
}
