// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { forgetLastCompilation, readLastCompilation, rememberLastCompilation } from './last-compilation.js';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

it('keeps path and display separately for each workspace and notebook', () => {
  const book = { path: 'notes/書.compilation.yml', display: 'medium' } as const;
  const outline = { path: 'b/計畫.outline.md', display: null };
  rememberLastCompilation('a:b', 'c', book);
  rememberLastCompilation('a', 'b:c', outline);
  rememberLastCompilation('a:b', 'd', outline);
  expect(readLastCompilation('a:b', 'c')).toEqual(book);
  forgetLastCompilation('a:b', 'c');
  expect(readLastCompilation('a:b', 'c')).toBeNull();
  expect(readLastCompilation('a', 'b:c')).toEqual(outline);
  expect(readLastCompilation('a:b', 'd')).toEqual(outline);
});

it('ignores malformed records and storage failures', () => {
  for (const raw of ['{', '{}', '{"path":"../outside","display":null}', '{"path":"notes/book","display":"other"}']) {
    vi.spyOn(Storage.prototype, 'getItem').mockReturnValueOnce(raw);
    expect(readLastCompilation('workspace', 'nb')).toBeNull();
  }
  const denied = () => {
    throw new Error('storage denied');
  };
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(denied);
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(denied);
  vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(denied);
  expect(readLastCompilation('workspace', 'nb')).toBeNull();
  rememberLastCompilation('workspace', 'nb', { path: 'notes/book.compilation.yml', display: null });
  forgetLastCompilation('workspace', 'nb');
});
