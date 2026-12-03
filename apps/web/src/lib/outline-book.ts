import type { CompilationItem, CompilationRow } from '@mygitnotes/core/compilation';
import type { NoteListItem } from '@mygitnotes/core/note-query';
import { type FolderNotes, type IsNote, outlineBook, type OutlineBookEntry } from '@mygitnotes/core/outline-book';
import type { NoteRef } from '@mygitnotes/core/note-query';
import { type FolderTree, noteLinkCandidates, noteLinkListedFolders } from '@mygitnotes/core/workspace-links';
import type { CompilationAsset } from '../components/CompilationCard.js';
import { type BookChapter, bookChapters, type BookLinkRow, chapterAnchor } from './book-chapters.js';
import { repositoryNotebooks } from './compilation-rows.js';
import type { NotebookConfig } from './types.js';

/**
 * An outline note read as a book on the 合輯 page (spec 2026-11-29-focus-compilation, 「Outline read as a book」): the core
 * mapping of its list tree (`outlineBook`) made into the book's chapters, with the notes it links as the book's items.
 */

type NoteItem = Extract<CompilationItem, { kind: 'note'; }>;
type HeadingItem = Extract<CompilationItem, { kind: 'heading'; }>;

/** One entry of the book: a note it shows or a heading, its own title, 註記 and link rows, and the entries under it. */
export interface OutlineNode {
  item: NoteItem | HeadingItem;
  /** The item's text, where the entry is not titled with its note's own title. */
  title?: string;
  annotation?: string;
  links: BookLinkRow[];
  children: OutlineNode[];
}

/** The book an outline reads as: a read-only custom row holding the notes it links (what the book loads and counts), and its entries. */
export interface OutlineBookModel {
  row: Extract<CompilationRow, { kind: 'custom'; }>;
  nodes: OutlineNode[];
  /** Every notebook the book reads from: the outline's, its notes' and its asset link rows' (what its assets are fetched for). */
  notebookIds: string[];
}

/** What a heading entry is titled with when the item has no text (an empty list item). */
const UNTITLED = '—';

/**
 * The book of an outline note: its entries as nodes, each linked path in the notebook of the outline's repository that holds it (a path
 * in none falls back to the outline's notebook, where it is not found), and a row whose items are the linked notes in book order.
 * `isNote` makes a link that names a note without its file name (`/posts/a/`) that note (`outlineLinkCandidates` are what it asks about);
 * `folderNotes` one that names it by its site slug (`outlineSlugFolders` are the folders it lists), and `folders`, the repository's
 * folder tree, one whose folder names are slugged.
 */
export function outlineBookModel(outline: Pick<NoteListItem, 'notebookId' | 'path' | 'title' | 'content'>, notebooks: readonly NotebookConfig[], isNote?: IsNote, folderNotes?: FolderNotes, folders?: FolderTree): OutlineBookModel {
  const scope = repositoryNotebooks(notebooks, outline.notebookId);
  const notebookOf = (path: string) => [...scope].sort((a, b) => b.root.length - a.root.length).find(notebook => path === notebook.root || path.startsWith(`${notebook.root}/`))?.id ?? outline.notebookId;
  const items: NoteItem[] = [];
  const ids = new Set([outline.notebookId]);
  const node = (entry: OutlineBookEntry): OutlineNode => {
    const links = entry.links.map((link, index): BookLinkRow => link.kind === 'external' ? { label: link.label, url: link.target } : { label: link.label, item: { id: `${entry.id}-a${index + 1}`, kind: 'asset', notebookId: notebookOf(link.target), path: link.target } });
    for (const link of links) if ('item' in link) ids.add(link.item.notebookId);
    let item: OutlineNode['item'];
    if (entry.note) {
      item = { id: entry.id, kind: 'note', notebookId: notebookOf(entry.note.path), path: entry.note.path, ...(entry.note.anchor ? { anchor: entry.note.anchor } : {}) };
      items.push(item);
      ids.add(item.notebookId);
    } else {
      item = { id: entry.id, kind: 'heading', title: entry.title || UNTITLED };
    }
    return { item, ...(entry.title ? { title: entry.title } : {}), ...(entry.annotation ? { annotation: entry.annotation } : {}), links, children: entry.children.map(node) };
  };
  const nodes = outlineBook(outline.content ?? '', outline.path, scope, isNote, folderNotes, folders).map(node);
  return { row: { id: `outline:${outline.path}`, kind: 'custom', name: outline.title, notebookId: outline.notebookId, path: outline.path, view: 'book', items }, nodes, notebookIds: [...ids] };
}

/** The notes a model's link rows may name without their file names (each row's other `noteLinkCandidates`), to read in one lookup. */
export function outlineLinkCandidates(model: OutlineBookModel): NoteRef[] {
  const refs: NoteRef[] = [];
  const visit = (node: OutlineNode) => {
    for (const link of node.links) if ('item' in link) { for (const path of noteLinkCandidates(link.item.path).slice(1)) refs.push({ notebookId: link.item.notebookId, path }); }
    node.children.forEach(visit);
  };
  model.nodes.forEach(visit);
  return refs;
}

/**
 * The folders whose listing may name a model's link rows by their site slug or slugged folder names (`noteLinkListedFolders`, read
 * through `folders`): those of the rows none of whose candidates is among `found` (the notes the candidate lookup read). None is
 * listed when a candidate is a note.
 */
export function outlineSlugFolders(model: OutlineBookModel, found: ReadonlySet<string>, folders?: FolderTree): NoteRef[] {
  const listed = new Map<string, NoteRef>();
  const visit = (node: OutlineNode) => {
    for (const link of node.links) {
      if (!('item' in link)) continue;
      if (noteLinkCandidates(link.item.path).some(path => found.has(path))) continue;
      for (const folder of noteLinkListedFolders(link.item.path, folders)) listed.set(`${link.item.notebookId}\n${folder}`, { notebookId: link.item.notebookId, path: folder });
    }
    node.children.forEach(visit);
  };
  model.nodes.forEach(visit);
  return [...listed.values()];
}

/**
 * The book's chapters for an outline's nodes: a note entry is its note's chapter as a compilation's item would be (missing once the
 * notes have loaded without it), titled with the entry's own text where it has one; a heading is a chapter heading whose members are
 * its children, and holds none when it has no children.
 */
export function outlineChapters(nodes: readonly OutlineNode[], notes: readonly NoteListItem[], assets: readonly CompilationAsset[], loading: boolean, notebooks: readonly Pick<NotebookConfig, 'id' | 'root'>[]): BookChapter[] {
  const chapter = (node: OutlineNode): BookChapter => {
    const members = node.children.length ? node.children.map(chapter) : undefined;
    const extras = { ...(node.annotation ? { annotation: node.annotation } : {}), ...(node.links.length ? { links: node.links } : {}), ...(members ? { members } : {}) };
    if (node.item.kind === 'heading') return { id: node.item.id, anchor: chapterAnchor(node.item), kind: 'heading', title: node.item.title, missing: false, item: node.item, ...extras };
    const own = bookChapters([node.item], notes, assets, loading, notebooks)[0];
    return { ...own, ...(node.title ? { title: node.title, fixedTitle: true } : {}), ...extras };
  };
  return nodes.map(chapter);
}
