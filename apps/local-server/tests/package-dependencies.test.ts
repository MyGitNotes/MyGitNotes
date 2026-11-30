import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import { assetHash, deriveAlias, GitHubSource, notebookKey } from '@mygitnotes/core';
import { createApp } from '../src/app.js';

vi.mock('../src/auth.js', async original => ({ ...await original<typeof import('../src/auth.js')>(), authToken: async () => 'fixture-token' }));

const COMPONENT = 'blog/src/content/posts/_components/ground/GroundFigure.tsx';
const MANIFEST = 'schema_version: 4\nworkspace:\n  title: Blog\n  default_notebook: posts\nnotebooks:\n  - id: posts\n    title: Posts\n    root: blog/src/content/posts\n  - id: other\n    title: Other\n    root: notes/other\n';
/** The blog's package.json: dependency maps among fields the route must never answer. */
const BLOG_PACKAGE = JSON.stringify({ name: 'blog', private: true, scripts: { deploy: 'rsync -a dist/ host:/srv' }, repository: 'git@example.com:me/blog.git', dependencies: { 'logic-atlas': '0.27.0', odd: 5, nested: { a: 1 } }, peerDependencies: { react: '^19.0.0' }, devDependencies: { vite: '^8.0.0' }, optionalDependencies: { fsevents: '*' }, overrides: { x: '1' } });
const ROOT_PACKAGE = JSON.stringify({ name: 'repo', workspaces: ['blog'], dependencies: { prettier: '3.6.0' }, devDependencies: 'not a map' });

let outer: string, root: string, server: Server | undefined, base: string;
const write = (file: string, content: string) => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), content);
};
const nb = (id: string) => notebookKey(deriveAlias(root, new Set()), id);
const ask = (notebookId: string, file: string) => fetch(`${base}/api/files/package-dependencies?${new URLSearchParams({ notebookId, path: file })}`);

async function listen() {
  server = createServer(createApp(root));
  await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number; }).port}`;
}

beforeEach(() => {
  // The repository sits inside another folder with its own package.json, which the walk must never reach.
  outer = fs.mkdtempSync(path.join(os.tmpdir(), 'mygitnotes-deps-'));
  fs.writeFileSync(path.join(outer, 'package.json'), JSON.stringify({ dependencies: { above: '1.0.0' } }));
  root = path.join(outer, 'repo');
  fs.mkdirSync(root);
  vi.stubEnv('MYGITNOTES_SOURCE', 'local');
  vi.stubEnv('MYGITNOTES_LOCAL_PATH', root);
  vi.stubEnv('VERCEL', '');
  vi.stubEnv('APP_URL', '');
  vi.stubEnv('MYGITNOTES_MDX_COMPONENTS', '');
  execFileSync('git', ['init', '-b', 'main', root], { stdio: 'pipe' });
  write('.mygitnotes.yaml', MANIFEST);
  write('package.json', ROOT_PACKAGE);
  write('blog/package.json', BLOG_PACKAGE);
  write(COMPONENT, 'export default () => null;\n');
  write('blog/src/content/posts/hello.mdx', '# Hello\n');
  write('notes/other/Other.tsx', 'export default () => null;\n');
});
afterEach(async () => {
  if (server) await new Promise<void>(resolve => server!.close(() => resolve()));
  server = undefined;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  fs.rmSync(outer, { recursive: true, force: true });
});

describe('/api/files/package-dependencies', () => {
  it("answers only the dependency maps of each package.json from the component's folder up to the repository root, nearest first", async () => {
    await listen();
    const response = await ask(nb('posts'), COMPONENT);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ packages: [{ path: 'blog/package.json', dependencies: { 'logic-atlas': '0.27.0' }, peerDependencies: { react: '^19.0.0' }, devDependencies: { vite: '^8.0.0' } }, { path: 'package.json', dependencies: { prettier: '3.6.0' } }] });
  });

  it('says a package.json that is not JSON without quoting it, and skips one that is a symlink', async () => {
    write('blog/src/content/posts/_components/package.json', '{ "dependencies": { "secret-token-abc": ');
    fs.symlinkSync(path.join(outer, 'package.json'), path.join(root, 'blog/src/package.json'));
    await listen();
    const answer = await ask(nb('posts'), COMPONENT).then(response => response.json());
    expect(answer.packages.map((entry: { path: string; }) => entry.path)).toEqual(['blog/src/content/posts/_components/package.json', 'blog/package.json', 'package.json']);
    expect(answer.packages[0]).toEqual({ path: 'blog/src/content/posts/_components/package.json', error: 'invalid-json' });
    expect(JSON.stringify(answer)).not.toContain('secret-token-abc');
    expect(JSON.stringify(answer)).not.toContain('above');
  });

  it('is not there when the deployment has components off', async () => {
    vi.stubEnv('MYGITNOTES_MDX_COMPONENTS', 'off');
    await listen();
    expect((await ask(nb('posts'), COMPONENT)).status).toBe(404);
  });

  it('answers nothing for a notebook the request cannot open, or a component file outside the notebook it names', async () => {
    await listen();
    const unknown = await ask(notebookKey('elsewhere', 'posts'), COMPONENT);
    expect(unknown.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(await unknown.json())).not.toContain('logic-atlas');
    const other = await ask(nb('posts'), 'notes/other/Other.tsx');
    expect(other.status).toBe(403);
    expect(JSON.stringify(await other.json())).not.toContain('prettier');
  });

  it('refuses a path that is not a component file inside the notebook', async () => {
    await listen();
    for (const file of ['../package.json', 'blog/src/content/posts/../../package.json', '/etc/passwd.tsx', 'blog/src/content/posts/hello.mdx', 'blog/src/content/posts/./_components/X.tsx', 'blog/src/content/posts//X.tsx', 'blog\\src\\content\\posts\\X.tsx', '']) {
      const response = await ask(nb('posts'), file);
      expect(response.status, file).toBeGreaterThanOrEqual(400);
      expect(response.status, file).toBeLessThan(500);
    }
  });
});

describe('/api/files/package-dependencies on a hosted repository', () => {
  it('reads the package.json files above the notebook root from the branch head', async () => {
    const files = new Map([['.mygitnotes.yaml', Buffer.from(MANIFEST)], ['package.json', Buffer.from(ROOT_PACKAGE)], ['blog/package.json', Buffer.from(BLOG_PACKAGE)], [COMPONENT, Buffer.from('export default () => null;\n')]]);
    const prototype = GitHubSource.prototype as any;
    vi.spyOn(prototype, 'loadSnapshot').mockImplementation(async () => {
      const dirs = new Set<string>();
      for (const file of files.keys()) for (let parts = file.split('/'), i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join('/'));
      return { sha: 'one', treeSha: 'one', info: { private: true, permissions: { push: true }, default_branch: 'main' }, entries: [...[...dirs].map(entry => ({ path: entry, type: 'tree', mode: '040000', sha: entry })), ...[...files].map(([entry, bytes]) => ({ path: entry, type: 'blob', mode: '100644', sha: assetHash(bytes), size: bytes.length }))] };
    });
    vi.spyOn(prototype, 'readBlob').mockImplementation(async (...args: unknown[]) => [...files.values()].find(bytes => assetHash(bytes) === args[0])!);
    vi.stubEnv('MYGITNOTES_SOURCE', 'github');
    vi.stubEnv('MYGITNOTES_REPOSITORY', 'example/notes');
    vi.stubEnv('MYGITNOTES_BRANCH', 'main');
    vi.stubEnv('MYGITNOTES_MDX_COMPONENTS', 'on');
    server = createServer(createApp(outer));
    await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as { port: number; }).port}`;
    const response = await ask(notebookKey('notes', 'posts'), COMPONENT);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ packages: [{ path: 'blog/package.json', dependencies: { 'logic-atlas': '0.27.0' }, peerDependencies: { react: '^19.0.0' }, devDependencies: { vite: '^8.0.0' } }, { path: 'package.json', dependencies: { prettier: '3.6.0' } }] });
  });
});
