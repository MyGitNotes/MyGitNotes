import type { CompilationItem, CompilationRow } from '@mygitnotes/core/compilation';
import { allChapters, type BookChapter } from './book-chapters.js';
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
