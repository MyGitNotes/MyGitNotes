import { expect, it } from 'vitest';
import { headingAt } from './starters.js';

it('names the section the caret is in, in plain words, past headings inside code', () => {
  const content = 'Intro\n\n# **Plan** for [Q4](x.md) #\n\ntext\n\n```md\n## Not a section\n```\n\nmore\n\n## Next';
  expect(headingAt(content, 0)).toBeUndefined();
  expect(headingAt(content, content.indexOf('text'))).toBe('Plan for Q4');
  expect(headingAt(content, content.indexOf('more'))).toBe('Plan for Q4');
  expect(headingAt(content, content.length)).toBe('Next');
});
