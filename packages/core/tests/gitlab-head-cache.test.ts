import { afterEach, describe, expect, it, vi } from 'vitest';
import { openRemoteRepository } from '../src/remote-factory.js';
import { gitlabFixture } from './fixtures/gitlab.js';
import { liveBase, type LiveRepository } from '../src/live-repository.js';
import type { RemoteSource } from '../src/remote-source.js';

const site = 'https://gitlab.example.test/gitlab';
const source = { type: 'gitlab' as const, url: site, repository: 'group/subgroup/project', branch: 'main' };
/** A reader as one server request opens it: a new source on the process's `fetch`. */
const reader = (f: ReturnType<typeof gitlabFixture>, token: string | null = 'fixture-token') => openRemoteRepository(source, token ?? undefined, f.request).reader;
const projectCalls = (f: ReturnType<typeof gitlabFixture>) => f.calls.filter(call => call.url.endsWith('/projects/group%2Fsubgroup%2Fproject')).length;
const branchCalls = (f: ReturnType<typeof gitlabFixture>) => f.calls.filter(call => call.url.includes('/repository/branches/')).length;

afterEach(() => {
  vi.useRealTimers();
});

describe('GitLab project and branch head reads across requests', () => {
  it('asks GitLab for the project and the branch head once for a burst of requests', async () => {
    const f = gitlabFixture();
    const heads = await Promise.all(Array.from({ length: 8 }, () => reader(f).getSnapshot().then(snapshot => snapshot.sha)));
    for (let i = 0; i < 8; i++) heads.push((await reader(f).getSnapshot()).sha);
    expect(new Set(heads)).toEqual(new Set([f.head]));
    expect(projectCalls(f)).toBe(1);
    expect(branchCalls(f)).toBe(1);
  });
  it('keeps each credential to its own head and permissions', async () => {
    const f = gitlabFixture();
    f.public();
    expect(reader(f).canWrite(await reader(f).getSnapshot())).toBe(true);
    const anonymous = reader(f, null);
    expect(anonymous.canWrite(await anonymous.getSnapshot())).toBe(false);
    await reader(f, 'other-token').getSnapshot();
    expect(branchCalls(f)).toBe(3);
    expect(projectCalls(f)).toBe(3);
  });
  it('reads the branch head again once the short window has passed', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const f = gitlabFixture();
    await reader(f).getSnapshot();
    vi.setSystemTime(Date.now() + 5_000);
    await reader(f).getSnapshot();
    expect(branchCalls(f)).toBe(1);
    vi.setSystemTime(Date.now() + 60_000);
    await reader(f).getSnapshot();
    expect(branchCalls(f)).toBe(2);
    expect(projectCalls(f)).toBe(1);
  });
  it('lets a fresh read and a write see a head another writer moved', async () => {
    const f = gitlabFixture();
    const before = (await reader(f).getSnapshot()).sha;
    // Another server instance, or GitLab's own editor, commits.
    f.files.set('notes/ex/a.md', '# Elsewhere\n');
    expect((await reader(f).getSnapshot()).sha).toBe(before);
    expect((await reader(f).getSnapshot(true)).sha).toBe(f.head);
    f.files.set('notes/ex/a.md', '# Again\n');
    const stale = reader(f);
    await stale.getSnapshot();
    await expect(stale.save('notes/ex/folder/b.md', '# Changed', {}, before)).rejects.toMatchObject({ status: 409 });
    expect(f.writes).toBe(0);
    const latest = f.head;
    await reader(f).save('notes/ex/folder/b.md', '# Changed', {}, latest);
    expect(f.writes).toBe(1);
  });
  it('still refuses a credential that lost the project after it was read', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const f = gitlabFixture();
    let revoked = false;
    // The same `fetch` the process keeps using, which GitLab starts to refuse for this token.
    const request = (async (input: string | URL | Request, init?: RequestInit) => revoked ? new Response('{}', { status: 404 }) : f.request(input, init)) as typeof fetch;
    const open = () => openRemoteRepository(source, 'fixture-token', request).reader;
    await open().getSnapshot();
    revoked = true;
    vi.setSystemTime(Date.now() + 60_000);
    await expect(open().getSnapshot()).rejects.toMatchObject({ reason: 'no-access' });
    revoked = false;
    expect((await open().getSnapshot()).sha).toBe(f.head);
  });
  it('reads the head again after a commit GitLab refused', async () => {
    const f = gitlabFixture();
    const head = f.head;
    await reader(f).getSnapshot();
    f.conflict();
    await expect(reader(f).save('notes/ex/folder/b.md', '# Changed', {}, head)).rejects.toMatchObject({ status: 409 });
    const before = branchCalls(f);
    await reader(f).getSnapshot();
    expect(branchCalls(f)).toBe(before + 1);
  });
  it('keeps signed-out readers of a private project out', async () => {
    const f = gitlabFixture();
    await reader(f).getSnapshot();
    await expect(reader(f, null).getSnapshot()).rejects.toMatchObject({ reason: 'no-access' });
  });
  it('checks push access on GitLab for every live write, while reads keep the held head', async () => {
    const f = gitlabFixture();
    const written: string[] = [];
    const note = 'notes/ex/a.md', checkout = { id: 'c1', path: note };
    // A live editor that holds a.md and takes every write it is given; it checks no access itself.
    const live = (reader: RemoteSource) => {
      reader.useLive({ discards: true, links: async () => [{ path: note, checkout, notebook: { id: 'ex', title: 'Example', root: 'notes/ex' } }], append: async (_id: string, text: string) => (written.push(text), { liveRevision: 'r2' }), write: async (_id: string, text: string) => (written.push(text), { liveRevision: 'r2', changed: true }), read: async () => ({ content: '# Alpha\n', liveRevision: 'r1' }), discard: async () => (written.push('discard'), { discarded: true }), checkIn: async () => (written.push('check-in'), { committed: false }) } as unknown as LiveRepository);
      return reader;
    };
    await live(reader(f)).appendLive(note, 'while allowed', false);
    expect(written).toEqual(['while allowed']);
    // GitLab takes the push right away; a read within the head window still serves the head it held.
    f.readOnly();
    const held = reader(f);
    expect(held.canWrite(await held.getSnapshot())).toBe(true);
    const record = { id: 'c1', contentHash: 'a'.repeat(64), liveRevision: 'r1' };
    await expect(live(reader(f)).appendLive(note, 'refused', false)).rejects.toMatchObject({ status: 403 });
    await expect(live(reader(f)).writeLive(note, 'refused', record, false)).rejects.toMatchObject({ status: 403 });
    await expect(live(reader(f)).save(note, 'refused', undefined, liveBase(record))).rejects.toMatchObject({ status: 403 });
    await expect(live(reader(f)).discardLive(note, true)).rejects.toMatchObject({ status: 403 });
    await expect(live(reader(f)).checkInLive(note)).rejects.toMatchObject({ status: 403 });
    expect(written).toEqual(['while allowed']);
  });
  it('keeps no head another credential read from before a commit', async () => {
    const f = gitlabFixture();
    let release = () => {}, asked = () => {};
    const held = new Promise<void>(resolve => release = resolve), arrived = new Promise<void>(resolve => asked = resolve);
    let hold = true;
    // GitLab answers the other credential's branch read with the head before the commit, after the commit landed.
    const request = (async (input: string | URL | Request, init?: RequestInit) => {
      const answer = await f.request(input, init);
      if (hold && String(input).includes('/repository/branches/') && (init?.headers as Record<string, string>)?.Authorization === 'Bearer other-token') {
        hold = false;
        asked();
        await held;
      }
      return answer;
    }) as typeof fetch;
    const open = (token: string) => openRemoteRepository(source, token, request).reader;
    const before = f.head;
    const reading = open('other-token').getSnapshot();
    await arrived;
    const receipt = await open('fixture-token').save('notes/ex/folder/b.md', '# Changed', {}, before);
    release();
    expect((await reading).sha).toBe(before);
    const asks = branchCalls(f);
    expect((await open('other-token').getSnapshot()).sha).toBe(receipt.revision);
    expect(branchCalls(f)).toBe(asks + 1);
  });
  it('serves the head of its own commit to the next request', async () => {
    const f = gitlabFixture();
    await reader(f).getSnapshot();
    await reader(f, 'other-token').getSnapshot();
    const receipt = await reader(f).save('notes/ex/folder/b.md', '# Changed', {}, f.head);
    expect(receipt.revision).toBe(f.head);
    expect((await reader(f).getSnapshot()).sha).toBe(receipt.revision);
    expect((await reader(f, 'other-token').getSnapshot()).sha).toBe(receipt.revision);
  });
});
