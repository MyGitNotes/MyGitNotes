import { describe, expect, it } from 'vitest';
import { type FileSnapshot, planFileChange, retitleNoteFile } from './file-manager.js';
import { planFolderChange, relocateLinks, relocateMovedLinks } from './folder-plan.js';
import { CASE_COLLISION_ERROR } from './case-collision.js';

const snapshot = (files: Record<string, string>): FileSnapshot => {
  const paths = Object.keys(files);
  const directories = new Set<string>();
  for (const file of paths) for (let at = file.indexOf('/'); at > 0; at = file.indexOf('/', at + 1)) directories.add(file.slice(0, at));
  return { notebooks: [{ id: 'a', title: 'A', root: 'notes/a' }], directories: [...directories], protectedPaths: [], files: new Map(paths.map(file => [file, Buffer.from(files[file])])) };
};
const text = (plan: ReturnType<typeof planFileChange>, file: string) => plan.files.get(file)?.toString();

it('renames a note and retitles it in the same plan, links of other notes following the new path', () => {
  const plan = planFileChange(snapshot({ 'notes/a/old-name.md': '---\ntitle: Old name\ntags:\n  - x\n---\n\n# Old name\n\n[Other](other.md)\n', 'notes/a/other.md': '# Other\n\n[Back](old-name.md#part)\n' }), { kind: 'move', notebookId: 'a', path: 'notes/a/old-name.md', destination: 'notes/a/new-name.md', title: 'New name' });
  expect(plan.files.has('notes/a/old-name.md')).toBe(false);
  const moved = text(plan, 'notes/a/new-name.md')!;
  expect(moved).toMatch(/^---\ntitle: New name\ntags:\n {2}- x\nupdated: /);
  expect(moved).toContain('\n# New name\n');
  expect(moved).toContain('[Other](other.md)');
  expect(text(plan, 'notes/a/other.md')).toContain('[Back](new-name.md#part)');
});

it('retitles by the same rules as the editor: the H1 names a note without a frontmatter title, a different H1 stays', () => {
  const now = new Date('2026-01-02T03:04:05.000Z');
  expect(retitleNoteFile('# Old\n\nBody.\n', 'notes/a/old.md', 'Fresh', now)).toBe('---\nupdated: "2026-01-02T03:04:05.000Z"\n---\n\n# Fresh\n\nBody.\n');
  expect(retitleNoteFile('---\ntitle: Old\n---\n\n# Chapter\n', 'notes/a/old.md', 'Fresh', now)).toContain('title: Fresh');
  expect(retitleNoteFile('---\ntitle: Old\n---\n\n# Chapter\n', 'notes/a/old.md', 'Fresh', now)).toContain('# Chapter');
  expect(retitleNoteFile('Just text.\n', 'notes/a/old.md', 'Fresh', now)).toContain('title: Fresh');
  expect(retitleNoteFile('- # not a heading\n', 'notes/a/old.outline.md', 'Plan', now)).toContain('title: Plan');
});

// cfu-visual P2-2: a rename put a blank line between the fence and the heading. It changes the title, the heading that
// repeats it and `updated:`, and leaves every other byte where it was.
it('retitles in place: only the title, the heading that repeats it and `updated:` change', () => {
  const now = new Date('2026-01-02T03:04:05.000Z');
  expect(retitleNoteFile('---\ntitle: Ideas\nstatus: draft # kept\n---\n# Ideas\nBody.\n', 'notes/a/ideas.md', 'Ideas Two', now)).toBe('---\ntitle: Ideas Two\nstatus: draft # kept\nupdated: "2026-01-02T03:04:05.000Z"\n---\n# Ideas Two\nBody.\n');
  expect(retitleNoteFile('---\ntitle: Old\n---\n\n\n# Old  \n\n  Body  \n\n', 'notes/a/old.md', 'Fresh', now)).toBe('---\ntitle: Fresh\nupdated: "2026-01-02T03:04:05.000Z"\n---\n\n\n# Fresh\n\n  Body  \n\n');
  expect(retitleNoteFile('---\r\ntitle: Old\r\n---\r\n# Old\r\nBody.\r\n', 'notes/a/old.md', 'Fresh', now)).toMatch(/\r\n---\r\n# Fresh\r\nBody\.\r\n$/);
});

// FHT-F002: a block whose fences end their lines differently kept its closing fence only by luck of the line ends.
it('retitles a note whose frontmatter mixes LF and CRLF line ends and keeps a valid block', () => {
  const now = new Date('2026-01-02T03:04:05.000Z');
  const updated = 'updated: "2026-01-02T03:04:05.000Z"';
  expect(retitleNoteFile('---\ntitle: Ideas\n---\r\n# Ideas\r\nBody\r\n', 'notes/a/i.md', 'New', now)).toBe(`---\ntitle: New\r\n${updated}\n---\r\n# New\r\nBody\r\n`);
  expect(retitleNoteFile('---\r\ntitle: Ideas\r\nstatus: draft\n---\n# Ideas\n', 'notes/a/i.md', 'New', now)).toBe(`---\r\ntitle: New\r\nstatus: draft\r\n${updated}\n---\n# New\n`);
});

// A heading needs text on its own line: an empty `#` line does not run on into the next one.
it('retitles the heading that repeats the title, not an empty `#` line and the line after it', () => {
  const now = new Date('2026-01-02T03:04:05.000Z');
  expect(retitleNoteFile('---\ntitle: Ideas\n---\n#\nIdeas\n\n# Ideas\n', 'notes/a/i.md', 'New', now)).toBe('---\ntitle: New\nupdated: "2026-01-02T03:04:05.000Z"\n---\n#\nIdeas\n\n# New\n');
  expect(retitleNoteFile('#\n\nIdeas\n', 'notes/a/i.md', 'New', now)).toContain('#\n\nIdeas\n');
});

it('leaves a compilation, a folder and a plain file untouched by the title', () => {
  const files = { 'notes/a/dir/x.png': 'bin', 'notes/a/dir/n.md': '# N\n', 'notes/a/pins.compilation.yml': 'version: 1\nid: row\ntitle: Pins\narrangement: lane\nitems: []\n' };
  const compilation = planFileChange(snapshot(files), { kind: 'move', notebookId: 'a', path: 'notes/a/pins.compilation.yml', destination: 'notes/a/renamed.compilation.yml', title: 'Renamed' });
  expect(text(compilation, 'notes/a/renamed.compilation.yml')).toBe(files['notes/a/pins.compilation.yml']);
  const folder = planFileChange(snapshot(files), { kind: 'move', notebookId: 'a', path: 'notes/a/dir', destination: 'notes/a/moved', title: 'Moved' });
  expect(text(folder, 'notes/a/moved/n.md')).toBe('# N\n');
  const image = planFileChange(snapshot(files), { kind: 'move', notebookId: 'a', path: 'notes/a/dir/x.png', destination: 'notes/a/dir/y.png', title: 'Y' });
  expect(text(image, 'notes/a/dir/y.png')).toBe('bin');
});

it('still refuses a taken destination when the move carries a title', () => {
  expect(() => planFileChange(snapshot({ 'notes/a/one.md': '# One\n', 'notes/a/two.md': '# Two\n' }), { kind: 'move', notebookId: 'a', path: 'notes/a/one.md', destination: 'notes/a/two.md', title: 'Two' })).toThrow('Destination already exists.');
});

it('refuses a name another entry has in different letter case, which macOS and Windows treat as the same file', () => {
  const files = { 'notes/a/Plans.md': '# Plans\n', 'notes/a/draft.md': '# Draft\n', 'notes/a/Archive/old.md': '# Old\n', 'notes/a/dir/n.md': '# N\n' };
  const move = (path: string, destination: string) => planFileChange(snapshot(files), { kind: 'move', notebookId: 'a', path, destination, title: 'Plans' });
  expect(() => move('notes/a/draft.md', 'notes/a/plans.md')).toThrow(CASE_COLLISION_ERROR);
  // Only the case of its own name: written over itself, then deleted.
  expect(() => move('notes/a/Plans.md', 'notes/a/plans.md')).toThrow(CASE_COLLISION_ERROR);
  expect(() => move('notes/a/dir', 'notes/a/archive')).toThrow(CASE_COLLISION_ERROR);
  expect(() => move('notes/a/dir/n.md', 'notes/a/ARCHIVE/n.md')).toThrow();
  expect(() => planFileChange(snapshot(files), { kind: 'create', notebookId: 'a', path: 'notes/a/PLANS.md' })).toThrow(CASE_COLLISION_ERROR);
  expect(() => planFileChange(snapshot(files), { kind: 'mkdir', notebookId: 'a', path: 'notes/a/archive' })).toThrow(CASE_COLLISION_ERROR);
  // A folder's own children move away with it, so they never block it.
  expect(move('notes/a/Archive', 'notes/a/kept').files.has('notes/a/kept/old.md')).toBe(true);
  expect(move('notes/a/draft.md', 'notes/a/plan-b.md').files.has('notes/a/plan-b.md')).toBe(true);
});

it('treats the composed and decomposed forms of one name as the same file, as APFS does', () => {
  const files = { 'notes/a/cafe\u0301.md': '# Café\n', 'notes/a/x.md': '# X\n' };
  const move = (path: string, destination: string) => planFileChange(snapshot(files), { kind: 'move', notebookId: 'a', path, destination });
  expect(() => move('notes/a/x.md', 'notes/a/caf\u00e9.md')).toThrow(CASE_COLLISION_ERROR);
  expect(() => move('notes/a/cafe\u0301.md', 'notes/a/caf\u00e9.md')).toThrow(CASE_COLLISION_ERROR);
});

it('refuses a folder move or new folder whose name another entry has in different letter case', () => {
  const folders = { notebooks: [{ id: 'a', title: 'A', root: 'notes/a' }], directories: ['notes', 'notes/a', 'notes/a/Ideas', 'notes/a/box', 'notes/a/box/ideas'], protectedPaths: [], files: new Map([['notes/a/box/ideas/x.md', '# X\n']]) };
  expect(() => planFolderChange(folders, { kind: 'create', notebookId: 'a', parent: '', name: 'ideas' })).toThrow(CASE_COLLISION_ERROR);
  expect(() => planFolderChange(folders, { kind: 'move', notebookId: 'a', path: 'box/ideas', parent: '' })).toThrow(CASE_COLLISION_ERROR);
  // Deleting a folder moves its notes up: one whose name a note there has in different letter case would land on it.
  const up = { notebooks: [{ id: 'a', title: 'A', root: 'notes/a' }], directories: ['notes', 'notes/a', 'notes/a/box'], protectedPaths: [], files: new Map([['notes/a/plans.md', '# keep me\n'], ['notes/a/box/Plans.md', '# box\n']]) };
  expect(() => planFolderChange(up, { kind: 'delete', notebookId: 'a', path: 'box', destination: '' })).toThrow(CASE_COLLISION_ERROR);
  expect(planFolderChange(folders, { kind: 'move', notebookId: 'a', path: 'box', parent: 'Ideas' }).files.has('notes/a/Ideas/box/ideas/x.md')).toBe(true);
});

const spellings = (name: string) => [`[a](${name})`, `[a](./${name}#h)`, `[a](../x/${name}?q=1)`, `[a](<${name}>)`, `![i](${encodeURIComponent(name)})`, `[a](${encodeURIComponent(name).toLowerCase()})`, `[a](%${name.charCodeAt(0).toString(16)}${name.slice(1)})`, `[ref]: ${name}`, `[a](/notes/a/x/${name})`, `[a](/raw-assets/notes/a/x/${encodeURIComponent(name)})`, `[a](/api/files/raw?notebookId=a&path=notes%2Fa%2Fx%2F${encodeURIComponent(name)})`, `[a](/api/files/raw?notebookId=a&path=notes/a/x/${name.replace(/ /g, '+')})`, '`[code](' + name + ')`', 'plain mention of ' + name];

it.each(['note.md', 'my note.md', 'café.md', '中文筆記.md'])('the link prefilter gives the results of parsing every note for a link to %s', name => {
  const source = `notes/a/x/${name}`, destination = `notes/a/y/${name.replace('.md', '-2.md')}`;
  const relocate = (file: string) => file === source ? destination : file;
  const unrelated = ['# Plain\n\nNo links here.\n', '[other](other.md)\n', '[img](/raw-assets/notes/a/pic.png)\n', '---\ntitle: T\n---\n\n[ext](https://example.com/page)\n'];
  for (const raw of [...spellings(name).map(line => `# Note\n\n${line}\n`), ...unrelated]) {
    for (const file of ['notes/a/x/sibling.md', 'notes/a/other.md']) {
      const expected = relocateLinks(raw, file, file, relocate);
      const actual = relocateMovedLinks(raw, file, file, relocate, source);
      // A note that does not name the moved file is not parsed, so its unrelated links stay byte-identical.
      if (actual !== expected) expect(actual).toBe(raw);
      if (spellings(name).some(line => raw.includes(line))) expect(actual).toBe(expected);
    }
  }
  // The moved note itself is always parsed: its own relative links change with its folder.
  expect(relocateMovedLinks('[s](sibling.md)\n', source, destination, relocate, source)).toBe(relocateLinks('[s](sibling.md)\n', source, destination, relocate));
});

describe('an image annotation block', () => {
  const block = (image: string) => `# Review\n\n:::annotate[Home v3]\n![home](${image})\n\n- {#1 pin x=10% y=20%} Logo is small, see [guide](guide.md).\n:::\n`;

  it('follows its image when the image moves, and nothing else in the block changes', () => {
    const note = 'notes/a/review.md', image = 'notes/a/shots/home.png';
    const relocate = (file: string) => file === image ? 'notes/a/final/home.png' : file;
    expect(relocateLinks(block('shots/home.png'), note, note, relocate)).toBe(block('final/home.png'));
  });

  it('follows its note when the note moves', () => {
    const relocate = (file: string) => file === 'notes/a/review.md' ? 'notes/a/deep/review.md' : file;
    expect(relocateLinks(block('shots/home.png'), 'notes/a/review.md', 'notes/a/deep/review.md', relocate)).toContain('![home](../shots/home.png)');
  });

  it('keeps an image pinned by hash as it is', () => {
    const ref = '/raw-assets/by-hash/3f2a9c0d6b1e4f5a8c7d2e9b0a1f3c4d5e6f7a8b';
    expect(relocateLinks(block(ref), 'notes/a/review.md', 'notes/a/deep/review.md', file => file)).toContain(`![home](${ref})`);
  });
});

describe('a site URL in a notebook published as a site', () => {
  const blog = { id: 'blog', title: 'Blog', root: 'blog/posts', pathAliases: { '/posts/private/*': 'blog/posts/*', '/en/posts/*': 'blog/posts/*', '/posts/*': 'blog/posts/*' } };
  const site = (files: Record<string, string>): FileSnapshot => ({ ...snapshot(files), notebooks: [blog] });

  it('follows a moved note, staying a site URL with its anchor', () => {
    const plan = planFileChange(site({ 'blog/posts/tech/b.md': '# B\n', 'blog/posts/a.md': '[B](/posts/tech/b/#part) [P](/posts/private/tech/b/) [E](/en/posts/tech/b/#h) [Other](/posts/tech/c/)\n', 'blog/posts/tech/c.md': '# C\n', 'blog/posts/life/x.md': '' }), { kind: 'move', notebookId: 'blog', path: 'blog/posts/tech/b.md', destination: 'blog/posts/life/b2.md' });
    expect(text(plan, 'blog/posts/a.md')).toBe('[B](/posts/life/b2/#part) [P](/posts/private/life/b2/) [E](/en/posts/life/b2/#h) [Other](/posts/tech/c/)\n');
  });

  it('follows a note a site URL names by slugs, and a folder move', () => {
    const files = { 'blog/posts/trpg/GM/9.meta.md': '# M\n', 'blog/posts/a.md': '[M](/posts/trpg/gm/9meta/)\n' };
    expect(text(planFileChange(site(files), { kind: 'move', notebookId: 'blog', path: 'blog/posts/trpg/GM/9.meta.md', destination: 'blog/posts/trpg/GM/meta.md' }), 'blog/posts/a.md')).toBe('[M](/posts/trpg/gm/meta/)\n');
    const folder = planFolderChange({ notebooks: [blog], directories: ['blog/posts', 'blog/posts/trpg', 'blog/posts/trpg/GM', 'blog/posts/rpg'], protectedPaths: [], files: new Map(Object.entries(files)) }, { kind: 'move', notebookId: 'blog', path: 'trpg/GM', parent: 'rpg' });
    expect(folder.files.get('blog/posts/a.md')).toBe('[M](/posts/rpg/gm/9meta/)\n');
  });

  it('follows a folder move whose folder the site URL names by its folder slug', () => {
    const files = { 'blog/posts/Café Notes/x.md': '# X\n', 'blog/posts/a.md': '[X](/posts/cafe-notes/x/)\n' };
    const folder = planFolderChange({ notebooks: [blog], directories: ['blog/posts', 'blog/posts/Café Notes', 'blog/posts/rpg'], protectedPaths: [], files: new Map(Object.entries(files)) }, { kind: 'move', notebookId: 'blog', path: 'Café Notes', parent: 'rpg' });
    expect(folder.files.get('blog/posts/a.md')).toBe('[X](/posts/rpg/cafe-notes/x/)\n');
  });

  it("without the file set, reads a site URL only as a note file, so a moved folder's URL follows as its index note's", () => {
    const raw = '[T](/posts/tech/) [B](/posts/tech/b/)\n';
    const relocate = (file: string) => file === 'blog/posts/tech' || file.startsWith('blog/posts/tech/') ? `blog/posts/life${file.slice('blog/posts/tech'.length)}` : file;
    expect(relocateLinks(raw, 'blog/posts/a.md', 'blog/posts/a.md', relocate, { notebooks: [blog] })).toBe('[T](/posts/life/) [B](/posts/life/b/)\n');
  });

  it('follows only a note through a site URL, leaving any other file to the path handling', () => {
    const raw = '[I](/posts/tech/pic.png) [B](/posts/tech/b/)\n';
    const relocate = (file: string) => file.startsWith('blog/posts/tech/') ? `blog/posts/life${file.slice('blog/posts/tech'.length)}` : file;
    expect(relocateLinks(raw, 'blog/posts/a.md', 'blog/posts/a.md', relocate, { notebooks: [blog], files: new Set(['blog/posts/tech/pic.png', 'blog/posts/tech/b.md']) })).toBe('[I](/posts/tech/pic.png) [B](/posts/life/b/)\n');
  });

  it('keeps a site URL whose address a case-only rename does not change', () => {
    const raw = '[P](/posts/private/tech/b/) [Q](/posts/tech/b/#x)\n';
    const relocate = (file: string) => file === 'blog/posts/tech/b.md' ? 'blog/posts/tech/B.md' : file;
    expect(relocateLinks(raw, 'blog/posts/a.md', 'blog/posts/a.md', relocate, { notebooks: [blog], files: new Set(['blog/posts/tech/b.md', 'blog/posts/a.md']) })).toBe(raw);
  });

  it('keeps a site URL whose new address would not lead back to the moved note', () => {
    // `/posts/private/x/` is read through `/posts/private/*`, which drops the `private` folder.
    const plan = planFileChange(site({ 'blog/posts/x.md': '# X\n', 'blog/posts/a.md': '[X](/posts/x/)\n', 'blog/posts/private/y.md': '' }), { kind: 'move', notebookId: 'blog', path: 'blog/posts/x.md', destination: 'blog/posts/private/x.md' });
    expect(text(plan, 'blog/posts/a.md')).toBe('[X](/posts/x/)\n');
  });

  it('keeps a site URL whose note does not move when its own note moves', () => {
    const plan = planFileChange(site({ 'blog/posts/tech/c.md': '# C\n', 'blog/posts/a.md': '[C](/posts/tech/c/)\n', 'blog/posts/deep/x.md': '' }), { kind: 'move', notebookId: 'blog', path: 'blog/posts/a.md', destination: 'blog/posts/deep/a.md' });
    expect(text(plan, 'blog/posts/deep/a.md')).toBe('[C](/posts/tech/c/)\n');
  });
});
