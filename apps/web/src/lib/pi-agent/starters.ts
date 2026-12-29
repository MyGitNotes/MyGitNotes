import { directiveHeadings } from '../directives.js';

const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/** The heading of the section `offset` lies in, as plain words, or nothing above the first one. */
export function headingAt(content: string, offset: number): string | undefined {
  let heading: string | undefined;
  let fence: string | undefined;
  let start = 0;
  const titled = new Map(directiveHeadings(content).map(found => [found.start, found.title]));
  for (const [index, line] of content.split('\n').entries()) {
    if (start > offset) break;
    start += line.length + 1;
    const mark = FENCE.exec(line)?.[1];
    if (mark && (!fence || (mark[0] === fence[0] && mark.length >= fence.length))) {
      fence = fence ? undefined : mark;
      continue;
    }
    if (fence) continue;
    const text = titled.get(index) ?? /^ {0,3}#{1,6}[ \t]+(.*?)[ \t]*#*[ \t]*$/.exec(line)?.[1];
    if (text) heading = text.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`]/g, '').trim() || heading;
  }
  return heading;
}
