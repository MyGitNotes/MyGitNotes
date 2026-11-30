/** Where a reader is in a book: the part continuous reading shows and the page paged reading shows, by their anchors' ids. */
export interface BookPosition {
  part: string | null;
  page: string | null;
}

export const BOOK_POSITION_STORAGE_PREFIX = 'github-notes:book-position:';

/** The key of a compilation's position on this device: its id within its notebook, which survives moves and renames. */
export const bookPositionKey = (row: { notebookId: string; id: string; }) => `${BOOK_POSITION_STORAGE_PREFIX}${row.notebookId}:${row.id}`;

const text = (value: unknown) => typeof value === 'string' ? value : null;

/** The position this device last read the book at; nothing remembered (or unreadable) opens at the start. */
export function readBookPosition(key: string, storage?: Pick<Storage, 'getItem'>): BookPosition {
  try {
    const stored: unknown = JSON.parse((storage ?? globalThis.localStorage).getItem(key) ?? 'null');
    if (stored && typeof stored === 'object') return { part: text((stored as Record<string, unknown>).part), page: text((stored as Record<string, unknown>).page) };
  } catch { /* Read from the start. */ }
  return { part: null, page: null };
}

/** Keeps the position on this device only: it is the reader's place, never part of the compilation file. */
export function writeBookPosition(key: string, position: BookPosition, storage?: Pick<Storage, 'setItem'>) {
  try {
    (storage ?? globalThis.localStorage).setItem(key, JSON.stringify(position));
  } catch { /* Keep the in-page position. */ }
}
