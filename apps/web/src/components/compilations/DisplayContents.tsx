import type { ReactNode } from 'react';
import type { CompilationItem, CompilationRow } from '@mygitnotes/core/compilation';
import type { NoteListItem } from '@mygitnotes/core/note-query';
import { allChapters, bookChapters, bookEntries } from '../../lib/book-chapters.js';
import { contentsDragItems, contentsRemovable } from '../../lib/book-contents.js';
import type { NotebookConfig } from '../../lib/types.js';
import type { CompilationAsset } from '../CompilationCard.js';
import { ColumnContents } from './ColumnContents.js';

const NO_SECTIONS = new Map();

export interface DisplayContentsProps {
  row: CompilationRow;
  /** The display's items, in its order. */
  items: readonly CompilationItem[];
  notes: readonly NoteListItem[];
  assets: readonly CompilationAsset[];
  notebooks: readonly NotebookConfig[];
  /** The members are still being read: a note not found yet is not missing. */
  loading: boolean;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
  /** The list's controls (status, sort, add, the list ⋯), over the rows. */
  controls: ReactNode;
  /** Whether the order can be changed now: a writable compilation, not busy. */
  movable: boolean;
  /** Goes to the item in the display: the 卡片盒 scrolls to its card, the board centres and selects it. */
  onReveal: (item: CompilationItem) => void;
  /** Opens an item as its card does: a folder's row opens the Notes page on it. */
  onOpen: (item: CompilationItem) => void;
  /** Removes an item or a chapter heading from a writable custom compilation; absent where nothing may be removed now. */
  onRemove?: (id: string) => void;
}

/**
 * The 合輯 page's contents column for a display with no book body (the 卡片盒, the board): the book's contents of the same items, its
 * chapters and items, reordered by drag or Alt+arrows, added to from 「＋ 新增一節」 (its new chapter titled in the column) and removed
 * from by a row's 從合輯移除.
 */
export function DisplayContents({ row, items, notes, assets, notebooks, loading, movable, onReveal, onOpen, onRemove, ...contents }: DisplayContentsProps) {
  const chapters = bookChapters(items, [...notes], [...assets], loading, notebooks);
  const every = allChapters(chapters);
  const jump = (anchor: string) => {
    const chapter = every.find(candidate => candidate.anchor === anchor);
    if (!chapter) return;
    if (chapter.kind === 'folder') onOpen(chapter.item);
    else onReveal(chapter.item);
  };
  return <ColumnContents {...contents} row={row} notebooks={notebooks} entries={bookEntries(chapters, NO_SECTIONS)} dragItems={contentsDragItems(row, items, chapters, movable)} active={null} chapterTitle removable={contentsRemovable(row, chapters, Boolean(onRemove))} onRemove={onRemove} onJump={jump} />;
}
