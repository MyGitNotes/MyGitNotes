/**
 * Where a comment's quote sits in the shown document. A selection and the page's own text space their words differently (a table's
 * cells, a line's end), so both are compared, and places counted, without white space.
 */

/** The longest passage a comment quotes. */
export const MAX_QUOTE = 2000;

const squeeze = (text: string) => text.replace(/\s+/g, '');

/** The quote's first character, counted in the text of `root` without white space. */
export function quoteStart(root: Node, range: Range): number {
  const before = document.createRange();
  before.setStart(root, 0);
  before.setEnd(range.startContainer, range.startOffset);
  return squeeze(before.toString()).length;
}

/** The range of `quote` in `root`, the occurrence nearest to `start`; undefined once the document no longer says it. */
export function locateQuote(root: Node, quote: string, start = 0): Range | undefined {
  const needle = squeeze(quote);
  if (!needle) return undefined;
  const nodes: { node: Text; from: number; }[] = [];
  const parts: string[] = [];
  let length = 0;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const part = squeeze(node.data);
    if (!part) continue;
    nodes.push({ node, from: length });
    parts.push(part);
    length += part.length;
  }
  const text = parts.join('');
  let found = -1;
  for (let at = text.indexOf(needle); at >= 0; at = text.indexOf(needle, at + 1)) {
    if (found >= 0 && Math.abs(at - start) >= Math.abs(found - start)) break;
    found = at;
  }
  if (found < 0) return undefined;
  /** The place just before the character at `position`. */
  const place = (position: number): [Text, number] => {
    let low = 0, high = nodes.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (nodes[middle].from <= position) low = middle;
      else high = middle - 1;
    }
    const { node, from } = nodes[low];
    let left = position - from, offset = 0;
    for (; offset < node.data.length; offset++) if (!/\s/.test(node.data[offset]) && left-- === 0) break;
    return [node, offset];
  };
  const range = document.createRange();
  range.setStart(...place(found));
  const [last, offset] = place(found + needle.length - 1);
  range.setEnd(last, offset + 1);
  return range;
}

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** One line of a passage; `clip` is what the scrollers around it, as a wide table's, leave in view. */
export interface Line extends Box {
  clip?: Box;
}

function overlap(a: Box, b: Box | undefined): Box | undefined {
  if (!b) return a;
  const left = Math.max(a.left, b.left), top = Math.max(a.top, b.top);
  const width = Math.min(a.left + a.width, b.left + b.width) - left, height = Math.min(a.top + a.height, b.top + b.height) - top;
  return width > 0 && height > 0 ? { left, top, width, height } : undefined;
}

/** What is in view of `node` within the elements between it and `root` that cut off what does not fit; nothing when none does. */
function clipOf(node: Node, root: Element, base: DOMRect): Box | undefined {
  let clip: Box | undefined;
  for (let element = node.parentElement; element && element !== root; element = element.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(element);
    if (![overflowX, overflowY].some(overflow => overflow && overflow !== 'visible')) continue;
    const { left, top } = element.getBoundingClientRect();
    const own = { left: left + element.clientLeft - base.left, top: top + element.clientTop - base.top, width: element.clientWidth, height: element.clientHeight };
    clip = overlap(own, clip) ?? { ...own, width: 0, height: 0 };
  }
  return clip;
}

/** The lines `range` covers in `root`, in the coordinates of `origin`'s box: one per line of its text, none where nothing is laid out. */
export function rangeLines(range: Range, root: Element, origin: Element): Line[] {
  const base = origin.getBoundingClientRect();
  const lines: Line[] = [];
  const add = (part: Range, node: Node) => {
    const clip = clipOf(node, root, base);
    for (const { left, top, width, height } of part.getClientRects?.() ?? []) {
      if (!width || !height) continue;
      const last = lines.at(-1), at = left - base.left, from = top - base.top;
      if (last && Math.abs(last.top - from) < 4 && at >= last.left && at - last.left - last.width < 4) last.width = Math.max(last.width, at + width - last.left);
      else lines.push({ left: at, top: from, width, height, ...clip ? { clip } : {} });
    }
  };
  const ancestor = range.commonAncestorContainer;
  if (ancestor.nodeType === Node.TEXT_NODE) {
    add(range, ancestor);
    return lines;
  }
  const walker = document.createTreeWalker(ancestor, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (!range.intersectsNode(node) || !node.data.trim()) continue;
    const part = document.createRange();
    part.setStart(node, node === range.startContainer ? range.startOffset : 0);
    part.setEnd(node, node === range.endContainer ? range.endOffset : node.data.length);
    add(part, node);
  }
  return lines;
}

/** The highlight behind a line, a little wider than its text; nothing while the line is scrolled out of view. */
export const markBox = ({ left, top, width, height, clip }: Line): Box | undefined => overlap({ left: left - 4, top: top - 2, width: width + 8, height: height + 4 }, clip);

/** The size of a comment's number, and how far it may stand out of the text's column. */
const BADGE = 18, BADGE_OUT = 8;
/** Where a comment's number stands, after its last line; nothing while that end is scrolled out of view. */
export function badgePlace({ left, top, width, height, clip }: Line): { left: string; top: number; } | undefined {
  const end = left + width, middle = top + height / 2;
  if (clip && (end < clip.left || end > clip.left + clip.width + 1 || middle < clip.top || middle > clip.top + clip.height)) return undefined;
  const at = clip ? Math.min(end + 5, clip.left + clip.width - BADGE + BADGE_OUT) : end + 5;
  return { left: `min(${at}px, 100% - ${BADGE - BADGE_OUT}px)`, top: middle };
}

export interface Passage {
  quote: string;
  start?: number;
  /** Where the passage is, in the coordinates of `origin`'s box; `above` when the reading area ends too close below it for a button. */
  at?: { left: number; top: number; bottom: number; above: boolean; };
}

/** The passage selected inside `root`, or nothing. One inside a drawn block has its words but no place in the page's text. */
export function selectedPassage(root: Element, origin: Element): Passage | undefined {
  const selection = document.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed) return undefined;
  const range = selection.getRangeAt(0);
  const quote = selection.toString().trim().slice(0, MAX_QUOTE);
  if (!quote || !root.contains(range.commonAncestorContainer)) return undefined;
  const active = document.activeElement;
  if (active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement) return undefined;
  const box = range.getBoundingClientRect?.(), base = origin.getBoundingClientRect(), view = origin.parentElement?.getBoundingClientRect();
  return { quote, ...squeeze(range.toString()) ? { start: quoteStart(root, range) } : {}, ...box ? { at: { left: box.left - base.left, top: box.top - base.top, bottom: box.bottom - base.top, above: view !== undefined && box.bottom + 44 > view.bottom && box.top - 44 > view.top } } : {} };
}
