import type { CompilationItem, CompilationRow } from '@mygitnotes/core/compilation';
import type { NoteListItem } from '@mygitnotes/core/note-query';
import type { CompilationAsset } from '../components/CompilationCard.js';
import { allChapters, type BookChapter, bookChapters, bookEntries, type BookEntry } from './book-chapters.js';
import type { NotebookConfig } from './types.js';
import { dragChapters } from './compilation-drag.js';

/** A row of the contents that moves: the item it moves, and for a dynamic compilation grouped by folder the chapter it stays in. */
export interface ContentsDragItem {
  id: string;
  chapterId?: string;
}

/**
 * The rows of the contents that move, by anchor, while the compilation can be reordered (`movable`, and no status filter): every chapter
 * and every item under a chapter heading, except a dynamic compilation's derived folder chapters and the entry that edits (`editing`).
 * Undefined while nothing moves.
 */
export function contentsDragItems(row: CompilationRow, items: readonly CompilationItem[], chapters: readonly BookChapter[], movable: boolean, editing: string | null = null): ReadonlyMap<string, ContentsDragItem> | undefined {
  if (!movable || row.study?.status) return undefined;
  const grouped = row.kind === 'dynamic' && row.group === 'folder';
  const chapterOf = dragChapters(items, grouped);
  return new Map(allChapters(chapters).flatMap(({ id, anchor, kind }) => (grouped && kind === 'heading') || editing === anchor || editing?.startsWith(`${anchor}/`) ? [] : [[anchor, { id, chapterId: chapterOf.get(id) }] as const]));
}

/**
 * The rows of the contents a reader may remove from a writable custom compilation (`writable`), by anchor: every item and chapter heading
 * the file lists (a heading goes alone, its items stay), not a folder's notes. None under a status filter, which shows only some items.
 */
export function contentsRemovable(row: CompilationRow, chapters: readonly BookChapter[], writable: boolean): ReadonlyMap<string, string> | undefined {
  if (!writable || row.kind !== 'custom' || row.study?.status) return undefined;
  return new Map(allChapters(chapters).map(chapter => [chapter.anchor, chapter.id] as const));
}

const NO_SECTIONS: ReadonlyMap<string, readonly BookEntry[]> = new Map();

export interface DisplayContentsParams {
  row: CompilationRow;
  /** The display's items, in its order. */
  items: readonly CompilationItem[];
  notes: readonly NoteListItem[];
  assets: readonly CompilationAsset[];
  notebooks: readonly NotebookConfig[];
  /** The members are still being read: a note not found yet is not missing. */
  loading: boolean;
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
 * The book contents of a display with no book body (the 卡片盒, the board), wherever its list shows (the 合輯 page's contents column, a
 * Focus pane's list drawer): its chapters and items, one row each (a compilation item stays one row, never expanded), reordered by drag
 * or Alt+arrows, added to from 「＋ 新增一節」 (a new chapter titled in the list) and removed from by a row's 從合輯移除. A row goes to its
 * item in the display; a folder's opens it.
 */
export function displayContents({ row, items, notes, assets, notebooks, loading, movable, onReveal, onOpen, onRemove }: DisplayContentsParams) {
  const chapters = bookChapters(items, [...notes], [...assets], loading, notebooks);
  const every = allChapters(chapters);
  const onJump = (anchor: string) => {
    const chapter = every.find(candidate => candidate.anchor === anchor);
    if (!chapter) return;
    if (chapter.kind === 'folder') onOpen(chapter.item);
    else onReveal(chapter.item);
  };
  return { entries: bookEntries(chapters, NO_SECTIONS), dragItems: contentsDragItems(row, items, chapters, movable), active: null, chapterTitle: true, removable: contentsRemovable(row, chapters, Boolean(onRemove)), onRemove, onJump };
}
