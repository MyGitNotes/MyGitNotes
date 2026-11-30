import YAML from 'yaml';
import type { z } from 'zod';
import { blockSequence, compilationExtensions, extensionsShape, flowEntrySource, replaceBlockSequence, replaceTopLevelField, sameYamlValue, spliceTopLevelField, stringifyCompilationYaml, takeCompilationExtensions, topLevelFieldSource, writeCompilationYaml } from './compilation-yaml.js';
import { type CompilationBoard, relocateBoard } from './compilation-board.js';
import { relocateFocus } from './compilation-focus.js';
import { COMPILATION_SUFFIX, CompilationError, compilationFields, type CompilationFile, knownCompilationFields, knownCompilationKeys, parseCompilation, writtenCompilationFields } from './compilation-format.js';

/** Edits of a compilation's text that keep every byte they do not change: tags and status, and the paths it names when files move. */

/**
 * Carries the caller's `tags` and `status` into the stored file; a blank or missing status removes it. A file already
 * holding them is returned as it is. Refused with a `CompilationError` as `editCompilationFields` refuses, and when tags
 * are not a list of strings or the status is not a string. `scope`, the repository's notebook roots, is what the result
 * must open for.
 *
 * Tags and status that `raw` itself reads as (`compilationFields`) ask for no change, so `raw` is returned as it is,
 * whether it opens or not: the metadata read from a file and sent back with its text, as the undo of a deletion, a move
 * or an editor save does, leaves out what an invalid file cannot show (a tag that is no string), and must not become a
 * write of those fields. Storing the text unchanged is what a save without metadata does anyway.
 */
export function applyCompilationMetadata(raw: string, metadata: { tags?: unknown; status?: unknown; }, scope?: readonly string[]): string {
  const what = 'Tags and status';
  const { status } = metadata;
  if (status !== undefined && status !== null && typeof status !== 'string') throw new CompilationError(`${what} not written: status must be a string`);
  const tags = givenTags(metadata.tags, what);
  if (readsAs(raw, tags, status || undefined, scope)) return raw;
  return editCompilationFields(raw, { tags, status: status || undefined }, what, scope);
}

/** Whether a compilation's text reads as these tags and status, as its listing shows them, valid or not. */
function readsAs(raw: string, tags: readonly string[], status: string | undefined, scope?: readonly string[]): boolean {
  // The path only names an untitled file, which is not compared.
  const shown = compilationFields(raw, COMPILATION_SUFFIX, scope);
  return (shown.status || undefined) === status && shown.tags.length === tags.length && shown.tags.every((tag, index) => tag === tags[index]);
}

/** Replaces only the `tags` value of a compilation file, refused as `applyCompilationMetadata` refuses. */
export function replaceCompilationTags(raw: string, tags: readonly string[], scope?: readonly string[]): string {
  return editCompilationFields(raw, { tags: givenTags(tags, 'Tags') }, 'Tags', scope);
}

function givenTags(tags: unknown, what: string): readonly string[] {
  if (tags === undefined || tags === null) return [];
  if (!Array.isArray(tags) || tags.some(tag => typeof tag !== 'string')) throw new CompilationError(`${what} not written: tags must be a list of strings`);
  return tags;
}

/** The plain value of a YAML mapping, or undefined for text that is not one or cannot be resolved (an alias to no anchor). */
function plainMapping(document: YAML.Document): Record<string, unknown> | undefined {
  if (document.errors.length || !YAML.isMap(document.contents)) return undefined;
  try {
    return document.toJS({ maxAliasCount: 20 }) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

/** Every field of a plain compilation value but those a tag and status write changes. */
const untouchedFields = ({ tags: _tags, status: _status, ...rest }: Record<string, unknown>) => rest;

const fieldOrder = Object.keys(knownCompilationFields.shape);
const fieldsBefore = (key: string) => fieldOrder.slice(0, fieldOrder.indexOf(key));

/**
 * Whether a stored field already holds the requested value: as written, or, when both are valid, as the schema reads
 * them (a status `" working "` holds `working`). A stored value the schema refuses is written over.
 */
function holds(schema: z.ZodTypeAny, stored: unknown, requested: unknown): boolean {
  if (sameYamlValue(stored, requested)) return true;
  const was = schema.safeParse(stored), wanted = schema.safeParse(requested);
  return was.success && wanted.success && sameYamlValue(was.data, wanted.data);
}

/**
 * The write of `tags` and `status` when their source cannot be replaced in place: the YAML is written out again, known
 * fields first, each written field a fresh node, so nothing of the old value (an explicit type) stays.
 */
function rewriteCompilationFields(raw: string, tags: readonly string[] | false, status: string | undefined | false): string {
  const document = YAML.parseDocument(raw);
  const extensions = takeCompilationExtensions(document, knownCompilationKeys);
  if (tags) {
    if (tags.length) document.set('tags', document.createNode([...tags]));
    else document.delete('tags');
  }
  if (status !== false) {
    if (status) document.set('status', document.createNode(status));
    else document.delete('status');
  }
  return stringifyCompilationYaml(document, extensions);
}

/**
 * Writes `tags`, and `status` when the edit names it, into the text of a compilation by replacing only their source
 * (`spliceTopLevelField`), every other byte kept; text not shaped for that is written out again. Like every other
 * compilation write, the result must open (a file that did not may be repaired by it) and must read back the values
 * written. A result that would not, a write that would change another field (a board text aliasing the status), and
 * tags or a status for text that is no YAML mapping are refused with a `CompilationError`, and nothing is written. A
 * field that already holds its value is not written; a write that changes nothing returns `raw` itself.
 */
function editCompilationFields(raw: string, edit: { tags: readonly string[]; status?: string; }, what: string, scope?: readonly string[]): string {
  const refuse = (reason: string) => new CompilationError(`${what} not written: ${reason}`);
  const document = YAML.parseDocument(raw);
  const stored = plainMapping(document);
  if (!stored) {
    // Such text holds no tags or status, so a write that sets none changes nothing.
    if (!edit.tags.length && !edit.status) return raw;
    let reason = 'it is not a YAML mapping';
    try {
      parseCompilation(raw);
    } catch (error) {
      reason = (error as Error).message;
    }
    throw refuse(`the compilation cannot be read (${reason})`);
  }
  const { tags: tagsSchema, status: statusSchema } = knownCompilationFields.shape;
  const writesTags = !holds(tagsSchema, stored.tags ?? [], edit.tags);
  const writesStatus = Object.hasOwn(edit, 'status') && !holds(statusSchema, stored.status, edit.status);
  if (!writesTags && !writesStatus) return raw;
  let next: string | undefined = raw;
  if (writesTags) next = spliceTopLevelField(next, 'tags', edit.tags.length ? edit.tags : undefined, fieldsBefore('tags'));
  if (writesStatus && next !== undefined) next = spliceTopLevelField(next, 'status', edit.status, fieldsBefore('status'));
  try {
    next ??= rewriteCompilationFields(raw, writesTags && edit.tags, writesStatus && edit.status);
  } catch (error) {
    // Removing a field another one aliases leaves that alias without its anchor.
    throw refuse(`the edit would change other fields (${(error as Error).message.split('\n')[0]})`);
  }
  let after: Record<string, unknown>;
  try {
    const reread = YAML.parseDocument(next);
    if (reread.errors.length) throw reread.errors[0];
    after = reread.toJS({ maxAliasCount: 20 }) as Record<string, unknown>;
  } catch (error) {
    // The text read before the edit, so a YAML error now is an alias whose anchor went with the old value.
    throw refuse(`the edit would change other fields (${(error as Error).message.split('\n')[0]})`);
  }
  let file: CompilationFile;
  try {
    file = parseCompilation(next, scope);
  } catch (error) {
    throw refuse(`the compilation would not open (${(error as Error).message})`);
  }
  // A field that aliases the tags or status, such as a board text, would change with them.
  if (!sameYamlValue(untouchedFields(stored), untouchedFields(after))) throw refuse('the edit would change other fields of the compilation');
  const wantedTags = tagsSchema.safeParse(edit.tags), wantedStatus = statusSchema.safeParse(edit.status);
  if (writesTags && !(wantedTags.success && sameYamlValue(file.tags ?? [], wantedTags.data ?? []))) throw refuse('the compilation would not read back the tags written');
  if (writesStatus && !(wantedStatus.success && file.status === wantedStatus.data)) throw refuse('the compilation would not read back the status written');
  return next;
}

/**
 * Rewrites the paths a compilation pins when files or folders move; returns the new text, or null when nothing it
 * names moved, or when the file has a board and is invalid before or after the move. A file valid before and after
 * the move changes only the fields and entries that name a moved path (`editCompilationText`).
 */
export function relocateCompilation(raw: string, move: (path: string) => string): string | null {
  const document = YAML.parseDocument(raw);
  if (document.errors.length || !YAML.isMap(document.contents)) return null;
  const value = document.toJS({ maxAliasCount: 20 }) as { items?: { kind?: string; path?: unknown; }[]; source?: { kind?: string; path?: unknown; folders?: unknown; }; manualOrder?: unknown[]; graph?: { nodes?: { path?: unknown; }[]; }; focus?: unknown; cards?: { folder?: unknown; }; };
  const edits: { location: (string | number)[]; next: string; }[] = [];
  const update = (location: (string | number)[], current: unknown) => {
    if (typeof current !== 'string') return;
    const next = move(current);
    if (next === current) return;
    edits.push({ location, next });
  };
  value.items?.forEach((item, index) => {
    if (item.kind !== 'youtube') update(['items', index, 'path'], item.path);
  });
  if (value.source?.kind === 'folder') update(['source', 'path'], value.source.path);
  if (value.source?.kind === 'filter' && Array.isArray(value.source.folders)) value.source.folders.forEach((folder, index) => update(['source', 'folders', index], folder));
  if (Array.isArray(value.manualOrder)) value.manualOrder.forEach((path, index) => update(['manualOrder', index], path));
  value.graph?.nodes?.forEach((node, index) => update(['graph', 'nodes', index, 'path'], node.path));
  if (value.cards && typeof value.cards === 'object') update(['cards', 'folder'], value.cards.folder);
  // Focus `{ path }` tabs follow the move; `{ item }` tabs name items, whose paths move above.
  edits.push(...relocateFocus(value.focus, move));
  // Custom cards and arrows name item ids, whose own paths are rewritten above; a dynamic board names paths. A file
  // with a board is rewritten only while it is valid, and only into a valid file: an invalid one shows its error and
  // nothing overwrites it. Files without a board keep the older rule and follow every move.
  const hasBoard = Object.hasOwn(value, 'board');
  let board: CompilationBoard | undefined;
  if (hasBoard) {
    try {
      board = parseCompilation(raw).board;
    } catch {
      return null;
    }
  }
  const { edits: boardEdits, removals } = board ? relocateBoard(board, move) : { edits: [], removals: [] };
  edits.push(...boardEdits);
  if (!edits.length && !removals.length) return null;
  const next = writeRelocated(document, raw, edits, removals);
  let moved: CompilationFile;
  try {
    moved = parseCompilation(next);
  } catch {
    return hasBoard ? null : next;
  }
  // A valid file keeps every byte but those of the paths that moved.
  return editCompilationText(raw, moved, next) ?? next;
}

function writeRelocated(document: YAML.Document, raw: string, edits: readonly { location: (string | number)[]; next: string; }[], removals: readonly (string | number)[][]): string {
  const extensions = takeCompilationExtensions(document, knownCompilationKeys);
  try {
    for (const { location, next } of edits) document.setIn(location, next);
    for (const location of removals) document.deleteIn(location);
  } catch {
    // An edit through an alias cannot be made in place: the known fields are written out plainly, each use of an alias its own copy.
    const fresh = YAML.parseDocument(raw);
    const freshExtensions = takeCompilationExtensions(fresh, knownCompilationKeys);
    const plain = unshared(fresh.toJS({ maxAliasCount: 20 }));
    for (const { location, next } of edits) setPlain(plain, location, next);
    for (const location of removals) setPlain(plain, location, undefined);
    return writeCompilationYaml(plain as object, freshExtensions);
  }
  return stringifyCompilationYaml(document, extensions);
}

/** A copy of parsed YAML in which no two places share an object, as two uses of one alias do. */
const unshared = (value: unknown): unknown => Array.isArray(value) ? value.map(unshared) : value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype ? Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, unshared(entry)])) : value;

/** Sets the value at a location of parsed YAML; `undefined` removes a list entry. */
function setPlain(root: unknown, location: readonly (string | number)[], next: unknown) {
  let parent = root as Record<string | number, unknown>;
  for (const step of location.slice(0, -1)) parent = parent[step] as Record<string | number, unknown>;
  const last = location[location.length - 1];
  if (next === undefined && Array.isArray(parent)) parent.splice(Number(last), 1);
  else parent[last] = next;
}

/** The id of a list entry that has one, as items do. */
const entryId = (value: unknown) => value && typeof value === 'object' && typeof (value as { id?: unknown; }).id === 'string' ? (value as { id: string; }).id : undefined;

/**
 * The sequence field `key` of `raw` turned from `was` into `next` by its entries: an entry `raw` already holds keeps its
 * text and the comment lines above it, wherever it moves; a changed entry keeps the comment lines of the one with its
 * id; a new or changed entry is written as `fresh` writes it, at the list's indentation, or, with `restyle`, on one
 * line when the entry it replaces (the one with its id, else the list's first) is a one-line flow mapping. Undefined
 * unless both texts hold the field as a block sequence of these entries.
 */
function editSequence(raw: string, key: string, was: readonly unknown[], next: readonly unknown[], fresh: string, restyle: boolean): string | undefined {
  const old = blockSequence(raw, key), made = blockSequence(fresh, key);
  if (!old || !made || old.entries.length !== was.length || made.entries.length !== next.length) return;
  const used = new Set<number>();
  const shift = (source: string) => {
    const by = old.column - made.column;
    return source.split('\n').map(line => !line ? line : by >= 0 ? ' '.repeat(by) + line : line.slice(-by)).join(old.eol);
  };
  const sources = next.map((entry, index) => {
    const same = sameYamlValue(was[index], entry) && !used.has(index) ? index : was.findIndex((candidate, at) => !used.has(at) && sameYamlValue(candidate, entry));
    if (same >= 0) {
      used.add(same);
      return old.entries[same].lead + old.entries[same].own;
    }
    const id = entryId(entry);
    const replaced = id === undefined ? -1 : was.findIndex((candidate, at) => !used.has(at) && entryId(candidate) === id);
    if (replaced >= 0) used.add(replaced);
    const like = old.entries[replaced >= 0 ? replaced : 0];
    const own = restyle && like.flow ? flowEntrySource(entry, old.column, like.padded, old) : shift(made.entries[index].own);
    return (replaced >= 0 ? like.lead : '') + own;
  });
  return replaceBlockSequence(raw, old, sources);
}

/** The known fields `next` written as the whole file is, in the YAML schema and version of `raw`. */
function freshText(raw: string, next: Record<string, unknown>): string {
  const document = YAML.parseDocument(raw);
  return writeCompilationYaml(next, { entries: [], schema: document.schema, directives: document.directives });
}

/**
 * Writes `after` over `raw`, the stored text of a valid compilation, changing only the source of the known fields whose
 * written value differs (`writtenCompilationFields`): every other field, comment, quote and external field keeps its
 * bytes and place. A string field keeps its quotes and the comment on its line (`spliceTopLevelField`); a list keeps the
 * text of each entry it already holds (`editSequence`); any other changed field is written as the whole file would
 * write it, in its old place, or after the fields before it. `written`, a text of `after` that keeps the style of `raw`
 * (its document edited in place), is where changed fields and entries are taken from instead. A lane's `size: small`,
 * which a lane without `size` reads as, is not added to a file that leaves it out. `raw` itself is returned when
 * nothing differs.
 *
 * Undefined when `raw` does not open, the edit cannot be made in place, or its result would not read back as `after`
 * with the external fields `raw` holds: the caller writes the file out again.
 */
export function editCompilationText(raw: string, after: CompilationFile, written?: string): string | undefined {
  let before: CompilationFile;
  try {
    before = parseCompilation(raw);
  } catch {
    return undefined;
  }
  const was = writtenCompilationFields(before), next = writtenCompilationFields(after);
  if (next.arrangement === 'lane' && next.size === 'small' && was.size === undefined) delete next.size;
  const changed = [...new Set([...Object.keys(next), ...Object.keys(was)])].filter(key => !sameYamlValue(was[key], next[key]));
  if (!changed.length) return raw;
  const fresh = written ?? freshText(raw, next);
  let text: string | undefined = raw;
  for (const key of changed) {
    const value = next[key], order = fieldsBefore(key);
    let edited: string | undefined;
    if (value === undefined || typeof value === 'string') edited = spliceTopLevelField(text, key, value as string | undefined, order);
    else if (Array.isArray(value) && value.length) {
      if (Array.isArray(was[key])) edited = editSequence(text, key, was[key] as unknown[], value, fresh, written === undefined);
      if (edited === undefined && value.every(entry => typeof entry === 'string')) edited = spliceTopLevelField(text, key, value as string[], order);
    }
    if (edited === undefined) {
      const source = topLevelFieldSource(fresh, key);
      edited = source === undefined ? undefined : replaceTopLevelField(text, key, source, order);
    }
    text = edited;
    if (text === undefined) return undefined;
  }
  try {
    const reread = parseCompilation(text);
    if (!sameYamlValue(writtenCompilationFields(reread), next) || !sameYamlValue(extensionsShape(reread[compilationExtensions]), extensionsShape(before[compilationExtensions]))) return undefined;
  } catch {
    return undefined;
  }
  return text;
}
