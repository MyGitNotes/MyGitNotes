import path from 'node:path';
import { type LiveMoveResult, RemoteEntry, RemoteSource, SourceError } from './remote-source.js';
import { isNotebookContent, serializeFolderConfig } from './folders.js';
import { NotebookConfig } from './types.js';
import { skillFile } from './agent-system.js';
import { templateFileNotebook } from './note-template.js';
import { agentWorkspaceFile } from './agent-workspace.js';
import { agentEditMessage, versionFileChanges } from './note-versions.js';
import type { CommitScope } from './workspace-documents.js';
import { bookmarkRelocationChange } from './bookmark-relocation.js';
import { relocateMovedLinks } from './folder-plan.js';
import { MOVE_RETAINED_BYTES, moveRetainedError, snapshotFileBatches } from './move-retention.js';
import { decodeTextFile } from './file-manager.js';
import { compileGlobs, GLOB_LENGTH_LIMIT, GlobError } from './path-glob.js';
import YAML from 'yaml';
import { LiveStaleError } from './live-notes.js';
import { editedLiveError, parseLiveBase } from './live-repository.js';

type Args = Record<string, unknown>;
const mutating = new Set(['write', 'append', 'edit', 'mkdir', 'cp', 'mv', 'rm', 'update_folder_metadata']);
export const noteShellWrites = mutating;
function string(args: Args, key: string, fallback?: string) {
  const value = args[key] ?? fallback;
  if (typeof value !== 'string' || value.includes('\0')) throw new SourceError(`${key} must be a string.`);
  return value;
}
function integer(args: Args, key: string, fallback: number, min: number, max: number) {
  const value = args[key] ?? fallback;
  if (!Number.isInteger(value) || Number(value) < min || Number(value) > max) throw new SourceError(`${key} must be an integer from ${min} to ${max}.`);
  return Number(value);
}
/**
 * A matcher for a glob an agent passed, in the bounded dialect of `path-glob.ts`: `**`, `*`, `?`, `[ab]` and `{a,b}`, with
 * no extended glob or group, and a wildcard never matching the dot that begins a name.
 */
export function matchNoteGlob(pattern: string) {
  if (!pattern || pattern.length > GLOB_LENGTH_LIMIT || pattern.startsWith('/') || pattern.includes('\\') || pattern.split('/').includes('..')) throw new SourceError(`Use a repository-relative glob of at most ${GLOB_LENGTH_LIMIT} characters.`);
  try {
    return compileGlobs([pattern], { dot: false }).matches;
  } catch (error) {
    if (error instanceof GlobError) throw new SourceError(`Unsupported glob: ${error.message}.`);
    throw error;
  }
}
export function textLines(content: string): string[] {
  return content.match(/[^\n]*\n|[^\n]+$/g) || [];
}
export function replaceNoteLines(original: string, start: number, end: number, replacement: string) {
  const lines = textLines(original);
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || start > lines.length + 1 || end < start - 1 || end > lines.length) throw new SourceError('Invalid line range. Read the file first; use endLine = startLine - 1 to insert.');
  let inserted = replacement;
  const eol = original.includes('\r\n') ? '\r\n' : '\n';
  if (inserted && !inserted.endsWith('\n') && (end < lines.length || original.endsWith('\n'))) inserted += eol;
  return [...lines.slice(0, start - 1), inserted, ...lines.slice(end)].join('');
}
function relative(file: string) {
  if (!file || file.startsWith('/') || file.includes('\\') || file.includes('\0') || file.split('/').some(p => !p || p === '.' || p === '..')) throw new SourceError('Use a repository-relative path with no traversal segments.');
  return file;
}
/** A path that may name a directory, accepting one trailing slash. */
function directoryPath(file: string) {
  return relative(file.replace(/\/$/, ''));
}
function inNotebook(file: string, notebooks: NotebookConfig[]) {
  return notebooks.find(nb => file.startsWith(nb.root + '/') && isNotebookContent(file.slice(nb.root.length + 1), nb));
}
function noteFile(file: string, notebooks: NotebookConfig[]) {
  return Boolean(inNotebook(file, notebooks) && (/\.(md|markdown|mdx|txt)$/i.test(file) || path.posix.basename(file) === '_dir.yml'));
}

/**
 * A text write to a note checked out to the live editor (spec §4.1): `append` always lands; `write` and `edit` need the
 * revision a read of the live note returned, and `edit` also needs the text it read to be the current one, since its
 * line numbers would otherwise be wrong. A Git revision is refused: the note is edited live.
 */
async function writeLiveNote(reader: RemoteSource, operation: 'write' | 'append' | 'edit', file: string, args: Args) {
  const content = string(args, 'content');
  if (args.createOnly === true) throw new SourceError('Target already exists.', 409);
  if (operation === 'append') return reader.appendLive(file, content, true);
  const base = parseLiveBase(args.revision);
  if (!base) throw editedLiveError(file);
  const current = (await reader.readLive(file))!;
  if (operation === 'edit' && base.contentHash !== current.contentHash) throw new LiveStaleError();
  const next = operation === 'edit' ? replaceNoteLines(current.content, integer(args, 'startLine', 1, 1, 1000000), integer(args, 'endLine', 1, 0, 1000000), content) : content;
  if (next === current.content) throw new SourceError('No content change to commit.');
  return reader.writeLive(file, next, base, true);
}

/**
 * Shell-shaped operations over the configured note tree and its skill files, pinned to one commit. The live calls on the
 * reader are made optionally: a reader that is not a `RemoteSource` subclass, such as a test double, is never live.
 */
/** What `mv` answers for a filed live note: nothing committed unless nobody else edits it, when it was checked in at once. */
function liveMoveReceipt(reader: RemoteSource, revision: string, from: string, to: string, moved: LiveMoveResult) {
  const committed = moved.checkIn?.committed === true;
  const hint = moved.target ? `${from} is being edited live (編輯中): it moves to ${moved.target} at its next check-in (check_in_note), with the links to it rewritten. Read it at ${moved.target} meanwhile.` : committed ? `${from} was checked in and moved to ${moved.path}.` : `${from} stays where it is.`;
  return { success: true as const, committed, pushed: committed, live: true as const, repository: reader.repository, branch: reader.branch, revision: moved.checkIn?.revision ?? revision, changedPaths: [from, to], path: moved.path, target: moved.target, hint };
}

export async function callNoteShell(reader: RemoteSource, operation: string, args: Args, write: boolean): Promise<Record<string, unknown>> {
  if (mutating.has(operation) && !write) throw new SourceError('This agent grant is read-only.', 403);
  const [config, snapshot] = await Promise.all([reader.config(), reader.getSnapshot()]);
  const notebooks = config.notebooks;
  const blobs = snapshot.entries.filter(e => e.type === 'blob' && e.mode !== '120000' && noteFile(e.path, notebooks)).sort((a, b) => a.path.localeCompare(b.path));
  const skills = snapshot.entries.filter(e => e.type === 'blob' && e.mode !== '120000' && skillFile(e.path, notebooks));
  const instructions = snapshot.entries.filter(e => e.type === 'blob' && e.mode !== '120000' && agentWorkspaceFile(e.path, notebooks)?.kind === 'instructions');
  // A notebook's `.templates/*.md` files are read, written and removed by exact path; listings and globs never show them.
  const templates = snapshot.entries.filter(e => e.type === 'blob' && e.mode !== '120000' && templateFileNotebook(e.path, notebooks));
  const revision = snapshot.sha;
  const read = async (file: string) => {
    relative(file);
    // A pending live note has no Git path, only the virtual one reads know it by.
    if (!blobs.some(e => e.path === file) && !skills.some(e => e.path === file) && !instructions.some(e => e.path === file) && !templates.some(e => e.path === file) && !await reader.liveCheckout?.(file)) throw new SourceError('File is not a configured note, folder metadata, AGENTS.md, skill file or template.', 404);
    return (await reader.readFile(file)).toString('utf8');
  };
  const selected = (input: string, recursive: boolean, pool = blobs) => {
    const file = directoryPath(input);
    if (pool === blobs && !inNotebook(file, notebooks)) throw new SourceError('Notebook roots and files outside note directories are protected.', 403);
    const exact = snapshot.entries.find(e => e.path === file);
    if (exact?.type === 'blob') {
      if (!pool.includes(exact)) throw new SourceError(pool === blobs ? 'Path is not a regular note file.' : 'Path is not a skill file.', 403);
      return [exact];
    }
    const children = snapshot.entries.filter(e => e.path.startsWith(file + '/') && e.type !== 'tree');
    if (!children.length) throw new SourceError('Source does not exist.', 404);
    if (!recursive) throw new SourceError('Directory operations require recursive: true.');
    if (children.some(e => !pool.includes(e))) throw new SourceError('Directory contains protected files or assets. Select note files explicitly.', 403);
    return children;
  };
  const receipt = async (changes: { path: string; content?: string; sha?: string | null; }[], scope: CommitScope = 'notes', message?: string) => {
    const expected = string(args, 'revision');
    return reader.commitChanges(changes, expected, operation, scope, message, snapshot);
  };
  /**
   * The program's message for a commit that writes note text, marked as an agent edit, as every note text an agent
   * commits, so history shows the commit as an agent's.
   */
  const agentMessage = (changes: { path: string; }[], scope: CommitScope) => {
    const paths = changes.map(change => change.path).sort();
    return agentEditMessage(`docs(${scope}): ${operation} ${paths.length === 1 ? path.posix.basename(paths[0]) : `${paths.length} files`}`);
  };
  if (operation === 'ls') {
    const input = string(args, 'path', '.');
    const dir = input === '.' ? input : directoryPath(input);
    if (dir !== '.' && !notebooks.some(nb => nb.root === dir) && !inNotebook(dir, notebooks)) throw new SourceError('List a configured notebook directory.', 403);
    if (dir !== '.' && !snapshot.entries.some(e => e.path === dir && e.type === 'tree') && !blobs.some(e => e.path.startsWith(dir + '/'))) throw new SourceError('Directory not found.', 404);
    const all = new Map<string, { path: string; type: string; size?: number; }>();
    if (dir === '.') { for (const nb of notebooks) all.set(nb.root, { path: nb.root, type: 'directory' }); }
    else {for (const file of blobs.filter(e => e.path.startsWith(dir + '/'))) {
        const child = file.path.slice(dir.length + 1).split('/')[0];
        const name = dir + '/' + child;
        all.set(name, file.path === name ? { path: name, type: 'file', size: file.size || 0 } : { path: name, type: 'directory' });
      }}
    const entries = [...all.values()].sort((a, b) => a.path.localeCompare(b.path));
    const offset = integer(args, 'offset', 0, 0, 100000);
    const limit = integer(args, 'limit', 100, 1, 500);
    return { revision, path: dir, entries: entries.slice(offset, offset + limit), total: entries.length, nextOffset: offset + limit < entries.length ? offset + limit : null };
  }
  if (operation === 'glob') {
    const matcher = matchNoteGlob(string(args, 'pattern', '**/*'));
    const matches = blobs.filter(e => matcher(e.path)).map(e => e.path);
    const offset = integer(args, 'offset', 0, 0, 100000);
    const limit = integer(args, 'limit', 100, 1, 500);
    return { revision, paths: matches.slice(offset, offset + limit), total: matches.length, nextOffset: offset + limit < matches.length ? offset + limit : null };
  }
  if (operation === 'read') {
    const file = string(args, 'path');
    const lines = textLines(await read(file));
    const startLine = integer(args, 'startLine', 1, 1, Math.max(lines.length + 1, 1));
    const maxLines = integer(args, 'maxLines', 200, 1, 500);
    const chosen = lines.slice(startLine - 1, startLine - 1 + maxLines);
    const content = chosen.join('');
    if (Buffer.byteLength(content) > 256 * 1024) throw new SourceError('Read output exceeds 256 KiB. Reduce maxLines.', 413);
    const endLine = startLine - 1 + chosen.length;
    return { path: file, revision, startLine, endLine, totalLines: lines.length, content, truncated: endLine < lines.length, nextLine: endLine < lines.length ? endLine + 1 : null };
  }
  if (operation === 'find') {
    const query = string(args, 'query');
    if (!query || query.length > 1000) throw new SourceError('query must contain 1 to 1000 characters.');
    const matcher = matchNoteGlob(string(args, 'pattern', '**/*'));
    const files = blobs.filter(e => matcher(e.path));
    const fileOffset = integer(args, 'fileOffset', 0, 0, 100000);
    const maxFiles = integer(args, 'maxFiles', 25, 1, 100);
    const maxResults = integer(args, 'maxResults', 100, 1, 500);
    const sensitive = args.caseSensitive === true;
    const needle = sensitive ? query : query.toLowerCase();
    await reader.prefetchFiles(files.slice(fileOffset, fileOffset + maxFiles).map(file => file.path));
    await reader.prefetchLive?.(files.slice(fileOffset, fileOffset + maxFiles).map(file => file.path));
    const matches: { path: string; line: number; text: string; }[] = [];
    let scannedFiles = 0;
    let truncated = false;
    for (const file of files.slice(fileOffset, fileOffset + maxFiles)) {
      const lines = textLines(await read(file.path));
      scannedFiles++;
      for (let i = 0; i < lines.length; i++) {
        if ((sensitive ? lines[i] : lines[i].toLowerCase()).includes(needle)) {
          if (matches.length === maxResults) {
            truncated = true;
            break;
          }
          matches.push({ path: file.path, line: i + 1, text: lines[i].replace(/\r?\n$/, '').slice(0, 2000) });
        }
      }
      if (truncated) break;
    }
    return { revision, matches, scannedFiles, truncated: truncated || fileOffset + scannedFiles < files.length, nextFileOffset: !truncated && fileOffset + scannedFiles < files.length ? fileOffset + scannedFiles : null };
  }
  if (operation === 'write' || operation === 'append' || operation === 'edit') {
    const file = relative(string(args, 'path'));
    if (await reader.liveCheckout?.(file)) return writeLiveNote(reader, operation, file, args);
    const skill = Boolean(skillFile(file, notebooks));
    const instruction = agentWorkspaceFile(file, notebooks)?.kind === 'instructions';
    const template = Boolean(templateFileNotebook(file, notebooks));
    if (!skill && !instruction && !template && !noteFile(file, notebooks)) throw new SourceError('Target must be a note, folder metadata, AGENTS.md, skill file or template.', 403);
    const exists = (skill ? skills : instruction ? instructions : template ? templates : blobs).some(e => e.path === file);
    if (args.createOnly === true && snapshot.entries.some(e => e.path === file)) throw new SourceError('Target already exists.', 409);
    const original = exists ? await read(file) : '';
    let content = string(args, 'content');
    if (operation === 'append') content = original + content;
    if (operation === 'edit') {
      if (!exists) throw new SourceError('Read an existing note before editing.', 404);
      content = replaceNoteLines(original, integer(args, 'startLine', 1, 1, 1000000), integer(args, 'endLine', 1, 0, 1000000), content);
    }
    if (exists && content === original) throw new SourceError('No content change to commit.');
    const scope: CommitScope = skill ? 'skills' : instruction ? 'agents' : 'notes';
    return receipt([{ path: file, content }], scope, agentEditMessage(`docs(${scope}): ${operation} ${path.posix.basename(file)}`));
  }
  if (operation === 'mkdir') {
    const dir = directoryPath(string(args, 'path')).replace(/\/_dir\.yml$/, '');
    if (!inNotebook(dir, notebooks)) throw new SourceError('Create a folder inside a notebook.', 403);
    const exists = snapshot.entries.some((e) => e.path === dir || e.path.startsWith(dir + '/'));
    if (exists && args.overwrite !== true) throw new SourceError('Target already exists.', 409);
    const title = args.title !== undefined ? string(args, 'title') : path.posix.basename(dir);
    const meta: Record<string, unknown> = { ...(args.metadata && typeof args.metadata === 'object' && !Array.isArray(args.metadata) ? (args.metadata as Record<string, unknown>) : {}), title };
    if (args.order !== undefined) meta.order = integer(args, 'order', 0, -1000000, 1000000);
    if (args.description !== undefined) meta.description = string(args, 'description');
    const content = serializeFolderConfig(meta);
    return receipt([{ path: dir + '/_dir.yml', content }]);
  }
  if (operation === 'update_folder_metadata') {
    const dir = directoryPath(string(args, 'path')).replace(/\/_dir\.yml$/, '');
    if (!inNotebook(dir, notebooks)) throw new SourceError('Target must be inside a configured notebook.', 403);
    const exists = snapshot.entries.some((e) => e.path === dir || e.path.startsWith(dir + '/'));
    if (!exists) throw new SourceError('Folder does not exist.', 404);
    const dirFile = dir + '/_dir.yml';
    let currentRaw = '';
    const fileEntry = blobs.find((e) => e.path === dirFile);
    if (fileEntry) {
      currentRaw = await read(dirFile);
    }
    let currentData: Record<string, unknown> = {};
    if (currentRaw) {
      try {
        currentData = (YAML.parse(currentRaw) as Record<string, unknown>) || {};
      } catch {
        // fallback
      }
    }
    const meta: Record<string, unknown> = { ...currentData, ...(args.metadata && typeof args.metadata === 'object' && !Array.isArray(args.metadata) ? (args.metadata as Record<string, unknown>) : {}) };
    if (args.title !== undefined) meta.title = string(args, 'title');
    else if (!meta.title) meta.title = path.posix.basename(dir);
    if (args.order !== undefined) meta.order = integer(args, 'order', 0, -1000000, 1000000);
    if (args.description !== undefined) meta.description = string(args, 'description');
    const content = serializeFolderConfig(meta);
    return receipt([{ path: dirFile, content }]);
  }
  if (operation === 'rm') {
    if (!Array.isArray(args.paths) || !args.paths.length || args.paths.length > 200 || args.paths.some(p => typeof p !== 'string')) throw new SourceError('paths must be an explicit list of 1 to 200 paths.');
    const files = new Map<string, RemoteEntry>();
    const scopes = new Set<CommitScope>((args.paths as string[]).map(file => /(^|\/)\.agents(\/|$)/.test(file) ? 'skills' : 'notes'));
    if (scopes.size > 1) throw new SourceError('Remove notes and skill files in separate calls.');
    const [scope] = scopes;
    for (const file of args.paths as string[]) {
      // A template file is removed by its exact path, with notes; its folder is never removed as a directory.
      const template = templates.find(entry => entry.path === file);
      if (template && scope === 'notes') files.set(template.path, template);
      else for (const entry of selected(file, args.recursive === true, scope === 'skills' ? skills : blobs)) files.set(entry.path, entry);
    }
    // A removed file's versions go with it.
    return receipt([...[...files.keys()].map(file => ({ path: file, sha: null })), ...versionFileChanges(snapshot.entries, files.keys(), file => file, file => files.has(file))], scope);
  }
  if (operation === 'mv' || operation === 'cp') {
    const from = directoryPath(string(args, 'source'));
    let to = directoryPath(string(args, 'destination'));
    if (snapshot.entries.some(e => e.path === to && e.type === 'tree')) to = to + '/' + path.posix.basename(from);
    // A filed live note (編輯中) moves at its next check-in, as the app moves it (§20.4 of the built-in editor spec).
    if (operation === 'mv' && reader.liveView && await reader.livePath(from)) {
      if (to === from) throw new SourceError('Source and destination must be separate paths.');
      if (!noteFile(to, notebooks)) throw new SourceError('Destination must be inside a configured note directory.', 403);
      return liveMoveReceipt(reader, revision, from, to, await reader.moveLive(from, to));
    }
    const all = selected(from, args.recursive === true);
    if (to === from || to.startsWith(from + '/') || from.startsWith(to + '/')) throw new SourceError('Source and destination must be separate paths.');
    const relocation = (file: string) => file === from || file.startsWith(from + '/') ? to + file.slice(from.length) : file;
    // A copy of a checked-out note would copy its stale Git text; a move takes its live notes along to move at their
    // check-in, leaving them where they lie in its commit, and the links to them with them.
    const live = operation === 'mv' && reader.liveView ? await reader.liveRelocations(relocation) : { moves: [], kept: new Set<string>() };
    const relocate = (file: string) => live.kept.has(file) ? file : relocation(file);
    const files = all.filter(entry => !live.kept.has(entry.path));
    await reader.refuseCheckedOut?.(files.map(entry => entry.path));
    const changes: { path: string; sha?: string | null; content?: string; }[] = [];
    for (const entry of files) {
      const target = to + entry.path.slice(from.length);
      if (!noteFile(target, notebooks)) throw new SourceError('Destination must be inside a configured note directory.', 403);
      if (snapshot.entries.some(e => e.path === target || e.path.startsWith(target + '/')) && args.overwrite !== true) throw new SourceError('Destination exists. Set overwrite: true to replace a file.', 409);
      changes.push({ path: target, sha: entry.sha });
      if (operation === 'mv') changes.push({ path: entry.path, sha: null });
    }
    if (operation === 'mv') {
      const destinations = new Set(files.map(entry => relocate(entry.path)));
      const merged = new Map(changes.map(change => [change.path, change]));
      // Notes are read a batch at a time and only the rewritten ones are kept, so the workspace's size does not matter.
      // An overwritten destination's old body must not replace the moved source.
      const notes = blobs.filter(entry => /\.(md|markdown)$/i.test(entry.path) && !destinations.has(entry.path) && !live.kept.has(entry.path)).map(entry => entry.path);
      let bytes = 0;
      const site = { notebooks, files: new Set(blobs.map(entry => entry.path)) };
      for await (const [file, content] of snapshotFileBatches(reader, snapshot, notes)) {
        const raw = decodeTextFile(content);
        if (raw === undefined) continue;
        const target = relocate(file);
        const rewritten = relocateMovedLinks(raw, file, target, relocate, from, site);
        if (rewritten === raw) continue;
        bytes += Buffer.byteLength(rewritten);
        if (bytes > MOVE_RETAINED_BYTES) throw moveRetainedError();
        merged.set(target, { path: target, content: rewritten });
      }
      for (const change of versionFileChanges(snapshot.entries, files.map(entry => entry.path), relocate, () => false)) merged.set(change.path, change);
      const owner = inNotebook(from, notebooks);
      if (owner) {
        const change = await bookmarkRelocationChange(reader, snapshot, owner, relocate);
        if (change) merged.set(change.path, change);
      }
      // A folder of live notes alone moves nothing in Git now.
      const moved = merged.size ? await receipt([...merged.values()], 'folders', agentMessage([...merged.values()], 'folders')) : undefined;
      if (!live.kept.size) return moved!;
      // The commit landed: a live note that cannot follow stays where the links to it lead, one whose links to the notes
      // moved cannot follow them keeps them, and the answer says so.
      const followed = await reader.followLiveRelocation(live, relocation, new Set(blobs.map(entry => entry.path)));
      const pending = followed.moved.map(entry => entry.destination);
      const hints = [...(pending.length ? [`${pending.length === 1 ? 'A note' : `${pending.length} notes`} being edited live (編輯中) move at their next check-in: ${pending.join(', ')}.`] : []), ...followed.left.map(entry => `${entry.path} is being edited live (編輯中): ${entry.reason}`)];
      return { ...(moved ?? { success: true, committed: false, pushed: false, repository: reader.repository, branch: reader.branch, revision, changedPaths: [] }), live: true, ...(followed.left.length ? { liveLeft: followed.left } : {}), hint: hints.join(' ') };
    }
    return receipt(changes, 'notes', agentMessage(changes, 'notes'));
  }
  throw new SourceError('Unknown note operation.');
}
