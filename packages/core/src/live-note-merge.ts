import YAML from 'yaml';
import { FRONTMATTER_REGEX, patchFrontmatterField } from './frontmatter-patch.js';
import { rebaseLiveText, type RebaseOptions } from './live-text.js';

/*
 * The merge of a whole note: `rebaseLiveText` over its frontmatter and its body, each by itself, with the time of the
 * last save (`updated`) left out of it. A browser that hands an offline draft over stamps that time, so merged as text
 * two drafts of one version would always differ there. Texts are in normal form, and every step is linear in them.
 */

/** A note's `updated` line, with where it stands. */
interface Stamp {
  entry: string;
  /** How the next line with text on it begins: its key, or a whole comment. Undefined for the last entry. */
  next?: string;
  value: unknown;
  /** NaN for a value that is no time. */
  time: number;
  /** The closing fence and the blank line after it, for a block that held nothing else. */
  closing: string;
}
interface NoteParts {
  /** The whole block as it was. */
  block: string;
  /** The block without its stamp, through the blank line after it; empty for none, or for one that held nothing else. */
  head: string;
  body: string;
  stamp?: Stamp;
}

const STAMP = /^(?:updated|"updated"|'updated')[ \t]*:(?:[ \t]|$)/;
/** An opening `---` that no fence closes, before a `key:` line as YAML begins one: a block somebody is writing, and no horizontal rule. */
const UNCLOSED = /^---\n\s*(?:"[^"\n]*"[ \t]*|'[^'\n]*'[ \t]*|[^\s#'"\-?:,[\]{}&*!|>%@`][^\n]*?):(?:\s|$)/;

/**
 * Undefined for a block that is never closed or that the app cannot read: no save stamps one, so an `updated` line there is a
 * person's, and text between two rules is no block at all. A map in braces (`{title: A}`) keeps its stamp as text.
 */
function partsOf(text: string): NoteParts | undefined {
  const match = FRONTMATTER_REGEX.exec(text);
  if (!match) return UNCLOSED.test(text) ? undefined : { block: '', head: '', body: text };
  const end = match[0].length + (/^[ \t]*\n/.exec(text.slice(match[0].length))?.[0].length ?? 0);
  const block = text.slice(0, end), body = text.slice(end);
  if (!isReadable(block)) return undefined;
  const lines = (match[1] ?? '').split('\n');
  const at = lines.findIndex(line => STAMP.test(line));
  if (at < 0) return { block, head: match[1]?.trim() ? block : '', body };
  let after = at + 1;
  while (after < lines.length && /^[ \t]+\S/.test(lines[after]!)) after++;
  const entry = lines.slice(at, after).join('\n'), next = lines.slice(after).find(line => line.trim());
  let value: unknown;
  try {
    value = (YAML.parse(entry) as { updated?: unknown; }).updated;
  } catch {
    // No time, as for a word.
  }
  const closing = text.slice(match[0].lastIndexOf('---'), end), kept = [...lines.slice(0, at), ...lines.slice(after)];
  const stamp: Stamp = { entry, value, time: Date.parse(String(value)), closing, ...(next === undefined ? {} : { next: /^(?:#.*|.*?:(?=[ \t]|$)|.*)/.exec(next)![0] }) };
  return { block, head: kept.some(line => line.trim()) ? `---\n${kept.join('\n')}\n${closing}` : '', body, stamp };
}

/** The later stamp of the two sides, in the place and quoting the live note has. */
function laterStamp(theirs: Stamp | undefined, mine: Stamp | undefined): Stamp | undefined {
  if (!theirs || !mine) return theirs ?? mine;
  if (Number.isNaN(mine.time) || theirs.time >= mine.time) return theirs;
  return { ...theirs, entry: theirs.value === undefined ? mine.entry : patchFrontmatterField(`---\n${theirs.entry}\n---\n`, 'updated', mine.value).slice(4, -5) };
}

function withStamp(head: string, { entry, next, closing }: Stamp): string {
  if (!head) return `---\n${entry}\n${closing}${closing.endsWith('\n') ? '' : '\n'}`;
  const yaml = FRONTMATTER_REGEX.exec(head)?.[1];
  if (yaml === undefined) return head;
  const lines = yaml.split('\n'), at = next === undefined ? -1 : lines.findIndex(line => line.startsWith(next));
  lines.splice(at < 0 ? lines.length : at, 0, entry);
  return head.slice(0, 4) + lines.join('\n') + head.slice(4 + yaml.length);
}

/** Whether `block` is one the app reads: closed, a map, and no key in it twice. The parser's own search for such keys is quadratic. */
function isReadable(block: string): boolean {
  const match = FRONTMATTER_REGEX.exec(block);
  if (!match || block.slice(match[0].length).trim()) return false;
  const document = YAML.parseDocument(match[1] ?? '', { uniqueKeys: false });
  if (document.errors.length || (document.contents !== null && !YAML.isMap(document.contents))) return false;
  let twice = false;
  YAML.visit(document, {
    Map(_, { items }) {
      twice ||= new Set(items.map(({ key }) => YAML.isScalar(key) ? key.value : key)).size < items.length;
    },
  });
  try {
    document.toJS();
    return !twice;
  } catch {
    return false;
  }
}

export interface NoteRebaseOptions extends RebaseOptions {
  /** `mine` was written in the note itself, where nothing stamps: its `updated` is an edit like any other. */
  written?: boolean;
}

/**
 * Rebases `mine`, a note's text made on `base`, over `theirs`, which `base` became meanwhile, as {@link rebaseLiveText}
 * does. `updated` is no edit of its own: the merged note has the later one of the two sides, and a text that brings
 * nothing else leaves `theirs` as it is. Null for a conflict, and where the merge would leave a frontmatter nobody can
 * read, or one with a key twice. Where one of the three has a frontmatter that cannot be read, they are merged as text.
 */
export function rebaseNoteText(base: string, theirs: string, mine: string, { written = false, uncertainBase = false }: NoteRebaseOptions = {}): string | null {
  if (mine === base || mine === theirs) return theirs;
  if (written && theirs === base) return mine;
  const from = partsOf(base), their = partsOf(theirs), my = partsOf(mine), rebase = (...texts: [string, string, string]) => rebaseLiveText(...texts, undefined, { uncertainBase });
  if (!from || !their || !my) return rebase(base, theirs, mine);
  // Two blocks given to a note that had none are no two insertions: the second would be read as text.
  if (!from.head && their.head && my.head && their.head !== my.head) return null;
  const head = rebase(from.head, their.head, my.head), body = head === null ? null : rebase(from.body, their.body, my.body);
  if (head === null || body === null) return null;
  if (!written && head === their.head && body === their.body) return theirs;
  const isSame = (side: NoteParts) => side.stamp?.entry === from.stamp?.entry;
  const stamp = written && isSame(their) ? my.stamp : written && isSame(my) ? their.stamp : laterStamp(their.stamp, my.stamp);
  const block = stamp ? withStamp(head, stamp) : head || (their.head || their.stamp ? '' : their.block);
  if (head && head !== their.head && head !== my.head && !isReadable(block)) return null;
  return block + body;
}
