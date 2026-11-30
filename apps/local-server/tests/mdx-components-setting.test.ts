import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import type { WorkspaceConfigSource } from '@mygitnotes/core';
import { createApp } from '../src/app.js';
import { mdxComponentsSetting } from '../src/mdx-components-setting.js';
import { workspaceSettings } from './workspace-settings.js';

describe('mdxComponentsSetting', () => {
  const plain = { visitorChoice: false, edition: false };
  it('is on by default in a local workspace and off by default on a remote deployment', () => {
    expect(mdxComponentsSetting({}, { local: true, ...plain })).toBe(true);
    expect(mdxComponentsSetting({}, { local: false, ...plain })).toBe(false);
    expect(mdxComponentsSetting({ MYGITNOTES_MDX_COMPONENTS: '' }, { local: true, ...plain })).toBe(true);
  });
  it('honours on and off', () => {
    expect(mdxComponentsSetting({ MYGITNOTES_MDX_COMPONENTS: 'on' }, { local: false, ...plain })).toBe(true);
    expect(mdxComponentsSetting({ MYGITNOTES_MDX_COMPONENTS: 'off' }, { local: true, ...plain })).toBe(false);
  });
  it('stops the server on any other value', () => {
    for (const value of ['yes', 'true', 'ON', '1']) expect(() => mdxComponentsSetting({ MYGITNOTES_MDX_COMPONENTS: value }, { local: true, ...plain })).toThrow(/MYGITNOTES_MDX_COMPONENTS/);
  });
  it('refuses on where readers bring their own repositories', () => {
    expect(() => mdxComponentsSetting({ MYGITNOTES_MDX_COMPONENTS: 'on' }, { local: false, visitorChoice: true, edition: false })).toThrow(/cannot turn them on/);
    expect(() => mdxComponentsSetting({ MYGITNOTES_MDX_COMPONENTS: 'on' }, { local: false, visitorChoice: false, edition: true })).toThrow(/cannot turn them on/);
    expect(mdxComponentsSetting({}, { local: false, visitorChoice: true, edition: true })).toBe(false);
    expect(mdxComponentsSetting({ MYGITNOTES_MDX_COMPONENTS: 'off' }, { local: false, visitorChoice: true, edition: true })).toBe(false);
  });
  it('defaults to off in a local workspace an edition composes or whose visitors choose, and refuses only an explicit on there', () => {
    expect(mdxComponentsSetting({}, { local: true, visitorChoice: false, edition: true })).toBe(false);
    expect(mdxComponentsSetting({}, { local: true, visitorChoice: true, edition: false })).toBe(false);
    expect(() => mdxComponentsSetting({ MYGITNOTES_MDX_COMPONENTS: 'on' }, { local: true, visitorChoice: false, edition: true })).toThrow(/cannot turn them on/);
  });
});

let root: string, server: Server | undefined, base: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'mygitnotes-mdx-switch-'));
  for (const [key, value] of Object.entries({ SESSION_SECRET: 's'.repeat(64), APP_URL: '', VERCEL: '', UPSTASH_REDIS_REST_URL: '', REDIS_URL: '', KV_REST_API_URL: '', MYGITNOTES_PRODUCT_REPOSITORY: '', MYGITNOTES_MDX_COMPONENTS: '' })) vi.stubEnv(key, value);
});
afterEach(async () => {
  if (server) await new Promise<void>(resolve => server!.close(() => resolve()));
  server = undefined;
  fs.rmSync(root, { recursive: true, force: true });
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const remoteSource: WorkspaceConfigSource = { mode: 'remote', settings: async () => workspaceSettings([{ type: 'github', repository: 'owner/notes', branch: 'main' }]) };

describe('createApp', () => {
  it('refuses to start with the switch on for an edition or a deployment without workspace choices', () => {
    vi.stubEnv('MYGITNOTES_MDX_COMPONENTS', 'on');
    expect(() => createApp(root, { configSource: remoteSource, remoteCache: undefined, editionSources: {} as never })).toThrow(/cannot turn them on/);
    expect(() => createApp(root, { configSource: remoteSource, remoteCache: undefined, workspaceChoices: null })).toThrow(/cannot turn them on/);
  });
  it('refuses to start with the switch on where visitors choose their repository', () => {
    vi.stubEnv('MYGITNOTES_MDX_COMPONENTS', 'on');
    vi.stubEnv('MYGITNOTES_REPOSITORY', '');
    vi.stubEnv('GITHUB_NOTES_REPOSITORY', '');
    vi.stubEnv('MYGITNOTES_SOURCE', 'github');
    expect(() => createApp(root, { remoteCache: undefined })).toThrow(/cannot turn them on/);
  });
  it('refuses to start with an unknown value', () => {
    vi.stubEnv('MYGITNOTES_MDX_COMPONENTS', 'maybe');
    expect(() => createApp(root, { configSource: remoteSource, remoteCache: undefined })).toThrow(/MYGITNOTES_MDX_COMPONENTS/);
  });
});

async function listen(configSource: WorkspaceConfigSource) {
  server = createServer(createApp(root, { configSource, remoteCache: undefined }));
  await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number; }).port}`;
}

/** A local workspace whose manifest and note both name `mdxComponents`, which must change nothing. */
function localWorkspace(): WorkspaceConfigSource {
  execFileSync('git', ['init', '-b', 'main', root], { stdio: 'pipe' });
  fs.mkdirSync(path.join(root, 'notes/ex'), { recursive: true });
  fs.writeFileSync(path.join(root, '.mygitnotes.yaml'), 'schema_version: 4\nworkspace:\n  title: Example\n  default_notebook: ex\n  mdxComponents: true\nnotebooks:\n  - id: ex\n    title: Ex\n    root: notes/ex\n    mdxComponents: true\n');
  fs.writeFileSync(path.join(root, 'notes/ex/a.mdx'), '---\nmdxComponents: true\n---\n# A\n');
  return { mode: 'local', settings: async () => workspaceSettings([{ type: 'local', path: root }]) };
}

describe('/api/workspace', () => {
  it('carries mdxComponents: true in a local workspace by default', async () => {
    await listen(localWorkspace());
    expect((await fetch(`${base}/api/workspace`).then(response => response.json())).mdxComponents).toBe(true);
  });
  it('leaves mdxComponents out when the switch is off, whatever the repository says', async () => {
    vi.stubEnv('MYGITNOTES_MDX_COMPONENTS', 'off');
    await listen(localWorkspace());
    const answer = await fetch(`${base}/api/workspace`).then(response => response.json());
    expect(answer.repositories).toHaveLength(1);
    expect(answer).not.toHaveProperty('mdxComponents');
  });
  it('carries mdxComponents on a remote deployment only when it is on', async () => {
    const empty: WorkspaceConfigSource = { mode: 'remote', settings: async () => workspaceSettings([]) };
    await listen(empty);
    const off = await fetch(`${base}/api/workspace`);
    expect(off.status).toBe(200);
    expect(await off.json()).not.toHaveProperty('mdxComponents');
    await new Promise<void>(resolve => server!.close(() => resolve()));
    vi.stubEnv('MYGITNOTES_MDX_COMPONENTS', 'on');
    await listen(empty);
    expect((await fetch(`${base}/api/workspace`).then(response => response.json())).mdxComponents).toBe(true);
  });
});
