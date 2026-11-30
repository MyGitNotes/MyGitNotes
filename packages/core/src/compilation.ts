import { parseNotebookKey } from './notebook-key.js';
import type { StudyProgression } from './study-stages.js';
import type { FilterableNote } from './note-query.js';
import { compilationExtensions } from './compilation-yaml.js';
import { type CompilationBoard, fitBoard, remapBoardItems } from './compilation-board.js';
import { type CompilationFocus, fitFocus, remapFocusItems } from './compilation-focus.js';
import { type CompilationSource, sourceFile, sourceRow, sourceTakes } from './compilation-source.js';
import type { BuiltinSortField, MetadataSortField } from './note-sort.js';
import { COMPILATION_MAX_HEADINGS, COMPILATION_MAX_ORDER } from './compilation-primitives.js';
import { COMPILATION_MAX_ITEMS, COMPILATION_SUFFIX, type CompilationExtraFields, type CompilationFile, compilationFileStem, type CompilationItem, type GraphLayout, isHeadingItem, serializeCompilation } from './compilation-format.js';
import { editCompilationText } from './compilation-text-edits.js';

export * from './compilation-board.js';
export * from './compilation-focus.js';
export * from './board-placement.js';
export * from './compilation-format.js';
export * from './compilation-nesting.js';
export * from './compilation-source.js';
export * from './compilation-text-edits.js';
export { COMPILATION_MAX_HEADINGS, COMPILATION_MAX_ORDER };

/** The workspace `schema_version` that replaced the Screen file with compilation files. */
export const COMPILATION_SCHEMA_VERSION = 3;

/** The items that name content: every item but the chapter headings. */
export function contentItems<T extends { kind: string; }>(items: readonly T[]): Exclude<T, { kind: 'heading'; }>[] {
  return items.filter((item): item is Exclude<T, { kind: 'heading'; }> => item.kind !== 'heading');
}
/** One chapter of a compilation: a heading and the items up to the next one, or a single item before the first heading. */
export interface CompilationChapter<T extends { kind: string; }> {
  heading?: Extract<T, { kind: 'heading'; }>;
  items: Exclude<T, { kind: 'heading'; }>[];
}
/**
 * The chapter structure of a flat item list: each heading collects the items after it up to the next heading,
 * and an item before the first heading is a chapter of its own. A list without headings gives one chapter per item.
 */
export function compilationChapters<T extends { kind: string; }>(items: readonly T[]): CompilationChapter<T>[] {
  const chapters: CompilationChapter<T>[] = [];
  let current: CompilationChapter<T> | undefined;
  for (const item of items) {
    if (isHeadingItem(item)) chapters.push(current = { heading: item, items: [] });
    else if (current) current.items.push(item as Exclude<T, { kind: 'heading'; }>);
    else chapters.push({ items: [item as Exclude<T, { kind: 'heading'; }>] });
  }
  return chapters;
}

/** Inserts an item as the last item of the chapter a heading starts (before the next heading), or at the end when no heading is named or found. */
export function addToChapter<T extends { id: string; kind: string; }>(items: readonly T[], item: T, headingId?: string): T[] {
  const start = headingId === undefined ? -1 : items.findIndex(candidate => candidate.id === headingId && candidate.kind === 'heading');
  if (start < 0) return [...items, item];
  const next = items.findIndex((candidate, index) => index > start && candidate.kind === 'heading');
  const at = next < 0 ? items.length : next;
  return [...items.slice(0, at), item, ...items.slice(at)];
}

export type CompilationView = 'thumbnail' | 'small' | 'medium' | 'graph' | 'book' | 'board' | 'focus';
export const COMPILATION_VIEWS: readonly CompilationView[] = ['thumbnail', 'small', 'medium', 'graph', 'book', 'board', 'focus'];
export interface CompilationStudy {
  filter: 'all' | 'due' | 'future' | 'paused';
  dueFirst: boolean;
  status?: string;
}
export interface CompilationSort {
  /** `manual` follows the row's `manualOrder`, then the members it does not name, oldest update first; `metadata.<key>` sorts by a frontmatter key, as the Notes list does. */
  field: BuiltinSortField | MetadataSortField | 'manual';
  order: 'asc' | 'desc';
}
interface CompilationRowBase extends CompilationExtraFields {
  id: string;
  name: string;
  notebookId: string;
  /** The file's repository-relative path. */
  path: string;
  view: CompilationView;
  /** The stored lane card size, kept while `view` is book, graph or board so switching back restores it. */
  size?: CompilationFile['size'];
  tags?: string[];
  status?: string;
  graph?: GraphLayout;
  /** Card positions, sections, text and arrows; kept whatever the arrangement, so switching back restores the board. */
  board?: CompilationBoard;
  /** The Focus display's panes and tabs; kept whatever the arrangement, as `board` is. */
  focus?: CompilationFocus;
  progression?: StudyProgression;
  study?: CompilationStudy;
}
export type CompilationRow = (CompilationRowBase & { kind: 'custom'; items: CompilationItem[]; }) | (CompilationRowBase & { kind: 'dynamic'; source: CompilationSource; sort?: CompilationSort; /** Member paths in the order the user set; kept while another sort is chosen. */ manualOrder?: string[]; /** One chapter per folder that holds members. */ group?: 'folder'; });
/** What the browser holds of a notebook's compilations. */
export interface CompilationPage {
  rows: CompilationRow[];
}

/**
 * The lane model of a stored compilation: arrangement and size fold into `view`, and items carry their notebook.
 * `notebookOf` names the notebook of the compilation's repository that holds a path; a path in none falls back to
 * the owner's notebook, where its lookup misses and the item renders missing.
 */
export function compilationRow(file: CompilationFile, owner: { notebookId: string; path: string; }, notebookOf: (path: string) => string | undefined = () => undefined): CompilationRow {
  const notebookAt = (path: string) => notebookOf(path) ?? owner.notebookId;
  const view: CompilationView = file.arrangement === 'lane' ? file.size ?? 'small' : file.arrangement;
  const base = { ...compilationExtraFields(file), id: file.id, name: file.title, notebookId: owner.notebookId, path: owner.path, view, ...(file.size ? { size: file.size } : {}), ...(file.tags?.length ? { tags: file.tags } : {}), ...(file.status ? { status: file.status } : {}), ...(file.graph ? { graph: file.graph } : {}), ...(file.board ? { board: file.board } : {}), ...(file.focus ? { focus: file.focus } : {}), ...(file.progression ? { progression: file.progression } : {}), ...(file.study ? { study: file.study } : {}) };
  if (file.items) {
    return { ...base, kind: 'custom', items: file.items.map(item => item.kind === 'youtube' || item.kind === 'heading' ? item : { ...item, notebookId: notebookAt(item.path) }) };
  }
  const source = file.source!;
  return { ...base, kind: 'dynamic', source: sourceRow(source, owner.notebookId, notebookAt), ...(file.sort ? { sort: file.sort } : {}), ...(file.group ? { group: file.group } : {}), ...(file.manualOrder?.length ? { manualOrder: file.manualOrder } : {}) };
}

/** Descriptive fields that belong to the whole compilation, independent of source and arrangement. */
export function compilationExtraFields(value?: CompilationExtraFields): CompilationExtraFields {
  const description = value?.description;
  const extensions = value?.[compilationExtensions];
  return { ...(description ? { description } : {}), ...(extensions ? { [compilationExtensions]: extensions } : {}) };
}

/** The stored form of a lane model; the inverse of `compilationRow`. */
export function compilationFile(row: CompilationRow): CompilationFile {
  const lane = row.view !== 'graph' && row.view !== 'book' && row.view !== 'board' && row.view !== 'focus';
  const size = lane ? row.view as CompilationFile['size'] : row.size;
  const common = { ...compilationExtraFields(row), version: 1 as const, id: row.id, title: row.name, arrangement: lane ? 'lane' as const : row.view as 'graph' | 'book' | 'board' | 'focus', ...(size ? { size } : {}), ...(row.tags?.length ? { tags: row.tags } : {}), ...(row.status ? { status: row.status } : {}), ...(row.study ? { study: row.study } : {}), ...(row.progression ? { progression: row.progression } : {}), ...(row.graph ? { graph: row.graph } : {}) };
  // Every way the app removes an item writes through here, so a removed item's card, section and arrows go with it.
  const board = row.board && fitBoard(row.board, row.kind === 'custom' ? { items: row.items } : { group: row.group });
  // Likewise a removed item's tabs; its panes stay (D4).
  const focus = row.focus && fitFocus(row.focus, row.kind === 'custom' ? { items: row.items } : {});
  if (row.kind === 'custom') return { ...common, ...(board ? { board } : {}), ...(focus ? { focus } : {}), items: row.items.map(item => item.kind === 'youtube' || item.kind === 'heading' ? item : { id: item.id, kind: item.kind, path: item.path, ...(item.kind === 'note' && item.anchor ? { anchor: item.anchor } : {}) }) };
  return { ...common, ...(board ? { board } : {}), ...(focus ? { focus } : {}), source: sourceFile(row.source), ...(row.sort ? { sort: row.sort } : {}), ...(row.group ? { group: row.group } : {}), ...(row.manualOrder?.length ? { manualOrder: row.manualOrder } : {}) };
}

/**
 * The text `row` is stored as, written over `raw`, the file's stored text: only the fields the row changes are written
 * there, every other byte kept (`editCompilationText`). Without stored text, or when it does not open or the edit
 * cannot be made in place, the whole file is written (`serializeCompilation`).
 */
export function updateCompilationText(raw: string | undefined, row: CompilationRow): string {
  const file = compilationFile(row);
  return (raw === undefined ? undefined : editCompilationText(raw, file)) ?? serializeCompilation(file);
}

/** A file name stem from a title: letters and digits of any script, dashes between words. */
export function compilationSlug(name: string): string {
  const slug = name.normalize('NFKC').toLowerCase().replace(/[\s_]+/g, '-').replace(/[^\p{L}\p{N}-]+/gu, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 60).replace(/-$/, '');
  return slug || 'compilation';
}

/** `<dir>/<stem>.compilation.yml`, suffixed `-2`, `-3` … until `taken` does not hold it. */
export function uniqueCompilationPath(directory: string, stem: string, taken: (path: string) => boolean): string {
  const base = directory ? directory.replace(/\/$/, '') + '/' : '';
  let path = `${base}${stem}${COMPILATION_SUFFIX}`;
  for (let n = 2; taken(path); n++) path = `${base}${stem}-${n}${COMPILATION_SUFFIX}`;
  return path;
}

const newItemId = () => globalThis.crypto.randomUUID();

/**
 * The copy of a compilation: title `<title> copy`, a fresh identity and fresh item ids. `usedIds` are the ids already in the repository.
 * Fields MGN does not know are left out: one may identify the original (the blog's `translationKey`), and nothing tells which.
 */
export function copyCompilation(file: CompilationFile, usedIds: Iterable<string>, makeId: () => string = newItemId): CompilationFile {
  const used = new Set(usedIds);
  let next = `${file.id}-copy`.slice(0, 64);
  for (let n = 2; used.has(next); n++) next = `${file.id.slice(0, 64 - String(n).length - 6)}-copy-${n}`;
  const title = `${file.title} copy`.length <= 100 ? `${file.title} copy` : `${file.title.slice(0, 95).trimEnd()} copy`;
  const { [compilationExtensions]: _extensions, ...known } = file;
  const ids = new Map(file.items?.map(item => [item.id, makeId()]));
  return { ...known, id: next, title, ...(file.items ? { items: file.items.map(item => ({ ...item, id: ids.get(item.id)! })) } : {}), ...(file.board ? { board: remapBoardItems(file.board, ids) } : {}), ...(file.focus ? { focus: remapFocusItems(file.focus, ids) } : {}) };
}

/** The file a copy of `path` is written to: `<name>-copy.compilation.yml` beside it. */
export function compilationCopyPath(path: string, taken: (path: string) => boolean): string {
  const slash = path.lastIndexOf('/');
  return uniqueCompilationPath(path.slice(0, Math.max(slash, 0)), `${compilationFileStem(path)}-copy`, taken);
}

type MemberNote = FilterableNote;
/**
 * Membership, the one test for every caller (lane cards, boards holding a note, study, the order dialog); folder
 * shortcuts stay shortcuts. A pinned note matches by its own notebook and path, a dynamic member by its source's
 * filter, read as the server reads it for the source's query (`sourceNoteQuery`).
 */
export function compilationNotes<T extends MemberNote>(row: CompilationRow, notes: T[]): T[] {
  const takes = row.kind === 'dynamic' ? sourceTakes(row.source) : undefined;
  return notes.filter(note => {
    if (row.study?.status && note.status !== row.study.status) return false;
    if (row.kind === 'custom') return row.items.some(item => item.kind === 'note' && item.path === note.path && item.notebookId === note.notebookId);
    // A filter that takes compilations takes its own file too; a compilation is never a member of itself.
    return takes!(note) && !(note.path === row.path && note.notebookId === row.notebookId);
  });
}
export function compilationNotePaths<T extends MemberNote>(row: CompilationRow, notes: T[]): string[] {
  return compilationNotes(row, notes).map(note => note.path);
}

/** Whether a compilation is a whiteboard: arranged as one (the graph arrangement it replaces included) or holding board data. */
export const isBoardRow = (row: CompilationRow) => row.view === 'board' || row.view === 'graph' || row.board !== undefined;

/**
 * The boards a note is a card on: a custom board that pins it, or a dynamic board whose query takes it. `notes` is
 * where the note's tags, status and metadata are read for a dynamic board; a note missing from it is on custom boards only.
 */
export function boardsContaining<T extends MemberNote>(note: { notebookId: string; path: string; }, rows: readonly CompilationRow[], notes: readonly T[]): CompilationRow[] {
  const member = notes.find(candidate => candidate.notebookId === note.notebookId && candidate.path === note.path);
  return rows.filter(row => isBoardRow(row) && (row.kind === 'custom' ? row.items.some(item => item.kind === 'note' && item.notebookId === note.notebookId && item.path === note.path) : member !== undefined && compilationNotes({ ...row, study: undefined }, [member]).length > 0));
}

/** The repository a notebook key names; a bare local id stands for itself. */
const repositoryOf = (notebookId: string) => parseNotebookKey(notebookId)?.alias ?? notebookId;

/** Moves a pinned item between custom compilations of one repository, whichever of its notebooks they live in. */
export function moveCompilationItem(page: CompilationPage, itemId: string, targetRowId: string, index: number, sameRepository: (a: string, b: string) => boolean = (a, b) => repositoryOf(a) === repositoryOf(b)): CompilationPage {
  const source = page.rows.find(row => row.kind === 'custom' && row.items.some(item => item.id === itemId));
  const target = page.rows.find(row => row.id === targetRowId);
  if (source?.kind !== 'custom' || target?.kind !== 'custom') throw new Error('Only custom compilations accept moved items');
  if (!sameRepository(source.notebookId, target.notebookId)) throw new Error('Items stay inside their repository');
  const item = source.items.find(item => item.id === itemId)!;
  // A heading's items would not travel with it, so it stays in its compilation; within it, it moves alone.
  if (source.id !== target.id && item.kind === 'heading') throw new Error('Chapter headings stay in their compilation');
  if (source.id !== target.id && contentItems(target.items).length >= COMPILATION_MAX_ITEMS) throw new Error('Compilation has too many pinned items');
  const rows = page.rows.map(row => {
    if (row.kind !== 'custom') return row;
    const items = row.items.filter(item => item.id !== itemId);
    if (row.id === targetRowId) items.splice(Math.max(0, Math.min(index, items.length)), 0, item);
    return { ...row, items };
  });
  return { ...page, rows };
}

export function parseYouTubeUrl(value: string): { videoId: string; start: number; } | null {
  try {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null;
    const host = url.hostname.toLowerCase();
    let videoId = '';
    if (host === 'youtu.be') videoId = url.pathname.slice(1);
    else if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'www.youtube-nocookie.com'].includes(host)) {
      videoId = url.pathname === '/watch' ? url.searchParams.get('v') || '' : url.pathname.match(/^\/(?:embed|shorts|live)\/([\w-]{11})\/?$/)?.[1] || '';
    }
    if (!/^[\w-]{11}$/.test(videoId)) return null;
    const time = url.searchParams.get('start') || url.searchParams.get('t') || '0';
    const match = time.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
    const seconds = /^\d+$/.test(time) ? Number(time) : match ? Number(match[1] || 0) * 3600 + Number(match[2] || 0) * 60 + Number(match[3] || 0) : 0;
    return { videoId, start: Math.min(seconds, 86400) };
  } catch {
    return null;
  }
}
