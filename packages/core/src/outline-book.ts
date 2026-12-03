import { marked, type Token, type Tokens } from 'marked';
import { isCompilationPath } from './compilation-format.js';
import { parseNoteContent } from './frontmatter.js';
import { NOTE_EXTENSIONS } from './note-file.js';
import type { NotebookConfig } from './types.js';
import { type FolderTree, resolveNoteLinkPath, resolveWorkspaceHref } from './workspace-links.js';

/**
 * An outline note read as a book (spec 2026-11-29-focus-compilation, 「Outline read as a book」): the outline's list tree
 * mapped to the book's chapters, book sections and subsections. The outline stays a note; the book is read-only, its
 * structure edited in the outline.
 */

/** A link of an entry that names no note: an asset of the repository or a web address, shown as a link row. */
export interface OutlineBookLink {
  kind: 'asset' | 'external';
  label: string;
  /** The asset's repository path, or the address. */
  target: string;
}

/** One entry of the book: a chapter (top level), a book section (its children) or a subsection (theirs, and everything deeper). */
export interface OutlineBookEntry {
  /** Unique in the book, from the entry's place in the outline, so the same text gives the same ids. */
  id: string;
  /** The item's text; absent where the entry is titled with its note's own title (an item that is only its note link). */
  title?: string;
  /** The note (or compilation) the entry shows, by repository path, and the heading it shows only that part of. Absent for a heading. */
  note?: { path: string; anchor?: string; };
  /** The item's continuation text (註記), shown under its title. */
  annotation?: string;
  links: OutlineBookLink[];
  /** Empty on a subsection: what lies deeper follows it as subsections of its own. */
  children: OutlineBookEntry[];
}

/** Chapter, book section, subsection: the book's three levels. */
const SUBSECTION = 2;

type Target = { kind: 'note'; path: string; anchor?: string; } | OutlineBookLink | null;

/** Says whether a repository path is a note, for a link that names one without its file name (`/posts/a/`, `2024.01.15`). */
export type IsNote = (path: string) => boolean;

/** The notes of a folder, for a link that names a note by its site slug (`/posts/a/9meta-ground/` for `9.meta-ground.md`). */
export type FolderNotes = (folder: string, slug: string) => Iterable<string>;

function classify(link: Tokens.Link, outlinePath: string, notebooks: readonly NotebookConfig[], label: string, isNote?: IsNote, folderNotes?: FolderNotes, folders?: FolderTree): Target {
  const resolved = resolveWorkspaceHref(link.href, outlinePath, [...notebooks]);
  if (resolved?.kind === 'external') return { kind: 'external', label, target: resolved.url };
  if (resolved?.kind !== 'path') return null;
  const anchor = resolved.anchor ? { anchor: resolved.anchor } : {};
  if (NOTE_EXTENSIONS.test(resolved.path) || isCompilationPath(resolved.path)) return { kind: 'note', path: resolved.path, ...anchor };
  // A path that is no note file names a note by its candidates (`noteLinkCandidates`), as a followed link does.
  const named = isNote && resolveNoteLinkPath(resolved.path, isNote, folderNotes, folders);
  if (named) return { kind: 'note', path: named, ...anchor };
  return { kind: 'asset', label, target: resolved.path };
}

/** The text a reader sees of inline tokens: link labels, emphasis and code without their marks, images by their alt text. */
function plain(tokens: readonly Token[]): string {
  return tokens.map(token => {
    if (token.type === 'br') return ' ';
    if (token.type === 'html') return '';
    if ('tokens' in token && token.tokens) return plain(token.tokens);
    return 'text' in token && typeof token.text === 'string' ? token.text : '';
  }).join('');
}

const tidy = (text: string) => text.replace(/\s+/g, ' ').trim();

/** An item's own text: its paragraphs, without the lists nested in it. */
const ownText = (item: Tokens.ListItem) => item.tokens.flatMap(token => (token.type === 'text' || token.type === 'paragraph') && typeof token.text === 'string' ? [token.text] : []).join('\n');

interface ItemReading {
  /**
   * The first line as the entry's title: without the links that show as link rows, and without its note link where it has only one
   * (that note is the entry); several note links stay as their labels. Empty where nothing else is there.
   */
  title: string;
  /** The first line read as text, every link by its label: a heading's title where nothing else is there. */
  text: string;
  notes: { path: string; anchor?: string; }[];
  links: OutlineBookLink[];
  annotation: string;
}

function readItem(item: Tokens.ListItem, outlinePath: string, notebooks: readonly NotebookConfig[], isNote?: IsNote, folderNotes?: FolderNotes, folders?: FolderTree): ItemReading {
  const own = ownText(item);
  const newline = own.indexOf('\n');
  const first = newline < 0 ? own : own.slice(0, newline);
  const annotation = newline < 0 ? '' : own.slice(newline + 1).trim();
  const inline = marked.Lexer.lexInline(first);
  const targets = new Map(inline.flatMap(token => token.type === 'link' ? [[token, classify(token as Tokens.Link, outlinePath, notebooks, tidy(plain((token as Tokens.Link).tokens)), isNote, folderNotes, folders)] as const] : []));
  const notes = [...targets.values()].flatMap(target => target?.kind === 'note' ? [{ path: target.path, ...(target.anchor ? { anchor: target.anchor } : {}) }] : []);
  const links = [...targets.values()].filter((target): target is OutlineBookLink => target !== null && target.kind !== 'note');
  const titled = inline.filter(token => {
    const target = targets.get(token);
    return !target || (target.kind === 'note' && notes.length > 1);
  });
  return { title: tidy(plain(titled)), text: tidy(plain(inline)), notes, links, annotation };
}

/**
 * The entries an item makes at `depth` (0 a chapter): itself, and on a subsection whatever lies deeper, flattened after it.
 * One note link makes the item that note; several make it a heading with each note one level down, before its children.
 */
function entriesOf(item: Tokens.ListItem, id: string, depth: number, outlinePath: string, notebooks: readonly NotebookConfig[], isNote?: IsNote, folderNotes?: FolderNotes, folders?: FolderTree): OutlineBookEntry[] {
  const reading = readItem(item, outlinePath, notebooks, isNote, folderNotes, folders);
  const one = reading.notes.length === 1 ? reading.notes[0] : undefined;
  const title = reading.title || (one ? '' : reading.text);
  const entry: OutlineBookEntry = { id, ...(title ? { title } : {}), ...(one ? { note: one } : {}), ...(reading.annotation ? { annotation: reading.annotation } : {}), links: reading.links, children: [] };
  const linked: OutlineBookEntry[] = reading.notes.length > 1 ? reading.notes.map((note, index) => ({ id: `${id}-l${index + 1}`, note, links: [], children: [] })) : [];
  const childItems = item.tokens.filter((token): token is Tokens.List => token.type === 'list').flatMap(list => list.items);
  const below = Math.min(depth + 1, SUBSECTION);
  const children = [...linked, ...childItems.flatMap((child, index) => entriesOf(child, `${id}-${index + 1}`, below, outlinePath, notebooks, isNote, folderNotes, folders))];
  if (depth >= SUBSECTION) return [entry, ...children];
  entry.children = children;
  return [entry];
}

/**
 * The book an outline note's Markdown reads as: its list items as chapters, book sections and subsections (deeper items
 * flatten into subsections). Links resolve against `outlinePath`, the outline's repository path; `notebooks` gives path aliases.
 * A link that is no note file (a site URL such as `/posts/a/`) is a note where `isNote` accepts one of its candidates, or
 * `folderNotes` lists one note of its folder whose file name slugs to its last segment, else a link row; `folders`, the repository's
 * folder tree, reads a slugged folder name (`trpg/gm`) as its real folder (`trpg/GM`).
 * Text outside lists, and the front matter, are not part of the book.
 */
export function outlineBook(markdown: string, outlinePath: string, notebooks: readonly NotebookConfig[] = [], isNote?: IsNote, folderNotes?: FolderNotes, folders?: FolderTree): OutlineBookEntry[] {
  const body = parseNoteContent(markdown).content;
  const items = marked.lexer(body).filter((token): token is Tokens.List => token.type === 'list').flatMap(list => list.items);
  return items.flatMap((item, index) => entriesOf(item, `o${index + 1}`, 0, outlinePath, notebooks, isNote, folderNotes, folders));
}
