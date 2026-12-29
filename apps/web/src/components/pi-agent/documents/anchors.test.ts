// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { locateQuote, quoteStart } from './anchors.js';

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
