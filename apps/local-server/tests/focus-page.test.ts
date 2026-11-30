import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createServer, type Server } from 'node:http';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { FOCUS_PAGE_FILE } from '@mygitnotes/core';
import { deriveAlias, notebookKey } from '@mygitnotes/core';

let root: string, server: Server, base: string, url: string;
/** The key of a home-repository notebook; a local worktree's alias is its directory's name. */
const nb = (id: string) => notebookKey(deriveAlias(root, new Set()), id);
const pane = (id: string, ...paths: string[]) => ({ kind: 'pane', id, tabs: paths.map(path => ({ kind: 'note', path })) });
/** The Focus a division gives: stored as a version 1 file, and answered as the tree. */
const majorLeft = () => ({ kind: 'split', id: 'major-left', orientation: 'horizontal', children: [pane('p1', 'notes/a/guide.md'), { kind: 'split', id: 'major-left-1', orientation: 'vertical', children: [pane('p2', 'notes/a/reading.compilation.yml'), pane('p3')] }] });
/** A shape no division gives, which only a version 2 file can hold. */
const stackedLeft = () => ({ kind: 'split', id: 'stack', orientation: 'vertical', children: [pane('top', 'notes/a/guide.md'), { kind: 'split', id: 'stack-1', orientation: 'horizontal', children: [pane('bottom-left'), pane('bottom-middle'), pane('bottom-right')] }] });
/** As the API names it: the notebook by key, the layout as a tree. The file keeps the local id. */
const storedPage = { version: 2, focuses: [{ id: 'weekly', notebookId: 'a', name: '週報', root: majorLeft() }] };
let page: typeof storedPage;
beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'focus-yaml-'));
  execFileSync('git', ['init', '-b', 'main', root], { stdio: 'pipe' });
  await writeFile(path.join(root, '.github-notes.yaml'), 'schema_version: 1\nworkspace:\n  title: Test\n  default_notebook: a\nnotebooks:\n  - id: a\n    title: A\n    root: notes/a\n  - id: b\n    title: B\n    root: notes/b\n');
  for (const [key, value] of Object.entries({ GITHUB_NOTES_SOURCE: 'local', GITHUB_NOTES_LOCAL_PATH: root, VERCEL: '', APP_URL: '' })) vi.stubEnv(key, value);
  server = createServer(createApp(root));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number; }).port}/api`;
  url = `${base}/focus-page`;
  page = { ...storedPage, focuses: storedPage.focuses.map(focus => ({ ...focus, notebookId: nb(focus.notebookId) })) };
});
afterEach(async () => {
  if (server) await new Promise<void>(resolve => server.close(() => resolve()));
  if (root) await rm(root, { recursive: true, force: true });
  vi.unstubAllEnvs();
});
const put = (value: unknown, revision = 'missing') => fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ page: value, revision }) });

it('persists named Focus YAML, rejects stale or invalid writes and joins Git review', async () => {
  expect(await fetch(url).then(r => r.json())).toMatchObject({ page: { version: 2, focuses: [] }, writable: true, revision: 'missing', path: FOCUS_PAGE_FILE });
  const saved = await put(page);
  expect(saved.status).toBe(200);
  const record = await saved.json();
  expect(record.page).toEqual(page);
  expect(await readFile(path.join(root, FOCUS_PAGE_FILE), 'utf8')).toContain('name: 週報');
  // The file keeps the local id; only the API names the notebook by key.
  expect(await readFile(path.join(root, FOCUS_PAGE_FILE), 'utf8')).toContain('notebookId: a\n');
  // Every Focus is a division, so the file is still one a deployment that only knows version 1 reads.
  expect(await readFile(path.join(root, FOCUS_PAGE_FILE), 'utf8')).toMatch(/^version: 1\n/);
  expect(await readFile(path.join(root, FOCUS_PAGE_FILE), 'utf8')).toContain('division: major-left\n');
  expect((await put({ version: 2, focuses: [] })).status).toBe(409);
  const duplicate = { ...page, focuses: [page.focuses[0], { ...page.focuses[0], id: 'copy' }] };
  expect((await put(duplicate, record.revision)).status).toBe(400);
  const repeatedId = { ...page, focuses: [{ ...page.focuses[0], root: { ...majorLeft(), children: [pane('p1'), pane('p1')] } }] };
  expect((await put(repeatedId, record.revision)).status).toBe(400);
  expect((await put({ ...page, version: 1 }, record.revision)).status).toBe(400);
  const competing = await Promise.all(['first', 'second'].map(name => put({ ...page, focuses: [{ ...page.focuses[0], name }] }, record.revision)));
  expect(competing.map(response => response.status).sort()).toEqual([200, 409]);
  const diff = await fetch(`${base}/git/diff?path=${FOCUS_PAGE_FILE}`);
  expect(diff.status).toBe(200);
  expect((await diff.json()).diff).toContain(`+++ ${FOCUS_PAGE_FILE}`);
  const changes = await fetch(`${base}/git/changes`).then(r => r.json());
  expect(changes.changes).toContainEqual(expect.objectContaining({ path: FOCUS_PAGE_FILE, available: true }));
});
it('answers a stored version 1 file as the tree of its division, and writes a shape no division gives as version 2', async () => {
  await writeFile(path.join(root, FOCUS_PAGE_FILE), 'version: 1\nfocuses:\n  - id: weekly\n    notebookId: a\n    name: 週報\n    division: major-left\n    panes:\n      - tabs:\n          - kind: note\n            path: notes/a/guide.md\n      - tabs:\n          - kind: note\n            path: notes/a/reading.compilation.yml\n      - tabs: []\n');
  const loaded = await fetch(url).then(r => r.json());
  expect(loaded.page).toEqual(page);
  const split = { ...page, focuses: [{ ...page.focuses[0], root: stackedLeft() }] };
  expect((await put(split, loaded.revision)).status).toBe(200);
  expect(await readFile(path.join(root, FOCUS_PAGE_FILE), 'utf8')).toMatch(/^version: 2\n/);
  expect((await fetch(url).then(r => r.json())).page).toEqual(split);
});
it('names a Focus file saved by a newer app instead of reporting it as invalid', async () => {
  await writeFile(path.join(root, FOCUS_PAGE_FILE), 'version: 4\nfocuses: []\n');
  const response = await fetch(url);
  expect(response.status).toBe(422);
  expect((await response.json()).error).toMatch(/saved by a newer MyGitNotes.*update this deployment/);
});
it('protects Core, rejects symlink targets and reports invalid YAML without replacing it', async () => {
  execFileSync('git', ['symbolic-ref', 'HEAD', 'refs/heads/core'], { cwd: root });
  expect((await put(page)).status).toBe(403);
  execFileSync('git', ['symbolic-ref', 'HEAD', 'refs/heads/main'], { cwd: root });
  await symlink('.github-notes.yaml', path.join(root, FOCUS_PAGE_FILE));
  expect((await fetch(url)).status).toBe(403);
  expect((await put(page)).status).toBe(403);
  await rm(path.join(root, FOCUS_PAGE_FILE));
  await writeFile(path.join(root, FOCUS_PAGE_FILE), 'version: nope\n');
  expect((await fetch(url)).status).toBe(422);
  expect(await readFile(path.join(root, FOCUS_PAGE_FILE), 'utf8')).toBe('version: nope\n');
});
it('rewrites Focus tabs when the file manager moves a note', async () => {
  await mkdir(path.join(root, 'notes/a/one'), { recursive: true });
  await writeFile(path.join(root, 'notes/a/guide.md'), '# Guide\n');
  execFileSync('git', ['add', '.'], { cwd: root });
  execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-m', 'fixture'], { cwd: root, stdio: 'pipe' });
  expect((await put(page)).status).toBe(200);
  const { revision } = await fetch(`${base}/files?notebookId=${nb('a')}`).then(r => r.json());
  const moved = await fetch(`${base}/files`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision, command: { kind: 'move', notebookId: nb('a'), path: 'notes/a/guide.md', destination: 'notes/a/one/guide.md' } }) });
  expect(moved.status).toBe(200);
  const stored = await fetch(url).then(r => r.json());
  expect(stored.page.focuses[0].root.children[0].tabs).toEqual([{ kind: 'note', path: 'notes/a/one/guide.md' }]);
  // The file is still version 1, and the move rewrote the path in it.
  expect(await readFile(path.join(root, FOCUS_PAGE_FILE), 'utf8')).toContain('path: notes/a/one/guide.md');
});
it('rejects tabs outside the Focus notebook and hides them in a stored file', async () => {
  const outside = (tab: unknown) => ({ version: 2, focuses: [{ id: 'f', notebookId: nb('a'), name: 'F', root: { kind: 'pane', id: 'p1', tabs: [tab] } }] });
  expect((await put(outside({ kind: 'note', path: 'notes/b/outside.md' }))).status).toBe(400);
  expect((await put(outside({ kind: 'note', path: 'notes/b/theirs.compilation.yml' }))).status).toBe(400);
  expect((await put(outside({ kind: 'lane', id: 'row' }))).status).toBe(400);
  expect(await readFile(path.join(root, FOCUS_PAGE_FILE), 'utf8').catch(() => null)).toBeNull();
  expect((await put(outside({ kind: 'note', path: 'notes/a/inside.md' }))).status).toBe(200);
  await writeFile(path.join(root, FOCUS_PAGE_FILE), 'version: 1\nfocuses:\n  - id: f\n    notebookId: a\n    name: F\n    division: single\n    panes:\n      - tabs:\n          - kind: note\n            path: notes/a/inside.md\n          - kind: note\n            path: notes/b/outside.md\n');
  const stored = await fetch(url).then(r => r.json());
  expect(stored.page.focuses[0].root.tabs).toEqual([{ kind: 'note', path: 'notes/a/inside.md' }]);
  expect((await put(stored.page, stored.revision)).status).toBe(200);
});

// Spec 2026-11-29-focus-compilation slice 26: the one-click conversion of the old Focus file into named Focus files.
const convertUrl = () => `${url}/convert`;
const convert = (body: Record<string, unknown>) => fetch(convertUrl(), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const oldFile = 'version: 3\nfocuses:\n  - id: weekly\n    notebookId: a\n    name: 週報\n    root:\n      kind: split\n      id: s1\n      orientation: horizontal\n      children:\n        - { kind: pane, id: p1, size: 40, tabs: [{ kind: note, path: notes/a/guide.md }, { kind: note, path: notes/a/reading.compilation.yml }] }\n        - { kind: pane, id: p2, size: 60, tabs: [{ kind: note, path: notes/a/guide.md }] }\n  - id: taken\n    notebookId: b\n    name: Shelf\n    root: { kind: pane, id: p1, tabs: [{ kind: note, path: notes/b/x.md }] }\n';
const exists = (file: string) => readFile(path.join(root, file), 'utf8').then(() => true, () => false);

it('converts every old named Focus into a named Focus file and deletes the Focus file, uncommitted', async () => {
  await mkdir(path.join(root, 'notes/a'), { recursive: true });
  await mkdir(path.join(root, 'notes/b'), { recursive: true });
  // A compilation already uses the id `taken` and the path the second Focus would take.
  await writeFile(path.join(root, 'notes/b/shelf.compilation.yml'), 'version: 1\nid: taken\ntitle: Shelf\narrangement: book\nitems: []\n');
  await writeFile(path.join(root, FOCUS_PAGE_FILE), oldFile);
  const { revision } = await fetch(url).then(r => r.json());
  const response = await convert({ revision });
  expect(response.status).toBe(200);
  const answer = await response.json();
  expect(answer.files).toEqual([{ focusId: 'weekly', id: 'weekly', path: 'notes/a/週報.compilation.yml' }, { focusId: 'taken', id: 'taken-2', path: 'notes/b/shelf-2.compilation.yml' }]);
  expect(answer.removed).toBe(FOCUS_PAGE_FILE);
  expect(await exists(FOCUS_PAGE_FILE)).toBe(false);
  const weekly = await readFile(path.join(root, 'notes/a/週報.compilation.yml'), 'utf8');
  expect(weekly).toMatch(/^version: 1\nid: weekly\ntitle: 週報\narrangement: focus\n/);
  expect(weekly).toContain('path: notes/a/reading.compilation.yml');
  expect(weekly).toContain('size: 40');
  expect(await readFile(path.join(root, 'notes/b/shelf-2.compilation.yml'), 'utf8')).toContain('id: taken-2\n');
  // Nothing is committed: Changes lists the new files and the deletion.
  const changes = await fetch(`${base}/git/changes`).then(r => r.json());
  expect(changes.changes.map((change: { path: string; }) => change.path)).toEqual(expect.arrayContaining(['notes/a/週報.compilation.yml', 'notes/b/shelf-2.compilation.yml']));
  expect(execFileSync('git', ['rev-list', '--all', '--count'], { cwd: root, stdio: 'pipe' }).toString().trim()).toBe('0');
  // The Focus file is gone, so the old Focuses are no longer listed.
  expect((await fetch(url).then(r => r.json())).page.focuses).toEqual([]);
});
it('writes nothing when one target cannot be written, a revision is stale, or the branch is not main', async () => {
  await mkdir(path.join(root, 'notes/a'), { recursive: true });
  await mkdir(path.join(root, 'elsewhere'), { recursive: true });
  // The second Focus's notebook root is a symlink: its file would land outside the worktree.
  await symlink(path.join(root, 'elsewhere'), path.join(root, 'notes/b'));
  await writeFile(path.join(root, FOCUS_PAGE_FILE), oldFile);
  const { revision } = await fetch(url).then(r => r.json());
  const refused = await convert({ revision });
  expect(refused.status).toBe(403);
  expect(await exists('notes/a/週報.compilation.yml')).toBe(false);
  expect(await readFile(path.join(root, FOCUS_PAGE_FILE), 'utf8')).toBe(oldFile);
  await rm(path.join(root, 'notes/b'));
  expect((await convert({ revision: 'stale' })).status).toBe(409);
  expect((await convert({})).status).toBe(400);
  execFileSync('git', ['symbolic-ref', 'HEAD', 'refs/heads/core'], { cwd: root });
  expect((await convert({ revision })).status).toBe(403);
  execFileSync('git', ['symbolic-ref', 'HEAD', 'refs/heads/main'], { cwd: root });
  expect(await exists('notes/a/週報.compilation.yml')).toBe(false);
  expect(await readFile(path.join(root, FOCUS_PAGE_FILE), 'utf8')).toBe(oldFile);
  // With every target writable it converts.
  expect((await convert({ revision })).status).toBe(200);
  expect(await exists('notes/a/週報.compilation.yml')).toBe(true);
  expect(await exists('notes/b/shelf.compilation.yml')).toBe(true);
});
it('answers 404 when there is no Focus file to convert', async () => {
  expect((await convert({ revision: 'missing' })).status).toBe(404);
});
