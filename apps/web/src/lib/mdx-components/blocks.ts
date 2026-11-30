import { fencedCodeLines, indentedCodeLines } from '../directives.js';

/** A component block: a JSX element of an imported name that starts a line, from `<Name` to its `/>` or matching `</Name>`. */
export interface ComponentBlock {
  /** Offset of `<` in the source. */
  from: number;
  /** Offset just past the closing `/>` or `</Name>`. */
  to: number;
  name: string;
  /** The open tag's source verbatim, `<Name` to its `>` or `/>`. */
  openTag: string;
  /** The text between the open and the close tag; null for a self-closing block. */
  children: string | null;
}

/** Where the tag opened at `start` (on its `<`) ends, just past its `>`, and whether it closes itself; null when it never ends. */
function scanOpenTag(source: string, start: number): { end: number; selfClosing: boolean; } | null {
  let depth = 0;
  let quote: string | null = null;
  for (let at = start + 1; at < source.length; at++) {
    const char = source[at];
    if (quote) {
      // A JSX attribute string has no escapes; a string inside `{…}` is JavaScript's.
      if (char === '\\' && depth > 0) at++;
      else if (char === quote) quote = null;
      continue;
    }
    // A comment inside braces is JavaScript's: its quotes, braces and `>` are text.
    if (char === '/' && depth > 0 && (source[at + 1] === '*' || source[at + 1] === '/')) {
      const end = source[at + 1] === '*' ? source.indexOf('*/', at + 2) : source.indexOf('\n', at + 2);
      if (end === -1) return null;
      at = source[at + 1] === '*' ? end + 1 : end;
      continue;
    }
    if (char === '"' || char === "'" || (char === '`' && depth > 0)) quote = char;
    else if (char === '{') depth++;
    else if (char === '}') depth = Math.max(0, depth - 1);
    else if (char === '>' && depth === 0) {
      let before = at - 1;
      while (before > start && /\s/.test(source[before])) before--;
      return { end: at + 1, selfClosing: source[before] === '/' };
    }
  }
  return null;
}

/** Whether `<name` at `at` opens that element: the name is followed by a space, `/` or `>`, not by more of a longer name. */
function opensElement(source: string, at: number, name: string): boolean {
  return source.startsWith(`<${name}`, at) && /[\s/>]/.test(source[at + name.length + 1] ?? '');
}

/** The length of the run of `char` starting at `at`. */
function runLength(source: string, at: number, char: string): number {
  let end = at;
  while (source[end] === char) end++;
  return end - at;
}

/**
 * Offset of the `</name>` closing the element opened before `from`, counting nested elements of the same name, and the offset past it.
 * A tag inside the children's fenced code, code spans or HTML comments is text: it neither opens nor closes the element.
 */
function matchingClose(source: string, from: number, name: string): { start: number; end: number; } | null {
  const close = new RegExp(`^</${name.replace(/[$]/g, '\\$&')}\\s*>`);
  const inCode = fencedCodeLines();
  let depth = 1;
  let at = from;
  while (at < source.length) {
    const char = source[at];
    if (char === '\n') {
      // Each whole line of the children is read for fences; a fenced line is skipped to its end.
      const lineStart = at + 1;
      const newline = source.indexOf('\n', lineStart);
      const lineEnd = newline === -1 ? source.length : newline;
      at = inCode(source.slice(lineStart, lineEnd)) ? lineEnd : lineStart;
      continue;
    }
    if (char === '`') {
      // A code span closes at the next run of as many backticks within its paragraph; a run without one is text.
      const length = runLength(source, at, '`');
      const paragraphEnd = /\n[ \t]*\n/.exec(source.slice(at));
      const limit = paragraphEnd ? at + paragraphEnd.index : source.length;
      let closing = -1;
      for (let next = source.indexOf('`', at + length); next !== -1 && next < limit; next = source.indexOf('`', next + runLength(source, next, '`'))) {
        if (runLength(source, next, '`') === length) {
          closing = next;
          break;
        }
      }
      at = closing === -1 ? at + length : closing + length;
      continue;
    }
    if (source.startsWith('<!--', at)) {
      const end = source.indexOf('-->', at + 4);
      at = end === -1 ? at + 4 : end + 3;
      continue;
    }
    if (char === '<' && source[at + 1] === '/') {
      const closing = close.exec(source.slice(at, at + name.length + 64));
      if (closing && --depth === 0) return { start: at, end: at + closing[0].length };
    } else if (char === '<' && opensElement(source, at, name)) {
      const tag = scanOpenTag(source, at);
      if (!tag) return null;
      if (!tag.selfClosing) depth++;
      at = tag.end;
      continue;
    }
    at++;
  }
  return null;
}

/**
 * The component blocks of `source` for the imported `names`. A block starts a line (up to three spaces of indent) outside fenced and
 * indented code and HTML comments, and nothing but space may follow it on its last line; a tag inside a paragraph line is no block.
 * The open tag is read with quotes and `{…}` depth matched, so `>` and `=>` inside an attribute do not end it. An unclosed tag is no block.
 */
export function componentBlocks(source: string, names: Iterable<string>): ComponentBlock[] {
  const wanted = new Set(names);
  const blocks: ComponentBlock[] = [];
  if (wanted.size === 0) return blocks;
  const inCode = fencedCodeLines();
  const indentedCode = indentedCodeLines();
  let inComment = false;
  let lineStart = 0;
  while (lineStart <= source.length) {
    const newline = source.indexOf('\n', lineStart);
    const lineEnd = newline === -1 ? source.length : newline;
    const line = source.slice(lineStart, lineEnd);
    const next = () => {
      lineStart = lineEnd + 1;
    };
    if (inComment) {
      if (line.includes('-->')) inComment = false;
      next();
      continue;
    }
    if (inCode(line)) {
      indentedCode.interrupt();
      next();
      continue;
    }
    if (indentedCode.line(line)) {
      next();
      continue;
    }
    const lastComment = line.lastIndexOf('<!--');
    if (lastComment !== -1 && !line.includes('-->', lastComment + 4)) {
      inComment = true;
      next();
      continue;
    }
    const open = /^ {0,3}<([A-Za-z_$][\w$]*)/.exec(line);
    const name = open?.[1];
    if (name === undefined || !wanted.has(name) || !opensElement(source, lineStart + open![0].length - name.length - 1, name)) {
      next();
      continue;
    }
    const from = lineStart + open![0].length - name.length - 1;
    const tag = scanOpenTag(source, from);
    let block: ComponentBlock | null = null;
    if (tag?.selfClosing) block = { from, to: tag.end, name, openTag: source.slice(from, tag.end), children: null };
    else if (tag) {
      const close = matchingClose(source, tag.end, name);
      if (close) block = { from, to: close.end, name, openTag: source.slice(from, tag.end), children: source.slice(tag.end, close.start) };
    }
    const rest = block ? source.slice(block.to, source.indexOf('\n', block.to) === -1 ? source.length : source.indexOf('\n', block.to)) : '';
    if (!block || rest.trim()) {
      next();
      continue;
    }
    blocks.push(block);
    // The block's lines are its own; the code trackers resume after it.
    indentedCode.interrupt();
    const blockEnd = source.indexOf('\n', block.to);
    if (blockEnd === -1) break;
    lineStart = blockEnd + 1;
  }
  return blocks;
}
