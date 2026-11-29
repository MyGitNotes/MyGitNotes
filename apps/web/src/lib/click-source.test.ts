// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { clickSourceOffset, lineStart, sourceOffset } from './click-source.js';

const SOURCE = '# Title\n\nSome *emphasis* and a [link](https://example.com/x) here\n\n- one\n- two';

afterEach(() => {
  delete (document as { caretRangeFromPoint?: unknown; }).caretRangeFromPoint;
  document.body.replaceChildren();
});

it('finds where a line starts', () => {
  expect(lineStart(SOURCE, 1)).toBe(0);
  expect(lineStart(SOURCE, 3)).toBe(SOURCE.indexOf('Some'));
  expect(lineStart(SOURCE, 99)).toBe(SOURCE.length);
});

it('maps the rendered text before a click into the source, skipping the Markdown around it', () => {
  expect(sourceOffset(SOURCE, 1, 'Ti')).toBe(SOURCE.indexOf('Title') + 2);
  expect(sourceOffset(SOURCE, 3, 'Some emph')).toBe(SOURCE.indexOf('emphasis') + 4);
  expect(sourceOffset(SOURCE, 3, 'Some emphasis and a li')).toBe(SOURCE.indexOf('link') + 2);
  expect(sourceOffset(SOURCE, 3, 'Some emphasis and a link he', 5)).toBe(SOURCE.indexOf('here') + 2);
  expect(sourceOffset(SOURCE, 5, 'one\ntw')).toBe(SOURCE.indexOf('two') + 2);
});

it("falls back to the block's start for text the block's source does not hold", () => {
  expect(sourceOffset(SOURCE, 1, 'Nowhere', 3)).toBe(0);
});

it('maps a click on a rendered block: the clicked character, else the block start, else the top', () => {
  const root = document.createElement('div');
  root.innerHTML = '<h1 data-source-line="1">Title</h1><p data-source-line="3">Some <em>emphasis</em> and a <a href="x">link</a> here</p><ul data-source-line="5"><li>one</li><li>two</li></ul>';
  document.body.append(root);
  const em = root.querySelector('em')!;
  expect(clickSourceOffset(root, SOURCE, em, 0, 0)).toBe(SOURCE.indexOf('Some'));
  (document as { caretRangeFromPoint?: unknown; }).caretRangeFromPoint = () => {
    const range = document.createRange();
    range.setStart(em.firstChild!, 3);
    return range;
  };
  expect(clickSourceOffset(root, SOURCE, em, 0, 0)).toBe(SOURCE.indexOf('emphasis') + 3);
  const two = root.querySelectorAll('li')[1];
  (document as { caretRangeFromPoint?: unknown; }).caretRangeFromPoint = () => {
    const range = document.createRange();
    range.setStart(two.firstChild!, 1);
    return range;
  };
  expect(clickSourceOffset(root, SOURCE, two, 0, 0)).toBe(SOURCE.indexOf('two') + 1);
  expect(clickSourceOffset(root, SOURCE, root, 0, 0)).toBe(0);
});
