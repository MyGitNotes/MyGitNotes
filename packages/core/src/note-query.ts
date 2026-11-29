import { isOutlinePath } from './outline.js';
import type { RevisionSet } from './repository.js';
import type { LiveNoteState, NotebookConfig, NoteItem } from './types.js';
import type { SortField, SortOrder } from './note-sort.js';
import type { TodoTask } from './note-agenda.js';
import type { NoteGraphData } from './note-graph.js';
import { isNoteHidden, resolveNoteStatuses } from './note-status.js';

export const NOTE_DESCRIPTION_LIMIT = 240;

/** Frontmatter description, else the opening body line, bounded so a listing never carries a note body. */
export function noteDescription(note: { metadata: Record<string, unknown>; content: string; }): string {
  const stated = note.metadata.description;
  if (typeof stated === 'string' && stated.trim()) return stated.trim().slice(0, NOTE_DESCRIPTION_LIMIT);
  return (note.content.split('\n').map(line => line.trim()).find(line => line && !line.startsWith('#')) || '').slice(0, NOTE_DESCRIPTION_LIMIT);
}

/** A listing entry: identity, frontmatter and a bounded description in place of the body. */
export function noteSummary(note: NoteItem) {
  return { id: note.id, path: note.path, notebookId: note.notebookId, title: note.title, description: noteDescription(note), status: note.status ?? null, tags: note.tags, metadata: note.metadata, size: note.size, ...(note.lastCommitAt ? { lastCommitAt: note.lastCommitAt } : {}), ...(note.updated ? { updated: note.updated } : {}), ...(note.live ? { live: note.live } : {}) };
}

/** A note's identity across repositories: its notebook and its repository-relative path. */
export interface NoteRef {
  notebookId: string;
  path: string;
}
/** A string key for a note; notebook ids hold no colon, so the first colon separates the parts. */
export const noteRefKey = (note: NoteRef) => `${note.notebookId}:${note.path}`;
export const sameNote = (a: NoteRef, b: NoteRef) => a.notebookId === b.notebookId && a.path === b.path;

/** A note as returned by list queries; `content` is present only when requested. */
export interface NoteListItem {
  revision?: string;
  id: string;
  path: string;
  notebookId: string;
  title: string;
  status?: string;
  tags: string[];
  metadata: Record<string, unknown>;
  mtime?: number;
  size?: number;
  /** The author date of the newest commit that changed the note's text (`edit-dates.ts`); absent when no commit holds it. */
  lastCommitAt?: string;
  /** The note's edit date: `lastCommitAt`, or the frontmatter `updated` where Git does not hold the note's text (`withEditDate`). */
  updated?: string;
  content?: string;
  /** Body excerpt around a search query's match, present only when the query matched inside content. */
  matchSnippet?: string;
  /** Filename-derived specialized note kind; absent means an ordinary note. */
  kind?: 'compilation' | 'outline';
  /** Why a compilation cannot open. */
  invalid?: string;
  /** The note opens a frontmatter block that cannot be read: lists mark it so, in place of its status. */
  frontmatterInvalid?: true;
  /** Present while the note is checked out to the live editor: title, tags, status and size are the live text's. */
  live?: LiveNoteState;
}

/** What a query returns: ordinary notes (the default), a specialized kind, or all kinds. */
export type NoteKindFilter = 'note' | 'compilation' | 'outline' | 'all';
export const NOTE_KIND_FILTERS: readonly NoteKindFilter[] = ['note', 'compilation', 'outline', 'all'];
export const isCompilationEntry = (note: Pick<NoteListItem, 'kind'>) => note.kind === 'compilation';
/** The kind of an entry; a staged draft that never passed the server is told by its file name. */
export const entryKind = (note: Pick<NoteListItem, 'kind' | 'path'>): Exclude<NoteKindFilter, 'all'> => note.kind ?? (isOutlinePath(note.path) ? 'outline' : note.path.endsWith('.compilation.yml') ? 'compilation' : 'note');

export interface NoteQuery {
  notebookId: string;
  folders: string[];
  descendants: boolean;
  tags: string[];
  tagMode: 'any' | 'all';
  status: string | null;
  /** Matches notes that carry no status; a Kanban board's unassigned column. */
  withoutStatus: boolean;
  showHidden: boolean;
  q: string;
  match: 'all' | 'title';
  exclude: string[];
  sort: SortField;
  order: SortOrder;
  kind: NoteKindFilter;
  /** `folder` orders the notes by their folder first, in the sidebar's folder order, so a list can show one group per folder. */
  group: 'folder' | null;
  /** Keeps the notes in any of these live states (none: every note); the state comes from the live editor, never from frontmatter. */
  live: LiveFilter[];
}

export const DEFAULT_NOTE_QUERY: NoteQuery = { notebookId: 'all', folders: [], descendants: true, tags: [], tagMode: 'any', status: null, withoutStatus: false, showHidden: false, q: '', match: 'all', exclude: [], sort: 'updated', order: 'desc', kind: 'note', group: null, live: [] };

/** A note's state in the live editor: `editing` while it is checked out (編輯中), `pending` while it has no Git path yet (未歸檔). */
export type LiveFilter = 'editing' | 'pending';
export const LIVE_FILTERS: readonly LiveFilter[] = ['editing', 'pending'];
export const noteLiveFilter = (note: Pick<NoteListItem, 'live'>): LiveFilter | null => note.live ? note.live.pending ? 'pending' : 'editing' : null;

/** Search tokens that filter by live state: `is:live` keeps any live note, `is:pending` only a pending one. */
export const NOTE_SEARCH_TOKENS = ['is:live', 'is:pending'] as const;
export type NoteSearchToken = typeof NOTE_SEARCH_TOKENS[number];
const searchToken = (word: string): NoteSearchToken | undefined => NOTE_SEARCH_TOKENS.find(token => token === word.toLowerCase());

/**
 * The tokens of a search, in the order first written, and its free text without them. `parts` are the
 * stretches of text between tokens, each as typed; a note matches when it holds every part, so a token
 * never joins its neighbours into one phrase. A search without tokens is one part, kept as typed.
 * `text` is the parts joined by a space, for display, highlight and snippets.
 */
export function noteSearchTerms(q: string): { text: string; parts: string[]; tokens: NoteSearchToken[]; } {
  const pieces = q.split(/(\s+)/);
  if (!pieces.some(piece => searchToken(piece))) return { text: q, parts: q.trim() ? [q] : [], tokens: [] };
  const tokens: NoteSearchToken[] = [], parts: string[] = [];
  let part = '';
  for (const piece of pieces) {
    const token = searchToken(piece);
    if (!token) {
      part += piece;
      continue;
    }
    if (!tokens.includes(token)) tokens.push(token);
    if (part.trim()) parts.push(part.trim());
    part = '';
  }
  if (part.trim()) parts.push(part.trim());
  return { text: parts.join(' '), parts, tokens };
}

/** Whether some field holds every part of a search's free text, ignoring case. */
export function noteTextMatches(fields: readonly string[], parts: readonly string[]): boolean {
  const lower = fields.map(field => field.toLowerCase());
  return parts.every(part => lower.some(field => field.includes(part.toLowerCase())));
}

/** The search without one token, the rest kept in order. */
export function withoutSearchToken(q: string, token: NoteSearchToken): string {
  return q.split(/\s+/).filter(word => word && searchToken(word) !== token).join(' ');
}

/** Whether a note passes the live-state filter and the search's live tokens. */
export function noteMatchesLive(note: Pick<NoteListItem, 'live'>, live: readonly LiveFilter[] | undefined, tokens: readonly NoteSearchToken[]): boolean {
  const state = noteLiveFilter(note);
  if (live?.length && !(state && live.includes(state))) return false;
  if (tokens.includes('is:live') && !state) return false;
  return !tokens.includes('is:pending') || state === 'pending';
}

export interface NoteQueryPage {
  revisions: RevisionSet;
  notes: NoteListItem[];
  total: number;
  nextCursor: string | null;
}
export interface NotePaths {
  revisions: RevisionSet;
  notes: NoteRef[];
  total: number;
}
/** The counts of one kind of entry, for the filters beside its list. */
export interface KindFacets {
  total: number;
  statuses: Record<string, number>;
  tags: Record<string, number>;
}
export interface NotebookFacets {
  total: number;
  hidden: number;
  statuses: Record<string, number>;
  tags: Record<string, number>;
  directories: Record<string, number>;
  /** The notebook's compilations; notes and compilations are counted apart. */
  compilations: KindFacets;
  outlines: KindFacets;
}
export interface NoteFacets {
  revisions: RevisionSet;
  /** Counts with hidden notes left out unless the request asked for them. */
  notebooks: Record<string, NotebookFacets>;
  /** Counts including hidden notes, from the same pass, so one request serves both views. */
  withHidden: Record<string, NotebookFacets>;
}
export interface NoteAgenda {
  revisions: RevisionSet;
  tasks: TodoTask[];
  dated: NoteListItem[];
  /** Visible notes whose `milestone` frontmatter holds a real date. */
  milestones: NoteListItem[];
}
export interface NoteLookup {
  revisions: RevisionSet;
  notes: NoteListItem[];
}
export type NoteGraph = NoteGraphData & { revisions: RevisionSet; };

/** A pending live note's virtual path, `<root>/.live/<id>.md`: its folder is the notebook root, where it is listed and counted. */
const PENDING_PATH = /^(.+)\/\.live\/[A-Za-z0-9_-]{1,64}\.md$/;
/** The folder a note is listed in: its path's directory, or for a pending live note the notebook root it sits under. */
export const noteDirectory = (path: string) => PENDING_PATH.exec(path)?.[1] ?? path.slice(0, path.lastIndexOf('/'));

/** What the filters of a query read of a note: no title, body or dates. */
export type FilterableNote = Pick<NoteListItem, 'notebookId' | 'path' | 'tags' | 'metadata' | 'status' | 'kind' | 'live'>;

/** Every rule of `noteMatchesQuery` but the free text: the search's live tokens still apply, and no content is needed. */
export function noteMatchesFilters(note: FilterableNote, query: NoteQuery): boolean {
  const kind = query.kind ?? DEFAULT_NOTE_QUERY.kind;
  if (kind !== 'all' && entryKind(note) !== kind) return false;
  if (!query.showHidden && isNoteHidden({ ...note.metadata, status: note.status })) return false;
  if (query.notebookId !== 'all' && note.notebookId !== query.notebookId) return false;
  if (query.exclude.includes(note.path)) return false;
  if (
    query.folders.length && !query.folders.some(folder => {
      const directory = noteDirectory(note.path);
      return directory === folder || (query.descendants && directory.startsWith(folder + '/'));
    })
  ) return false;
  if (query.status && note.status !== query.status) return false;
  if (query.withoutStatus && note.status) return false;
  if (query.tags.length && !(query.tagMode === 'all' ? query.tags.every(tag => note.tags.includes(tag)) : query.tags.some(tag => note.tags.includes(tag)))) return false;
  return noteMatchesLive(note, query.live, noteSearchTerms(query.q).tokens);
}

/** Same rules as `filterNotes`, plus `exclude` and title-only matching. Content must be present when `q` searches content. */
export function noteMatchesQuery(note: NoteListItem, query: NoteQuery): boolean {
  if (!noteMatchesFilters(note, query)) return false;
  const { parts } = noteSearchTerms(query.q);
  if (!parts.length) return true;
  const fields = query.match === 'title' ? [note.title, note.path, note.notebookId] : [note.title, note.path, note.content ?? '', note.status || '', ...note.tags];
  return noteTextMatches(fields, parts);
}

export const NOTE_SNIPPET_CONTEXT = 60;

/** Body excerpt around the first case-insensitive match of `query` in `content`, or undefined when it does not occur there. */
export function noteContentSnippet(content: string, query: string, context = NOTE_SNIPPET_CONTEXT): string | undefined {
  const needle = query.trim();
  if (!needle) return undefined;
  const index = content.toLowerCase().indexOf(needle.toLowerCase());
  if (index === -1) return undefined;
  const start = Math.max(0, index - context);
  const end = Math.min(content.length, index + needle.length + context);
  const excerpt = content.slice(start, end).replace(/\s+/g, ' ').trim();
  return (start > 0 ? '…' : '') + excerpt + (end < content.length ? '…' : '');
}

/** Status order used for sorting, matching the notes page. */
export function noteQueryStatuses(notebooks: NotebookConfig[], notebookId: string, observed: Iterable<string | undefined>): string[] {
  return resolveNoteStatuses(notebooks.find(notebook => notebook.id === notebookId), observed);
}

/** Serializes a query for `GET /api/notes/query`; defaults are omitted. */
export function noteQuerySearch(query: Partial<NoteQuery>, extra: { revisions?: RevisionSet; cursor?: string; limit?: number; content?: boolean; select?: 'paths'; } = {}): URLSearchParams {
  const value = { ...DEFAULT_NOTE_QUERY, ...query };
  const params = new URLSearchParams({ notebookId: value.notebookId });
  for (const folder of value.folders) params.append('folder', folder);
  if (!value.descendants) params.set('descendants', '0');
  for (const tag of value.tags) params.append('tag', tag);
  if (value.tagMode !== 'any') params.set('tagMode', value.tagMode);
  if (value.status) params.set('status', value.status);
  if (value.withoutStatus) params.set('noStatus', '1');
  if (value.showHidden) params.set('showHidden', '1');
  if (value.q) params.set('q', value.q);
  if (value.match !== 'all') params.set('match', value.match);
  for (const path of value.exclude) params.append('exclude', path);
  if (value.kind !== DEFAULT_NOTE_QUERY.kind) params.set('kind', value.kind);
  if (value.sort !== DEFAULT_NOTE_QUERY.sort) params.set('sort', value.sort);
  if (value.order !== DEFAULT_NOTE_QUERY.order) params.set('order', value.order);
  if (value.group) params.set('group', value.group);
  for (const state of value.live ?? []) params.append('live', state);
  if (extra.revisions && Object.keys(extra.revisions).length) params.set('revisions', JSON.stringify(extra.revisions));
  if (extra.cursor) params.set('cursor', extra.cursor);
  if (extra.limit !== undefined) params.set('limit', String(extra.limit));
  if (extra.content) params.set('content', '1');
  if (extra.select) params.set('select', extra.select);
  return params;
}
