import { expect, it } from 'vitest';
import type { BookChapter, BookEntry } from './book-chapters.js';
import { bookPositionKey, readBookPosition, writeBookPosition } from './book-position.js';
import { bookPages, bookParts, keptIndex, pageIndexOf, partOfAnchor } from './book-scope.js';

const note = (id: string): BookChapter => ({ id, anchor: `chapter:${id}`, kind: 'note', title: `Note ${id}`, missing: false, item: { id, kind: 'note', notebookId: 'nb', path: `${id}.md` } });
const heading = (id: string, members: BookChapter[]): BookChapter => ({ id, anchor: `chapter:${id}`, kind: 'heading', title: `Part ${id}`, missing: false, item: { id, kind: 'heading', title: `Part ${id}` }, members });
const folder = (id: string): BookChapter => ({ id, anchor: `chapter:${id}`, kind: 'folder', title: `Folder ${id}`, missing: false, item: { id, kind: 'folder', notebookId: 'nb', path: id } });
const nested = (id: string): BookChapter => ({ id, anchor: `chapter:${id}`, kind: 'note', title: `Nested ${id}`, missing: false, item: { id, kind: 'note', notebookId: 'nb', path: `${id}.compilation.yml` } });
const ids = (parts: ReturnType<typeof bookParts>) => parts.map(part => part.chapters.map(chapter => chapter.id));

it('reads a book with no headings or nested compilations as one part, the whole book', () => {
  expect(ids(bookParts([note('a'), folder('f'), note('b')]))).toEqual([['a', 'f', 'b']]);
  expect(bookParts([])).toEqual([]);
});

// Owner (2026-11-29): 「分頁和連續捲動，應該是切換區塊階的，只有無區塊的時候才是全書的」.
it('makes each heading and each nested compilation a part, the items before and between them parts of their own', () => {
  const book = [note('a'), note('b'), heading('h', [note('c')]), nested('n'), note('d'), heading('k', [])];
  const parts = bookParts(book);
  expect(ids(parts)).toEqual([['a', 'b'], ['h'], ['n'], ['d'], ['k']]);
  expect(parts.map(part => [part.id, part.anchor, part.title])).toEqual([['a', 'chapter:a', 'Note a'], ['h', 'chapter:h', 'Part h'], ['n', 'chapter:n', 'Nested n'], ['d', 'chapter:d', 'Note d'], ['k', 'chapter:k', 'Part k']]);
  expect(partOfAnchor(parts, book, 'chapter:c')?.id).toBe('h');
  expect(partOfAnchor(parts, book, 'chapter:b')?.id).toBe('a');
  expect(partOfAnchor(parts, book, 'chapter:n/x')?.id).toBe('n');
  expect(partOfAnchor(parts, book, 'chapter:gone')).toBeUndefined();
});

it("pages every item, a heading's items one by one, an empty heading as itself, and a folder's or nested compilation's notes once listed", () => {
  const book = [note('a'), heading('h', [note('c'), folder('f')]), nested('n'), heading('k', [])];
  expect(bookPages(book, new Map()).map(page => page.anchor)).toEqual(['chapter:a', 'chapter:c', 'chapter:f', 'chapter:n', 'chapter:k']);
  const sections = new Map<string, BookEntry[]>([
    ['f', [{ anchor: 'chapter:f/x.md', title: 'X', level: 1, note: true }, { anchor: 'chapter:f/y.md', title: 'Y', level: 1, note: true }]],
    // A nested compilation's heading is no page; its folder gives way to the folder's notes.
    ['n', [{ anchor: 'chapter:n/i', title: 'Inner part', level: 1, heading: true }, { anchor: 'chapter:n/j', title: 'J', level: 2, note: true }, { anchor: 'chapter:n/g', title: 'G', level: 2 }, { anchor: 'chapter:n/g/z.md', title: 'Z', level: 2, note: true }]],
  ]);
  const pages = bookPages(book, sections, new Map([['chapter:c', 'C as typed']]));
  expect(pages.map(page => [page.anchor, page.title])).toEqual([['chapter:a', 'Note a'], ['chapter:c', 'C as typed'], ['chapter:f/x.md', 'X'], ['chapter:f/y.md', 'Y'], ['chapter:n/j', 'J'], ['chapter:n/g/z.md', 'Z'], ['chapter:k', 'Part k']]);
});

it("finds the page of a contents entry: itself, else the first page after it (a heading's first item, a folder's first note)", () => {
  const pages = [{ anchor: 'chapter:a', title: 'A' }, { anchor: 'chapter:c', title: 'C' }, { anchor: 'chapter:f/x.md', title: 'X' }];
  const entries = ['chapter:a', 'chapter:h', 'chapter:c', 'chapter:f', 'chapter:f/x.md'].map(anchor => ({ anchor }));
  expect(pageIndexOf(pages, entries, 'chapter:c')).toBe(1);
  expect(pageIndexOf(pages, entries, 'chapter:h')).toBe(1);
  expect(pageIndexOf(pages, entries, 'chapter:f')).toBe(2);
  expect(pageIndexOf(pages, entries, 'chapter:gone')).toBe(-1);
  expect(pageIndexOf(pages, entries, null)).toBe(-1);
});

it('keeps the place of a part or page that has left the book, or the last one, rather than going back to the start', () => {
  expect(keptIndex(['a', 'b', 'c'], 1, 0)).toBe(1);
  expect(keptIndex(['a', 'b', 'c'], -1, 2)).toBe(2);
  expect(keptIndex(['a', 'b', 'c'], -1, 9)).toBe(2);
  expect(keptIndex([], -1, 3)).toBe(0);
});

it("remembers a compilation's place on this device by its notebook and id, and opens at the start when nothing or something unreadable is kept", () => {
  const stored = new Map<string, string>();
  const storage = { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => void stored.set(key, value) };
  const key = bookPositionKey({ notebookId: 'nb', id: 'c1' });
  expect(key).toBe('github-notes:book-position:nb:c1');
  expect(readBookPosition(key, storage)).toEqual({ part: null, page: null });
  writeBookPosition(key, { part: 'h', page: 'chapter:c' }, storage);
  expect(readBookPosition(key, storage)).toEqual({ part: 'h', page: 'chapter:c' });
  stored.set(key, '{not json');
  expect(readBookPosition(key, storage)).toEqual({ part: null, page: null });
});
