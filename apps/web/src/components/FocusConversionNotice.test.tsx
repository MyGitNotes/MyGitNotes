// @vitest-environment jsdom
import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { convertFocusPage } from '@mygitnotes/core/focus-conversion';
import { emptyFocusPage, FOCUS_PAGE_FILE, type FocusPage } from '@mygitnotes/core/focus-page';
import type { NoteListItem } from '@mygitnotes/core/note-query';
import { I18nProvider } from '../lib/i18n/index.js';
import { focusDocumentClient, type FocusPageController } from '../lib/use-focus-page.js';
import { deviceDocumentKey, pendingDocumentDrafts, type WorkspaceDocumentClient } from '../lib/use-workspace-document.js';
import { WORKSPACE_DOCUMENT_CLIENTS } from '../lib/workspace-document-clients.js';
import { conversionGroup, conversionRecordKey } from '../lib/old-focus-conversion.js';

/*
 * Spec 2026-11-29-focus-compilation slice 26, the conversion of the old Focus file in the app: a person who can write
 * the repository is asked once per device (稍後 hides it on this device; 轉換舊的具名 Focus（N） stays in the Focus menu
 * until the file is gone), never a reader or a demo visitor. One click converts every named Focus of the repository: in
 * a local worktree through `POST /api/focus-page/convert`; online as browser drafts of the files and a draft deletion of
 * the Focus file, committed from Changes, this device's copy of the old file dropped. The files are named Focuses in the
 * Focus menu.
 */

const lists = vi.hoisted(() => ({ files: [] as NoteListItem[], answers: new Map<string, unknown>() }));
vi.mock('../lib/use-note-queries.js', () => {
  const once = <T,>(key: string, make: () => T): T => {
    const full = `${lists.files.map(entry => entry.path).join(',')}|${key}`;
    if (!lists.answers.has(full)) lists.answers.set(full, make());
    return lists.answers.get(full) as T;
  };
  const note = (path: string) => lists.files.find(entry => entry.path === path) ?? { id: path, path, notebookId: 'kb~life', title: path, metadata: {}, tags: [] };
  return { useNoteList: (_query: unknown, options: { content?: boolean; }) => once(`list:${Boolean(options.content)}`, () => ({ notes: lists.files.map(entry => options.content ? entry : { ...entry, content: undefined }), uncommitted: [], loading: false, error: '', hasMore: false, loadingMore: false, loadMore: () => {} })), useNoteLookup: (refs: { path: string; }[]) => once(`lookup:${refs.map(ref => ref.path).join(',')}`, () => ({ notes: refs.map(ref => note(ref.path)), committed: [], loading: false, paused: false, error: '', updatedAt: 1, withheld: [] })), useNoteFacets: () => once('facets', () => ({ facets: {}, loading: false, error: '' })) };
});

const { useOldFocusConversion } = await import('../app/useOldFocusConversion.js');
const { useNamedFocusFiles } = await import('../lib/use-named-focus-files.js');
const { useNoteFocus } = await import('../lib/use-note-focus.js');
const { FocusControls } = await import('./FocusControls.js');

const REPOSITORY = 'github:owner/kb@main', LIFE = 'kb~life', WORK = 'kb~work';
const OWNER = { id: REPOSITORY, alias: 'kb' };
const notebooks = [{ id: LIFE, title: 'Life', root: 'notes/life' }, { id: WORK, title: 'Work', root: 'notes/work' }];
const tabs = (...paths: string[]) => paths.map(path => ({ kind: 'note' as const, path }));
const oldPage: FocusPage = { version: 2, focuses: [{ id: 'weekly', notebookId: LIFE, name: '週報', root: { kind: 'pane', id: 'p1', tabs: tabs('notes/life/a.md', 'notes/life/b.md') } }, { id: 'desk', notebookId: WORK, name: 'Desk', root: { kind: 'pane', id: 'p1', tabs: tabs('notes/work/c.md') } }] };

const legacy = (page: FocusPage, writable = true, reload = async () => {}): FocusPageController => ({ client: focusDocumentClient as WorkspaceDocumentClient<unknown>, repository: REPOSITORY, file: FOCUS_PAGE_FILE, device: false, page, latest: () => page, change: () => true, save: async () => {}, reload, refresh: async () => {}, loading: false, saving: false, dirty: false, error: '', writable, setError: () => {}, diff: '' });
const create = vi.fn(async (..._args: unknown[]) => ({}));
const discard = vi.fn(async (..._args: unknown[]) => {});
const reload = vi.fn(async () => {});
const after = vi.fn(async () => {});
let listed: NoteListItem[] = [], draftedIds: string[] = [], drafted: string[] = [];

function Harness({ page = oldPage, writable = true, remote = false, demo = false }: { page?: FocusPage; writable?: boolean; remote?: boolean; demo?: boolean; }) {
  const conversion = useOldFocusConversion({ legacy: legacy(page, writable, reload), owner: { ...OWNER, ...(demo ? { demo: true } : {}) }, remote, notebooks, actions: { create: create as never, draftedIds: () => draftedIds, drafted: (_notebookId, path) => drafted.includes(path) }, discard, listCompilations: async () => listed, flushEditors: async () => true, after });
  return (
    <>
      {conversion.element}
      <output data-testid='offer'>{conversion.offer ? conversion.offer.count : 'none'}</output>
      {conversion.offer && <button type='button' onClick={conversion.offer.onConvert}>menu convert</button>}
    </>
  );
}
const renderHarness = (props: Parameters<typeof Harness>[0] = {}) =>
  render(
    <I18nProvider>
      <Harness {...props} />
    </I18nProvider>,
  );
const prompt = 'This repository has 2 old named Focuses. Named Focuses are now kept as compilation files. Convert them in one click?';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
let requests: { url: string; method: string; body?: unknown; }[] = [];
beforeEach(() => {
  window.localStorage.setItem('github-notes:language', 'en');
  requests = [];
  listed = [];
  draftedIds = [];
  drafted = [];
  lists.files = [];
  lists.answers.clear();
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input), method = init?.method ?? 'GET';
    requests.push({ url, method, ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) });
    if (url.startsWith('/api/focus-page/convert')) return json({ files: [{ focusId: 'weekly', id: 'weekly', path: 'notes/life/週報.compilation.yml' }, { focusId: 'desk', id: 'desk', path: 'notes/work/desk.compilation.yml' }], removed: FOCUS_PAGE_FILE });
    if (url.startsWith('/api/focus-page')) return json({ page: oldPage, revision: 'r1', path: FOCUS_PAGE_FILE, writable: true, repository: REPOSITORY });
    throw new Error(`Unexpected request ${url}`);
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  create.mockReset();
  create.mockImplementation(async () => ({}));
  discard.mockClear();
  reload.mockClear();
  after.mockClear();
  window.localStorage.clear();
});

describe('the prompt to convert old named Focuses', () => {
  it('asks a writer once per device: 稍後 hides it, and the Focus menu still offers the conversion', async () => {
    renderHarness();
    expect(screen.getByText(prompt)).toBeInTheDocument();
    expect(screen.getByTestId('offer')).toHaveTextContent('2');
    fireEvent.click(screen.getByRole('button', { name: 'Later' }));
    expect(screen.queryByText(prompt)).toBeNull();
    expect(screen.getByTestId('offer')).toHaveTextContent('2');
  });

  it('asks on the first load only: a later load of this device does not ask again', () => {
    const { unmount } = renderHarness();
    expect(screen.getByText(prompt)).toBeInTheDocument();
    unmount();
    renderHarness();
    expect(screen.queryByText(prompt)).toBeNull();
    expect(screen.getByTestId('offer')).toHaveTextContent('2');
  });

  it('never asks a reader, a demo visitor, or a repository without old named Focuses', () => {
    renderHarness({ writable: false });
    expect(screen.queryByText(prompt)).toBeNull();
    expect(screen.getByTestId('offer')).toHaveTextContent('none');
    cleanup();
    renderHarness({ demo: true, remote: true });
    expect(screen.queryByText(prompt)).toBeNull();
    expect(screen.getByTestId('offer')).toHaveTextContent('none');
    cleanup();
    renderHarness({ page: emptyFocusPage() });
    expect(screen.getByTestId('offer')).toHaveTextContent('none');
  });

  it('converts a local worktree through the route, then reads the Focus file and the notes again', async () => {
    renderHarness();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Convert' }));
    });
    await waitFor(() => expect(reload).toHaveBeenCalled());
    expect(requests).toContainEqual({ url: '/api/focus-page/convert', method: 'POST', body: { revision: 'r1', repository: REPOSITORY } });
    expect(after).toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(screen.queryByText(prompt)).toBeNull();
  });

  it('online, stages every named Focus file as a draft and the Focus file as a deletion, and drops this device’s copy', async () => {
    window.localStorage.setItem(deviceDocumentKey(focusDocumentClient, REPOSITORY), JSON.stringify({ page: { version: 2, focuses: [] } }));
    // A compilation already takes the path of 週報 and the id of Desk.
    listed = [{ id: 'notes/life/週報.compilation.yml', path: 'notes/life/週報.compilation.yml', notebookId: LIFE, title: 'Old', kind: 'compilation', metadata: { id: 'desk' }, tags: [] } as unknown as NoteListItem];
    renderHarness({ remote: true });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'menu convert' }));
    });
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
    const [first, second] = create.mock.calls;
    expect(first.slice(0, 2)).toEqual([LIFE, 'notes/life/週報-2.compilation.yml']);
    expect(first[2]).toMatch(/^version: 1\nid: weekly\ntitle: 週報\narrangement: focus\n/);
    // The draft carries the listing fields a committed file would, so the Focus menu lists it as a named Focus.
    expect(first[3]).toMatchObject({ id: 'weekly', title: '週報', arrangement: 'focus' });
    expect(second.slice(0, 2)).toEqual([WORK, 'notes/work/desk.compilation.yml']);
    expect(second[2]).toContain('id: desk-2\n');
    const pending = pendingDocumentDrafts(WORKSPACE_DOCUMENT_CLIENTS, [OWNER]);
    expect(pending).toEqual([expect.objectContaining({ repository: REPOSITORY, file: FOCUS_PAGE_FILE, page: null, base: oldPage })]);
    expect(pending[0].diff).toContain('-version: 2');
    // The deletion names the drafts it is committed and discarded with.
    expect(JSON.parse(window.localStorage.getItem(`github-notes:focus-deletion:${REPOSITORY}`) ?? '{}').device).toBe(JSON.stringify({ page: { version: 2, focuses: [] } }));
    expect(conversionGroup(OWNER)).toEqual([{ notebookId: LIFE, path: 'notes/life/週報-2.compilation.yml' }, { notebookId: WORK, path: 'notes/work/desk.compilation.yml' }]);
    expect(window.localStorage.getItem(deviceDocumentKey(focusDocumentClient, REPOSITORY))).toBeNull();
    expect(requests.some(request => request.method === 'POST')).toBe(false);
    expect(screen.getByTestId('offer')).toHaveTextContent('none');
  });

  it('online, gives a converted file a fresh id and path when a compilation the listing does not know has them', async () => {
    draftedIds = ['desk'];
    drafted = ['notes/life/週報.compilation.yml'];
    renderHarness({ remote: true });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'menu convert' }));
    });
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
    expect(create.mock.calls.map(call => String(call[2]).match(/^id: (.*)$/m)?.[1])).toEqual(['weekly', 'desk-2']);
    expect(create.mock.calls.map(call => call[1])).toEqual(['notes/life/週報-2.compilation.yml', 'notes/work/desk.compilation.yml']);
  });

  // Review R-C003: Focuses kept only on this device have no file in the repository to delete; a deletion draft could never be committed.
  it('online, drafts no deletion when the repository holds no Focus file with named Focuses, and drops this device’s copy', async () => {
    window.localStorage.setItem(deviceDocumentKey(focusDocumentClient, REPOSITORY), JSON.stringify({ page: oldPage }));
    vi.mocked(globalThis.fetch).mockImplementation(async () => json({ page: emptyFocusPage(), revision: 'r0', path: FOCUS_PAGE_FILE, writable: true, repository: REPOSITORY }));
    renderHarness({ remote: true });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'menu convert' }));
    });
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(window.localStorage.getItem(deviceDocumentKey(focusDocumentClient, REPOSITORY))).toBeNull());
    expect(pendingDocumentDrafts(WORKSPACE_DOCUMENT_CLIENTS, [OWNER])).toEqual([]);
    // The removed copy waits with the converted files, for a discard of them to put back.
    expect(JSON.parse(window.localStorage.getItem(conversionRecordKey(REPOSITORY)) ?? '{}')).toEqual({ group: [{ notebookId: LIFE, path: 'notes/life/週報.compilation.yml' }, { notebookId: WORK, path: 'notes/work/desk.compilation.yml' }], device: JSON.stringify({ page: oldPage }) });
  });

  it('online, takes back the drafts it staged when one cannot be staged, and drafts no deletion', async () => {
    create.mockImplementationOnce(async () => ({})).mockImplementationOnce(async () => {
      throw new Error('A note already exists at notes/work/desk.compilation.yml.');
    });
    renderHarness({ remote: true });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Convert' }));
    });
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('A note already exists'));
    expect(discard).toHaveBeenCalledWith({ notebookId: LIFE, path: 'notes/life/週報.compilation.yml' });
    expect(pendingDocumentDrafts(WORKSPACE_DOCUMENT_CLIENTS, [OWNER])).toEqual([]);
    expect(screen.getByTestId('offer')).toHaveTextContent('2');
  });
});

// The Focus menu over the converted files: the notebook's named Focuses, no longer the old file's.
const save = vi.fn(async (..._args: unknown[]) => ({}));
const actions = { canWrite: () => true, save, create, remove: vi.fn(), repository: () => REPOSITORY } as never;
const lifeOnly = [notebooks[0]];
function Menu({ page, oldFocuses }: { page: FocusPage; oldFocuses?: { count: number; onConvert: () => void; }; }) {
  const [focusKey, setFocusKey] = useState('current');
  const compilations = useNamedFocusFiles({ actions, register: () => () => {} }, LIFE, lifeOnly as never);
  const focus = useNoteFocus({ page: legacy(page), compilations, notebooks: lifeOnly, notebookId: LIFE, notebookRoot: 'notes/life', repository: REPOSITORY, scope: 'focus-conversion-test', focusKey, writable: true, flushEditors: async () => true });
  return <FocusControls focus={focus} onShow={setFocusKey} onDialog={() => {}} onReload={() => {}} splittable oldFocuses={oldFocuses} />;
}
async function openMenu(page: FocusPage, oldFocuses?: { count: number; onConvert: () => void; }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <I18nProvider>
        <Menu page={page} oldFocuses={oldFocuses} />
      </I18nProvider>
    </QueryClientProvider>,
  );
  const trigger = screen.getByRole('button', { name: 'Switch Focus' });
  trigger.focus();
  await act(async () => {
    fireEvent.keyDown(trigger, { key: 'Enter' });
  });
  return screen.findByRole('menu', { name: 'Switch Focus' });
}

describe('the Focus menu around the conversion', () => {
  it('offers 轉換舊的具名 Focus（N） beside the old named Focuses until the file is gone', async () => {
    const onConvert = vi.fn();
    const menu = await openMenu(oldPage, { count: 2, onConvert });
    expect(within(menu).getByText('Old named Focuses')).toBeInTheDocument();
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Convert old named Focuses (2)' }));
    expect(onConvert).toHaveBeenCalled();
  });

  it('lists the converted files as the notebook’s named Focuses', async () => {
    const conversion = convertFocusPage({ page: oldPage, notebooks, pathTaken: () => false, takenIds: [] });
    lists.files = conversion.files.filter(file => file.path.startsWith('notes/life/')).map(file => ({ id: file.path, path: file.path, notebookId: LIFE, title: file.file.title, kind: 'compilation', content: file.text, metadata: { id: file.file.id, arrangement: 'focus' }, tags: [] } as unknown as NoteListItem));
    const menu = await openMenu(emptyFocusPage());
    expect(within(menu).getAllByRole('menuitemradio').map(item => item.textContent)).toEqual(['Default Focus', '週報2 tabs']);
    expect(within(menu).queryByText('Old named Focuses')).toBeNull();
    expect(within(menu).queryByRole('menuitem', { name: /Convert old named Focuses/ })).toBeNull();
  });
});
