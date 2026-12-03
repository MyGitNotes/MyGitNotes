import { describe, expect, it } from 'vitest';
import { folderSlug } from '../src/site-slug.js';
import { folderTree, notebookSitePrefix, noteLinkCandidates, noteLinkHref, noteLinkListedFolders, noteLinkSlugFolder, noteMarkdownLink, publishedHrefProblem, publishedLinkProblem, resolveNoteLinkPath, resolveWorkspaceHref, siteSlug, slugFolderPath } from '../src/workspace-links.js';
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
    expect(siteSlug('x²')).toBe('x');
    expect(siteSlug('Ⓐ')).toBe('ⓐ');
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
    const asked: string[][] = [];
    expect(resolveNoteLinkPath('p/cd', isNote, (dir, slug) => (asked.push([dir, slug]), ['p/c.d.md']))).toBe('p/c.d.md');
    expect(asked).toEqual([['p', 'cd']]);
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

describe('folder slugs as the blog builds them', () => {
  it("slugs a folder name as the blog's slugifyStr does", () => {
    expect(folderSlug('Café Notes')).toBe('cafe-notes');
    expect(folderSlug('A&B')).toBe('aandb');
    expect(folderSlug('中文 Folder_x')).toBe('中文-folder-x');
    expect(folderSlug('E2E Testing')).toBe('e2e-testing');
    expect(folderSlug('GM')).toBe('gm');
    expect(folderSlug('fooBar 2024')).toBe('foobar-2024');
    expect(folderSlug('東京2024年')).toBe('東京-2024-年');
  });

  it('reads a folder segment by its folder slug', () => {
    const tree = folderTree(['p/Café Notes/A&B']);
    expect(slugFolderPath('p/cafe-notes/aandb', tree)).toBe('p/Café Notes/A&B');
  });
});

describe('slugged folder names', () => {
  const tree = folderTree(['p/trpg/GM/Series', 'p/X Y', 'p/Dup', 'p/dup', 'p/a.b']);

  it('reads each slugged folder segment as its real folder, an exact name first and a unique slug only', () => {
    expect(slugFolderPath('p/trpg/gm', tree)).toBe('p/trpg/GM');
    expect(slugFolderPath('p/trpg/GM/series', tree)).toBe('p/trpg/GM/Series');
    expect(slugFolderPath('p/x-y', tree)).toBe('p/X Y');
    expect(slugFolderPath('p/dup', tree)).toBe('p/dup');
    expect(slugFolderPath('p/DUP', tree)).toBeUndefined();
    expect(slugFolderPath('p/none', tree)).toBeUndefined();
    expect(slugFolderPath('p/a.b', tree)).toBe('p/a.b');
    expect(slugFolderPath('p/ab', tree)).toBeUndefined();
  });

  it('resolves a note through its real folders and lists the real folders', () => {
    const notes = ['p/trpg/GM/Tips.md', 'p/trpg/GM/9.meta.md', 'p/trpg/GM/a.b.md', 'p/trpg/GM/Series/index.mdx'];
    const isNote = (path: string) => notes.includes(path);
    const folder = (dir: string) => notes.filter(note => note.slice(0, note.lastIndexOf('/')) === dir);
    expect(resolveNoteLinkPath('p/trpg/gm/Tips', isNote, folder, tree)).toBe('p/trpg/GM/Tips.md');
    expect(resolveNoteLinkPath('p/trpg/gm/tips', isNote, folder, tree)).toBe('p/trpg/GM/Tips.md');
    expect(resolveNoteLinkPath('p/trpg/gm/9meta', isNote, folder, tree)).toBe('p/trpg/GM/9.meta.md');
    expect(resolveNoteLinkPath('p/trpg/gm/a.b', isNote, folder, tree)).toBe('p/trpg/GM/a.b.md');
    expect(resolveNoteLinkPath('p/trpg/gm/series', isNote, folder, tree)).toBe('p/trpg/GM/Series/index.mdx');
    expect(resolveNoteLinkPath('p/trpg/gm/tips', isNote, folder)).toBeUndefined();
    expect(noteLinkListedFolders('p/trpg/gm/tips', tree)).toEqual(['p/trpg/GM']);
    expect(noteLinkListedFolders('p/trpg/gm/a.b', tree)).toEqual(['p/trpg/GM']);
    expect(noteLinkListedFolders('p/trpg/gm/series', tree)).toEqual(['p/trpg/GM', 'p/trpg/GM/Series']);
    expect(noteLinkListedFolders('p/trpg/GM/tips', tree)).toEqual(['p/trpg/GM']);
    expect(noteLinkListedFolders('p/trpg/GM/a.b', tree)).toEqual([]);
    expect(noteLinkListedFolders('p/g/tips')).toEqual(['p/g']);
  });
});

describe('note link hrefs in a notebook published as a site', () => {
  const blog: NotebookConfig = { id: 'blog', title: 'Blog', root: 'blog/src/content/posts', pathAliases: { '/posts/private/*': 'blog/src/content/posts/*', '/en/posts/private/*': 'blog/src/content/posts/*', '/posts/*': 'blog/src/content/posts/*' }, statuses: ['draft', 'published', 'restricted', 'private', 'archived'] };
  const notes: NotebookConfig = { id: 'notes', title: 'Notes', root: 'notes' };
  const notebooks = [blog, notes];
  const source = 'blog/src/content/posts/phlosophy/metaphysic/identity-grounding/identity-fundamental.mdx';

  it('writes the site URL of a note in the same notebook, through its plain prefix', () => {
    expect(noteLinkHref(source, 'blog/src/content/posts/phlosophy/metaphysic/identity-grounding/against-zero-grounding.md', notebooks)).toBe('/posts/phlosophy/metaphysic/identity-grounding/against-zero-grounding/');
    expect(noteLinkHref(source, 'blog/src/content/posts/tech/x.mdx', notebooks)).toBe('/posts/tech/x/');
    expect(noteMarkdownLink(source, 'blog/src/content/posts/tech/9.meta ground.md', 'Meta', notebooks)).toBe('[Meta](/posts/tech/9meta-ground/)');
    expect(noteLinkHref(source, 'blog/src/content/posts/Café Notes/A&B/x.md', notebooks)).toBe('/posts/cafe-notes/aandb/x/');
    expect(noteLinkHref(source, 'blog/src/content/posts/中文 Folder_x/Note.md', notebooks)).toBe(`/posts/${encodeURIComponent('中文-folder-x')}/note/`);
    expect(noteLinkHref(source, 'blog/src/content/posts/_drafts/x.md', notebooks)).toBe('../../../_drafts/x.md');
  });

  it('keeps a relative link to an outline, which the site does not publish as a page', () => {
    expect(noteLinkHref(source, 'blog/src/content/posts/tech/plan.outline.md', notebooks)).toBe('../../../tech/plan.outline.md');
  });

  it('drops /index for an index note', () => {
    expect(noteLinkHref(source, 'blog/src/content/posts/tech/series/index.md', notebooks)).toBe('/posts/tech/series/');
  });

  it('writes a URL that resolves back to the note', () => {
    const href = noteLinkHref(source, 'blog/src/content/posts/a/b.md', notebooks);
    const link = resolveWorkspaceHref(href, source, notebooks);
    expect(link?.kind === 'path' && noteLinkCandidates(link.path)).toContain('blog/src/content/posts/a/b.md');
  });

  it('keeps a relative link when the site URL would resolve to another path', () => {
    // `/posts/private/x/` is read through the `/posts/private/*` alias, which drops the `private` folder.
    expect(noteLinkHref(source, 'blog/src/content/posts/private/x.md', notebooks)).toBe('../../../private/x.md');
  });

  it('reverses an alias whose target lies above the notebook root', () => {
    const site = { id: 'site', title: 'Site', root: 'web/content/posts', pathAliases: { '/c/*': 'web/content/*' } };
    expect(noteLinkHref('web/content/posts/a.md', 'web/content/posts/b/c.md', [site])).toBe('/c/posts/b/c/');
  });

  it('keeps relative links to another notebook and from one', () => {
    expect(noteLinkHref(source, 'notes/a.md', notebooks)).toBe('../../../../../../../notes/a.md');
    expect(noteLinkHref('notes/a.md', 'blog/src/content/posts/b.md', notebooks)).toBe('../blog/src/content/posts/b.md');
    expect(noteLinkHref('notes/a.md', 'notes/b/c.md', notebooks)).toBe('b/c.md');
  });

  it('keeps relative links in a notebook without a site alias', () => {
    const code = { id: 'code', title: 'Code', root: 'docs', pathAliases: { '@/*': 'docs/*', '/docs-old': 'docs/index.md' } };
    expect(noteLinkHref('docs/a.md', 'docs/b/c.md', [code])).toBe('b/c.md');
    expect(noteLinkHref('docs/a.md', 'docs/b/c.md')).toBe('b/c.md');
  });

  it('keeps relative links when the shortest site prefix is ambiguous', () => {
    const twin = { id: 'twin', title: 'Twin', root: 'site/posts', pathAliases: { '/posts/*': 'site/posts/*', '/notes/*': 'site/posts/*' } };
    expect(notebookSitePrefix(twin)).toBeUndefined();
    expect(noteLinkHref('site/posts/a.md', 'site/posts/b.md', [twin])).toBe('b.md');
  });

  it('finds the plain site prefix of a notebook', () => {
    expect(notebookSitePrefix(blog)).toEqual({ site: '/posts', target: 'blog/src/content/posts' });
    expect(notebookSitePrefix(notes)).toBeUndefined();
  });
});

describe('links that will not work once published', () => {
  const blog: NotebookConfig = { id: 'blog', title: 'Blog', root: 'blog/posts', pathAliases: { '/posts/*': 'blog/posts/*' }, statuses: ['draft', 'published', 'private', 'archived'], published_statuses: ['published', 'private'] };
  const notes: NotebookConfig = { id: 'notes', title: 'Notes', root: 'notes' };

  it('warns of a target whose status is not published', () => {
    expect(publishedLinkProblem(blog, blog, 'draft')).toEqual({ kind: 'status', status: 'draft' });
    expect(publishedLinkProblem(blog, blog, 'archived')).toEqual({ kind: 'status', status: 'archived' });
    expect(publishedLinkProblem(blog, blog, undefined)).toEqual({ kind: 'status', status: '' });
    expect(publishedLinkProblem(blog, blog, 'published')).toBeUndefined();
    expect(publishedLinkProblem(blog, blog, 'private')).toBeUndefined();
  });

  it('warns of a link written as an app address in a notebook published as a site', () => {
    for (const href of ['/notebooks/blog/notes/a.md', '/notes?q=x', '/assets', '/screen', '/graph', '/boards']) {
      expect(publishedHrefProblem(blog, resolveWorkspaceHref(href, 'blog/posts/a.md', [blog])!, href)).toEqual({ kind: 'app-route' });
    }
    expect(publishedHrefProblem(blog, resolveWorkspaceHref('/posts/a/', 'blog/posts/a.md', [blog])!, '/posts/a/')).toBeUndefined();
    expect(publishedHrefProblem({ ...blog, pathAliases: undefined }, { kind: 'route', url: '/notebooks/blog' }, '/notebooks/blog')).toBeUndefined();
    expect(publishedHrefProblem(undefined, { kind: 'route', url: '/notebooks/blog' }, '/notebooks/blog')).toBeUndefined();
  });

  it('warns of a relative file link in a notebook with a site prefix', () => {
    for (const href of ['../x.md', 'x.md', './tech/b.md#part']) {
      expect(publishedHrefProblem(blog, resolveWorkspaceHref(href, 'blog/posts/a/b.md', [blog])!, href)).toEqual({ kind: 'relative' });
    }
    expect(publishedHrefProblem(blog, { kind: 'anchor', anchor: 'x' }, '#x')).toBeUndefined();
    expect(publishedHrefProblem({ ...blog, pathAliases: undefined }, { kind: 'path', path: 'blog/posts/x.md', anchor: '' }, '../x.md')).toBeUndefined();
    // Any site alias makes the notebook a published site, even two prefixes of the same length.
    const twin = { ...blog, pathAliases: { '/posts/*': 'blog/posts/*', '/notes/*': 'blog/posts/*' } };
    expect(publishedHrefProblem(twin, { kind: 'path', path: 'blog/posts/x.md', anchor: '' }, '../x.md')).toEqual({ kind: 'relative' });
    // An outline is no page of the site: a relative link to it is how it is meant to be written.
    expect(publishedHrefProblem(blog, { kind: 'path', path: 'blog/posts/plan.outline.md', anchor: '' }, 'plan.outline.md')).toBeUndefined();
  });

  it('takes a notebook with site aliases as published, and checks statuses only where it lists published ones', () => {
    expect(publishedLinkProblem({ ...blog, published_statuses: undefined }, notes, 'published')).toEqual({ kind: 'notebook' });
    expect(publishedLinkProblem({ ...blog, published_statuses: undefined }, blog, 'draft')).toBeUndefined();
    expect(publishedLinkProblem({ ...blog, pathAliases: undefined }, blog, 'draft')).toBeUndefined();
  });

  it('warns of a target in another notebook when the source notebook is a site', () => {
    expect(publishedLinkProblem(blog, notes, 'published')).toEqual({ kind: 'notebook' });
    expect(publishedLinkProblem(blog, undefined, undefined)).toEqual({ kind: 'notebook' });
    expect(publishedLinkProblem({ ...blog, pathAliases: { '/posts/*': 'blog/posts/*', '/notes/*': 'blog/posts/*' } }, notes, 'draft')).toEqual({ kind: 'notebook' });
    expect(publishedLinkProblem({ ...blog, pathAliases: undefined }, notes, 'draft')).toBeUndefined();
  });

  it('says nothing for a notebook without published statuses', () => {
    expect(publishedLinkProblem(notes, notes, 'draft')).toBeUndefined();
    expect(publishedLinkProblem(notes, blog, 'draft')).toBeUndefined();
    expect(publishedLinkProblem({ ...blog, published_statuses: undefined }, blog, 'draft')).toBeUndefined();
    expect(publishedLinkProblem(undefined, blog, 'draft')).toBeUndefined();
  });
});
