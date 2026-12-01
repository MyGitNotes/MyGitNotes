import { isCompilationItem } from '@mygitnotes/core/compilation';
import type { BookChapter, BookEntry } from './book-chapters.js';
import { chapterOfAnchor } from './book-paging.js';

/**
 * What continuous reading shows at a time: a chapter heading with its items, a nested compilation, or the items between them
 * (those before the first heading lead the book). A book with neither headings nor nested compilations is one part.
 */
export interface BookPart {
  /** The id of its first chapter. */
  id: string;
  /** The anchor of its first chapter, where a turn to it arrives. */
  anchor: string;
  title: string;
  chapters: BookChapter[];
}

/** What paged reading shows at a time: one note, or an item that stands for itself (an asset, a video, an empty chapter). */
export interface BookPage {
  anchor: string;
  title: string;
}

/** A heading, a nested compilation or a chapter with chapters under it begins a part of its own. */
const opensPart = (chapter: BookChapter) => chapter.kind === 'heading' || isCompilationItem(chapter.item) || Boolean(chapter.members?.length);

const partOf = (chapters: BookChapter[]): BookPart => ({ id: chapters[0].id, anchor: chapters[0].anchor, title: chapters[0].title, chapters });

/** The parts of the book in order, each a run of its top-level chapters. */
export function bookParts(chapters: readonly BookChapter[]): BookPart[] {
  if (!chapters.some(opensPart)) return chapters.length ? [partOf([...chapters])] : [];
  const parts: BookPart[] = [];
  let run: BookChapter[] = [];
  for (const chapter of chapters) {
    if (!opensPart(chapter)) {
      run.push(chapter);
      continue;
    }
    if (run.length) parts.push(partOf(run));
    run = [];
    parts.push(partOf([chapter]));
  }
  if (run.length) parts.push(partOf(run));
  return parts;
}

/** The part that holds the entry at `anchor`: a chapter, an item under a heading, a folder's note or a nested compilation's item. */
export function partOfAnchor(parts: readonly BookPart[], chapters: readonly BookChapter[], anchor: string): BookPart | undefined {
  const chapter = chapterOfAnchor(chapters, anchor);
  return chapter && parts.find(part => part.chapters.includes(chapter));
}

/**
 * The pages of the book in order: every item, each item under a heading, and in place of a folder or a nested compilation the
 * notes and items it lists (`sections`, by the chapter's id) once it has listed them. A heading is no page unless it is empty.
 * `titles` gives an entry's current title (an editor's), else the chapter's or the listed one stands.
 */
export function bookPages(chapters: readonly BookChapter[], sections: ReadonlyMap<string, readonly BookEntry[]>, titles: ReadonlyMap<string, string> = new Map()): BookPage[] {
  const page = (anchor: string, title: string): BookPage => ({ anchor, title: titles.get(anchor) || title });
  const item = (chapter: BookChapter): BookPage[] => {
    const listed = chapter.kind === 'folder' || isCompilationItem(chapter.item) ? (sections.get(chapter.id) ?? []).filter(entry => !entry.heading) : [];
    // A folder inside a nested compilation lists its notes after it: the notes are the pages, not the folder.
    const leaves = listed.filter(entry => !listed.some(other => other.anchor.startsWith(`${entry.anchor}/`)));
    return leaves.length ? leaves.map(entry => page(entry.anchor, entry.title)) : [page(chapter.anchor, chapter.title)];
  };
  // A heading is its chapters' pages, or a page itself while it has none; an item is its own pages, then its chapters'.
  const pagesOf = (chapter: BookChapter): BookPage[] => {
    const members = chapter.members ?? [];
    if (chapter.kind === 'heading') return members.length ? members.flatMap(pagesOf) : [page(chapter.anchor, chapter.title)];
    return [...item(chapter), ...members.flatMap(pagesOf)];
  };
  return chapters.flatMap(pagesOf);
}

/**
 * The index of the page that shows the contents entry at `anchor`: the page itself, else the first page after it in the
 * contents (a heading's first item, a folder's first note); -1 for an anchor the contents do not have.
 */
export function pageIndexOf(pages: readonly BookPage[], entries: readonly Pick<BookEntry, 'anchor'>[], anchor: string | null): number {
  if (anchor === null) return -1;
  const exact = pages.findIndex(page => page.anchor === anchor);
  if (exact >= 0) return exact;
  const order = new Map(entries.map((entry, index) => [entry.anchor, index]));
  const from = order.get(anchor);
  return from === undefined ? -1 : pages.findIndex(page => (order.get(page.anchor) ?? -1) >= from);
}

/** `found` when it is an index of `list`, else the place a unit that left the book had (or the last one), so the reader is not sent back to the start. */
export function keptIndex(list: readonly unknown[], found: number, fallback: number): number {
  if (!list.length) return 0;
  return found >= 0 ? found : Math.min(Math.max(fallback, 0), list.length - 1);
}
