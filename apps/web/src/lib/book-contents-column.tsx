import { createContext, useCallback, useContext, useEffect, useId, useMemo, useState } from 'react';

/** What the Notes page's list column shows while a book is the active Focus pane: the book's contents, or the note list. */
export type BookColumnShowing = 'contents' | 'notes';

interface BookColumnValue {
  /** Makes the book `id` the one whose contents the column shows, from the contents view; returns what lets it go. */
  claim: (id: string) => () => void;
  /** Names the book `id` in the column's header, while it holds the column. */
  describe: (id: string, title: string) => void;
  /** Where the book puts its contents: the column's body while it shows them, null while it shows the note list or has not mounted. */
  target: HTMLElement | null;
}

const BookColumnContext = createContext<BookColumnValue | null>(null);

/** The book that holds the list column, for its header. */
export interface BookColumnBook {
  title: string;
  showing: BookColumnShowing;
  onShow: (showing: BookColumnShowing) => void;
}

/**
 * The Notes page's side of the list column a book takes over. `available` is false where the column is no list (the board spread beside
 * the Focus), which leaves each book its own contents. `book` is null while no book holds the column; `contentsRef` takes the column's body.
 */
export function useBookColumn(available: boolean) {
  const [held, setHeld] = useState<{ id: string; title: string; } | null>(null);
  const [showing, setShowing] = useState<BookColumnShowing>('contents');
  const [body, setBody] = useState<HTMLElement | null>(null);
  // Each time a book becomes the active pane, the column opens on its contents.
  const claim = useCallback((id: string) => {
    setHeld({ id, title: '' });
    setShowing('contents');
    return () => setHeld(current => current?.id === id ? null : current);
  }, []);
  const describe = useCallback((id: string, title: string) => setHeld(current => current?.id === id && current.title !== title ? { id, title } : current), []);
  const target = held && showing === 'contents' ? body : null;
  const value = useMemo(() => available ? { claim, describe, target } : null, [available, claim, describe, target]);
  const book: BookColumnBook | null = available && held ? { title: held.title, showing, onShow: setShowing } : null;
  return { value, book, contentsRef: setBody };
}

export const BookColumnProvider = BookColumnContext.Provider;

/**
 * Where a book's contents go. `book`: beside the book (in zoom, on a phone, beside a spread board). `column`: the Notes page's list column,
 * the book filling the active Focus pane; `target` is null while the column shows the note list. `drawer`: a book in another pane of that
 * page opens its contents as a drawer, so it keeps its width when its pane becomes the active one.
 */
export type BookContentsPlace = { kind: 'book'; } | { kind: 'drawer'; } | { kind: 'column'; target: HTMLElement | null; };

/** The book's side: `pane` when the book fills a Focus pane, `active` when that pane is the active one. */
export function useBookContentsPlace(pane: boolean, active: boolean, title: string): BookContentsPlace {
  const column = useContext(BookColumnContext);
  const id = useId();
  const holds = pane && active && column !== null;
  const claim = column?.claim, describe = column?.describe;
  useEffect(() => {
    if (holds && claim) return claim(id);
  }, [holds, claim, id]);
  useEffect(() => {
    if (holds && describe) describe(id, title);
  }, [holds, describe, id, title]);
  if (holds) return { kind: 'column', target: column.target };
  return pane && column ? { kind: 'drawer' } : { kind: 'book' };
}
