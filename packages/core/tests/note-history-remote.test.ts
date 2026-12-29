import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { callNoteShell } from '../src/note-shell.js';
import { onRemoteCommit } from '../src/remote-source.js';
import { agentEditMessage, placeVersions, readVersionFile, versionFilePath } from '../src/note-versions.js';
import { gitBlobId, MemoryRemoteCache, type RemoteCache } from '../src/remote-cache.js';
import { openRemoteRepository } from '../src/remote-factory.js';
import { githubFixture } from './fixtures/github.js';

const versions = (f: ReturnType<typeof githubFixture>, file: string) => readVersionFile(f.text(versionFilePath(file)) ?? null).versions;

// Remote writes are spaced a second apart, as GitHub asks, so tests with several writes take a few seconds.
describe('remote note history', { timeout: 20_000 }, () => {
  it('lists the commits that changed a note and reads the note as each one held it', async () => {
    const f = githubFixture({}, { hexIds: true });
    const start = f.head();
    await callNoteShell(f.reader(), 'write', { path: 'notes/ex/a.md', content: '# Alpha\nsecond\n', revision: f.head() }, true);
    const second = f.head();
    await callNoteShell(f.reader(), 'write', { path: 'notes/ex/work/b.md', content: '# Beta\nelsewhere\n', revision: f.head() }, true);
    await callNoteShell(f.reader(), 'append', { path: 'notes/ex/a.md', content: 'third\n', revision: f.head() }, true);
    const third = f.head();

    const { entries, more } = await f.reader().fileHistory('notes/ex/a.md', 1, 50);
    expect(entries.map(entry => entry.commit)).toEqual([third, second, start]);
    expect(more).toBe(false);
    expect(entries[0]).toMatchObject({ subject: `docs(notes): append a.md (Agent, ${new Date().toISOString().slice(0, 10)})`, agent: true, parents: [expect.any(String)], path: 'notes/ex/a.md', author: 'Tester' });
    expect(entries[2].agent).toBe(false);
    expect(await f.reader().readFileAt(second, 'notes/ex/a.md')).toMatchObject({ content: '# Alpha\nsecond\n' });
    expect(await f.reader().readFileAt(start, 'notes/ex/missing.md')).toBeUndefined();
    expect(await f.reader().commitDetails(second)).toMatchObject({ paths: ['notes/ex/a.md'] });
    const paged = await f.reader().fileHistory('notes/ex/a.md', 1, 2);
    expect(paged.more).toBe(true);
  });

  it('follows a note back through a move, listing and reading each commit at the path the note had then', async () => {
    const f = githubFixture({}, { hexIds: true });
    const start = f.head();
    await callNoteShell(f.reader(), 'write', { path: 'notes/ex/a.md', content: '# Alpha\nsecond\n', revision: f.head() }, true);
    const second = f.head();
    await callNoteShell(f.reader(), 'mv', { source: 'notes/ex/a.md', destination: 'notes/ex/work/alpha.md', revision: f.head() }, true);
    const moved = f.head();
    await callNoteShell(f.reader(), 'append', { path: 'notes/ex/work/alpha.md', content: 'fourth\n', revision: f.head() }, true);
    const fourth = f.head();

    const { entries, more } = await f.reader().fileHistory('notes/ex/work/alpha.md', 1, 50);
    expect(entries.map(entry => [entry.commit, entry.path])).toEqual([[fourth, 'notes/ex/work/alpha.md'], [moved, 'notes/ex/work/alpha.md'], [second, 'notes/ex/a.md'], [start, 'notes/ex/a.md']]);
    expect(more).toBe(false);
    // Each earlier version reads, and so restores, from the path the note had in its commit.
    expect(await f.reader().readFileAt(second, entries[2].path)).toMatchObject({ content: '# Alpha\nsecond\n' });
    // Pages run on across the move.
    expect(await f.reader().fileHistory('notes/ex/work/alpha.md', 1, 3)).toMatchObject({ more: true, entries: [{ commit: fourth }, { commit: moved }, { commit: second }] });
    expect(await f.reader().fileHistory('notes/ex/work/alpha.md', 2, 3)).toMatchObject({ more: false, entries: [{ commit: start, path: 'notes/ex/a.md' }] });
    expect(await f.reader().fileHistory('notes/ex/work/alpha.md', 2, 1)).toMatchObject({ more: true, entries: [{ commit: moved }] });
    expect(await f.reader().fileHistory('notes/ex/work/alpha.md', 3, 1)).toMatchObject({ more: true, entries: [{ commit: second, path: 'notes/ex/a.md' }] });
    expect(await f.reader().fileHistory('notes/ex/work/alpha.md', 5, 1)).toEqual({ more: false, entries: [] });
  });

  it('asks GitHub about a move once per commit, and a later page never lists again the paths an earlier page passed', async () => {
    const f = githubFixture({}, { hexIds: true });
    await callNoteShell(f.reader(), 'write', { path: 'notes/ex/a.md', content: '# Alpha\nsecond\n', revision: f.head() }, true);
    await callNoteShell(f.reader(), 'mv', { source: 'notes/ex/a.md', destination: 'notes/ex/work/alpha.md', revision: f.head() }, true);
    const moved = f.head();
    await callNoteShell(f.reader(), 'append', { path: 'notes/ex/work/alpha.md', content: 'fourth\n', revision: f.head() }, true);
    const file = 'notes/ex/work/alpha.md';
    const store = new MemoryRemoteCache();
    const cache: RemoteCache = { get: keys => store.get(keys), set: (entries, ttl) => store.set(entries, ttl), sign: text => createHmac('sha256', 'test seal').update(text).digest('hex') };
    // Each read runs as a new server instance would: a GitHub runtime of its own, the sealed shared cache in common.
    const instance = () => openRemoteRepository({ type: 'github', repository: 'owner/repo', branch: 'main' }, 'test-token', ((input, init) => f.request(input, init)) as typeof fetch, cache).reader;
    // A commit's own files, as the rename lookup reads them, and a path's commits, as each history page lists them.
    const commitReads = () => f.calls.filter(call => /^\/commits\/[0-9a-f]{40}\?/.test(call.endpoint)).length;
    const listings = () => f.calls.filter(call => call.endpoint.startsWith('/commits?')).length;
    const perPage: number[] = [];
    for (const page of [1, 2, 3, 4]) {
      const before = listings();
      await instance().fileHistory(file, page, 1);
      perPage.push(listings() - before);
    }
    // Page 3 finds where the note's current path runs out; page 4 starts past it, on the former path's second page.
    expect(perPage).toEqual([1, 1, 4, 1]);
    expect(commitReads()).toBe(1);
    const paths = [file, file, 'notes/ex/a.md', 'notes/ex/a.md'];
    expect((await instance().fileHistory(file, 1, 50)).entries.map(entry => entry.path)).toEqual(paths);
    expect(commitReads()).toBe(1);
    // A value the store holds without the cache's seal over it is asked of GitHub again.
    await store.set([[`mgn:history:v2:${JSON.stringify(['github:owner/repo@main', 'renamed', moved, file])}`, JSON.stringify({ value: 'notes/ex/forged.md', seal: 'f'.repeat(64) })]], 60);
    expect((await instance().fileHistory(file, 1, 50)).entries.map(entry => entry.path)).toEqual(paths);
    expect(commitReads()).toBe(2);
  });

  it('ends a note’s history at the commit that added it, whatever its path held before, also behind a move', async () => {
    const f = githubFixture({}, { hexIds: true });
    const file = 'notes/ex/a.md';
    const history = async (path: string, page = 1, perPage = 50) => {
      const { entries, more } = await f.reader().fileHistory(path, page, perPage);
      return [entries.map(entry => [entry.commit, entry.path]), more];
    };
    const start = f.head();
    await callNoteShell(f.reader(), 'rm', { paths: [file], revision: f.head() }, true);
    const removed = f.head();
    // A note deleted at the head still lists what it was.
    expect(await history(file)).toEqual([[[removed, file], [start, file]], false]);
    await callNoteShell(f.reader(), 'write', { path: file, content: '# Soup\n', revision: f.head() }, true);
    const added = f.head();
    expect(await history(file)).toEqual([[[added, file]], false]);
    await callNoteShell(f.reader(), 'mv', { source: file, destination: 'notes/ex/work/soup.md', revision: f.head() }, true);
    const moved = f.head();
    expect(await history('notes/ex/work/soup.md')).toEqual([[[moved, 'notes/ex/work/soup.md'], [added, file]], false]);
    expect(await history('notes/ex/work/soup.md', 3, 1)).toEqual([[], false]);
  });

  it('records a new version in the same commit as the note, naming the head it was made on', async () => {
    const f = githubFixture({}, { hexIds: true });
    const before = f.head();
    const receipt = await f.reader().commitNotes([{ path: 'notes/ex/a.md', content: '# Alpha\nrevised\n', metadata: { custom: 'retained' } }], before, 'Revise alpha', [], { path: 'notes/ex/a.md', label: { name: 'Draft', note: 'First pass.' }, today: '2026-10-07' });
    expect(receipt.changedPaths).toEqual([versionFilePath('notes/ex/a.md'), 'notes/ex/a.md'].sort());
    const [version] = versions(f, 'notes/ex/a.md');
    expect(version).toMatchObject({ parent: before, sequence: 1, date: '2026.10.07', name: 'Draft', note: 'First pass.', blob: gitBlobId(Buffer.from(f.text('notes/ex/a.md')!), 40) });
    expect(version.commit).toBeUndefined();
    // The history entry of that one commit carries the version.
    const { entries } = await f.reader().fileHistory('notes/ex/a.md', 1, 50);
    expect(placeVersions([version], entries).get(f.head())).toEqual([version]);
    await expect(f.reader().commitNotes([{ path: 'notes/ex/a.md', content: 'x', metadata: {} }, { path: 'notes/ex/work/b.md', content: 'y', metadata: {} }], f.head(), 'Both', [], { path: 'notes/ex/a.md', label: {}, today: '2026-10-07' })).rejects.toThrow('alone');
  });

  it('deletes a working note with its version file in the same commit as the other changes, and refuses a note that is gone', async () => {
    const file = versionFilePath('notes/ex/a.md');
    const f = githubFixture({ [file]: 'versions: []\n' }, { hexIds: true });
    const receipt = await f.reader().commitNotes([{ path: 'notes/ex/a.md', delete: true }, { path: 'notes/ex/work/b.md', content: 'kept\n', metadata: {} }], f.head(), 'Remove alpha');
    expect(receipt.changedPaths).toEqual([file, 'notes/ex/a.md', 'notes/ex/work/b.md'].sort());
    expect(f.text('notes/ex/a.md')).toBeUndefined();
    expect(f.text(file)).toBeUndefined();
    await expect(f.reader().commitNotes([{ path: 'notes/ex/a.md', delete: true }], f.head(), 'Again')).rejects.toMatchObject({ status: 409 });
    await expect(f.reader().commitNotes([{ path: 'notes/ex/work/b.md', delete: true }], f.head(), 'Versioned', [], { path: 'notes/ex/work/b.md', label: {}, today: '2026-10-08' })).rejects.toThrow('alone');
  });

  it('writes version files only in the versions scope, and lets other scopes move or delete them', async () => {
    const f = githubFixture({}, { hexIds: true });
    const file = versionFilePath('notes/ex/a.md');
    await expect(f.reader().commitChanges([{ path: file, content: 'versions: []\n' }], f.head(), 'save', 'files')).rejects.toMatchObject({ status: 403 });
    await expect(f.reader().commitChanges([{ path: 'notes/ex/a.md', content: 'x' }], f.head(), 'save', 'versions')).rejects.toMatchObject({ status: 403 });
    await f.reader().commitChanges([{ path: file, content: 'versions: []\n' }], f.head(), 'save', 'versions', 'docs(versions): test');
    expect(f.text(file)).toBe('versions: []\n');
  });

  it('refuses a note commit that edits or deletes a version file without its note', async () => {
    const file = versionFilePath('notes/ex/a.md');
    const f = githubFixture({ [file]: 'versions: []\n' }, { hexIds: true });
    await expect(f.reader().commitChanges([{ path: file, sha: null }], f.head(), 'delete', 'notes')).rejects.toMatchObject({ status: 403 });
    await expect(f.reader().commitChanges([{ path: file, content: 'versions: []\n# edited\n' }], f.head(), 'write', 'notes')).rejects.toMatchObject({ status: 403 });
    await expect(callNoteShell(f.reader(), 'rm', { paths: [file], revision: f.head() }, true)).rejects.toMatchObject({ status: 403 });
    expect(f.text(file)).toBe('versions: []\n');
  });

  it('carries a note’s version file along an MCP move and removal', async () => {
    const f = githubFixture({ [versionFilePath('notes/ex/work/b.md')]: 'versions: []\n' }, { hexIds: true });
    await callNoteShell(f.reader(), 'mv', { source: 'notes/ex/work', destination: 'notes/ex/done', recursive: true, revision: f.head() }, true);
    expect(f.files()).toContain(versionFilePath('notes/ex/done/b.md'));
    expect(f.files()).not.toContain(versionFilePath('notes/ex/work/b.md'));
    await callNoteShell(f.reader(), 'rm', { paths: ['notes/ex/done/b.md'], revision: f.head() }, true);
    expect(f.files()).not.toContain(versionFilePath('notes/ex/done/b.md'));
  });

  it('tells commit listeners which repository and paths every published commit changed', async () => {
    const f = githubFixture({}, { hexIds: true });
    const heard: [string, string[]][] = [];
    const stop = onRemoteCommit((repository, paths) => heard.push([repository, paths]));
    try {
      await callNoteShell(f.reader(), 'write', { path: 'notes/ex/a.md', content: '# Alpha\nagain\n', revision: f.head() }, true);
      await f.reader().commitNotes([{ path: 'notes/ex/a.md', content: '# Alpha\nversioned\n', metadata: {} }], f.head(), 'Version alpha', [], { path: 'notes/ex/a.md', label: {}, today: '2026-10-07' });
    } finally {
      stop();
    }
    expect(heard).toEqual([[f.reader().id, ['notes/ex/a.md']], [f.reader().id, [versionFilePath('notes/ex/a.md'), 'notes/ex/a.md'].sort()]]);
    await callNoteShell(f.reader(), 'write', { path: 'notes/ex/a.md', content: '# Alpha\nunheard\n', revision: f.head() }, true);
    expect(heard).toHaveLength(2);
  });

  it('lets an agent edit the AGENTS.md files the system prompt reads, marked as an agent edit', async () => {
    const f = githubFixture({ 'notes/ex/AGENTS.md': '# Rules\n' }, { hexIds: true });
    const receipt: any = await callNoteShell(f.reader(), 'edit', { path: 'notes/ex/AGENTS.md', startLine: 1, endLine: 1, content: '# House rules', revision: f.head() }, true);
    expect(receipt.commit.message).toBe(agentEditMessage('docs(agents): edit AGENTS.md'));
    expect(f.text('notes/ex/AGENTS.md')).toBe('# House rules\n');
    const created: any = await callNoteShell(f.reader(), 'write', { path: 'AGENTS.md', content: '# Root\n', revision: f.head() }, true);
    expect(created.changedPaths).toEqual(['AGENTS.md']);
    await expect(callNoteShell(f.reader(), 'write', { path: 'notes/ex/.hidden/AGENTS.md', content: 'x', revision: f.head() }, true)).rejects.toMatchObject({ status: 403 });
  });
});
