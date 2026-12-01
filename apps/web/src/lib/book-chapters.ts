import { compilationChapters, type CompilationItem, isCompilationItem } from '@mygitnotes/core/compilation';
import type { NoteListItem } from '@mygitnotes/core/note-query';
import { type CompilationAsset, compilationItemTitle } from '../components/CompilationCard.js';
import type { NotebookConfig } from './types.js';
import { outsideNotebook } from './compilation-rows.js';
import { itemSection } from './compilation-content.js';
import type { NoteSection } from './note-navigation.js';

/** A link row under a book entry: a web address, or an asset of the repository that opens as an asset item does. */
export type BookLinkRow = { label: string; url: string; } | { label: string; item: Extract<CompilationItem, { kind: 'asset'; }>; };

export interface BookChapter {
  /** The compilation item's id. */
  id: string;
  /** The heading's anchor in the book body; unique among the compilation's chapters and sub-sections. */
  anchor: string;
  kind: CompilationItem['kind'];
  title: string;
  /** The item names a note or file that is not there. */
  missing: boolean;
  item: CompilationItem;
  note?: NoteListItem;
  asset?: CompilationAsset;
  /** The section a heading-anchored note shows, once its note has loaded and the heading is there. */
  section?: NoteSection;
  /** `title` is the entry's own (an outline item's text beside its link), shown in place of its note's. */
  fixedTitle?: boolean;
  /** Short text under the title: an outline item's 註記. */
  annotation?: string;
  /** Link rows under the title: an outline item's links to assets and web addresses. */
  links?: readonly BookLinkRow[];
  /**
   * The chapters one level down: a chapter heading's items (a heading may hold none), or the entries under any chapter of a book
   * whose structure has more levels. Absent for an item's own chapter in a compilation.
   */
  members?: BookChapter[];
}

/** One line of the contents list: a chapter, or a folder's note beneath it. */
export interface BookEntry {
  anchor: string;
  title: string;
  /** 0 for a chapter, 1 for an item under a chapter heading or a folder's note section, 2 for a note of a folder under a heading. */
  level: 0 | 1 | 2;
  missing?: boolean;
  /** The entry is a chapter heading. */
  heading?: boolean;
  /** The entry is a note's section; `status` is that note's status. */
  note?: boolean;
  status?: string;
}

export const chapterAnchor = (item: CompilationItem) => `chapter:${item.id}`;
/** A folder's note section; `path` names the note within the folder chapter. */
export const sectionAnchor = (item: CompilationItem, path: string) => `${chapterAnchor(item)}/${path}`;

/**
 * The book's chapters: the compilation's members in the order lane cards would show them. A chapter heading is a
 * chapter whose `members` are the items up to the next heading; an item before the first heading is a chapter of its
 * own. A note that has not been found is only missing once the notes have loaded; a file or folder outside its
 * notebook's root is missing at once, given `notebooks`.
 */
export function bookChapters(items: readonly CompilationItem[], notes: readonly NoteListItem[], assets: readonly CompilationAsset[], loading = false, notebooks: readonly Pick<NotebookConfig, 'id' | 'root'>[] = []): BookChapter[] {
  const noteList = [...notes], assetList = [...assets];
  const itemChapter = (item: CompilationItem): BookChapter => {
    const note = item.kind === 'note' ? noteList.find(candidate => candidate.path === item.path && candidate.notebookId === item.notebookId) : undefined;
    const asset = item.kind === 'asset' ? assetList.find(candidate => candidate.path === item.path && candidate.notebookId === item.notebookId) : undefined;
    // A heading-anchored note whose heading is gone is missing too, once its content is there to tell.
    const section = itemSection(item, note);
    const missing = outsideNotebook(item, notebooks) || (item.kind === 'note' ? !note && !loading || section === null : item.kind === 'asset' && !asset);
    return { id: item.id, anchor: chapterAnchor(item), kind: item.kind, title: compilationItemTitle(item, noteList, assetList), missing, item, ...(note ? { note } : {}), ...(asset ? { asset } : {}), ...(section ? { section } : {}) };
  };
  return compilationChapters(items).map(chapter => chapter.heading ? { id: chapter.heading.id, anchor: chapterAnchor(chapter.heading), kind: 'heading', title: chapter.heading.title, missing: false, item: chapter.heading, members: chapter.items.map(itemChapter) } : itemChapter(chapter.items[0]));
}

/**
 * The chapters of a compilation nested in the book as `outer`, in the nested compilation's own structure. Their ids
 * sit under the outer item's (`<outer id>/<item id>`), so their anchors, editing slots and contents entries belong to
 * the outer chapter and never meet another compilation's item ids.
 */
export function nestedChapters(outer: Pick<BookChapter, 'id'>, items: readonly CompilationItem[], notes: readonly NoteListItem[], assets: readonly CompilationAsset[], loading = false, notebooks: readonly Pick<NotebookConfig, 'id' | 'root'>[] = []): BookChapter[] {
  return bookChapters(items.map(item => ({ ...item, id: `${outer.id}/${item.id}` })), notes, assets, loading, notebooks);
}

/** Every chapter and every chapter under it at any level, in book order. */
export const allChapters = (chapters: readonly BookChapter[]): BookChapter[] => chapters.flatMap(chapter => [chapter, ...allChapters(chapter.members ?? [])]);

/** A contents level one deeper than `level`, never deeper than 2. */
const deeper = (level: number): BookEntry['level'] => Math.min(2, level + 1) as BookEntry['level'];

/**
 * The contents list: every chapter in order, each folder's note sections beneath it, and the live title
 * of the section being edited in place of the saved one. A chapter reports its sections at levels relative to its
 * own (a folder's notes at 1), placed under it and never deeper than level 2.
 */
export function bookEntries(chapters: readonly BookChapter[], sections: ReadonlyMap<string, readonly BookEntry[]>, liveTitles: ReadonlyMap<string, string> = new Map()): BookEntry[] {
  const titled = (entry: BookEntry): BookEntry => ({ ...entry, title: liveTitles.get(entry.anchor) || entry.title });
  // A heading, or an item and the note sections of its folder; the chapters under either sit one level further in.
  const entry = (chapter: BookChapter, level: BookEntry['level']): BookEntry[] => {
    const own = chapter.kind === 'heading' ? [titled({ anchor: chapter.anchor, title: chapter.title, level, heading: true })] : [titled({ anchor: chapter.anchor, title: chapter.title, level, ...(chapter.missing ? { missing: true } : {}), ...(chapter.kind === 'note' ? { note: true, ...(chapter.note?.status ? { status: chapter.note.status } : {}) } : {}) }), ...(sections.get(chapter.id) ?? []).map(section => titled({ ...section, level: Math.min(2, level + section.level) as BookEntry['level'] }))];
    return [...own, ...(chapter.members ?? []).flatMap(member => entry(member, deeper(level)))];
  };
  return chapters.flatMap(chapter => entry(chapter, 0));
}

/**
 * The contents entry of the section that edits in the compilation's slot `slot`: a chapter's own id,
 * `<folder id>:<note path>` for a note section under a folder chapter, or a nested compilation's section. `null`
 * when no chapter owns the slot.
 */
export function slotAnchor(slot: string, chapters: readonly BookChapter[]): string | null {
  const every = allChapters(chapters);
  const own = every.find(chapter => chapter.id === slot);
  if (own) return own.anchor;
  const folder = every.find(chapter => chapter.kind === 'folder' && slot.startsWith(`${chapter.id}:`));
  if (folder) return sectionAnchor(folder.item, slot.slice(folder.id.length + 1));
  // A nested compilation's item edits as `<outer id>/<item id>`, a note of its folder as `<outer id>/<item id>:<path>`. A stored
  // item id holds no colon; a dynamic member's (`dynamic:<id>:<path>`) does, but a dynamic compilation has no folders.
  const nested = every.find(chapter => isCompilationItem(chapter.item) && slot.startsWith(`${chapter.id}/`));
  if (!nested) return null;
  const rest = slot.slice(nested.id.length + 1), colon = rest.startsWith('dynamic:') ? -1 : rest.indexOf(':');
  return colon < 0 ? `chapter:${slot}` : `chapter:${nested.id}/${rest.slice(0, colon)}/${rest.slice(colon + 1)}`;
}
