// @vitest-environment jsdom
import { createElement, type ReactNode } from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { handleNoteQueryError, invalidateNoteQueries, LIVE_REFRESH_MS, noteLookupOptions, notePageOptions, notePathsOptions, resetStaleNoteQueries, scopedRevisions, setNoteQueryScope, settleNoteQueries, useNoteList, useNotePaths, useStaleNoteQueries } from './use-note-queries.js';
import { ApiError } from './api.js';

const REVISION = 'a'.repeat(40);

let client: QueryClient;
let requests: string[];

function page(paths: string[], nextCursor: string | null, total = paths.length) {
  return { revision: REVISION, total, nextCursor, notes: paths.map(path => ({ id: path, path, notebookId: 'life', title: path, tags: [], metadata: {} })) };
}

function stubFetch(answer: (url: string) => unknown) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      requests.push(url);
      const result = answer(url);
      if (result instanceof Response) return result;
      return new Response(JSON.stringify(result), { headers: { 'Content-Type': 'application/json' } });
    }),
  );
}

const wrapper = ({ children }: { children: ReactNode; }) => createElement(QueryClientProvider, { client }, children);

function Rows({ notebookId = 'life' }: { notebookId?: string; }) {
  const result = useNoteList({ notebookId });
  return createElement('div', {}, createElement('p', { 'data-testid': 'rows' }, result.notes.map(note => note.path).join(',')), createElement('button', { onClick: result.loadMore }, 'more'));
}

beforeEach(() => {
  requests = [];
  client = new QueryClient({ queryCache: new QueryCache({ onError: (error, query) => handleNoteQueryError(error, query) }), defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  setNoteQueryScope({ sourceId: 'github:me/notes', revisions: { 'github:me/notes': REVISION }, repositories: {}, drafts: {} });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('sends the repository revisions and asks again when they change', async () => {
  stubFetch(url => page([new URL(url, 'http://test').searchParams.get('revisions')?.includes('b'.repeat(40)) ? 'notes/life/new.md' : 'notes/life/old.md'], null));
  render(createElement(Rows), { wrapper });
  await waitFor(() => expect(screen.getByTestId('rows')).toHaveTextContent('notes/life/old.md'));
  expect(JSON.parse(new URL(requests[0], 'http://test').searchParams.get('revisions')!)).toEqual({ 'github:me/notes': REVISION });

  setNoteQueryScope({ sourceId: 'github:me/notes', revisions: { 'github:me/notes': 'b'.repeat(40) }, repositories: {}, drafts: {} });
  await waitFor(() => expect(screen.getByTestId('rows')).toHaveTextContent('notes/life/new.md'));
  expect(requests).toHaveLength(2);
});

it('keeps one answer per notebook and reuses it', async () => {
  stubFetch(url => page([url.includes('notebookId=blog') ? 'notes/blog/a.md' : 'notes/life/a.md'], null));
  const view = render(createElement(Rows, { notebookId: 'life' }), { wrapper });
  await waitFor(() => expect(screen.getByTestId('rows')).toHaveTextContent('notes/life/a.md'));
  view.rerender(createElement(QueryClientProvider, { client }, createElement(Rows, { notebookId: 'blog' })));
  await waitFor(() => expect(screen.getByTestId('rows')).toHaveTextContent('notes/blog/a.md'));
  view.rerender(createElement(QueryClientProvider, { client }, createElement(Rows, { notebookId: 'life' })));
  await waitFor(() => expect(screen.getByTestId('rows')).toHaveTextContent('notes/life/a.md'));
  expect(requests).toHaveLength(2);
});

it('asks again after a local write invalidates the note queries', async () => {
  let answer = 'notes/life/a.md';
  stubFetch(() => page([answer], null));
  render(createElement(Rows), { wrapper });
  await waitFor(() => expect(screen.getByTestId('rows')).toHaveTextContent('notes/life/a.md'));
  answer = 'notes/life/b.md';
  await invalidateNoteQueries(client);
  await waitFor(() => expect(screen.getByTestId('rows')).toHaveTextContent('notes/life/b.md'));
  expect(requests).toHaveLength(2);
});

it('continues with the cursor the previous page returned', async () => {
  stubFetch(url => (url.includes('cursor=second') ? page(['notes/life/b.md'], null, 2) : page(['notes/life/a.md'], 'second', 2)));
  render(createElement(Rows), { wrapper });
  await waitFor(() => expect(screen.getByTestId('rows')).toHaveTextContent('notes/life/a.md'));
  screen.getByText('more').click();
  await waitFor(() => expect(screen.getByTestId('rows')).toHaveTextContent('notes/life/a.md,notes/life/b.md'));
  expect(requests[1]).toContain('cursor=second');
});

it('reports a rejected revision with the repositories that moved on', async () => {
  stubFetch(() => new Response(JSON.stringify({ error: 'The repository changed. Reload to continue from the latest revision.', staleRepositories: ['github:me/notes'] }), { status: 409 }));
  const stale = vi.fn();
  function Probe() {
    useStaleNoteQueries(stale);
    return createElement(Rows);
  }
  render(createElement(Probe), { wrapper });
  await waitFor(() => expect(stale).toHaveBeenCalledWith('The repository changed. Reload to continue from the latest revision.', ['github:me/notes']));
});

it('sends and keys a notebook query by its own repository revision only', () => {
  const scope = { sourceId: 'github:me/notes', revisions: { 'github:me/notes': REVISION, 'github:me/other@main': 'c'.repeat(40) }, repositories: { life: 'github:me/notes', work: 'github:me/other@main' }, drafts: {} };
  expect(scopedRevisions(scope, 'life')).toEqual({ 'github:me/notes': REVISION });
  expect(scopedRevisions(scope, 'all')).toEqual(scope.revisions);
  expect(scopedRevisions({ ...scope, revisions: {} }, 'life')).toEqual({});
});

it('restarts only the queries that read a stale repository', async () => {
  const fresh = { pages: [{ notes: [] }], pageParams: [undefined] };
  client.setQueryData(['notes', 'home', [['github:me/notes', REVISION]], 'query', { a: 1 }], fresh);
  client.setQueryData(['notes', 'home', [['github:me/other@main', 'c'.repeat(40)]], 'query', { b: 1 }], fresh);
  await resetStaleNoteQueries(client, ['github:me/other@main']);
  expect(client.getQueryData(['notes', 'home', [['github:me/notes', REVISION]], 'query', { a: 1 }])).toEqual(fresh);
  expect(client.getQueryData(['notes', 'home', [['github:me/other@main', 'c'.repeat(40)]], 'query', { b: 1 }])).toBeUndefined();
});

it('holds no drafts for a view that asked for no notes', async () => {
  stubFetch(() => page(['notes/life/a.md'], null));
  const draft = { id: 'notes/life/new.md', path: 'notes/life/new.md', notebookId: 'life', title: 'New', tags: [], metadata: {}, content: '' };
  setNoteQueryScope({ sourceId: 'github:me/notes', revisions: { 'github:me/notes': REVISION }, repositories: {}, drafts: { [draft.path]: { note: draft, base: null } } });
  function Disabled() {
    const result = useNoteList(null);
    return createElement('p', { 'data-testid': 'rows' }, `${result.notes.length}/${result.uncommitted.length}/${result.total}`);
  }
  render(createElement(Disabled), { wrapper });
  expect(screen.getByTestId('rows')).toHaveTextContent('0/0/0');
  expect(requests).toHaveLength(0);
});

it('restarts a rejected cursor and leaves a malformed first page alone', () => {
  // Earlier tests report stale queries on the real clock; start after them so the throttle is clear.
  const start = Date.now() + 60_000;
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    vi.setSystemTime(start);
    const stale = vi.fn();
    function Probe() {
      useStaleNoteQueries(stale);
      return null;
    }
    render(createElement(Probe), { wrapper });
    const queryKey = ['notes', 'github:me/notes', [['github:me/notes', REVISION]], 'query', {}];
    handleNoteQueryError(new ApiError('Invalid query option.', 400), { queryKey, state: { data: undefined } });
    expect(stale).not.toHaveBeenCalled();
    vi.setSystemTime(start + 10_000);
    handleNoteQueryError(new ApiError('Cursor does not match this query.', 400), { queryKey, state: { data: { pages: [{}] } } });
    expect(stale).toHaveBeenCalledWith('Cursor does not match this query.', undefined);
  } finally {
    vi.useRealTimers();
  }
});

it('keys every query by the repositories loaded, so an answer requested before a hide never fills a query after it', () => {
  // A local workspace has no revisions to tell the two memberships apart.
  const before = { sourceId: 'local:/kb', revisions: {}, repositories: {}, members: 'local:/kb\nlocal:/journal', drafts: {} };
  const after = { ...before, members: 'local:/kb' };
  expect(notePageOptions(before, { notebookId: 'all' }).queryKey).not.toEqual(notePageOptions(after, { notebookId: 'all' }).queryKey);
  expect(notePathsOptions(before, { notebookId: 'all' }).queryKey).not.toEqual(notePathsOptions(after, { notebookId: 'all' }).queryKey);
  expect(noteLookupOptions(before, [{ notebookId: 'kb~kb', path: 'notes/kb/a.md' }], true).queryKey).not.toEqual(noteLookupOptions(after, [{ notebookId: 'kb~kb', path: 'notes/kb/a.md' }], true).queryKey);
});

it('ignores a late 409 from a query of a revision this client already left', () => {
  const start = Date.now() + 120_000;
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    vi.setSystemTime(start);
    const stale = vi.fn();
    function Probe() {
      useStaleNoteQueries(stale);
      return null;
    }
    render(createElement(Probe), { wrapper });
    // A check-in moved the head and the workspace refreshed; a lookup sent at the old head answers afterwards.
    setNoteQueryScope({ sourceId: 'github:me/notes', revisions: { 'github:me/notes': 'b'.repeat(40) }, repositories: {}, drafts: {} });
    const conflict = new ApiError('The repository changed. Reload to continue from the latest revision.', 409, undefined, ['github:me/notes']);
    handleNoteQueryError(conflict, { queryKey: ['notes', 'github:me/notes', [['github:me/notes', REVISION]], 'lookup', {}], state: { data: undefined } });
    expect(stale).not.toHaveBeenCalled();
    // A query of the head this client reads still reports it.
    handleNoteQueryError(conflict, { queryKey: ['notes', 'github:me/notes', [['github:me/notes', 'b'.repeat(40)]], 'lookup', {}], state: { data: undefined } });
    expect(stale).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

function Paths() {
  const result = useNotePaths({ notebookId: 'life', live: ['editing'] });
  return createElement('p', { 'data-testid': 'paths' }, result.notes.map(note => note.path).join(','));
}

it('refreshes the paths of a live repository on focus and on an interval, as the list does', async () => {
  stubFetch(() => ({ revisions: { 'github:me/notes': REVISION }, total: 1, notes: [{ notebookId: 'life', path: 'notes/life/a.md' }] }));
  setNoteQueryScope({ sourceId: 'github:me/notes', revisions: { 'github:me/notes': REVISION }, repositories: { life: 'github:me/notes' }, live: ['github:me/notes'], drafts: {} });
  render(createElement('div', {}, createElement(Paths), createElement(Rows)), { wrapper });
  await waitFor(() => expect(screen.getByTestId('paths')).toHaveTextContent('notes/life/a.md'));
  const options = (kind: string) => client.getQueryCache().getAll().find(query => query.queryKey.includes(kind))!.options as { refetchInterval?: number; refetchOnWindowFocus?: unknown; };
  for (const kind of ['paths', 'query']) {
    expect(options(kind).refetchInterval).toBe(LIVE_REFRESH_MS);
    expect(options(kind).refetchOnWindowFocus).toBe('always');
  }
});

// Review R-C009: after a 轉換 only the concerned notebook's compilation lists are forgotten; other cached lists stay.
it('forgets only the inactive compilation lists of the notebooks a conversion concerns', async () => {
  const client = new QueryClient();
  const key = (kind: string, params: unknown) => ['notes', 'source', [], kind, params, ''];
  const life = key('query', { query: { notebookId: 'life', kind: 'compilation' }, limit: 50, content: false });
  const lifePaths = key('paths', { notebookId: 'life', kind: 'compilation' });
  const lifeNotes = key('query', { query: { notebookId: 'life', kind: 'note' }, limit: 50, content: false });
  const work = key('page', { query: { notebookId: 'work', kind: 'compilation' }, limit: 50, content: false });
  for (const queryKey of [life, lifePaths, lifeNotes, work]) client.setQueryData(queryKey, { notes: [] });
  await settleNoteQueries(client, ['life']);
  expect([life, lifePaths, lifeNotes, work].map(queryKey => client.getQueryData(queryKey) !== undefined)).toEqual([false, false, true, true]);
});

// 轉換 lands on the page the file now belongs to at once: the lists read the written file before they are read again.
it('shows a written compilation in the cached lists at once, and reads them again in the background', async () => {
  const desk = 'notes/life/desk.compilation.yml';
  const text = (arrangement: string) => `version: 1\nid: desk\ntitle: Desk\narrangement: ${arrangement}\nitems:\n  - { id: n1, kind: note, path: notes/life/a.md }\n`;
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      requests.push(url);
      // Only the first answer comes: the refresh after the write is still on its way when the page is landed on.
      if (requests.length > 1) return new Promise(() => {});
      const note = { id: desk, path: desk, notebookId: 'life', title: 'Desk', tags: [], kind: 'compilation', content: text('focus'), metadata: { id: 'desk', title: 'Desk', arrangement: 'focus', itemCount: 1 } };
      return Promise.resolve(new Response(JSON.stringify({ revision: REVISION, total: 1, nextCursor: null, notes: [note] }), { headers: { 'Content-Type': 'application/json' } }));
    }),
  );
  function Listed() {
    const list = useNoteList({ notebookId: 'life', kind: 'compilation' }, { content: true });
    return createElement('p', { 'data-testid': 'listed' }, list.notes.map(note => `${String(note.metadata.arrangement)}:${note.content?.includes('arrangement: book') ? 'book-text' : 'old-text'}`).join(','));
  }
  render(createElement(Listed), { wrapper });
  await waitFor(() => expect(screen.getByTestId('listed')).toHaveTextContent('focus:old-text'));
  void settleNoteQueries(client, ['life'], { notebookId: 'life', path: desk, content: text('book') });
  await waitFor(() => expect(screen.getByTestId('listed')).toHaveTextContent('book:book-text'));
  expect(requests).toHaveLength(2);
});

it('takes a file a conversion took back out of the cached reads', () => {
  const key = ['notes', 'source', [], 'lookup', { notes: ['life:notes/life/a.compilation.yml', 'life:notes/life/b.compilation.yml'], content: true }, ''];
  client.setQueryData(key, { notes: [{ id: 'a', path: 'notes/life/a.compilation.yml', notebookId: 'life', title: 'A', tags: [], metadata: {} }, { id: 'b', path: 'notes/life/b.compilation.yml', notebookId: 'life', title: 'B', tags: [], metadata: {} }] });
  void settleNoteQueries(client, ['life'], { notebookId: 'life', path: 'notes/life/a.compilation.yml', content: null });
  expect(client.getQueryData<{ notes: { path: string; }[]; }>(key)?.notes.map(note => note.path)).toEqual(['notes/life/b.compilation.yml']);
});
