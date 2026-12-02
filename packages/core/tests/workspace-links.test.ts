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

  it('takes a Markdown or MDX path as it is', () => {
    expect(noteLinkCandidates('blog/posts/a.md')).toEqual(['blog/posts/a.md']);
    expect(noteLinkCandidates('blog/posts/a.mdx')).toEqual(['blog/posts/a.mdx']);
  });

  it('tries any other name, dotted or not, as itself first, then as a note', () => {
    expect(noteLinkCandidates('blog/posts/2024.01.15')).toEqual(['blog/posts/2024.01.15', 'blog/posts/2024.01.15.md', 'blog/posts/2024.01.15.mdx', 'blog/posts/2024.01.15/index.md', 'blog/posts/2024.01.15/index.mdx']);
    expect(noteLinkCandidates('blog/posts/pic.png')[0]).toBe('blog/posts/pic.png');
  });

  it('resolves to the first candidate that is a note', () => {
    const notes = new Set(['p/a.mdx', 'p/a/index.md', 'p/b/index.mdx', 'p/c.md', 'p/foo.v2.md', 'p/notes.txt']);
    expect(resolveNoteLinkPath('p/a', path => notes.has(path))).toBe('p/a.mdx');
    expect(resolveNoteLinkPath('p/b', path => notes.has(path))).toBe('p/b/index.mdx');
    expect(resolveNoteLinkPath('p/c.md', path => notes.has(path))).toBe('p/c.md');
    expect(resolveNoteLinkPath('p/d', path => notes.has(path))).toBeUndefined();
    expect(resolveNoteLinkPath('p/foo.v2', path => notes.has(path))).toBe('p/foo.v2.md');
    // The exact path comes first: a text note is itself.
    expect(resolveNoteLinkPath('p/notes.txt', path => notes.has(path))).toBe('p/notes.txt');
    // A Markdown path is no other note's name.
    expect(resolveNoteLinkPath('p/a.md', path => notes.has(path))).toBeUndefined();
  });
});
