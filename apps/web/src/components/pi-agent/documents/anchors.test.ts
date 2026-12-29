// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { badgePlaces, locateQuote, quoteStart, rangeLines } from './anchors.js';

function draw(html: string) {
  const root = document.createElement('div');
  root.innerHTML = html;
  return root;
}

it('finds a quote whose words the page spaces differently, over several elements', () => {
  const root = draw('<table><tr><td>3/11</td><td>被討厭的 <b>勇氣</b></td></tr></table><p>after</p>');
  const range = locateQuote(root, '3/11\t被討厭的 勇氣\nafter')!;
  expect(range.toString()).toBe('3/11被討厭的 勇氣after');
  expect(quoteStart(root, range)).toBe(0);
});

it('takes the occurrence nearest to where the comment was made', () => {
  const root = draw('<p>one two</p><p>one three</p><p>one</p>');
  const parts = [...root.querySelectorAll('p')];
  expect(parts.map((_, index) => parts.findIndex(part => part.contains(locateQuote(root, 'one', [0, 7, 15][index])!.startContainer)))).toEqual([0, 1, 2]);
});

it('says so when the document no longer holds the quote', () => {
  expect(locateQuote(draw('<p>changed</p>'), 'gone')).toBeUndefined();
  expect(locateQuote(draw('<p>changed</p>'), ' ')).toBeUndefined();
});

/** Lays text out on one line, 10px a character, with `gap` before each new element's text. */
function badgeOf(html: string, quote: string, gap: number) {
  const root = draw(html);
  const proto = Range.prototype as unknown as { getClientRects?: () => DOMRect[]; };
  const before = proto.getClientRects;
  proto.getClientRects = function(this: Range) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let left = 0;
    for (let node = walker.nextNode() as Text; node && node !== this.startContainer; node = walker.nextNode() as Text) left += node.data.length * 10 + gap;
    return [new DOMRect(left + this.startOffset * 10, 100, (this.endOffset - this.startOffset) * 10, 20)];
  };
  try {
    const line = rangeLines(locateQuote(root, quote)!, root, root).at(-1)!;
    return badgePlaces([line])[0];
  } finally {
    proto.getClientRects = before;
  }
}

it('stands after the passage where there is room, and off the text that follows where there is none', () => {
  const row = '<table><tr><td>Courage</td><td>Bo</td></tr></table>';
  expect(badgeOf(row, 'Courage', 40)).toEqual({ left: 'min(75px, 100% - 4px)', top: 110 });
  expect(badgeOf(row, 'Courage', 12)).toEqual({ left: '56px', top: 126 });
  expect(badgeOf('<p>Three questions a week</p>', 'questions', 0)).toEqual({ left: 'calc(100% - 4px)', top: 110 });
  expect(badgeOf('<p>Three questions</p>', 'questions', 0)).toEqual({ left: 'min(155px, 100% - 4px)', top: 110 });
});

it('puts a number that would stand on another one below it', () => {
  const line = (top: number) => ({ left: 0, top, width: 50, height: 20, crowded: 'line' as const });
  expect(badgePlaces([line(100), line(100), undefined, line(130), line(400)]).map(place => place?.top)).toEqual([110, 141, undefined, 172, 410]);
});
