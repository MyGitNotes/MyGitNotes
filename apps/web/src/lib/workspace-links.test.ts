import { expect, it } from 'vitest';
import { headingSlug, linkNotebooksOf, noteLinkHref, resolveWorkspaceHref, setWorkspaceNotebooks } from './workspace-links.js';
it('resolves relative notes, cross-notebook references, encoded assets and anchors', () => {
  const source = 'notes/a/folder/readme.md';
  expect(resolveWorkspaceHref('../next.md#Part%202', source)).toEqual({ kind: 'path', path: 'notes/a/next.md', anchor: 'Part 2' });
  expect(resolveWorkspaceHref('../../b/guide.md', source)).toMatchObject({ path: 'notes/b/guide.md' });
  expect(resolveWorkspaceHref('notes/b/assets/%E5%9C%B0%E5%9C%96%20%231.png', source)).toMatchObject({ path: 'notes/b/assets/地圖 #1.png' });
  expect(resolveWorkspaceHref('#標題', source)).toEqual({ kind: 'anchor', anchor: '標題' });
  expect(headingSlug('## **First** 標題！')).toBe('first-標題');
});
it('keeps safe external links and rejects unsafe protocols and escaping paths', () => {
  expect(resolveWorkspaceHref('https://example.com/page', 'notes/a/a.md')).toMatchObject({ kind: 'external' });
  expect(resolveWorkspaceHref('mailto:reader@example.com', 'notes/a/a.md')).toMatchObject({ kind: 'external' });
  for (const href of ['javascript:alert(1)', 'data:text/html,bad', 'file:///tmp/a', '../../../outside', '../%2e%2e/../outside', '..\\private', '%zz']) {
    expect(resolveWorkspaceHref(href, 'notes/a/a.md')).toBeNull();
  }
});

it('treats a same-origin absolute URL as internal when the current origin is given, and external otherwise', () => {
  const origin = 'https://notes.wayneh.tw';
  expect(resolveWorkspaceHref(`${origin}/notebooks/x/notes/y.md`, 'notes/a.md', undefined, origin)).toEqual({ kind: 'route', url: '/notebooks/x/notes/y.md' });
  expect(resolveWorkspaceHref(`${origin}/graph`, 'notes/a.md', undefined, origin)).toEqual({ kind: 'route', url: '/graph' });
  // A copied 白板 address keeps its board, note and card.
  expect(resolveWorkspaceHref(`${origin}/boards?notebook=x&board=notes%2Fx%2Fb.compilation.yml&card=n1`, 'notes/a.md', undefined, origin)).toEqual({ kind: 'route', url: '/boards?notebook=x&board=notes%2Fx%2Fb.compilation.yml&card=n1' });
  expect(resolveWorkspaceHref(`${origin}/notebooks/x/notes/y.md`, 'notes/a.md')).toMatchObject({ kind: 'external' });
  expect(resolveWorkspaceHref('https://other.example/notebooks/x/notes/y.md', 'notes/a.md', undefined, origin)).toMatchObject({ kind: 'external' });
});

it('does not let a same-origin URL whose pathname starts with // redirect to another host', () => {
  const origin = 'https://notes.wayneh.tw';
  const result = resolveWorkspaceHref(`${origin}//evil.example.com/phish`, 'notes/a.md', undefined, origin);
  expect(result).not.toMatchObject({ kind: 'external', url: expect.stringContaining('evil.example.com') });
  expect(result).toEqual({ kind: 'path', path: 'evil.example.com/phish', anchor: '' });
});

it('resolves alias paths from notebook pathAliases', () => {
  const notebooks = [{ id: 'blog', title: 'Blog', root: 'blog/src/content/posts', pathAliases: { '@/*': 'blog/src/*' } }];
  const source = 'blog/src/content/posts/tech/note.md';
  expect(resolveWorkspaceHref('@/assets/images/pic.png', source, notebooks)).toEqual({ kind: 'path', path: 'blog/src/assets/images/pic.png', anchor: '' });
});

it('writes a note link among the notebooks of its own repository, not one of another with the same root', () => {
  const site = (id: string, alias: string) => ({ id, title: id, root: 'blog', pathAliases: { [`/${alias}/*`]: 'blog/*' } });
  setWorkspaceNotebooks([site('one~blog', 'posts'), site('two~blog', 'other')]);
  try {
    expect(linkNotebooksOf('blog/a.md', 'two~blog').map(notebook => notebook.id)).toEqual(['two~blog']);
    expect(noteLinkHref('blog/a.md', 'blog/b.md', linkNotebooksOf('blog/a.md', 'two~blog'))).toBe('/other/b/');
    expect(noteLinkHref('blog/a.md', 'blog/b.md', linkNotebooksOf('blog/a.md', 'one~blog'))).toBe('/posts/b/');
  } finally {
    setWorkspaceNotebooks([]);
  }
});
