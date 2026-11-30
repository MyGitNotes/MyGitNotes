import { type CompilationRow, notebookRootOf } from '@mygitnotes/core/compilation';
import { cardFolder, inboxFolder } from '@mygitnotes/core/compilation-filing';
import { noteStem, renamedPath } from '@mygitnotes/core/note-title';
import { repositoryNotebooks } from './compilation-rows.js';
import type { NotebookConfig } from './types.js';

/**
 * Names and places of a card (卡片盒筆記法): an ordinary note named by the moment it was written, so its address never
 * changes with its title, and written to the folder it is made for or the notebook's inbox folder (core's `inboxFolder`).
 */

/** How many names a card made in one second may try: the stem, then `-2` up to this many. */
export const CARD_NAME_TRIES = 20;

/** A card's title, cut from its body's first line, is at most this many characters. */
export const CARD_TITLE_LENGTH = 60;

/** A notebook root as a repository path prefix: no trailing slash, and empty for a notebook at the repository root. */
export function notebookBase(root: string): string {
  const base = root.trim().replace(/\/+$/, '');
  return base === '.' ? '' : base;
}

/** The card name of `date` in this device's local time: `YYYYMMDDHHmmss`. */
export function cardStem(date: Date): string {
  const two = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}${two(date.getMonth() + 1)}${two(date.getDate())}${two(date.getHours())}${two(date.getMinutes())}${two(date.getSeconds())}`;
}

/** The paths a card of `stem` may take in `directory` (a repository path), in order: `<stem>.md`, `<stem>-2.md` … */
export function cardCandidates(directory: string, stem: string, tries = CARD_NAME_TRIES): string[] {
  const prefix = directory ? `${directory}/` : '';
  return Array.from({ length: tries }, (_, index) => `${prefix}${stem}${index === 0 ? '' : `-${index + 1}`}.md`);
}

/** A card's file name: its stamp (`cardStem`), then `-2`, `-3` … when that second was taken (`cardCandidates`), as Markdown. */
const CARD_FILE = /^\d{14}(?:-(?:[2-9]|[1-9]\d+))?\.md$/;

/** Whether the note at `path` is a card: its file name is a card stamp, which its title never changes (owner decision E3). */
export function isCardPath(path: string): boolean {
  return CARD_FILE.test(path.slice(path.lastIndexOf('/') + 1));
}

/** Where the note at `path` lies once retitled `title`: a card where it is, any other note under the file name its title gives. */
export function titledPath(path: string, title: string): string {
  return isCardPath(path) ? path : renamedPath(path, title);
}

/** Whether `title` may retitle the note at `path`: any text for a card, whose name stays, else a title that names a file. */
export function titleAccepted(path: string, title: string): boolean {
  return isCardPath(path) ? title.trim() !== '' : noteStem(title) !== '';
}

/**
 * A card's title: the title typed, else its body's first non-blank line without a heading mark, cut at
 * `CARD_TITLE_LENGTH` characters, else `untitled` (the reader's word for 未命名).
 */
export function cardTitle(title: string, body: string, untitled: string): string {
  const typed = title.trim();
  if (typed) return typed;
  const line = body.split('\n').map(text => text.trim()).find(Boolean)?.replace(/^#{1,6}\s+/, '').trim();
  return line ? Array.from(line).slice(0, CARD_TITLE_LENGTH).join('').trim() : untitled;
}

/**
 * The folder a card of `notebook` is written to, as a repository path: `folder` (a repository path inside the notebook,
 * which need not exist yet: the card's write makes it) or, when none is named, the inbox folder. Undefined when `folder`
 * lies outside the notebook or is not a plain path.
 */
export function cardDirectory(notebook: { root: string; }, folder?: string): string | undefined {
  const named = (folder ?? '').trim().replace(/^\/+|\/+$/g, '');
  if (!named) return inboxFolder(notebook);
  if (named.split('/').some(segment => segment === '' || segment === '.' || segment === '..')) return undefined;
  const base = notebookBase(notebook.root);
  return !base || named === base || named.startsWith(`${base}/`) ? named : undefined;
}

/** Where a card made for a compilation goes and what it carries, or why the compilation takes none. */
export type CardTarget = { notebookId: string; folder: string; tags: string[]; } | { refusal: 'filter'; };

/**
 * The card a compilation takes (卡片盒筆記法): written to `cardFolder` (a folder compilation's folder, else its `cards.folder`, else
 * the inbox folder of its notebook) in the notebook of the compilation's repository that holds that folder, with a tag
 * compilation's tag. A general filter decides its notes itself, so a new card would not show in it.
 */
export function cardTarget(row: CompilationRow, notebooks: readonly NotebookConfig[]): CardTarget {
  if (row.kind === 'dynamic' && row.source.kind === 'filter') return { refusal: 'filter' };
  const home = row.kind === 'dynamic' ? row.source.notebookId : row.notebookId;
  const scope = repositoryNotebooks(notebooks, home);
  const folder = cardFolder(row, scope.find(notebook => notebook.id === home) ?? { root: '' });
  const root = notebookRootOf(folder, scope.map(notebook => notebook.root));
  const notebookId = scope.find(notebook => notebookBase(notebook.root) === root)?.id ?? home;
  return { notebookId, folder, tags: row.kind === 'dynamic' && row.source.kind === 'tag' ? [row.source.tag] : [] };
}
