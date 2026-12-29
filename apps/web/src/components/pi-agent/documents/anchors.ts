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

/** The lines `range` covers, in the coordinates of `origin`'s box: one box per line of its text, none where nothing is laid out. */
export function rangeBoxes(range: Range, origin: Element): Box[] {
  const base = origin.getBoundingClientRect();
  const boxes: Box[] = [];
  const add = (part: Range) => {
    for (const { left, top, width, height } of part.getClientRects?.() ?? []) {
      if (!width || !height) continue;
      const last = boxes.at(-1), at = left - base.left, from = top - base.top;
      if (last && Math.abs(last.top - from) < 4 && at >= last.left && at - last.left - last.width < 4) last.width = Math.max(last.width, at + width - last.left);
      else boxes.push({ left: at, top: from, width, height });
    }
  };
  const ancestor = range.commonAncestorContainer;
  if (ancestor.nodeType === Node.TEXT_NODE) {
    add(range);
    return boxes;
  }
  const walker = document.createTreeWalker(ancestor, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (!range.intersectsNode(node) || !node.data.trim()) continue;
    const part = document.createRange();
    part.setStart(node, node === range.startContainer ? range.startOffset : 0);
    part.setEnd(node, node === range.endContainer ? range.endOffset : node.data.length);
    add(part);
  }
  return boxes;
}

export interface Passage {
  quote: string;
  start?: number;
  /** Where the passage starts and ends, in the coordinates of `origin`'s box. */
  at?: { left: number; bottom: number; };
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
  const box = range.getBoundingClientRect?.(), base = origin.getBoundingClientRect();
  return { quote, ...squeeze(range.toString()) ? { start: quoteStart(root, range) } : {}, ...box ? { at: { left: box.left - base.left, bottom: box.bottom - base.top } } : {} };
}
