import { createContext, useContext } from 'react';

/**
 * What of a book a chapter shows. `page` names the one entry a paged book shows (a note, or a chapter that stands for itself),
 * `null` for every entry of the chapter; `hidden` keeps the chapter mounted for what it reports to the contents (a folder's
 * notes, a nested compilation's items) while it shows nothing, as a chapter outside the section being read does.
 */
export interface BookScope {
  page: string | null;
  hidden: boolean;
}

export const BOOK_SCOPE_ALL: BookScope = { page: null, hidden: false };
export const BOOK_SCOPE_HIDDEN: BookScope = { page: null, hidden: true };

const BookScopeContext = createContext<BookScope>(BOOK_SCOPE_ALL);

export const BookScopeProvider = BookScopeContext.Provider;

/** The scope of the chapter being drawn; a book that gives none shows everything. */
export const useBookScope = (): BookScope => useContext(BookScopeContext);

/** Whether the entry at `anchor` draws itself: everything in a shown chapter, only the page in a paged one. */
export const scopeShows = (scope: BookScope, anchor: string): boolean => !scope.hidden && (scope.page === null || scope.page === anchor);

/** Whether the entry at `anchor` is the page a paged book shows, which reads without a section's frame. */
export const isScopePage = (scope: BookScope, anchor: string): boolean => !scope.hidden && scope.page === anchor;
