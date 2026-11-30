import type { CompilationRow } from '@mygitnotes/core/compilation';
import type { NotebookFacets } from '@mygitnotes/core/note-query';
import { compilationRowItems, studyRowItems } from '../../lib/compilation-content.js';
import { listEntries } from '../../lib/compilation-list-entries.js';
import { useLaneNotes } from '../../lib/compilation-queries.js';
import type { FolderItem, NotebookConfig } from '../../lib/types.js';
import type { StudyController } from '../../lib/use-study-workspace.js';
import type { CompilationAsset, CompilationContentProps } from '../CompilationCard.js';
import { createLaneNoteContext } from '../CompilationLane.js';
import { type CompilationListActions, CompilationListControls } from '../CompilationListControls.js';
import { ColumnContents } from './ColumnContents.js';

export interface LaneContentsProps extends Omit<CompilationListActions, 'onCreateInSource'> {
  row: CompilationRow;
  notebooks: NotebookConfig[];
  assets: CompilationAsset[];
  folders: FolderItem[];
  study: StudyController;
  facets?: Record<string, NotebookFacets>;
  disabled: boolean;
  readOnly: boolean;
  /** The element the lane is drawn in, where a row finds its card. */
  display: () => HTMLElement | null;
  /** Opens an item as its card does: a folder's row opens the Notes page on it. */
  onOpen: CompilationContentProps['onOpen'];
  onCreateNote?: (context?: { notebookId?: string; folder?: string; tag?: string; }) => void;
}

/**
 * A lane's list in the 合輯 page's contents column: its items in the lane's order (the rows the lane's own list drawer shows), with the
 * list's controls; a row brings its card into view and gives it the keyboard.
 */
export function LaneContents({ row, notebooks, assets, folders, study, facets, disabled, readOnly, display, onOpen, onCreateNote, ...actions }: LaneContentsProps) {
  // The lane reads the same members, so this list shares its query.
  const laneNotes = useLaneNotes(row, { content: true });
  const ordinaryRow = { ...row, study: { ...row.study, filter: 'all' as const, dueFirst: false } };
  const items = studyRowItems(compilationRowItems(row, laneNotes.notes, assets, notebooks, folders), ordinaryRow, laneNotes.notes, study.study);
  const reveal = (id: string) => {
    const item = items.find(candidate => candidate.id === id);
    if (item?.kind === 'folder') return onOpen(item);
    const root = display();
    const element = [...root?.querySelectorAll<HTMLElement>('[data-screen-item]') ?? []].find(candidate => candidate.dataset.screenItem === id) ?? [...root?.querySelectorAll<HTMLElement>('[data-screen-heading]') ?? []].find(candidate => candidate.dataset.screenHeading === id);
    if (!element) return;
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    element.scrollIntoView?.({ behavior: reduced ? 'auto' : 'smooth', block: 'nearest', inline: 'start' });
    (element.querySelector<HTMLElement>('.screen-card-title') ?? element).focus({ preventScroll: true });
  };
  const createInSource = () => {
    const context = createLaneNoteContext(row, notebooks);
    if (context) onCreateNote?.(context);
  };
  const controls = <CompilationListControls row={row} disabled={disabled} readOnly={readOnly} notebooks={notebooks} facets={facets} {...actions} onCreateInSource={createInSource} />;
  return <ColumnContents row={row} notebooks={notebooks} controls={controls} entries={listEntries(items, laneNotes.notes, assets)} active={null} hasMore={laneNotes.hasMore} loadingMore={laneNotes.loadingMore} onLoadMore={laneNotes.loadMore} onJump={reveal} />;
}
