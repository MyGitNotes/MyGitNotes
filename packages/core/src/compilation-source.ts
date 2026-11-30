import { z } from 'zod';
import { compilationRepoPath as repoPath } from './compilation-primitives.js';
import { DEFAULT_NOTE_QUERY, type FilterableNote, noteMatchesFilters, type NoteQuery } from './note-query.js';

/**
 * The source of a dynamic compilation: which notes it holds, as the file stores it and as the app holds it. `tag` and
 * `folder` are the first shapes; `filter` generalises them to the Notes filters that describe which notes. The search
 * text is never part of a source.
 */

/** What a filter keeps: ordinary notes (the default), outlines, compilations, or every kind; the Notes filter's `kind`. */
export const COMPILATION_FILTER_TYPES = ['note', 'outline', 'compilation', 'all'] as const;
export type CompilationFilterType = typeof COMPILATION_FILTER_TYPES[number];
/** The most tags and the most folders a filter names. */
export const COMPILATION_FILTER_MAX = 20;

const tag = z.string().min(1).max(200);
/** The general filter: tags (any or all), folders (one notebook), status, kind and hidden notes; absent fields keep every note. */
const FilterSourceSchema = z.object({ kind: z.literal('filter'), tags: z.array(tag).min(1).max(COMPILATION_FILTER_MAX).optional(), match: z.enum(['any', 'all']).default('any'), folders: z.array(repoPath).min(1).max(COMPILATION_FILTER_MAX).optional(), recursive: z.boolean().default(true), status: z.string().trim().min(1).max(200).optional(), type: z.enum(COMPILATION_FILTER_TYPES).default('note'), hidden: z.boolean().default(false) }).strict();

/** The stored source; it never names the notebook, which the compilation's path or the source's folders decide. */
export const FileSourceSchema = z.discriminatedUnion('kind', [z.object({ kind: z.literal('tag'), tag }).strict(), z.object({ kind: z.literal('folder'), path: repoPath, recursive: z.boolean().default(true) }).strict(), FilterSourceSchema]);
export type CompilationFileSource = z.infer<typeof FileSourceSchema>;
type FileFilterSource = z.infer<typeof FilterSourceSchema>;

export type CompilationTagSource = { kind: 'tag'; tag: string; notebookId: string; };
export type CompilationFolderSource = { kind: 'folder'; path: string; recursive: boolean; notebookId: string; };
/** The general filter as the app holds it: every field present, an empty list naming no condition. */
export interface CompilationFilterSource {
  kind: 'filter';
  tags: string[];
  match: 'any' | 'all';
  folders: string[];
  recursive: boolean;
  status?: string;
  type: CompilationFilterType;
  hidden: boolean;
  notebookId: string;
}
export type CompilationSource = CompilationTagSource | CompilationFolderSource | CompilationFilterSource;

/**
 * The source as the app holds it, tied to its notebook: the notebook of the repository that holds its folders, else
 * the compilation's own notebook. `notebookAt` names the notebook holding a path.
 */
export function sourceRow(source: CompilationFileSource, ownNotebookId: string, notebookAt: (path: string) => string): CompilationSource {
  if (source.kind === 'tag') return { ...source, notebookId: ownNotebookId };
  if (source.kind === 'folder') return { ...source, notebookId: notebookAt(source.path) };
  const folders = source.folders ?? [];
  return { kind: 'filter', tags: source.tags ?? [], match: source.match, folders, recursive: source.recursive, ...(source.status ? { status: source.status } : {}), type: source.type, hidden: source.hidden, notebookId: folders.length ? notebookAt(folders[0]) : ownNotebookId };
}

/**
 * The stored form of a source; the inverse of `sourceRow`. A filter is written in the oldest shape that expresses it, so
 * a compilation of one tag or one folder stays readable by a Core that knows no `filter`: one tag and nothing else is
 * `kind: tag` (with one tag, any and all agree), one folder and nothing else `kind: folder`.
 */
export function sourceFile(source: CompilationSource): CompilationFileSource {
  if (source.kind === 'tag') return { kind: 'tag', tag: source.tag };
  if (source.kind === 'folder') return { kind: 'folder', path: source.path, recursive: source.recursive };
  const { tags, folders, status, type, hidden } = source;
  const plain = !status && type === 'note' && !hidden;
  if (plain && tags.length === 1 && !folders.length) return { kind: 'tag', tag: tags[0] };
  if (plain && folders.length === 1 && !tags.length) return { kind: 'folder', path: folders[0], recursive: source.recursive };
  return { kind: 'filter', ...(tags.length ? { tags } : {}), match: source.match, ...(folders.length ? { folders } : {}), recursive: source.recursive, ...(status ? { status } : {}), type, hidden };
}

/** A source in the field order the file writes, a filter without the fields that hold their defaults. */
export function orderedSource(source: CompilationFileSource): object {
  if (source.kind !== 'filter') return source;
  const { tags, match, folders, recursive, status, type, hidden }: FileFilterSource = source;
  return { kind: 'filter', ...(tags?.length ? { tags } : {}), ...(match !== 'any' ? { match } : {}), ...(folders?.length ? { folders } : {}), ...(!recursive ? { recursive } : {}), ...(status ? { status } : {}), ...(type !== 'note' ? { type } : {}), ...(hidden ? { hidden } : {}) };
}

const within = (file: string, root: string) => file === root || file.startsWith(root + '/');
const stripSlash = (value: string) => value.replace(/\/+$/, '');

/** The root of the notebook, among `scope`'s roots, that holds a path: of nested roots the deepest, as the notebook a path belongs to is the closest. */
export function notebookRootOf(path: string, scope: readonly string[]): string | undefined {
  return scope.map(stripSlash).filter(candidate => within(path, candidate)).sort((a, b) => b.length - a.length)[0];
}

/**
 * Why a source cannot open in a repository whose notebooks have these roots: a folder outside every notebook, or a
 * filter whose folders lie in more than one.
 */
export function sourceScopeError(source: CompilationFileSource | undefined, scope: readonly string[]): string | undefined {
  const folders = source?.kind === 'folder' ? [source.path] : source?.kind === 'filter' ? source.folders ?? [] : [];
  if (!folders.length) return;
  let notebook: string | undefined;
  for (const folder of folders) {
    const root = notebookRootOf(folder, scope);
    if (root === undefined) return `${folder} is outside every notebook of the repository`;
    if (notebook !== undefined && root !== notebook) return `source.folders: ${folders[0]} and ${folder} lie in different notebooks`;
    notebook = root;
  }
}

/** The fields of a note query a source decides; the server query and the membership test are both built from them. */
export type SourceQuery = Pick<NoteQuery, 'notebookId' | 'tags' | 'tagMode' | 'folders' | 'descendants' | 'status' | 'kind' | 'showHidden'>;

/** The Notes filter a source stands for. A tag or folder source keeps ordinary, visible notes, as its server query always has. */
export function sourceNoteQuery(source: CompilationSource): SourceQuery {
  const base = { notebookId: source.notebookId, tags: [], tagMode: 'any' as const, folders: [], descendants: true, status: null, kind: 'note' as const, showHidden: false };
  if (source.kind === 'tag') return { ...base, tags: [source.tag] };
  if (source.kind === 'folder') return { ...base, folders: [source.path], descendants: source.recursive };
  return { notebookId: source.notebookId, tags: source.tags, tagMode: source.match, folders: source.folders, descendants: source.recursive, status: source.status ?? null, kind: source.type, showHidden: source.hidden };
}

/** Whether a source takes a note, by the rules the Notes list filters it with (`noteMatchesFilters`). */
export function sourceTakes(source: CompilationSource): (note: FilterableNote) => boolean {
  const query: NoteQuery = { ...DEFAULT_NOTE_QUERY, ...sourceNoteQuery(source) };
  return note => noteMatchesFilters(note, query);
}
