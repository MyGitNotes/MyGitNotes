import path from 'node:path';
import YAML from 'yaml';
import { z } from 'zod';
import { Lexer, type Token } from 'marked';
import { isNotebookContent, parseFolderConfig, sortFolders } from './folders.js';
import { relocateWorkspaceDocuments } from './workspace-documents.js';
import { isCompilationPath, relocateCompilation } from './compilation.js';
import type { FolderItem, NotebookConfig } from './types.js';
import { mayLinkToMove } from './move-retention.js';
import { type FolderTree, folderTree, type LinkNotebook, notebookOfPath, relocatedSiteHref, resolveNoteLinkPath, resolveWorkspaceHref } from './workspace-links.js';
import { CASE_COLLISION_ERROR, differsOnlyInCase, foldedIndex, foldName } from './case-collision.js';

const relative = z.string().max(512).refine(value => !value || !/[\\\0]/.test(value) && value.split('/').every(part => part && part !== '.' && part !== '..'));
export const FolderCommandSchema = z.discriminatedUnion('kind', [z.object({ kind: z.literal('create'), notebookId: z.string(), parent: relative, name: relative.refine(value => Boolean(value) && !value.includes('/')), title: z.string().trim().min(1).max(120).optional() }).strict(), z.object({ kind: z.literal('move'), notebookId: z.string(), path: relative.refine(Boolean), parent: relative, before: relative.optional() }).strict(), z.object({ kind: z.literal('delete'), notebookId: z.string(), path: relative.refine(Boolean), destination: relative }).strict()]);
export type FolderCommand = z.infer<typeof FolderCommandSchema>;
export interface FolderSnapshot {
  notebooks: NotebookConfig[];
  directories: string[];
  protectedPaths: string[];
  files: Map<string, string>;
}
const inside = (file: string, dir: string) => file === dir || file.startsWith(dir + '/');
const parentOf = (file: string) => path.posix.dirname(file) === '.' ? '' : path.posix.dirname(file);

/**
 * Where `raw` sits in `source` at or after `from`, as [start, end). Marked can hand a block back with a blank line the
 * note does not have (after a quote's lazy continuation line), so a blank line of the token may stand for none, and
 * with a newline that ends the text where the note has none.
 */
function locate(source: string, raw: string, from: number): [number, number] | undefined {
  const exact = source.indexOf(raw, from);
  if (exact >= 0) return [exact, exact + raw.length];
  const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const lines = raw.split('\n');
  const pattern = new RegExp(lines.map((line, index) => index === lines.length - 1 ? escape(line.trimEnd()) + '[ \\t]*' : line.trim() ? escape(line.trimEnd()) + '[ \\t]*(?:\\n|$)' : '(?:[ \\t]*\\n)?').join(''), 'g');
  pattern.lastIndex = from;
  const match = pattern.exec(source);
  return match ? [match.index, match.index + match[0].length] : undefined;
}

/**
 * For each line of the text Marked made of a quote (its prefixes removed), the line of the quote's `block` it came from.
 * Marked can add blank lines there; one it added stands for the line before it, so nothing after it shifts.
 */
function quoteLines(text: string, block: string): number[] {
  const source = block.split('\n').map(line => line.replace(/^ {0,3}> ?/, '').trim());
  const map: number[] = [];
  let next = 0;
  for (const line of text.split('\n').map(line => line.trim())) {
    if (next < source.length && line === source[next]) map.push(next++);
    else if (!line) map.push(Math.max(0, next - 1));
    else map.push(Math.min(next++, source.length - 1));
  }
  return map;
}

/** Block token line ranges survive list/quote prefix removal, lines Marked adds, and CRLF normalization. */
function markdownCodeRanges(raw: string): [number, number][] {
  const lineOffsets = [0];
  for (const match of raw.matchAll(/\r\n|\r|\n/g)) lineOffsets.push(match.index + match[0].length);
  const ranges: [number, number][] = [];
  const lines = (text: string) => (text.match(/\n/g) || []).length;
  // `at` names the note's line for each line of `source`, which Marked may have derived from the note's text.
  const visit = (source: string, tokens: Token[], at: (line: number) => number) => {
    let cursor = 0, line = 0;
    for (const token of tokens) {
      const span = locate(source, token.raw, cursor);
      if (!span) throw new Error('Markdown block could not be located in the source.');
      const [offset, end] = span, block = source.slice(offset, end);
      line += lines(source.slice(cursor, offset));
      if (token.type === 'code') {
        const last = line + lines(block) - (block.endsWith('\n') ? 1 : 0);
        ranges.push([lineOffsets[at(line)], lineOffsets[at(last) + 1] ?? raw.length]);
      } else if (token.type === 'list') {
        let itemCursor = 0, itemLine = line;
        for (const item of token.items) {
          const itemSpan = locate(block, item.raw, itemCursor);
          if (!itemSpan) throw new Error('Markdown list item could not be located in the source.');
          const [itemOffset, itemEnd] = itemSpan;
          itemLine += lines(block.slice(itemCursor, itemOffset));
          // Preserve Marked's original block semantics: removing a checkbox can
          // turn ordinary text into a fence. Pair those tokens with the original
          // checkbox prefix instead of re-lexing the stripped item.text.
          const first = item.tokens[0];
          const checkbox = first?.type === 'checkbox' ? first : first?.type === 'paragraph' && first.tokens[0]?.type === 'checkbox' ? first.tokens[0] : undefined;
          const start = itemLine;
          visit((checkbox?.raw ?? '') + item.text, item.tokens, inner => at(start + inner));
          itemCursor = itemEnd;
          itemLine += lines(block.slice(itemOffset, itemEnd));
        }
      } else if (token.type === 'blockquote') {
        const start = line, map = quoteLines(token.text, block);
        visit(token.text, token.tokens ?? Lexer.lex(token.text), inner => at(start + (map[inner] ?? map.at(-1) ?? 0)));
      }
      cursor = end;
      line += lines(block);
    }
  };
  // The note is lexed as written first. Marked can hand back a space or tab that ends a line as the newline it expected
  // there, and inside a quote as a whole extra line, which then lies nowhere in the note: only then is the note lexed
  // again without the blanks that end its lines, which never decide where a block or a code span starts or ends, so
  // every line keeps its number.
  const source = raw.replace(/\r\n?/g, '\n');
  try {
    visit(source, Lexer.lex(source), line => line);
  } catch (error) {
    const trimmed = source.replace(/[ \t]+$/gm, '');
    if (trimmed === source) throw error;
    ranges.length = 0;
    visit(trimmed, Lexer.lex(trimmed), line => line);
  }
  return ranges;
}

/**
 * `relocateLinks` for a move of `source`: a note that does not name the moved file or folder by its last path segment
 * has no link to rewrite, and a note that stays where it is is returned without being parsed. A note that moves with
 * `source` still has its own relative links rewritten.
 */
export function relocateMovedLinks(raw: string, oldFile: string, newFile: string, relocate: (file: string) => string, source: string, site?: SiteLinks): string {
  if (oldFile === newFile && !mayLinkToMove(raw, source)) return raw;
  return relocateLinks(raw, oldFile, newFile, relocate, site);
}

/**
 * What a relocation needs to follow site URLs (`/posts/a/`, read through the source notebook's path aliases): the workspace's
 * notebooks, and the files it knows of, by which a URL naming a note by its site slug or slugged folders finds it. Without
 * `files`, a URL follows only a Markdown or MDX note it names by one of its candidates (`noteLinkCandidates`) that the relocation
 * moves, never a folder.
 */
export interface SiteLinks {
  notebooks: readonly LinkNotebook[];
  files?: { has(file: string): boolean; keys(): Iterable<string>; };
}

const siteFileIndexes = new WeakMap<object, { notes: Map<string, string[]>; tree: FolderTree; }>();

/** The notes of each folder of `files`, and their folder tree, built once per file set. */
function siteFileIndex(files: NonNullable<SiteLinks['files']>) {
  let index = siteFileIndexes.get(files);
  if (!index) {
    const notes = new Map<string, string[]>();
    for (const file of files.keys()) {
      if (!/\.mdx?$/i.test(file)) continue;
      const folder = file.slice(0, Math.max(file.lastIndexOf('/'), 0));
      notes.set(folder, [...notes.get(folder) ?? [], file]);
    }
    index = { notes, tree: folderTree(notes.keys()) };
    siteFileIndexes.set(files, index);
  }
  return index;
}

/**
 * The note a site URL of `file`'s notebook names, read through its path aliases: none when the notebook has none, or `href` is no
 * aliased URL (a repository path such as `/notes/a.md`, which the caller relocates as such).
 */
function siteLinkTarget(href: string, file: string, relocate: (file: string) => string, site: SiteLinks): string | undefined {
  const notebook = notebookOfPath(file, site.notebooks);
  if (!notebook?.pathAliases) return undefined;
  const link = resolveWorkspaceHref(href, file, notebook.pathAliases);
  const plain = resolveWorkspaceHref(href, file, {});
  if (link?.kind !== 'path' || plain?.kind === 'path' && plain.path === link.path) return undefined;
  if (!site.files) return resolveNoteLinkPath(link.path, candidate => /\.mdx?$/i.test(candidate) && relocate(candidate) !== candidate);
  const index = siteFileIndex(site.files);
  return resolveNoteLinkPath(link.path, candidate => site.files!.has(candidate), folder => index.notes.get(folder) ?? [], index.tree);
}

/**
 * Resolve links against the original document, then express them from its new location. Given `site`, a site URL (`/posts/a/`)
 * that names a moved note is written as that note's new URL under the same site alias (`relocatedSiteHref`); one naming a note that
 * stays is kept, since it does not depend on where its own note lies.
 */
export function relocateLinks(raw: string, oldFile: string, newFile: string, relocate: (file: string) => string, site?: SiteLinks): string {
  const rewrite = (href: string) => {
    if (!href || /^(?:[a-z][a-z\d+.-]*:|#|\/\/)/i.test(href)) return href;
    if (site && href.startsWith('/') && !href.startsWith('/raw-assets/') && !href.startsWith('/api/')) {
      const target = siteLinkTarget(href, oldFile, relocate, site);
      // Only a note is reached by a site URL; any other file the href names keeps the handling below.
      if (target !== undefined && /\.mdx?$/i.test(target)) {
        const moved = relocate(target);
        return moved === target ? href : relocatedSiteHref(href, oldFile, newFile, moved, site.notebooks) ?? href;
      }
    }
    if (href.startsWith('/raw-assets/') && !href.startsWith('/raw-assets/by-hash/')) {
      const match = /^([^?#]*)(.*)$/.exec(href.slice('/raw-assets/'.length))!;
      try {
        return '/raw-assets/' + relocate(decodeURIComponent(match[1])).split('/').map(encodeURIComponent).join('/') + match[2];
      } catch {
        return href;
      }
    }
    if (href.startsWith('/api/files/raw?')) {
      const url = new URL(href, 'https://workspace.invalid');
      const file = url.searchParams.get('path');
      if (file) url.searchParams.set('path', relocate(file));
      return url.pathname + url.search + url.hash;
    }
    const match = /^([^?#]*)(.*)$/.exec(href)!;
    let decoded: string;
    try {
      decoded = decodeURIComponent(match[1]);
    } catch {
      return href;
    }
    const root = decoded.startsWith('/') || decoded.startsWith('notes/');
    const target = root ? decoded.replace(/^\//, '') : path.posix.normalize(path.posix.join(path.posix.dirname(oldFile), decoded));
    const moved = relocate(target);
    if (moved === target && oldFile === newFile) return href;
    let next = root ? (decoded.startsWith('/') ? '/' : '') + moved : path.posix.relative(path.posix.dirname(newFile), moved) || '.';
    next = next.split('/').map(segment => encodeURIComponent(segment)).join('/');
    return next + match[2];
  };
  const protectedRanges = markdownCodeRanges(raw);
  for (const match of raw.matchAll(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/gm)) protectedRanges.push([match.index, match.index + match[0].length]);
  // Rewrite only prose between protected blocks. A closing fence must not act as an
  // inline-code opener that consumes subsequent prose. Source bytes stay untouched.
  const prose = (text: string) =>
    text.replace(/(?<!`)(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)|(!?\[(?:\\.|[^\]\\\n])*\]\()(<[^>\n]*>|(?:\\.|[^\s()])+)([^\n)]*\))|(^ {0,3}\[(?:\\.|[^\]\\\n])+\]:[ \t]*)(<[^>\n]*>|\S+)/gm, (all, code, start, destination, end, ref, refDest) => {
      if (code) return all;
      const value = destination || refDest;
      const angle = value.startsWith('<');
      const next = rewrite(angle ? value.slice(1, -1) : value);
      return (start || ref) + (angle ? `<${next}>` : next) + (end || '');
    });
  let cursor = 0, result = '';
  for (const [from, to] of protectedRanges.sort(([a], [b]) => a - b)) {
    if (to <= cursor) continue;
    if (from > cursor) result += prose(raw.slice(cursor, from));
    result += raw.slice(Math.max(cursor, from), to);
    cursor = to;
  }
  return result + prose(raw.slice(cursor));
}

/** The plan of a folder command over `snapshot`; `stays` names files a move leaves where they lie, as {@link planFileChange} does. */
export function planFolderChange(snapshot: FolderSnapshot, input: unknown, { stays }: { stays?: ReadonlySet<string>; } = {}) {
  const command = FolderCommandSchema.parse(input);
  const notebook = snapshot.notebooks.find(nb => nb.id === command.notebookId);
  if (!notebook) throw new Error('Notebook does not exist.');
  const root = notebook.root.replace(/\/$/, '');
  const full = (relative: string) => relative ? `${root}/${relative}` : root;
  const source = command.kind === 'create' ? '' : full(command.path);
  const parent = command.kind === 'delete' ? command.destination : command.parent;
  const destination = command.kind === 'create' ? full(path.posix.join(parent, command.name)) : command.kind === 'move' ? full(path.posix.join(parent, path.posix.basename(command.path))) : full(parent);
  if (parent && !isNotebookContent(parent, notebook) || !isNotebookContent(destination.slice(root.length + 1), notebook)) throw new Error('Protected folder.');
  if (!snapshot.directories.includes(full(parent))) throw new Error('Destination folder does not exist.');
  if (source && (!snapshot.directories.includes(source) || !isNotebookContent(command.kind === 'create' ? '' : command.path, notebook))) throw new Error('Folder does not exist or is protected.');
  if (source && inside(full(parent), source)) throw new Error('A folder cannot contain itself.');
  if (source && source !== destination && snapshot.protectedPaths.some(file => inside(file, source))) throw new Error('Folder contains protected files. Move these separately first.');
  if (command.kind === 'create' && (snapshot.directories.includes(destination) || snapshot.files.has(destination) || snapshot.protectedPaths.some(file => inside(file, destination)))) throw new Error('Destination already exists.');
  // A name another entry already has in different letter case is that entry on macOS or Windows: the plan would write over it
  // and then delete it. The entries inside the source move away with it, so they never block it.
  const folded = foldedIndex([...snapshot.directories, ...snapshot.files.keys(), ...snapshot.protectedPaths]);
  const assertCase = (next: string) => {
    if (differsOnlyInCase(folded.get(foldName(next)) ?? [], next, entry => !!source && inside(entry, source) && entry !== source)) throw new Error(CASE_COLLISION_ERROR);
  };
  if (command.kind === 'create') assertCase(destination);
  const relocate = (file: string) => !stays?.has(file) && source && inside(file, source) ? destination + file.slice(source.length) : file;
  const files = new Map<string, string>();
  const directories = new Set<string>();
  const removedMetadata = command.kind === 'delete' ? `${source}/_dir.yml` : '';
  for (const dir of snapshot.directories) {
    if (command.kind === 'delete' && dir === source) continue;
    const next = relocate(dir);
    if (dir !== next && (snapshot.directories.includes(next) && !inside(next, source) || snapshot.files.has(next) || snapshot.protectedPaths.includes(next))) throw new Error('Destination already exists.');
    if (dir !== next) assertCase(next);
    directories.add(next);
  }
  for (const [file, raw] of snapshot.files) {
    if (file === removedMetadata) continue;
    if (stays?.has(file)) {
      files.set(file, raw);
      continue;
    }
    const next = relocate(file);
    if (file !== next && (snapshot.files.has(next) && !inside(next, source) || snapshot.directories.includes(next) || snapshot.protectedPaths.includes(next))) throw new Error('Destination already exists.');
    if (file !== next) assertCase(next);
    files.set(next, /\.(md|markdown)$/i.test(file) ? relocateMovedLinks(raw, file, next, relocate, source, { notebooks: snapshot.notebooks, files: snapshot.files }) : isCompilationPath(file) ? relocateCompilation(raw, relocate) ?? raw : raw);
  }
  if (command.kind === 'create') {
    directories.add(destination);
    files.set(`${destination}/_dir.yml`, YAML.stringify({ title: command.title || command.name }));
  }
  if (source && source !== destination) relocateWorkspaceDocuments(files, notebook, relocate);
  const folders = (): FolderItem[] => sortFolders([...directories].filter(dir => dir.startsWith(root + '/') && isNotebookContent(dir.slice(root.length + 1), notebook)).map(dir => ({ notebookId: notebook.id, path: dir.slice(root.length + 1), ...parseFolderConfig(files.get(`${dir}/_dir.yml`) || '', path.posix.basename(dir), dir) })));
  const siblings = folders().filter(folder => parentOf(folder.path) === parent);
  if (command.kind !== 'delete') {
    const current = destination.slice(root.length + 1);
    const list = siblings.filter(folder => folder.path !== current);
    const before = command.kind === 'move' ? command.before : undefined;
    if (before && !list.some(folder => folder.path === before)) throw new Error('Reorder target must be a different sibling.');
    list.splice(before ? list.findIndex(folder => folder.path === before) : list.length, 0, siblings.find(folder => folder.path === current)!);
    list.forEach((folder, order) => {
      const file = `${full(folder.path)}/_dir.yml`;
      files.set(file, YAML.stringify({ ...YAML.parse(files.get(file) || ''), order }));
    });
  }
  // Where each file of the snapshot went, for records kept outside the notebook such as version files.
  const pathMap: Record<string, string> = {};
  for (const file of snapshot.files.keys()) if (file !== removedMetadata && relocate(file) !== file) pathMap[file] = relocate(file);
  return { files, directories: [...directories], folders: folders(), selectedPath: command.kind === 'delete' ? parent : destination.slice(root.length + 1), pathMap };
}
