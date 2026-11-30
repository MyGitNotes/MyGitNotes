import type { CompilationRow } from './compilation.js';
import { addToChapter, contentItems } from './compilation-chapters.js';
import { COMPILATION_MAX_ITEMS, COMPILATION_SIZES, type CompilationItem } from './compilation-format.js';
import { compilationNotes } from './compilation-membership.js';
import { type NestingRefusal, nestingRefusal } from './compilation-nesting.js';
import type { NoteGraphLink } from './note-graph.js';
import { type FilterableNote, type NoteRef, noteRefKey } from './note-query.js';

/**
 * 放進合輯: adding notes to a compilation (decisions 12 and 18). Filing never moves a note into a custom compilation;
 * it adds an item. A tag compilation takes a note through its tag and a folder compilation through its folder, so
 * filing there tags or moves the note; a general filter decides its notes itself and takes none.
 */

type CustomRow = Extract<CompilationRow, { kind: 'custom'; }>;

/** Whether a compilation is shown as 卡片盒 (the lane, in any card size): a box, listed first when filing. */
export const isCardBoxRow = (row: CompilationRow): boolean => (COMPILATION_SIZES as readonly string[]).includes(row.view);

/** Membership without a study's status filter, which narrows what is studied, not what a compilation holds. */
const held = (row: CompilationRow): CompilationRow => ({ ...row, study: undefined });

/**
 * The compilations a note is in: a custom one that pins it, or a dynamic one whose filter takes it. `notes` is where
 * the note's tags, status and metadata are read for a dynamic one; a note missing from it is in custom ones only.
 */
export function compilationsContaining<T extends FilterableNote>(note: NoteRef, rows: readonly CompilationRow[], notes: readonly T[]): CompilationRow[] {
  const member = notes.find(candidate => candidate.notebookId === note.notebookId && candidate.path === note.path);
  return rows.filter(row => row.kind === 'custom' ? row.items.some(item => item.kind === 'note' && item.notebookId === note.notebookId && item.path === note.path) : member !== undefined && compilationNotes(held(row), [member]).length > 0);
}

/** Where filed notes go in a custom compilation: right after an item, or at the end of the chapter a heading starts; the end when neither is given or found. */
export type FilingPlace = { after: string; } | { chapter: string; };
export interface FilingOptions {
  at?: FilingPlace;
  /** The compilation cannot be written (a reader, a read-only workspace or file). */
  readOnly?: boolean;
  /** The id of a new item; a random UUID by default. */
  makeId?: () => string;
}
/**
 * Why notes cannot be filed: the compilation cannot be written, a general filter decides its notes, a folder or tag
 * compilation of another notebook (a note never moves across notebooks, and a tag source keeps its own notebook), a
 * note the compilation would not take even tagged or moved (hidden, or not an ordinary note), no room for the items
 * (`COMPILATION_MAX_ITEMS`), or a nesting refusal (`nestingRefusal`).
 */
export type FilingRefusal = 'readOnly' | 'filter' | 'otherNotebook' | 'notTaken' | 'full' | NestingRefusal;
/**
 * What filing writes. `added` are the notes it files, in the order given; `skipped` those the compilation already
 * holds, which the notice counts. `items`: the custom compilation's row with the new `note` items; `tag`: the tag to
 * add to each added note; `move`: the folder to move each added note to. `refused` names the reason and, when one
 * note causes it, that note; nothing is written then.
 */
export type FilingPlan<T> = { kind: 'items'; row: CustomRow; added: T[]; skipped: T[]; } | { kind: 'tag'; tag: string; added: T[]; skipped: T[]; } | { kind: 'move'; folder: string; added: T[]; skipped: T[]; } | { kind: 'refused'; reason: FilingRefusal; note?: T; };

const refused = <T>(reason: FilingRefusal, note?: T): FilingPlan<T> => ({ kind: 'refused', reason, ...(note ? { note } : {}) });
const newItemId = () => globalThis.crypto.randomUUID();
const fileName = (path: string) => path.slice(path.lastIndexOf('/') + 1);

/**
 * The plan for filing `notes` into `row`, all or nothing: one refused note refuses the whole plan. A note chosen twice
 * is filed once. `notes` carry their tags, status and listing metadata (a compilation's id and compilation count,
 * which the nesting refusal reads).
 */
export function filingPlan<T extends FilterableNote>(row: CompilationRow, notes: readonly T[], { at, readOnly, makeId = newItemId }: FilingOptions = {}): FilingPlan<T> {
  if (readOnly) return refused('readOnly');
  const membership = held(row);
  const seen = new Set<string>();
  const added: T[] = [];
  const skipped: T[] = [];
  for (const note of notes) {
    const key = noteRefKey(note);
    if (seen.has(key)) continue;
    seen.add(key);
    (compilationNotes(membership, [note]).length ? skipped : added).push(note);
  }
  if (row.kind === 'custom') return itemsPlan(row, added, skipped, at, makeId);
  const source = row.source;
  if (source.kind === 'filter') return refused('filter');
  for (const note of added) {
    if (note.notebookId !== source.notebookId) return refused('otherNotebook', note);
    const filed = source.kind === 'tag' ? { ...note, tags: [...note.tags, source.tag] } : { ...note, path: `${source.path}/${fileName(note.path)}` };
    if (!compilationNotes(membership, [filed]).length) return refused('notTaken', note);
  }
  return source.kind === 'tag' ? { kind: 'tag', tag: source.tag, added, skipped } : { kind: 'move', folder: source.path, added, skipped };
}

function itemsPlan<T extends FilterableNote>(row: CustomRow, added: T[], skipped: T[], at: FilingPlace | undefined, makeId: () => string): FilingPlan<T> {
  for (const note of added) {
    const refusal = nestingRefusal(row, note, note.metadata);
    if (refusal) return refused(refusal, note);
  }
  if (added.length && contentItems(row.items).length + added.length > COMPILATION_MAX_ITEMS) return refused('full');
  const fresh: CompilationItem[] = added.map(note => ({ id: makeId(), kind: 'note', path: note.path, notebookId: note.notebookId }));
  let items: CompilationItem[];
  if (at && 'chapter' in at) items = fresh.reduce((list, item) => addToChapter(list, item, at.chapter), row.items);
  else {
    const after = at ? row.items.findIndex(item => item.id === at.after) : -1;
    const index = after < 0 ? row.items.length : after + 1;
    items = [...row.items.slice(0, index), ...fresh, ...row.items.slice(index)];
  }
  return { kind: 'items', row: { ...row, items }, added, skipped };
}

/** The folder a notebook's cards go to when no compilation names one: `inbox` at the notebook's root (open question E1). */
export const INBOX_FOLDER = 'inbox';
/** The notebook's inbox folder, a repository path; a notebook at the repository's root (`''` or `.`) has `inbox`. */
export const inboxFolder = (notebook: { root: string; }): string => {
  const root = notebook.root.trim().replace(/\/+$/, '');
  return root && root !== '.' ? `${root}/${INBOX_FOLDER}` : INBOX_FOLDER;
};

/**
 * Where a card made for `row` is written: a folder compilation's own folder, so the card is one of its notes; else the
 * compilation's `cards.folder` (a general filter takes no card and ignores it); else the inbox folder of `notebook`,
 * the compilation's notebook.
 */
export function cardFolder(row: CompilationRow, notebook: { root: string; }): string {
  if (row.kind === 'dynamic' && row.source.kind === 'folder') return row.source.path;
  const filter = row.kind === 'dynamic' && row.source.kind === 'filter';
  return (!filter && row.cards?.folder) || inboxFolder(notebook);
}

/**
 * A compilation offered for filing a note, and why: `linked` members are linked to or from the note, `tags` are the
 * note's tags among the compilation's own `tags`; each counts one toward `score`. `box` marks one shown as 卡片盒.
 */
export interface CompilationSuggestion<R extends CompilationRow = CompilationRow> {
  row: R;
  box: boolean;
  linked: number;
  tags: string[];
  score: number;
}

/**
 * The compilations to file a note into, best first: those shown as 卡片盒 first, then by score. `rows` come in
 * last-edit order, which ties and zero scores keep. `links` are the note graph's links (ids `noteRefKey`), read in
 * either direction; `members` the notes whose membership of a dynamic compilation is read (a custom one's are its
 * items).
 */
export function suggestCompilations<R extends CompilationRow>(note: NoteRef & { tags: readonly string[]; }, rows: readonly R[], links: readonly NoteGraphLink[], members: readonly FilterableNote[]): CompilationSuggestion<R>[] {
  const own = noteRefKey(note);
  const linked = new Set<string>();
  for (const link of links) {
    if (link.source === own) linked.add(link.target);
    if (link.target === own) linked.add(link.source);
  }
  linked.delete(own);
  // Only linked notes can score, so a dynamic compilation's membership is read for them alone.
  const linkedMembers = members.filter(member => linked.has(noteRefKey(member)));
  const noteTags = [...new Set(note.tags)];
  const suggestions = rows.map(row => {
    const keys = row.kind === 'custom' ? row.items.flatMap(item => item.kind === 'note' ? [noteRefKey(item)] : []) : compilationNotes(held(row), linkedMembers).map(noteRefKey);
    const count = new Set(keys.filter(key => linked.has(key))).size;
    const rowTags = new Set(row.tags);
    const tags = noteTags.filter(tag => rowTags.has(tag));
    return { row, box: isCardBoxRow(row), linked: count, tags, score: count + tags.length };
  });
  // Array sort is stable, so equal rows keep their last-edit order.
  return suggestions.sort((a, b) => Number(b.box) - Number(a.box) || b.score - a.score);
}
