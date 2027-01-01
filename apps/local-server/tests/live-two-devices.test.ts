import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Router } from 'express';
import { parseNoteFile } from '@mygitnotes/core/note-file';
import type { WorkspaceConfigSource } from '@mygitnotes/core';
import { handOverDraft } from '../../web/src/lib/live-handover.js';
import type { NoteItem } from '../../web/src/lib/types.js';
import { createApp } from '../src/app.js';
import type { IdentityService } from '../src/identity.js';
import { type BuiltinFixture, builtinFixture, edition, manifest, notebook, person, repository, shutdownFixtures } from '../src/live-builtin/test-fixture.js';
import { memoryEditionSources, type MemoryFiles } from '../src/memory-edition-source.js';
import { createRecordStore } from '../src/record-store/index.js';
import { workspaceSettings } from './workspace-settings.js';

/*
 * Drafts two devices made offline of one version of a note, each handed over by the web app. Each stamps the time of its
 * save (`updated`): that is no edit, so it neither breaks the frontmatter nor makes two drafts conflict.
 */

const identity: IdentityService = { router: Router(), signedIn: async () => ({ person: { realm: 'edition', userId: 'p1' }, login: 'p1', owner: 'edition:p1', author: { name: 'Person 1', email: 'p1@example.test' } }), token: async () => undefined, grantCredential: async () => undefined, grantToken: async () => undefined, noCredentialMessage: () => 'No credential.', signInOptions: async () => [], configured: async () => true, signOut: async () => {} };
const configSource: WorkspaceConfigSource = {
  mode: 'remote',
  settings: async () => {
    const settings = workspaceSettings([{ type: 'github', repository: 'owner/site', branch: 'main' }, edition]);
    return { ...settings, members: [{ ...settings.members[1], default: true }] };
  },
};
const checkIn = () => fetch('/api/live/checkin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ notebookId: notebook, path: FILE }) });
const FILE = 'notes/life/a.md', BODY = 'First paragraph.\n\nSecond paragraph.\n\nThird paragraph.\n';
const OLD = '2026-11-01T08:00:00.000Z';

let root: string, server: Server, live: BuiltinFixture, files: MemoryFiles;
const start = async (text: string) => {
  files = new Map([['.mygitnotes.yaml', manifest], [FILE, text]]);
  live = builtinFixture({ files, appUrl: 'http://localhost' });
  server = createServer(createApp(root, { configSource, recordStore: createRecordStore(root), remoteCache: undefined, workspaceChoices: null, identity, editionSources: memoryEditionSources({ repositories: new Map([['p1/notes', files]]), mayWrite: () => true }), liveNotes: live.liveNotes }));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const reach = globalThis.fetch, base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => reach(url.startsWith('/') ? base + url : url, init));
};
beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mygitnotes-live-two-devices-')));
  for (const [key, value] of Object.entries({ SESSION_SECRET: 's'.repeat(64), UPSTASH_REDIS_REST_URL: '', REDIS_URL: '', KV_REST_API_URL: '', MYGITNOTES_STORAGE: '', APP_URL: 'http://localhost', VERCEL: '', MYGITNOTES_PRODUCT_REPOSITORY: '', MYGITNOTES_SOURCE: 'github', MYGITNOTES_LIVE_IDLE_CHECKIN: 'off', MYGITNOTES_LIVE_CHECKIN_AT: 'off' })) vi.stubEnv(key, value);
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await new Promise(resolve => server.close(resolve));
  await shutdownFixtures();
  fs.rmSync(root, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

/** What Git holds, as a page read it before it went offline. */
const read = async (): Promise<NoteItem> => {
  const { content, metadata, title } = parseNoteFile(files.get(FILE)!, FILE);
  const source = await live.liveNotes.service.open(repository);
  return { id: FILE, path: FILE, notebookId: notebook, title, tags: [], content, metadata, revision: (await source.getSnapshot()).sha };
};
/** A device comes back online with what it typed on `base`. */
const handOver = async (base: NoteItem, was: string, now: string) => {
  await new Promise(resolve => setTimeout(resolve, 3));
  return handOverDraft({ note: { ...base, content: base.content.replace(was, now) }, base }, { scope: 'edition:hosted:p1/notes@main', notebookRoot: 'notes/life' });
};
const liveText = async () => {
  const calls = live.liveNotes.person(person(1)), [{ id }] = await calls.checkouts(repository);
  return (await calls.read(repository, id)).content;
};
/** The note's metadata as the app reads it: a block it cannot read has none, and lies in the body. */
const readable = (text: string) => {
  const { metadata, content, extra } = parseNoteFile(text, FILE);
  expect(extra.frontmatterInvalid).toBeUndefined();
  expect(content).not.toMatch(/^(---|updated:)/m);
  expect(text.match(/^updated:/gm)).toHaveLength(1);
  return { metadata, content };
};

describe('two devices', () => {
  const notes = { 'without `updated`': '---\ntitle: A\n---\n', 'without any frontmatter': '', 'with `tags: [team]`': '---\ntitle: A\ntags: [team]\n---\n', 'with `updated`': `---\ntitle: A\nupdated: ${OLD}\nstatus: inbox\n---\n\n` };

  it.each(Object.entries(notes))('land both where they changed different paragraphs of a note %s, and the check-in commits a note that can be read', async (_, block) => {
    await start(block + BODY);
    const base = await read(), before = new Date().toISOString();
    await expect(handOver(base, 'First', 'FIRST')).resolves.toEqual({ kind: 'applied' });
    const first = readable(await liveText()).metadata;
    await expect(handOver(base, 'Third', 'THIRD')).resolves.toEqual({ kind: 'applied' });
    expect((await checkIn()).status).toBe(200);
    const { metadata, content } = readable(files.get(FILE)!);
    expect(content).toBe(BODY.replace('First', 'FIRST').replace('Third', 'THIRD'));
    expect(metadata).toEqual({ ...base.metadata, updated: expect.any(String) });
    expect(String(first.updated) >= before && String(metadata.updated) > String(first.updated)).toBe(true);
    // In its place, and as bare as it was.
    if (block.includes(OLD)) expect(files.get(FILE)).toContain(`title: A\nupdated: ${String(metadata.updated)}\nstatus: inbox\n---\n`);
  });

  it('conflict where they changed one sentence of a note with `updated`, and the live note stays as it was', async () => {
    await start(notes['with `updated`'] + BODY);
    const base = await read();
    await handOver(base, 'Second', 'One device’s');
    const before = await liveText();
    await expect(handOver(base, 'Second', 'Another’s')).resolves.toEqual({ kind: 'conflict' });
    expect(await liveText()).toBe(before);
  });

  it.each(Object.entries(notes))('change nothing where one sends its draft of a note %s again', async (_, block) => {
    await start(block + BODY);
    const base = await read();
    await handOver(base, 'First', 'FIRST');
    const before = await liveText();
    await expect(handOver(base, 'First', 'FIRST')).resolves.toEqual({ kind: 'applied' });
    expect(await liveText()).toBe(before);
    readable(before);
  });

  // P5R3-F001, P5R3-F002
  it('land the repair of an `updated` line that broke the frontmatter', async () => {
    await start(`---\ntitle: A\nupdated: "${OLD}\n---\n\n${BODY}`);
    await expect(handOver(await read(), `${OLD}\n`, `${OLD}"\n`)).resolves.toEqual({ kind: 'applied' });
    expect(readable(await liveText()).metadata).toMatchObject({ title: 'A' });
  });
  it('leave a note that begins with a rule whole where the other device added a second one', async () => {
    const ruled = `---\n${BODY}`;
    await start(ruled);
    const base = await read();
    await handOver(base, 'Third paragraph.\n', 'Third paragraph.\n\n---\nFourth paragraph.\n');
    await handOver(base, 'First', 'FIRST');
    const { metadata, content, extra } = parseNoteFile(await liveText(), FILE);
    expect(extra.frontmatterInvalid).toBeUndefined();
    expect(metadata).toEqual({ updated: expect.any(String) });
    expect(content).toBe(`---\n${BODY.replace('First', 'FIRST')}\n---\nFourth paragraph.\n`);
  });
});
