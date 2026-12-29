import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { openRemoteRepository } from '../src/remote-factory.js';
import { gitlabFixture } from './fixtures/gitlab.js';

const sha = (text: string) => createHash('sha1').update(text).digest('hex');
const old = 'c'.repeat(40);
const oldText = '# Alpha (first draft)\n';

/** The GitLab fixture plus the history endpoints: one earlier commit that held an older `notes/ex/a.md`. */
function historyFixture() {
  const f = gitlabFixture();
  const prefix = 'https://gitlab.example.test/gitlab/api/v4/projects/group%2Fsubgroup%2Fproject';
  const calls: string[] = [];
  const request = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const endpoint = String(input).slice(prefix.length);
    const json = (body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json', ...headers } });
    if (endpoint.startsWith('/repository/commits?')) {
      calls.push(endpoint);
      const page = Number(url.searchParams.get('page'));
      const all = [{ id: f.head, parent_ids: [old], authored_date: '2026-10-07T02:00:00+08:00', author_name: 'Tester', message: 'docs(notes): edit a.md (Agent, 2026-10-07)\n\nAgent-Edit: 2026-10-07\n' }, { id: old, parent_ids: [], authored_date: '2026-10-07T01:00:00+08:00', author_name: 'Tester', message: 'Start\n' }];
      return json(all.slice(page - 1, page), { 'x-next-page': page < all.length ? String(page + 1) : '' });
    }
    if (endpoint === `/repository/commits/${old}`) return json({ id: old, authored_date: '2026-10-07T01:00:00+08:00' });
    if (endpoint.startsWith(`/repository/commits/${old}/diff`)) return json([{ new_path: 'notes/ex/a.md' }, { new_path: 'notes/ex/gone.md', deleted_file: true }]);
    if (endpoint.startsWith('/repository/commits/') && !init?.method) return new Response('{}', { status: 404 });
    if (endpoint.startsWith('/repository/files/') && url.searchParams.get('ref') === old) {
      const file = decodeURIComponent(endpoint.slice('/repository/files/'.length).split('?')[0]);
      return file === 'notes/ex/a.md' ? json({ blob_id: sha(oldText), size: oldText.length }) : new Response('{}', { status: 404 });
    }
    if (endpoint.startsWith(`/repository/blobs/${sha(oldText)}`)) return json({ encoding: 'base64', content: Buffer.from(oldText).toString('base64'), size: oldText.length });
    return f.request(input, init);
  }) as typeof fetch;
  return { f, calls, reader: () => openRemoteRepository({ type: 'gitlab', url: 'https://gitlab.example.test/gitlab', repository: 'group/subgroup/project', branch: 'main' }, 'token', request).reader };
}

it('reads a note’s GitLab history from the snapshot head, page by page, and the note as an older commit held it', async () => {
  const { f, calls, reader } = historyFixture();
  const first = await reader().fileHistory('notes/ex/a.md', 1, 1);
  expect(first.more).toBe(true);
  expect(first.entries).toEqual([{ commit: f.head, parents: [old], date: '2026-10-07T02:00:00+08:00', author: 'Tester', subject: 'docs(notes): edit a.md (Agent, 2026-10-07)', body: 'Agent-Edit: 2026-10-07', path: 'notes/ex/a.md', agent: true }]);
  const second = await reader().fileHistory('notes/ex/a.md', 2, 1);
  expect(second).toMatchObject({ more: false, entries: [{ commit: old, parents: [], agent: false, body: '' }] });
  expect(calls[0]).toContain(`ref_name=${f.head}`);
  expect(await reader().readFileAt(old, 'notes/ex/a.md')).toEqual({ blob: sha(oldText), content: oldText });
  expect(await reader().readFileAt(old, 'notes/ex/missing.md')).toBeUndefined();
  expect(await reader().commitDetails(old)).toEqual({ date: '2026-10-07T01:00:00+08:00', paths: ['notes/ex/a.md'] });
  expect(await reader().commitDetails('d'.repeat(40))).toBeNull();
  await expect(reader().readFileAt('not-a-commit', 'notes/ex/a.md')).rejects.toThrow('Invalid commit');
});

it('follows a note’s GitLab history back through the commit that moved it, from that commit’s parent', async () => {
  const f = gitlabFixture();
  const prefix = 'https://gitlab.example.test/gitlab/api/v4/projects/group%2Fsubgroup%2Fproject';
  const move = 'd'.repeat(40), before = 'e'.repeat(40);
  const commit = (id: string, parents: string[], message: string) => ({ id, parent_ids: parents, authored_date: '2026-10-07T01:00:00+08:00', author_name: 'Tester', message });
  const calls: string[] = [];
  const request = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const endpoint = String(input).slice(prefix.length);
    const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json', 'x-next-page': '' } });
    if (endpoint.startsWith('/repository/commits?')) {
      calls.push(endpoint);
      const at = `${url.searchParams.get('path')}@${url.searchParams.get('ref_name')}`;
      if (at === `notes/ex/done/a.md@${f.head}`) return json([commit(f.head, [move], 'Edit'), commit(move, [before], 'Move')]);
      if (at === `notes/ex/a.md@${before}`) return json([commit(before, [], 'Start')]);
      return json([]);
    }
    if (endpoint.startsWith(`/repository/commits/${move}/diff`)) return json([{ old_path: 'notes/ex/other.md', new_path: 'notes/ex/other.md' }, { old_path: 'notes/ex/a.md', new_path: 'notes/ex/done/a.md', renamed_file: true }]);
    if (endpoint.startsWith(`/repository/commits/${before}/diff`)) return json([{ old_path: 'notes/ex/a.md', new_path: 'notes/ex/a.md', new_file: true }]);
    return f.request(input, init);
  }) as typeof fetch;
  const reader = openRemoteRepository({ type: 'gitlab', url: 'https://gitlab.example.test/gitlab', repository: 'group/subgroup/project', branch: 'main' }, 'token', request).reader;
  const { entries, more } = await reader.fileHistory('notes/ex/done/a.md', 1, 50);
  expect(entries.map(entry => [entry.commit, entry.path, entry.subject])).toEqual([[f.head, 'notes/ex/done/a.md', 'Edit'], [move, 'notes/ex/done/a.md', 'Move'], [before, 'notes/ex/a.md', 'Start']]);
  expect(more).toBe(false);
  expect(calls[1]).toContain(`ref_name=${before}`);
});

it('asks GitLab about a move once per commit, and not at all when a check-in reads a note’s newest commit', async () => {
  const f = gitlabFixture();
  const prefix = 'https://gitlab.example.test/gitlab/api/v4/projects/group%2Fsubgroup%2Fproject';
  const move = 'd'.repeat(40), before = 'e'.repeat(40);
  const commit = (id: string, parents: string[], message: string) => ({ id, parent_ids: parents, authored_date: '2026-10-07T01:00:00+08:00', author_name: 'Tester', message });
  const diffs: string[] = [];
  const request = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const endpoint = String(input).slice(prefix.length);
    const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json', 'x-next-page': '' } });
    if (endpoint.startsWith('/repository/commits?')) {
      const at = `${url.searchParams.get('path')}@${url.searchParams.get('ref_name')}`;
      if (at === `notes/ex/done/a.md@${f.head}`) return json([commit(f.head, [move], 'Edit'), commit(move, [before], 'Move')]);
      if (at === `notes/ex/a.md@${before}`) return json([commit(before, [], 'Start')]);
      if (at === `notes/ex/new.md@${f.head}`) return json([commit(f.head, [move], 'Add')]);
      return json([]);
    }
    if (endpoint.startsWith('/repository/commits/') && endpoint.includes('/diff')) diffs.push(endpoint);
    if (endpoint.startsWith(`/repository/commits/${move}/diff`)) return json([{ old_path: 'notes/ex/a.md', new_path: 'notes/ex/done/a.md', renamed_file: true }]);
    if (endpoint.startsWith(`/repository/commits/${f.head}/diff`)) return json([{ old_path: 'notes/ex/new.md', new_path: 'notes/ex/new.md', new_file: true }]);
    return f.request(input, init);
  }) as typeof fetch;
  const reader = () => openRemoteRepository({ type: 'gitlab', url: 'https://gitlab.example.test/gitlab', repository: 'group/subgroup/project', branch: 'main' }, 'token', request).reader;
  expect((await reader().fileHistory('notes/ex/new.md', 1, 1)).entries.map(entry => entry.commit)).toEqual([f.head]);
  expect(diffs).toEqual([]);
  for (let read = 0; read < 2; read++) expect((await reader().fileHistory('notes/ex/done/a.md', 1, 50)).entries.map(entry => entry.path)).toEqual(['notes/ex/done/a.md', 'notes/ex/done/a.md', 'notes/ex/a.md']);
  expect(diffs).toHaveLength(1);
});

it('tells an earlier file of the same path from the note itself by what each GitLab commit and its parents hold', async () => {
  const f = gitlabFixture();
  const site = 'https://gitlab.example.test/gitlab', id = (name: string) => createHash('sha1').update(name).digest('hex');
  const commit = (name: string, ...parents: string[]) => ({ id: name === 'head' ? f.head : id(name), parent_ids: parents.map(id), authored_date: '2026-10-07T01:00:00+08:00', author_name: 'Tester', message: `${name}\n` });
  const listings: Record<string, ReturnType<typeof commit>[]> = {
    // Added again after an earlier file was removed.
    'notes/ex/a.md': [commit('edit', 'add'), commit('add', 'between'), commit('remove', 'first'), commit('first')],
    // One branch removed the note, the other edited it, and the merge kept it.
    'notes/ex/merged.md': [commit('merge', 'main', 'side'), commit('side', 'base'), commit('main', 'base'), commit('base')],
  };
  const without = new Set(['between', 'remove', 'side'].map(id));
  let graphql: 'ok' | 'down' = 'ok', asked = 0;
  const request = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    if (String(input) === `${site}/api/graphql`) {
      if (graphql === 'down') return new Response('{}', { status: 503 });
      const { variables } = JSON.parse(String(init?.body));
      const refs = Object.keys(variables).filter(key => /^r\d+$/.test(key));
      asked += 1;
      // GitLab refuses a query about twenty commits as too complex.
      if (refs.length >= 20) return new Response(JSON.stringify({ errors: [{ message: 'Query has complexity of 202, which exceeds max complexity of 200' }] }));
      return new Response(JSON.stringify({ data: { project: { repository: Object.fromEntries(refs.map(key => [key.replace('r', 'c'), { nodes: without.has(variables[key]) ? [] : [{ oid: 'e'.repeat(40) }] }])) } } }));
    }
    if (url.pathname.endsWith('/repository/commits')) {
      const all = listings[url.searchParams.get('path')!] ?? [], size = Number(url.searchParams.get('per_page')), page = Number(url.searchParams.get('page'));
      return new Response(JSON.stringify(all.slice((page - 1) * size, page * size)), { headers: { 'x-next-page': page * size < all.length ? String(page + 1) : '' } });
    }
    if (url.pathname.includes('/diff')) return new Response('[]');
    return f.request(input, init);
  }) as typeof fetch;
  // Each read is a reader that remembers nothing of the ones before.
  const history = async (file: string, page = 1, perPage = 50) => {
    const { entries, more } = await openRemoteRepository({ type: 'gitlab', url: site, repository: 'group/subgroup/project', branch: 'main' }, 'token', ((input, init) => request(input, init)) as typeof fetch).reader.fileHistory(file, page, perPage);
    return [entries.map(entry => entry.subject), more];
  };
  expect(await history('notes/ex/a.md')).toEqual([['edit', 'add'], false]);
  // A full page answers `more` without reading on; the page after it finds the end.
  expect(await history('notes/ex/a.md', 2, 1)).toEqual([['add'], true]);
  expect(await history('notes/ex/a.md', 3, 1)).toEqual([[], false]);
  expect(await history('notes/ex/merged.md')).toEqual([['merge', 'side', 'main', 'base'], false]);
  // A check-in asks for the newest commit alone, which needs no such question.
  asked = 0;
  expect(await history('notes/ex/a.md', 1, 1)).toEqual([['edit'], true]);
  expect(asked).toBe(0);
  listings['notes/ex/long.md'] = Array.from({ length: 40 }, (_, index) => commit(`long ${index}`, `long ${index + 1}`));
  expect((await history('notes/ex/long.md'))[0]).toHaveLength(40);
  // Without an answer the commits stay as GitLab lists them.
  graphql = 'down';
  expect(await history('notes/ex/a.md')).toEqual([['edit', 'add', 'remove', 'first'], false]);
});
