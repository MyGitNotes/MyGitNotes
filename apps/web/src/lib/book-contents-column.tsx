import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { BookEntry } from './book-chapters.js';

interface BookColumnValue {
  /** Makes the book `id` the one whose contents the column shows, from the contents view; returns what lets it go. */
  claim: (id: string) => () => void;
  /** Names the book `id` in the column's header, while it holds the column. */
  describe: (id: string, title: string) => void;
  /** Where the book puts its contents: the column's body while it shows them, null while it shows the note list or has not mounted. */
  target: HTMLElement | null;
  /** Whether the person closed the contents for the note list, which the book's Contents button puts back. */
  released: boolean;
  /** Shows the book's contents in the column again. */
  reopen: () => void;
  /** Hands the column the book `id`'s contents entries, the one in view, and its jump, for the dots it keeps while folded. */
  publish: (id: string, dots: BookColumnDots) => void;
}

/** What the folded column keeps of the book that holds it: a dot per contents entry, the one in view marked, each jumping as the contents do. */
export interface BookColumnDots {
  entries: readonly BookEntry[];
  /** The anchor of the entry in view. */
  active: string | null;
  onJump: (anchor: string) => void;
}

const entryKey = (entry: BookEntry) => [entry.anchor, entry.title, entry.level, entry.heading ? 'h' : '', entry.note ? 'n' : '', entry.status ?? '', entry.missing ? 'm' : ''].join('\t');
const sameDots = (a: BookColumnDots | null, b: BookColumnDots) => a !== null && a.active === b.active && a.onJump === b.onJump && a.entries.length === b.entries.length && a.entries.every((entry, index) => entryKey(entry) === entryKey(b.entries[index]));

const BookColumnContext = createContext<BookColumnValue | null>(null);

/** The book whose contents the list column shows, for its header. */
export interface BookColumnBook {
  title: string;
  /** Closes the contents: the column shows the note list again, and the book's Contents button brings them back. */
  onClose: () => void;
  /** The book's dots for the folded column, once it has published them. */
  dots?: BookColumnDots | null;
}

/**
 * The Notes page's side of the list column a book takes over. `available` is false where the column is no list (the board spread beside
 * the Focus), which leaves each book its own contents. `book` is null while the column shows the note list (no book holds it, or the
 * person closed the contents); `contentsRef` takes the column's body.
 */
export function useBookColumn(available: boolean) {
  const [held, setHeld] = useState<{ id: string; title: string; dots: BookColumnDots | null; } | null>(null);
  const [showing, setShowing] = useState<'contents' | 'notes'>('contents');
  const [body, setBody] = useState<HTMLElement | null>(null);
  // Each time a book becomes the active pane, the column opens on its contents.
  const claim = useCallback((id: string) => {
    setHeld({ id, title: '', dots: null });
    setShowing('contents');
    return () => setHeld(current => current?.id === id ? null : current);
  }, []);
  const describe = useCallback((id: string, title: string) => setHeld(current => current?.id === id && current.title !== title ? { ...current, title } : current), []);
  const publish = useCallback((id: string, dots: BookColumnDots) => setHeld(current => current?.id === id && !sameDots(current.dots, dots) ? { ...current, dots } : current), []);
  const target = held && showing === 'contents' ? body : null;
  const released = showing === 'notes';
  const reopen = useCallback(() => setShowing('contents'), []);
  const close = useCallback(() => setShowing('notes'), []);
  const value = useMemo(() => available ? { claim, describe, target, publish, released, reopen } : null, [available, claim, describe, target, publish, released, reopen]);
  const book: BookColumnBook | null = available && held && !released ? { title: held.title, onClose: close, dots: held.dots } : null;
  return { value, book, contentsRef: setBody };
}

export const BookColumnProvider = BookColumnContext.Provider;

/**
 * Where a book's contents go. `book`: beside the book (in zoom, on a phone, beside a spread board). `column`: the Notes page's list column,
 * the book filling the active Focus pane; `target` is null while the column shows the note list, `released` once the person closed the
 * contents there, and `reopen` puts them back. `drawer`: a book in another pane of that page opens its contents as a drawer, so it keeps its
 * width when its pane becomes the active one.
 */
export type BookContentsPlace = { kind: 'book'; } | { kind: 'drawer'; } | { kind: 'column'; target: HTMLElement | null; released: boolean; reopen: () => void; publish: (dots: BookColumnDots) => void; };

/** The book's side: `pane` when the book fills a Focus pane, `active` when that pane is the active one. */
export function useBookContentsPlace(pane: boolean, active: boolean, title: string): BookContentsPlace {
  const column = useContext(BookColumnContext);
  const id = useId();
  const holds = pane && active && column !== null;
  const claim = column?.claim, describe = column?.describe, publishFor = column?.publish;
  const publish = useCallback((dots: BookColumnDots) => publishFor?.(id, dots), [publishFor, id]);
  useEffect(() => {
    if (holds && claim) return claim(id);
  }, [holds, claim, id]);
  useEffect(() => {
    if (holds && describe) describe(id, title);
  }, [holds, describe, id, title]);
  if (holds) return { kind: 'column', target: column.target, released: column.released, reopen: column.reopen, publish };
  return pane && column ? { kind: 'drawer' } : { kind: 'book' };
}

/**
 * The book's dots for the folded column it holds: its entries, the one in view, and its jump, kept current while it holds the column.
 * The jump handed over stays the same function, so a render of the book alone publishes nothing new.
 */
export function useBookColumnDots(place: BookContentsPlace, entries: readonly BookEntry[], active: string | null, onJump: (anchor: string) => void) {
  const latest = useRef(onJump);
  useLayoutEffect(() => {
    latest.current = onJump;
  });
  const jump = useCallback((anchor: string) => latest.current(anchor), []);
  const publish = place.kind === 'column' ? place.publish : null;
  const signature = entries.map(entryKey).join('\n');
  useEffect(() => {
    publish?.({ entries, active, onJump: jump });
    // The signature stands for the entries, which the book rebuilds on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [publish, signature, active, jump]);
}
