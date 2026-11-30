import YAML from 'yaml';
import { z } from 'zod';
import { NOTEBOOK_KEY_MAX_LENGTH } from './notebook-key.js';
import { StudyProgressionSchema } from './study-stages.js';
import { compilationExtensions, type CompilationYamlExtensions, takeCompilationExtensions, writeCompilationYaml } from './compilation-yaml.js';
import { boardCounts, BoardSchema, checkBoard, orderedBoard } from './compilation-board.js';
import { checkFocus, CompilationFocusSchema, focusCounts, orderedFocus } from './compilation-focus.js';
import { FileSourceSchema, notebookRootOf, orderedSource, sourceScopeError } from './compilation-source.js';
import { type BuiltinSortField, isSortField, type MetadataSortField } from './note-sort.js';
import { COMPILATION_MAX_HEADINGS, COMPILATION_MAX_ORDER, compilationId as id, compilationRepoPath as repoPath } from './compilation-primitives.js';

/** The stored compilation file: its schema, parsing and writing, and the listing fields read from it. */

/** A compilation is a note-shaped file inside a notebook: `<name>.compilation.yml`. */
export const COMPILATION_SUFFIX = '.compilation.yml';
export const COMPILATION_MAX_BYTES = 512 * 1024;
/** The cap on content items: notes, folders, assets and videos. Chapter headings have their own cap. */
export const COMPILATION_MAX_ITEMS = 100;
export const isCompilationPath = (file: string) => file.endsWith(COMPILATION_SUFFIX);

const notebookId = z.string().min(1).max(NOTEBOOK_KEY_MAX_LENGTH);
const videoId = z.string().regex(/^[\w-]{11}$/);
const start = z.number().int().min(0).max(86400).default(0);
const videoTitle = z.string().max(160).optional();
const headingTitle = z.string().trim().min(1).max(100);
/* eslint-disable no-control-regex -- An anchor names a heading's text and holds no control characters. */
/** A heading inside a pinned note, written as its text (or slug); the item then shows that heading's section only. */
const anchor = z.string().trim().min(1).max(200).refine(value => !/[\x00-\x1f\x7f]/.test(value), 'Invalid anchor').optional();
/* eslint-enable no-control-regex */
/** A chapter heading: it starts a chapter of the items after it, up to the next heading. It names no file, so it has no path or notebook. */
const HeadingItemSchema = z.object({ id, kind: z.literal('heading'), title: headingTitle }).strict();
export type CompilationHeadingItem = z.infer<typeof HeadingItemSchema>;

export const GraphLayoutSchema = z.object({ nodes: z.array(z.object({ path: repoPath, x: z.number().finite().min(-1e7).max(1e7), y: z.number().finite().min(-1e7).max(1e7), width: z.number().min(240).max(1600).optional(), height: z.number().min(180).max(1400).optional(), expanded: z.boolean().optional(), pinned: z.boolean().optional() }).strict()).max(5000) }).strict();
export type GraphLayout = z.infer<typeof GraphLayoutSchema>;

const reference = { id, notebookId, path: repoPath };
/** An item as the browser holds it: file references plus the owning notebook. */
export const CompilationItemSchema = z.discriminatedUnion('kind', [z.object({ ...reference, kind: z.literal('note'), anchor }).strict(), z.object({ ...reference, kind: z.literal('folder') }).strict(), z.object({ ...reference, kind: z.literal('asset') }).strict(), z.object({ id, kind: z.literal('youtube'), videoId, start, title: videoTitle }).strict(), HeadingItemSchema]);
export type CompilationItem = z.infer<typeof CompilationItemSchema>;
/** An item that names a file or folder of the repository: a note, folder or asset. */
export type CompilationFileRef = Extract<CompilationItem, { path: string; }>;
export const isFileItem = (item: CompilationItem): item is CompilationFileRef => item.kind !== 'youtube' && item.kind !== 'heading';

const fileReference = { id, path: repoPath };
const FileItemSchema = z.discriminatedUnion('kind', [z.object({ ...fileReference, kind: z.literal('note'), anchor }).strict(), z.object({ ...fileReference, kind: z.literal('folder') }).strict(), z.object({ ...fileReference, kind: z.literal('asset') }).strict(), z.object({ id, kind: z.literal('youtube'), videoId, start, title: videoTitle }).strict(), HeadingItemSchema]);
/** A built-in field, `metadata.<key>` as the Notes list sorts, or `manual`. */
const sortField = z.custom<BuiltinSortField | MetadataSortField | 'manual'>(value => value === 'manual' || isSortField(value), 'Invalid sort field: give updated, created, title, status, manual or metadata.<key>');
const SortSchema = z.object({ field: sortField, order: z.enum(['asc', 'desc']) }).strict();
const StudySchema = z.object({ filter: z.enum(['all', 'due', 'future', 'paused']), dueFirst: z.boolean(), status: z.string().max(200).optional() }).strict();
const tag = z.string().trim().min(1).max(200);

/** Where a new card made for the compilation is written (release E): a folder inside a notebook of its repository. Read by custom and tag compilations. */
const CardsSchema = z.object({ folder: repoPath }).strict();
export type CompilationCards = z.infer<typeof CardsSchema>;

/** `board` is the whiteboard; `graph` is the arrangement it replaces, still read and written until the board is drawn. `focus` is the Focus display, its panes in `focus`. */
export const COMPILATION_ARRANGEMENTS = ['lane', 'book', 'graph', 'board', 'focus'] as const;
export const COMPILATION_SIZES = ['thumbnail', 'small', 'medium'] as const;
/** How a dynamic compilation derives its chapters: `folder` makes one chapter per folder that holds members. */
export const COMPILATION_GROUPS = ['folder'] as const;

/** The stored file; it never repeats the notebook, which the path decides. */
export const knownCompilationFields = z.object({ version: z.literal(1), id, title: z.string().trim().min(1).max(100), description: z.string().trim().max(500).nullish().transform(value => value || undefined), arrangement: z.enum([...COMPILATION_ARRANGEMENTS, 'stack']).transform(value => value === 'stack' ? 'book' as const : value), size: z.enum(COMPILATION_SIZES).optional(), tags: z.array(tag).max(100).optional(), status: z.string().trim().min(1).max(200).optional(), items: z.array(FileItemSchema).max(COMPILATION_MAX_ITEMS + COMPILATION_MAX_HEADINGS).optional(), source: FileSourceSchema.optional(), sort: SortSchema.optional(), group: z.enum(COMPILATION_GROUPS).optional(), manualOrder: z.array(repoPath).max(COMPILATION_MAX_ORDER).optional(), study: StudySchema.optional(), progression: StudyProgressionSchema.optional(), graph: GraphLayoutSchema.optional(), board: BoardSchema.optional(), focus: CompilationFocusSchema.optional(), cards: CardsSchema.optional() });
export const knownCompilationKeys = new Set(Object.keys(knownCompilationFields.shape));
export const CompilationFileSchema = knownCompilationFields.superRefine((file, context) => {
  if ((file.items === undefined) === (file.source === undefined)) context.addIssue({ code: 'custom', message: 'Give exactly one of items or source', path: ['items'] });
  if (file.sort && !file.source) context.addIssue({ code: 'custom', message: 'sort applies to a source', path: ['sort'] });
  if (file.group && !file.source) context.addIssue({ code: 'custom', message: 'group applies to a source', path: ['group'] });
  if (file.manualOrder && !file.source) context.addIssue({ code: 'custom', message: 'manualOrder applies to a source', path: ['manualOrder'] });
  if (file.manualOrder && new Set(file.manualOrder).size !== file.manualOrder.length) context.addIssue({ code: 'custom', message: 'manualOrder repeats a path', path: ['manualOrder'] });
  const headings = (file.items ?? []).filter(item => item.kind === 'heading').length;
  if ((file.items?.length ?? 0) - headings > COMPILATION_MAX_ITEMS) context.addIssue({ code: 'custom', message: `Too many items: at most ${COMPILATION_MAX_ITEMS}, chapter headings aside`, path: ['items'] });
  if (headings > COMPILATION_MAX_HEADINGS) context.addIssue({ code: 'custom', message: `Too many chapter headings: ${headings}, at most ${COMPILATION_MAX_HEADINGS}`, path: ['items'] });
  const ids = new Set<string>();
  for (const item of file.items ?? []) {
    if (ids.has(item.id)) context.addIssue({ code: 'custom', message: `Duplicate item id ${item.id}`, path: ['items'] });
    ids.add(item.id);
  }
  if (file.board) checkBoard(file.board, { items: file.items, group: file.group }, (message, path) => context.addIssue({ code: 'custom', message, path }));
  if (file.focus) checkFocus(file.focus, { items: file.items }, (message, path) => context.addIssue({ code: 'custom', message, path }));
});
export interface CompilationExtraFields {
  description?: string;
  [compilationExtensions]?: CompilationYamlExtensions;
}
export type CompilationFile = z.infer<typeof CompilationFileSchema> & CompilationExtraFields;
export type CompilationFileItem = z.infer<typeof FileItemSchema>;

/** Whether an item is a chapter heading. */
export const isHeadingItem = <T extends { kind: string; }>(item: T): item is Extract<T, { kind: 'heading'; }> => item.kind === 'heading';

/** One-line reason for the first few issues, naming the offending field. */
function describeIssues(error: z.ZodError): string {
  return error.issues.slice(0, 3).map(issue => `${issue.path.join('.') || 'file'}: ${issue.message}`).join('; ');
}

export class CompilationError extends Error {
  /** The refusal without the file a caller's message names, for a caller that lists the file beside it. */
  readonly reason: string;
  constructor(message: string, reason = message) {
    super(message);
    this.name = 'CompilationError';
    this.reason = reason;
  }
}

/**
 * Parses a compilation file. `scope` holds the roots of every notebook in the compilation's repository: items may
 * name a path in any of them (a path in none renders missing), while a dynamic source's folder must lie in one.
 * Throws `CompilationError` naming the problem.
 */
export function parseCompilation(raw: string, scope?: readonly string[]): CompilationFile {
  if (new TextEncoder().encode(raw).length > COMPILATION_MAX_BYTES) throw new CompilationError('Compilation file exceeds 512 KiB');
  let value: unknown;
  let document: YAML.Document;
  try {
    document = YAML.parseDocument(raw);
    if (document.errors.length) throw document.errors[0];
    value = document.toJS({ maxAliasCount: 20 });
  } catch (error) {
    throw new CompilationError(`Invalid YAML: ${(error as Error).message.split('\n')[0]}`);
  }
  const parsed = CompilationFileSchema.safeParse(value);
  if (!parsed.success) throw new CompilationError(describeIssues(parsed.error));
  const file: CompilationFile = parsed.data;
  if (file.description === undefined) delete file.description;
  const extensions = takeCompilationExtensions(document, knownCompilationKeys);
  if (extensions) file[compilationExtensions] = extensions;
  const outside = scope === undefined ? undefined : sourceScopeError(file.source, scope) ?? cardsScopeError(file.cards, scope);
  if (outside) throw new CompilationError(outside);
  return file;
}

/** Why a cards folder cannot open in a repository whose notebooks have these roots: it lies outside every one. */
function cardsScopeError(cards: CompilationCards | undefined, scope: readonly string[]): string | undefined {
  if (cards && notebookRootOf(cards.folder, scope) === undefined) return `cards.folder: ${cards.folder} is outside every notebook of the repository`;
}

/** The known fields of a compilation as they are written: in the file's order, empty lists and blank descriptions left out. */
export function writtenCompilationFields(file: CompilationFile): Record<string, unknown> {
  const { version, id, title, arrangement, size, tags, status, items, source, sort, group, manualOrder, study, progression, graph, board, focus, cards } = file;
  const description = file.description?.trim();
  return { version, id, title, ...(description ? { description } : {}), arrangement, ...(size ? { size } : {}), ...(tags?.length ? { tags } : {}), ...(status ? { status } : {}), ...(items ? { items } : {}), ...(source ? { source: orderedSource(source) } : {}), ...(sort ? { sort } : {}), ...(group ? { group } : {}), ...(manualOrder?.length ? { manualOrder } : {}), ...(study ? { study } : {}), ...(progression ? { progression } : {}), ...(graph ? { graph } : {}), ...(board ? { board: orderedBoard(board) } : {}), ...(focus ? { focus: orderedFocus(focus) } : {}), ...(cards ? { cards } : {}) };
}

export function serializeCompilation(file: CompilationFile): string {
  return writeCompilationYaml(writtenCompilationFields(file), file[compilationExtensions]);
}

export interface CompilationFields {
  title: string;
  tags: string[];
  status?: string;
  /** A bounded summary kept in listings; the file itself is the note content. */
  metadata: Record<string, unknown>;
  /** Why the file cannot open: a syntax, schema or scope problem. */
  invalid?: string;
}

/** The listing counts of pinned items: content items, and chapters and compilation items only when there are any. */
function listedItems(items: readonly CompilationFileItem[]) {
  const chapterCount = items.filter(isHeadingItem).length;
  // A note item that is itself a compilation; nesting is checked against this count.
  const compilations = items.filter(item => item.kind === 'note' && isCompilationPath(item.path)).length;
  return { itemCount: items.length - chapterCount, ...(chapterCount ? { chapterCount } : {}), ...(compilations ? { compilations } : {}) };
}

/** A dynamic filter's entry type when it takes more than ordinary notes, so the nesting check can tell it may hold compilations. */
const sourceType = (source: NonNullable<CompilationFile['source']>) => source.kind === 'filter' && source.type !== 'note' ? { sourceType: source.type } : {};

/** A compilation file's name without its directory and suffix. */
export const compilationFileStem = (path: string) => path.split('/').pop()!.slice(0, -COMPILATION_SUFFIX.length);

/** The listing fields of a compilation file, tolerating an invalid one: it still carries a title and what tags and status can be read. */
export function compilationFields(raw: string, path: string, scope?: readonly string[]): CompilationFields {
  try {
    const file = parseCompilation(raw, scope);
    return { title: file.title, tags: file.tags ?? [], status: file.status, metadata: { id: file.id, title: file.title, ...(file.description ? { description: file.description } : {}), arrangement: file.arrangement, ...(file.size ? { size: file.size } : {}), ...(file.items ? listedItems(file.items) : { sourceKind: file.source!.kind, ...sourceType(file.source!), ...(file.group ? { group: file.group } : {}) }), ...(file.tags?.length ? { tags: file.tags } : {}), ...(file.status ? { status: file.status } : {}), ...(file.board ? { board: boardCounts(file.board) } : {}), ...(file.focus ? { focus: focusCounts(file.focus) } : {}) } };
  } catch (error) {
    let value: unknown;
    try {
      value = YAML.parse(raw, { maxAliasCount: 20 });
    } catch { /* The file is not YAML at all. */ }
    const map = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
    const title = typeof map.title === 'string' && map.title.trim() ? map.title.trim().slice(0, 100) : compilationFileStem(path);
    const tags = Array.isArray(map.tags) ? map.tags.filter((item): item is string => typeof item === 'string') : [];
    const status = typeof map.status === 'string' ? map.status : undefined;
    return { title, tags, status, metadata: { ...(typeof map.id === 'string' ? { id: map.id } : {}), title, ...(tags.length ? { tags } : {}), ...(status ? { status } : {}) }, invalid: error instanceof Error ? error.message : String(error) };
  }
}
