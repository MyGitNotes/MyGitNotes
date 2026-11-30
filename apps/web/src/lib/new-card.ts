/**
 * Names and places of a card (卡片盒筆記法): an ordinary note named by the moment it was written, so its address never
 * changes with its title, and written to the folder it is made for or the notebook's inbox folder.
 */

/** The folder under a notebook's root where a card goes when nothing else names one. */
export const INBOX_FOLDER = 'inbox';

/** How many names a card made in one second may try: the stem, then `-2` up to this many. */
export const CARD_NAME_TRIES = 20;

/** A card's title, cut from its body's first line, is at most this many characters. */
export const CARD_TITLE_LENGTH = 60;

/** A notebook root as a repository path prefix: no trailing slash, and empty for a notebook at the repository root. */
export function notebookBase(root: string): string {
  const base = root.trim().replace(/\/+$/, '');
  return base === '.' ? '' : base;
}

/** The notebook's inbox folder, a repository path. */
export function inboxFolder(notebook: { root: string; }): string {
  return [notebookBase(notebook.root), INBOX_FOLDER].filter(Boolean).join('/');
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
