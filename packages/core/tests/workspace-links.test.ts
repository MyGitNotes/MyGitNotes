import { describe, expect, it } from 'vitest';
import { noteLinkCandidates, resolveNoteLinkPath, resolveWorkspaceHref } from '../src/workspace-links.js';
import type { NotebookConfig } from '../src/types.js';

describe('site-path links', () => {
  const notebooks: NotebookConfig[] = [{ id: 'blog', title: 'Blog', root: 'blog/src/content/posts', pathAliases: { '/posts/*': 'blog/src/content/posts/*' } }];
  const source = 'blog/src/content/posts/phlosophy/metaphysic/identity-grounding/identity-fundamental.mdx';

  it('maps a site URL through the notebook alias, with or without its trailing slash', () => {
    expect(resolveWorkspaceHref('/posts/a/b/', source, notebooks)).toEqual({ kind: 'path', path: 'blog/src/content/posts/a/b', anchor: '' });
    expect(resolveWorkspaceHref('/posts/a/b', source, notebooks)).toEqual({ kind: 'path', path: 'blog/src/content/posts/a/b', anchor: '' });
    expect(resolveWorkspaceHref('/posts/a/b/#%E5%B0%8F%E7%B5%90', source, notebooks)).toEqual({ kind: 'path', path: 'blog/src/content/posts/a/b', anchor: '小結' });
    expect(resolveWorkspaceHref('/posts/phlosophy/metaphysic/identity-grounding/generalized-identity-zero-grounding/', source, { '/posts/*': 'blog/src/content/posts/*' })).toEqual({ kind: 'path', path: 'blog/src/content/posts/phlosophy/metaphysic/identity-grounding/generalized-identity-zero-grounding', anchor: '' });
  });

  it('leaves a site URL of another notebook unaliased', () => {
    expect(resolveWorkspaceHref('/posts/a/b/', 'notes/x.md', notebooks)).toEqual({ kind: 'path', path: 'posts/a/b', anchor: '' });
  });
});

describe('extensionless note links', () => {
  it('tries the path itself, then its Markdown and MDX files, then its folder index', () => {
    expect(noteLinkCandidates('blog/posts/a')).toEqual(['blog/posts/a', 'blog/posts/a.md', 'blog/posts/a.mdx', 'blog/posts/a/index.md', 'blog/posts/a/index.mdx']);
  });

  it('takes a path with an extension as it is', () => {
    expect(noteLinkCandidates('blog/posts/a.md')).toEqual(['blog/posts/a.md']);
    expect(noteLinkCandidates('blog/posts/pic.png')).toEqual(['blog/posts/pic.png']);
    expect(noteLinkCandidates('blog/posts/a.mdx')).toEqual(['blog/posts/a.mdx']);
  });

  it('resolves to the first candidate that is a note', () => {
    const notes = new Set(['p/a.mdx', 'p/a/index.md', 'p/b/index.mdx', 'p/c.md']);
    expect(resolveNoteLinkPath('p/a', path => notes.has(path))).toBe('p/a.mdx');
    expect(resolveNoteLinkPath('p/b', path => notes.has(path))).toBe('p/b/index.mdx');
    expect(resolveNoteLinkPath('p/c.md', path => notes.has(path))).toBe('p/c.md');
    expect(resolveNoteLinkPath('p/d', path => notes.has(path))).toBeUndefined();
    // A path with an extension that is no note is not looked for as `.md`.
    expect(resolveNoteLinkPath('p/c.txt', path => notes.has(path))).toBeUndefined();
  });
});
