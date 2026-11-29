import { expect, it } from 'vitest';
import type { CompilationItem } from '@mygitnotes/core/compilation';
import type { NoteListItem } from '@mygitnotes/core/note-query';
import type { CompilationAsset } from '../components/CompilationCard.js';
import { bookChapters, bookEntries, type BookEntry, chapterAnchor, nestedChapters, sectionAnchor, slotAnchor } from './book-chapters.js';

const note = (path: string, title: string) => ({ id: path, path, notebookId: 'nb', title, tags: [], metadata: {}, content: '' }) as NoteListItem;
const asset = { name: 'pic.png', path: 'notes/nb/pic.png', notebookId: 'nb', size: 1, mtime: 1, rawUrl: '/pic.png' } as unknown as CompilationAsset;
const items: CompilationItem[] = [{ id: 'n1', kind: 'note', notebookId: 'nb', path: 'notes/nb/a.md' }, { id: 'n2', kind: 'note', notebookId: 'nb', path: 'notes/nb/gone.md' }, { id: 'f1', kind: 'folder', notebookId: 'nb', path: 'notes/nb/sub' }, { id: 'a1', kind: 'asset', notebookId: 'nb', path: 'notes/nb/pic.png' }, { id: 'a2', kind: 'asset', notebookId: 'nb', path: 'notes/nb/lost.png' }, { id: 'y1', kind: 'youtube', videoId: 'dQw4w9WgXcQ', start: 0, title: 'A talk' }];

it('makes a chapter of each member in order, titled the way lane cards title them', () => {
  const chapters = bookChapters(items, [note('notes/nb/a.md', 'Alpha')], [asset]);
  expect(chapters.map(chapter => [chapter.id, chapter.kind, chapter.title])).toEqual([['n1', 'note', 'Alpha'], ['n2', 'note', 'gone.md'], ['f1', 'folder', 'sub'], ['a1', 'asset', 'pic.png'], ['a2', 'asset', 'lost.png'], ['y1', 'youtube', 'A talk']]);
  expect(chapters[0].note?.title).toBe('Alpha');
  expect(chapters[3].asset?.name).toBe('pic.png');
  expect(new Set(chapters.map(chapter => chapter.anchor)).size).toBe(chapters.length);
});

it('marks a note or file that is not there as missing, but only once the notes have loaded', () => {
  const loaded = bookChapters(items, [note('notes/nb/a.md', 'Alpha')], [asset]);
  expect(loaded.filter(chapter => chapter.missing).map(chapter => chapter.id)).toEqual(['n2', 'a2']);
  const loading = bookChapters(items, [note('notes/nb/a.md', 'Alpha')], [asset], true);
  expect(loading.filter(chapter => chapter.missing).map(chapter => chapter.id)).toEqual(['a2']);
});

it('matches notes by notebook as well as path', () => {
  const other = { ...note('notes/nb/a.md', 'Other notebook'), notebookId: 'other' };
  expect(bookChapters([items[0]], [other], [])[0].note).toBeUndefined();
});

it("lists every chapter with a folder's note sections beneath it and the missing label on a missing chapter", () => {
  const chapters = bookChapters(items.slice(0, 3), [note('notes/nb/a.md', 'Alpha')], []);
  const sections = new Map<string, BookEntry[]>([['f1', [{ anchor: sectionAnchor(items[2], 'notes/nb/sub/x.md'), title: 'X', level: 1 }, { anchor: sectionAnchor(items[2], 'notes/nb/sub/y.md'), title: 'Y', level: 1 }]]]);
  expect(bookEntries(chapters, sections).map(entry => [entry.title, entry.level, entry.missing ?? false])).toEqual([['Alpha', 0, false], ['gone.md', 0, true], ['sub', 0, false], ['X', 1, false], ['Y', 1, false]]);
});

it('shows the title of the section being edited instead of the saved one', () => {
  const chapters = bookChapters(items.slice(0, 1), [note('notes/nb/a.md', 'Alpha')], []);
  expect(bookEntries(chapters, new Map(), new Map([[chapterAnchor(items[0]), 'Alpha, retitled']]))[0].title).toBe('Alpha, retitled');
});

it('holds an empty contents list for a compilation with no members', () => {
  expect(bookEntries(bookChapters([], [], []), new Map())).toEqual([]);
});

it("names the contents entry of the slot a section edits in: a chapter by its id, a folder's note by the folder and the note's path (B12)", () => {
  const chapters = bookChapters(items.slice(0, 3), [note('notes/nb/a.md', 'Alpha')], []);
  expect(slotAnchor('n1', chapters)).toBe(chapterAnchor(items[0]));
  expect(slotAnchor('f1:notes/nb/sub/x.md', chapters)).toBe(sectionAnchor(items[2], 'notes/nb/sub/x.md'));
  expect(slotAnchor('f1', chapters)).toBe(chapterAnchor(items[2]));
  expect(slotAnchor('gone', chapters)).toBeNull();
  // Only a folder has note sections: a note chapter's id followed by a path names nothing.
  expect(slotAnchor('n1:notes/nb/a.md', chapters)).toBeNull();
});

it('marks a folder outside its notebook missing, as an ancestor of the root would list the whole notebook (AC3)', () => {
  const notebooks = [{ id: 'nb', root: 'notes/nb' }];
  const folders: CompilationItem[] = [{ id: 'in', kind: 'folder', notebookId: 'nb', path: 'notes/nb/sub' }, { id: 'root', kind: 'folder', notebookId: 'nb', path: 'notes/nb' }, { id: 'up', kind: 'folder', notebookId: 'nb', path: 'notes' }, { id: 'gone', kind: 'folder', notebookId: 'nb', path: 'notes/removed/sub' }];
  expect(bookChapters(folders, [], [], false, notebooks).filter(chapter => chapter.missing).map(chapter => chapter.id)).toEqual(['up', 'gone']);
});

const chaptered: CompilationItem[] = [{ id: 'n1', kind: 'note', notebookId: 'nb', path: 'notes/nb/a.md' }, { id: 'h1', kind: 'heading', title: 'Internal meetings' }, { id: 'n2', kind: 'note', notebookId: 'nb', path: 'notes/nb/gone.md' }, { id: 'f1', kind: 'folder', notebookId: 'nb', path: 'notes/nb/sub' }, { id: 'h2', kind: 'heading', title: 'Empty' }, { id: 'h3', kind: 'heading', title: 'Videos' }, { id: 'y1', kind: 'youtube', videoId: 'dQw4w9WgXcQ', start: 0, title: 'A talk' }];

it('makes a chapter of each heading holding the items up to the next one, after a chapter for each item before the first heading', () => {
  const chapters = bookChapters(chaptered, [note('notes/nb/a.md', 'Alpha')], []);
  expect(chapters.map(chapter => [chapter.id, chapter.kind, chapter.title, (chapter.members ?? []).map(member => member.id)])).toEqual([['n1', 'note', 'Alpha', []], ['h1', 'heading', 'Internal meetings', ['n2', 'f1']], ['h2', 'heading', 'Empty', []], ['h3', 'heading', 'Videos', ['y1']]]);
  expect(chapters[1].members![0]).toMatchObject({ kind: 'note', missing: true, anchor: 'chapter:n2' });
  expect(chapters[1].missing).toBe(false);
  expect(new Set([...chapters, ...chapters.flatMap(chapter => chapter.members ?? [])].map(chapter => chapter.anchor)).size).toBe(chaptered.length);
});

it('lists a heading at level 0, its items at level 1 and a folder under it with its notes at level 2, while items before the first heading keep levels 0 and 1', () => {
  const items: CompilationItem[] = [{ id: 'f0', kind: 'folder', notebookId: 'nb', path: 'notes/nb/top' }, ...chaptered.slice(1)];
  const chapters = bookChapters(items, [], []);
  const sections = new Map<string, BookEntry[]>([['f0', [{ anchor: sectionAnchor(items[0], 'notes/nb/top/t.md'), title: 'T', level: 1 }]], ['f1', [{ anchor: sectionAnchor(items[3], 'notes/nb/sub/x.md'), title: 'X', level: 1 }]]]);
  expect(bookEntries(chapters, sections).map(entry => [entry.title, entry.level])).toEqual([['top', 0], ['T', 1], ['Internal meetings', 0], ['gone.md', 1], ['sub', 1], ['X', 2], ['Empty', 0], ['Videos', 0], ['A talk', 1]]);
});

it('names the contents entry of a slot inside a heading chapter: an item, and a note of a folder under the heading', () => {
  const chapters = bookChapters(chaptered, [note('notes/nb/a.md', 'Alpha')], []);
  expect(slotAnchor('n2', chapters)).toBe('chapter:n2');
  expect(slotAnchor('f1:notes/nb/sub/x.md', chapters)).toBe(sectionAnchor(chaptered[3], 'notes/nb/sub/x.md'));
  expect(slotAnchor('h1', chapters)).toBe('chapter:h1');
});

it("puts a nested compilation's chapters under the outer item: their anchors, slots and contents entries are the outer chapter's", () => {
  const nest: CompilationItem = { id: 'nest', kind: 'note', notebookId: 'nb', path: 'notes/nb/inner.compilation.yml' };
  const outer = bookChapters([nest, items[0]], [note('notes/nb/inner.compilation.yml', 'Inner'), note('notes/nb/a.md', 'Alpha')], []);
  // The nested compilation's own ids may repeat the outer one's (n1); under the outer item they cannot meet.
  const inner = nestedChapters(outer[0], [{ id: 'n1', kind: 'note', notebookId: 'nb', path: 'notes/nb/b.md' }, { id: 'f1', kind: 'folder', notebookId: 'nb', path: 'notes/nb/sub' }], [note('notes/nb/b.md', 'Beta')], []);
  expect(inner.map(chapter => [chapter.id, chapter.anchor, chapter.title])).toEqual([['nest/n1', 'chapter:nest/n1', 'Beta'], ['nest/f1', 'chapter:nest/f1', 'sub']]);
  expect(new Set([...outer, ...inner].map(chapter => chapter.anchor)).size).toBe(4);
  // A section editing there names its entry: an item by its slot, a note of its folder under the folder.
  expect(slotAnchor('nest/n1', outer)).toBe('chapter:nest/n1');
  expect(slotAnchor('nest/f1:notes/nb/sub/x.md', outer)).toBe(sectionAnchor(inner[1].item, 'notes/nb/sub/x.md'));
  expect(slotAnchor('nest/dynamic:d:notes/nb/x.md', outer)).toBe('chapter:nest/dynamic:d:notes/nb/x.md');
  // Its entries, reported at levels relative to its own, sit under it and never deeper than level 2.
  const reported = new Map<string, BookEntry[]>([['nest', [{ anchor: 'chapter:nest/n1', title: 'Beta', level: 1 }, { anchor: 'chapter:nest/f1/x', title: 'X', level: 2 }]]]);
  expect(bookEntries(outer, reported).map(entry => [entry.title, entry.level])).toEqual([['Inner', 0], ['Beta', 1], ['X', 2], ['Alpha', 0]]);
});
