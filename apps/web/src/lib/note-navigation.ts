import { headingSlug } from './workspace-links.js';
import { directiveContainers, directiveHeadings, fencedCodeLines, leafBookPage } from './directives.js';
export interface TextMatch {
  from: number;
  to: number;
}

export interface OutlineHeading {
  depth: number;
  label: string;
  line: number;
  from: number;
  /** Set for a heading that is a directive's title: where the block's closing line ends. */
  blockEnd?: number;
}

export function findOutlineIndexForLine(outline: OutlineHeading[], line: number): number {
  if (outline.length === 0) return 0;
  let active = 0;
  for (let index = 0; index < outline.length; index += 1) {
    if (outline[index].line > line) break;
    active = index;
  }
  return active;
}

export function findTextMatches(content: string, query: string): TextMatch[] {
  const needle = query.trim();
  if (!needle) return [];
  const haystack = content.toLocaleLowerCase();
  const normalizedNeedle = needle.toLocaleLowerCase();
  const matches: TextMatch[] = [];
  for (let from = 0; from <= haystack.length - normalizedNeedle.length;) {
    const match = haystack.indexOf(normalizedNeedle, from);
    if (match < 0) break;
    matches.push({ from: match, to: match + normalizedNeedle.length });
    from = match + normalizedNeedle.length;
  }
  return matches;
}

function headingLabel(source: string) {
  return source.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[`*_~]/g, '').replace(/<[^>]+>/g, '').replace(/\\([\\`*{}[\]()#+.!_>-])/g, '$1').trim();
}

export function parseMarkdownOutline(content: string): OutlineHeading[] {
  const headings: OutlineHeading[] = [];
  const lines = content.split('\n');
  // A directive title written as a heading stands on the block's opening line, which is no Markdown heading line.
  const titled = new Map(directiveHeadings(content).map(heading => [heading.start, heading]));
  /** The titled blocks still open, by the line that closes each. */
  const closing = new Map<number, OutlineHeading>();
  let offset = 0;
  let fence: string | null = null;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const closed = closing.get(index);
    if (closed) closed.blockEnd = offset + line.length;
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1][0];
      if (!fence) fence = marker;
      else if (fence === marker) fence = null;
      offset += line.length + (index < lines.length - 1 ? 1 : 0);
      continue;
    }

    const directive = titled.get(index);
    if (directive) {
      const label = headingLabel(directive.title);
      if (label) {
        const heading: OutlineHeading = { depth: directive.depth, label, line: index + 1, from: offset };
        headings.push(heading);
        closing.set(directive.end, heading);
      }
    } else if (!fence) {
      const atx = line.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/);
      if (atx) {
        const label = headingLabel(atx[2]);
        if (label) headings.push({ depth: atx[1].length, label, line: index + 1, from: offset });
      } else if (index + 1 < lines.length && line.trim()) {
        const setext = lines[index + 1].match(/^\s{0,3}(=+|-+)\s*$/);
        if (setext) {
          const label = headingLabel(line.trim());
          if (label) headings.push({ depth: setext[1][0] === '=' ? 1 : 2, label, line: index + 1, from: offset });
        }
      }
    }

    offset += line.length + (index < lines.length - 1 ? 1 : 0);
  }
  return headings;
}

export interface OutlineSelectionResult {
  heading: OutlineHeading;
  line: number;
  shouldClosePanel: boolean;
  focusEditor: boolean;
}

export function chooseOutlineHeading(outline: OutlineHeading[], index: number, options: { closeAfter?: boolean; focusEditor?: boolean; } = {}): OutlineSelectionResult | null {
  const heading = outline[index];
  if (!heading) return null;
  return { heading, line: heading.line, shouldClosePanel: options.closeAfter ?? false, focusEditor: options.focusEditor ?? false };
}

export interface NoteSection {
  /** The heading's label as the note has it now. */
  heading: string;
  depth: number;
  /** Set when the heading is a directive's title: the body starts with that block, which draws the title itself. */
  titled?: boolean;
  /** The Markdown from below the heading line to the next heading of the same or a higher level, or the end, without surrounding blank lines. */
  body: string;
}

/** Where the container closing on line `index` stops holding text: the start of that line, past any words before its closing colons. */
function closingOffset(lines: readonly string[], index: number): number {
  const words = lines[index].replace(/[ \t]*:{3,}\s*$/, '');
  return lines.slice(0, index).join('\n').length + 1 + (/^[\s>]*$/.test(words) ? 0 : words.length);
}

/**
 * The section of `content` a heading anchor names: the first heading whose slug matches the anchor's, as a `#heading`
 * link matches, so the heading text and its slug both work. Deeper sub-headings stay in the section; headings in fenced
 * code never match. A directive's title heads the section its whole block begins. Where a block's title is one of the two, a
 * heading in a container that does not hold the anchored one does not end the section, which so cuts no container open.
 * `null` when no heading matches.
 */
export function noteSection(content: string, anchor: string): NoteSection | null {
  const slug = headingSlug(anchor);
  const outline = parseMarkdownOutline(content);
  const index = outline.findIndex(heading => headingSlug(heading.label) === slug);
  if (index < 0) return null;
  const heading = outline[index];
  const containers = directiveContainers(content);
  /** The containers a heading stands in, outermost first: a title's own block is not one of them. */
  const holding = (at: OutlineHeading) => containers.filter(block => block.start < at.line - 1 && block.end >= at.line - 1).sort((a, b) => a.start - b.start);
  const foreign = (candidate: OutlineHeading) => (heading.blockEnd !== undefined || candidate.blockEnd !== undefined) && holding(candidate).some(block => block.start > heading.line - 1 || block.end < heading.line - 1);
  const next = outline.slice(index + 1).find(candidate => candidate.depth <= heading.depth && !foreign(candidate));
  const end = next ? next.from : content.length;
  const lines = content.split('\n');
  // A block's title heads the block: the section starts with its opening line, holds it whole and stays inside what holds it.
  if (heading.blockEnd !== undefined) {
    const holder = holding(heading).at(-1);
    const whole = Math.max(end, heading.blockEnd);
    return { heading: heading.label, depth: heading.depth, titled: true, body: content.slice(heading.from, holder ? Math.min(whole, closingOffset(lines, holder.end)) : whole).trim() };
  }
  // An ATX heading is one line; a setext heading is its text line and the underline below it.
  const setext = /^\s{0,3}(=+|-+)\s*$/.test(lines[heading.line] ?? '') && !/^\s{0,3}#{1,6}(\s|$)/.test(lines[heading.line - 1]);
  const start = lines.slice(0, heading.line + (setext ? 1 : 0)).reduce((offset, line) => offset + line.length + 1, 0);
  return { heading: heading.label, depth: heading.depth, body: content.slice(Math.min(start, content.length), end).trim() };
}

/**
 * The offset in a note a URL fragment (decoded, without `#`) points to: the heading of that slug, else, for `p-<n>`, the `::page{n="<n>"}`
 * line that marks where the book's page begins. Undefined when it names neither.
 */
export function fragmentOffset(content: string, fragment: string): number | undefined {
  const slug = headingSlug(fragment);
  const heading = parseMarkdownOutline(content).find(entry => headingSlug(entry.label) === slug);
  if (heading) return heading.from;
  const folio = /^p-(.+)$/.exec(fragment)?.[1];
  if (!folio) return undefined;
  const inCode = fencedCodeLines();
  let offset = 0;
  for (const line of content.split('\n')) {
    if (!inCode(line) && leafBookPage(line)?.n === folio) return offset;
    offset += line.length + 1;
  }
  return undefined;
}
