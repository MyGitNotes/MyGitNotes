import { describe, expect, it } from 'vitest';
import { noteLinkCandidates, noteLinkSlugFolder, resolveNoteLinkPath, resolveWorkspaceHref, siteSlug } from '../src/workspace-links.js';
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

describe('site slugs of note file names', () => {
  it('slugs a file name as github-slugger does', () => {
    expect(siteSlug('9.meta-ground')).toBe('9meta-ground');
    expect(siteSlug('1.on-what-there-is')).toBe('1on-what-there-is');
    expect(siteSlug('00-導論-如何看因果模型')).toBe('00-導論-如何看因果模型');
    expect(siteSlug('Hello World')).toBe('hello-world');
    expect(siteSlug('a_b  c')).toBe('a_b--c');
    expect(siteSlug('x+y=z (v2)')).toBe('xyz-v2');
    expect(siteSlug('É Ü')).toBe('é-ü');
  });

  const folder = (notes: string[]) => (dir: string) => notes.filter(note => note.slice(0, note.lastIndexOf('/')) === dir);

  it('resolves a site URL to the note of its folder whose file name slugs to its last segment', () => {
    const notes = ['p/g/9.meta-ground.md', 'p/g/1.On-What-There-Is.mdx', 'p/g/other.md', 'p/h/9.meta-ground.md'];
    const isNote = (path: string) => notes.includes(path);
    expect(resolveNoteLinkPath('p/g/9meta-ground', isNote, folder(notes))).toBe('p/g/9.meta-ground.md');
    expect(resolveNoteLinkPath('p/g/1on-what-there-is', isNote, folder(notes))).toBe('p/g/1.On-What-There-Is.mdx');
    expect(resolveNoteLinkPath('p/x/9meta-ground', isNote, folder(notes))).toBeUndefined();
    expect(resolveNoteLinkPath('p/g/9meta-ground', isNote)).toBeUndefined();
  });

  it('prefers an exact candidate, leaves an ambiguous slug unresolved and slugs only extensionless names', () => {
    const notes = ['p/a-b.md', 'p/a.b.md', 'p/c.d.md', 'p/c-d.mdx', 'p/E.f.md', 'p/ef.md'];
    const isNote = (path: string) => notes.includes(path);
    const listed: string[] = [];
    const list = (dir: string) => (listed.push(dir), folder(notes)(dir));
    expect(resolveNoteLinkPath('p/a-b', isNote, list)).toBe('p/a-b.md');
    expect(listed).toEqual([]);
    expect(resolveNoteLinkPath('p/ef', isNote, list)).toBe('p/ef.md');
    expect(resolveNoteLinkPath('p/e', isNote, list)).toBeUndefined();
    expect(resolveNoteLinkPath('p/a.b', isNote, list)).toBe('p/a.b.md');
    expect(noteLinkSlugFolder('p/ab')).toBe('p');
    expect(noteLinkSlugFolder('p/a.b')).toBeUndefined();
    expect(noteLinkSlugFolder('p/a.md')).toBeUndefined();
    const twins = ['q/a.b.md', 'q/ab.mdx.md', 'q/A.b.mdx'];
    expect(resolveNoteLinkPath('q/ab', path => twins.includes(path), folder(twins))).toBeUndefined();
  });
});
