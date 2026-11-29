/**
 * Where in a note's Markdown a click on its rendered reading view lands. The view is rendered with `sourceLines`, so each
 * top-level block carries `data-source-line`, the 1-based line it starts on; inside the block the clicked character is
 * found by matching the block's rendered text before the click against the block's source.
 */

type CaretDocument = Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number; } | null; caretRangeFromPoint?: (x: number, y: number) => Range | null; };

/** The offset in `content` where 1-based `line` starts; past the end, the end. */
export function lineStart(content: string, line: number): number {
  let offset = 0;
  for (let current = 1; current < line; current++) {
    const next = content.indexOf('\n', offset);
    if (next < 0) return content.length;
    offset = next + 1;
  }
  return offset;
}

/**
 * The offset in `content` just after the text `before` reads as, in the block that starts on `line` and ends before `nextLine`
 * (or the end): each rendered character is found in order in the source, skipping the Markdown around it (`**`, `[`, `](url)`).
 * Whitespace is not matched, as rendering folds it. A text that cannot be found in the block puts the caret at the block's start.
 */
export function sourceOffset(content: string, line: number, before: string, nextLine?: number): number {
  const start = lineStart(content, line);
  const end = nextLine === undefined ? content.length : lineStart(content, nextLine);
  const hidden = hiddenSource(content, start, end);
  let at = start;
  for (const char of before) {
    if (/\s/.test(char)) continue;
    while (at < end && (hidden[at - start] || content[at] !== char)) at++;
    if (at >= end) return start;
    at++;
  }
  return at;
}

/** Which characters of `content` between `start` and `end` never show as text: a link's or image's `(destination)` and HTML tags. */
function hiddenSource(content: string, start: number, end: number): boolean[] {
  const block = content.slice(start, end);
  const hidden = Array.from({ length: block.length }, () => false);
  for (const match of block.matchAll(/\]\([^)\n]*\)|<[^>\n]+>/g)) {
    for (let index = match.index; index < match.index + match[0].length; index++) hidden[index] = true;
  }
  return hidden;
}

/** The text node and offset under a viewport point, where the browser can say. */
function caretAt(doc: CaretDocument, x: number, y: number): { node: Node; offset: number; } | null {
  if (doc.caretPositionFromPoint) {
    const position = doc.caretPositionFromPoint(x, y);
    return position ? { node: position.offsetNode, offset: position.offset } : null;
  }
  const range = doc.caretRangeFromPoint?.(x, y);
  return range ? { node: range.startContainer, offset: range.startOffset } : null;
}

/**
 * The offset in `content` of a click at (`x`, `y`) on `root`, the note's reading view rendered with `sourceLines`: the clicked
 * character where the browser maps the point into the clicked block, else the start of the block's line; 0 outside any block.
 */
export function clickSourceOffset(root: HTMLElement, content: string, target: Element, x: number, y: number): number {
  const block = target.closest<HTMLElement>('[data-source-line]');
  if (!block || !root.contains(block)) return 0;
  const line = Number(block.dataset.sourceLine);
  const lines = [...root.querySelectorAll<HTMLElement>('[data-source-line]')].map(element => Number(element.dataset.sourceLine)).filter(value => value > line);
  const nextLine = lines.length ? Math.min(...lines) : undefined;
  const caret = caretAt(root.ownerDocument as CaretDocument, x, y);
  if (!caret || !block.contains(caret.node)) return lineStart(content, line);
  const range = root.ownerDocument.createRange();
  range.setStart(block, 0);
  range.setEnd(caret.node, caret.offset);
  return sourceOffset(content, line, range.toString(), nextLine);
}
