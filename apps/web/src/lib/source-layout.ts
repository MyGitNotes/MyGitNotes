/** One measured row per logical line in SourceLines, independent of wrapping and gutter visibility. */
export function sourceLayout(field: HTMLElement) {
  const lines = field.parentElement?.querySelector<HTMLElement>(':scope > .source-paint > .source-lines')?.children;
  const style = getComputedStyle(field);
  const height = Number.parseFloat(style.lineHeight) || 22.75;
  const padding = Number.parseFloat(style.paddingTop) || 0;
  const row = (line: number) => lines?.[line - 1] as HTMLElement | undefined;
  const top = (line: number) => {
    const element = row(line);
    return element?.offsetHeight ? element.offsetTop : padding + (line - 1) * height;
  };
  const extent = (line: number) => {
    const start = top(line);
    return { top: start, bottom: start + (row(line)?.offsetHeight || height) };
  };
  /** A match or caret may be several visual rows below the logical line's start. */
  const position = (line: number, column: number) => {
    const element = row(line);
    if (!column || !element || element.offsetHeight <= height) return top(line);
    const text = element.querySelector('.source-text');
    if (!text) return top(line);
    const walker = document.createTreeWalker(text, NodeFilter.SHOW_TEXT);
    let offset = column;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const length = node.textContent?.length ?? 0;
      if (offset <= length) {
        const range = document.createRange();
        range.setStart(node, offset);
        range.collapse(true);
        const rect = range.getClientRects()[0];
        if (rect) return top(line) + Math.round((rect.top - element.getBoundingClientRect().top) / height) * height;
        break;
      }
      offset -= length;
    }
    return top(line);
  };
  const lineAt = (y: number) => {
    let low = 1, high = lines?.length ?? 1;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (top(mid) > y) high = mid - 1;
      else low = mid;
    }
    return low;
  };
  return { top, height, padding, extent, lineAt, position };
}
