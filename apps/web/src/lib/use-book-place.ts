import { useEffect, useLayoutEffect, useState } from 'react';
import type { BookChapter, BookEntry } from './book-chapters.js';
import { readBookPosition, writeBookPosition } from './book-position.js';
import { type BookPage, bookPages, type BookPart, bookParts, keptIndex, pageIndexOf, partOfAnchor } from './book-scope.js';

export interface BookPlace {
  parts: BookPart[];
  pages: BookPage[];
  part: BookPart | undefined;
  partIndex: number;
  page: BookPage | undefined;
  pageIndex: number;
  /** Moves the reader to a part (continuous) or a page (paged); the other follows. */
  go: (to: { part?: BookPart; page?: BookPage; }) => void;
}

interface Place {
  part: string | null;
  page: string | null;
  /** Where the part and the page were, for one that leaves the book. */
  partAt: number;
  pageAt: number;
}

/** A chapter by its id and the ids of the chapters under it, at every level. */
const chapterShape = (chapter: BookChapter): string => chapter.members ? `${chapter.id}:${chapter.members.map(chapterShape).join(',')}` : chapter.id;

export interface BookPlaceInput {
  /** This device keeps the place under this key. */
  storageKey: string;
  chapters: readonly BookChapter[];
  /** The notes and items folders and nested compilations list, by chapter id. */
  sections: ReadonlyMap<string, readonly BookEntry[]>;
  /** The contents, in order. */
  entries: readonly BookEntry[];
  paged: boolean;
  /** Reading continuously, the entry the reader is at once they scroll or edit; `null` keeps the page where it was. */
  inView: string | null;
}

/**
 * Where the reader is in a book: the part continuous reading shows and the page paged reading shows, kept in step with each
 * other (the page is in the part; reading continuously it follows the reader) and remembered on this device. A part or a page
 * is held by its id, so a reorder or an item that arrives does not move the reader; one that has not arrived yet (a folder's
 * note before the folder lists it) keeps its place until it does.
 */
export function useBookPlace({ storageKey, chapters, sections, entries, paged, inView }: BookPlaceInput): BookPlace {
  const titles = new Map(entries.map(entry => [entry.anchor, entry.title]));
  const parts = bookParts(chapters);
  const pages = bookPages(chapters, sections, titles);
  const [place, setPlace] = useState<Place>(() => ({ ...readBookPosition(storageKey), partAt: 0, pageAt: 0 }));
  const partFound = parts.findIndex(part => part.id === place.part);
  const pageFound = pageIndexOf(pages, entries, place.page);
  const partIndex = keptIndex(parts, partFound, place.partAt);
  const pageIndex = keptIndex(pages, pageFound, place.pageAt);
  const part = parts.at(partIndex), page = pages.at(pageIndex);
  // Which chapters each part holds, so a chapter that moves to another part moves the place along.
  const shape = parts.map(part => part.chapters.map(chapterShape).join(',')).join('|');
  const inPart = (candidate: BookPage | undefined) => Boolean(candidate && part && partOfAnchor(parts, chapters, candidate.anchor) === part);

  // Kept in step before paint, not by an update while rendering. A remembered place the book has not listed yet stays as it is.
  useLayoutEffect(() => {
    if (!parts.length || !part || !page) return;
    let nextPart = part, nextPage = page;
    if (paged) {
      if (place.page !== null && pageFound < 0) return;
      nextPart = partOfAnchor(parts, chapters, page.anchor) ?? part;
    } else {
      const at = pageIndexOf(pages, entries, inView);
      if ((place.part !== null && partFound < 0) || (at < 0 && place.page !== null && pageFound < 0)) return;
      nextPage = (at >= 0 && inPart(pages[at]) ? pages[at] : inPart(page) ? page : pages.find(inPart)) ?? page;
    }
    const next: Place = { part: nextPart.id, partAt: parts.indexOf(nextPart), page: nextPage.anchor, pageAt: pages.indexOf(nextPage) };
    if (next.part !== place.part || next.page !== place.page || next.partAt !== place.partAt || next.pageAt !== place.pageAt) setPlace(next);
    // The parts and pages are rebuilt each render; their shape, the reader's place and what is in view say when to look again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paged, place, inView, part?.id, page?.anchor, partFound, pageFound, shape, pages.length, entries.length]);
  useEffect(() => {
    if (place.part !== null || place.page !== null) writeBookPosition(storageKey, { part: place.part, page: place.page });
  }, [storageKey, place.part, place.page]);

  const go = ({ part: toPart, page: toPage }: { part?: BookPart; page?: BookPage; }) =>
    setPlace(current => ({
      ...current,
      // A part chosen alone opens at its start; its first page follows.
      ...(toPart ? { part: toPart.id, partAt: parts.indexOf(toPart), ...(toPage ? {} : { page: null }) } : {}),
      ...(toPage ? { page: toPage.anchor, pageAt: pages.indexOf(toPage) } : {}),
    }));
  return { parts, pages, part, partIndex, page, pageIndex, go };
}
