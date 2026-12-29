import { COMPILATION_SIZES, nestedDisplay } from '@mygitnotes/core/compilation';
import { entryKind, type NoteListItem } from '@mygitnotes/core/note-query';
import { noteUpdatedTime } from '@mygitnotes/core/note-sort';
import type { CompilationDisplay, CompilationsShow } from '../routes.js';

/** One tile of the 合輯 page's list, read from a compilation's listing metadata. */
export interface CompilationTile {
  path: string;
  notebookId: string;
  title: string;
  description?: string;
  /** The default display it opens in: the book (a `focus` arrangement reads as one), the board (the graph it replaces too) or a lane size. */
  display: CompilationDisplay;
  /** Whether the former 白板 page listed it: arranged as a board, or holding board data in any arrangement. */
  board: boolean;
  /** A custom compilation's content items and chapters; a dynamic one's members come from its query, so it counts none. */
  items?: number;
  chapters?: number;
  /** What a dynamic compilation's members come from. */
  source?: 'tag' | 'folder' | 'filter';
  /** When the file was last edited, in milliseconds; 0 when nothing says. */
  updated: number;
  /** An outline note, which opens as a book (slice 27): it has no file of its own and no counts. */
  outline?: true;
}

type Metadata = Record<string, unknown>;
const count = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : 0;

/**
 * Whether the former 白板 page lists a compilation: arranged as a board (or as the graph it replaces), or holding board
 * data in any arrangement, so a board switched to a book or a lane stays in the list (`isBoardRow` reads the same from a row).
 */
export function isListedBoard(metadata: Metadata): boolean {
  return metadata.arrangement === 'board' || metadata.arrangement === 'graph' || (typeof metadata.board === 'object' && metadata.board !== null);
}

/**
 * Whether a compilation's listing metadata names a named Focus (`isNamedFocus` read without the file's content): custom,
 * so no dynamic source, and arranged as Focus. The Focus menu lists it, the 合輯 page does not.
 */
export function isListedNamedFocus(metadata: Metadata): boolean {
  return metadata.arrangement === 'focus' && metadata.sourceKind === undefined;
}

/** The default display a compilation's listing metadata names; a file that names none reads as a book. */
function listedDisplay(metadata: Metadata): CompilationDisplay {
  const { arrangement, size } = metadata;
  if (arrangement === 'lane') return (COMPILATION_SIZES as readonly unknown[]).includes(size) ? size as CompilationDisplay : 'small';
  return arrangement === 'board' || arrangement === 'graph' || arrangement === 'book' || arrangement === 'focus' ? nestedDisplay(arrangement) as CompilationDisplay : 'book';
}

/** Every compilation of a notebook that opens, as a tile, newest edit first; named Focuses are the Focus menu's, not the 合輯 page's. */
export function compilationTiles(entries: readonly NoteListItem[]): CompilationTile[] {
  const tiles = entries.filter(entry => entryKind(entry) === 'compilation' && !entry.invalid && !isListedNamedFocus(entry.metadata)).map((entry): CompilationTile => {
    const metadata = entry.metadata;
    const description = typeof metadata.description === 'string' && metadata.description.trim() ? metadata.description : undefined;
    const dynamic = metadata.sourceKind === 'tag' || metadata.sourceKind === 'folder' || metadata.sourceKind === 'filter' ? metadata.sourceKind : undefined;
    return { path: entry.path, notebookId: entry.notebookId, title: entry.title, ...(description ? { description } : {}), display: listedDisplay(metadata), board: isListedBoard(metadata), ...(dynamic ? { source: dynamic } : { items: count(metadata.itemCount), chapters: count(metadata.chapterCount) }), updated: noteUpdatedTime(entry) };
  });
  return tiles.sort((a, b) => b.updated - a.updated || a.title.localeCompare(b.title));
}

/** Every outline note of a notebook as a tile that opens as a book, newest edit first. */
export function outlineTiles(entries: readonly NoteListItem[]): CompilationTile[] {
  const tiles = entries.map((entry): CompilationTile => ({ path: entry.path, notebookId: entry.notebookId, title: entry.title, display: 'book', board: false, outline: true, updated: noteUpdatedTime(entry) }));
  return tiles.sort((a, b) => b.updated - a.updated || a.title.localeCompare(b.title));
}

/** Whether the list's display filter (`show=`) keeps a tile: the default display it opens in, and for 白板 the former 白板 page's list. */
export function showsTile(tile: CompilationTile, show: CompilationsShow | null): boolean {
  if (show === 'board') return tile.board;
  if (show === 'book') return tile.display === 'book';
  if (show === 'lane') return tile.display !== 'book' && tile.display !== 'board';
  return true;
}

/** Every compilation of a notebook by file id and path, and whether the former 白板 page listed it: what a former graph address names (`legacyGraphRoute`). */
export function compilationIndex(entries: readonly NoteListItem[]): { id?: string; path: string; board: boolean; }[] {
  return entries.filter(entry => entryKind(entry) === 'compilation' && !entry.invalid).map(entry => ({ ...(typeof entry.metadata.id === 'string' ? { id: entry.metadata.id } : {}), path: entry.path, board: isListedBoard(entry.metadata) }));
}
