// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, renderHook, screen } from '@testing-library/react';
import { useWorkingNoteCommit } from './useWorkingNoteCommit.js';
import { clearCommittedNotes, deletionEntry, readWorkingNotes, updateWorkingNote, type WorkingNotes } from '../lib/working-notes.js';
import { useGistConfirm } from '../components/GistConfirmDialog.js';
import { I18nProvider } from '../lib/i18n/index.js';
import { draftStore, repositoryOf, type WorkspaceRepository } from '../lib/workspace-repositories.js';
import type { FileChange, NoteItem } from '../lib/types.js';
import { documentDraftKey } from '../lib/use-workspace-document.js';
import { focusDocumentClient } from '../lib/use-focus-page.js';
import { conversionRecordKey, focusDeletionClient } from '../lib/old-focus-conversion.js';
import { noteFromRaw } from '../lib/local-commits.js';
import { listedCompilationMetadata } from '../lib/staged-note.js';
import { DEFAULT_WORKSPACE_PREFERENCES } from '@mygitnotes/core/workspace-preferences';
import { rememberCreatedGist } from '../lib/created-gists.js';

const home: WorkspaceRepository = { id: 'github:me/notes@main', alias: 'notes', type: 'github', repository: 'me/notes', branch: 'main', revision: 'a'.repeat(40), write: true, notebooks: ['notes~life'], title: 'notes', defaultNotebook: null, preferences: DEFAULT_WORKSPACE_PREFERENCES, config: null, configRevision: '' };
const other: WorkspaceRepository = { id: 'github:me/campaign@main', alias: 'campaign', type: 'github', repository: 'me/campaign', branch: 'main', revision: 'b'.repeat(40), write: true, notebooks: ['campaign~trpg'], title: 'campaign', defaultNotebook: null, preferences: DEFAULT_WORKSPACE_PREFERENCES, config: null, configRevision: '' };
const repositories = [home, other];
const note = (path: string, notebookId: string, content: string, revision: string): NoteItem => ({ id: path, path, notebookId, title: path, content, metadata: {}, tags: [], revision });
const base = note('notes/life/a.md', 'notes~life', '# A', home.revision);
const change = (path: string, repository: WorkspaceRepository): FileChange => ({ path, repository: repository.id, kind: 'modified', tracked: true, revision: '', staged: false, unstaged: true });

let commits: any[], syncs: any[];
/** Notes the fake server holds after its commits, by path, and each repository's head after them. */
let served: Map<string, NoteItem>, heads: Map<string, string>;
/** What the fake server adds to each commit answer, such as the Gists it did not push. */
let commitExtra: (body: any) => Record<string, unknown> = () => ({});
function stubServer(failFor?: string) {
  commits = [];
  syncs = [];
  served = new Map();
  heads = new Map();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      if (url === '/api/workspace?fresh=1') return new Response(JSON.stringify({ keyedConfig: null, local: false, defaultRepository: home.id, repositories: repositories.map(repository => ({ ...repository, revision: heads.get(repository.id) ?? repository.revision })), coreUpdate: false }));
      if (url === '/api/notes/read-batch') return new Response(JSON.stringify({ notes: body.paths.flatMap((path: string) => served.get(path) ?? (path === base.path && body.repository === home.id ? base : [])) }));
      if (url === '/api/notes/commit') {
        commits.push(body);
        if (body.repository === failFor) return new Response(JSON.stringify({ error: 'The repository changed.', staleRepositories: [failFor] }), { status: 409 });
        const revision = `${body.repository}-next`;
        heads.set(body.repository, revision);
        for (const item of body.notes) if (!item.delete) served.set(item.path, { ...note(item.path, body.repository === home.id ? 'notes~life' : 'campaign~trpg', item.content, revision), metadata: item.metadata });
        return new Response(JSON.stringify({ revision: `${body.repository}-next`, commit: { commitHash: 'x' }, ...commitExtra(body) }));
      }
      if (url === '/api/gists/sync') {
        syncs.push(body);
        return new Response(JSON.stringify({ gists: body.notes }));
      }
      throw new Error(`Unexpected request ${url}`);
    }),
  );
}

const stageWorkingNote = (draft: NoteItem, draftBase: NoteItem | null, blocked?: string, deleted?: boolean) => {
  updateWorkingNote(draftStore(repositoryOf(repositories, draft.notebookId)!), draft.path, { note: draft, base: draftBase, ...(blocked ? { blocked } : {}), ...(deleted ? { deleted: true as const } : {}) });
  return draft;
};
/** Clears committed drafts as the app does; the default mock leaves them, which most tests do not mind. */
const clearDrafts = (repository: WorkspaceRepository, sent: WorkingNotes) => void clearCommittedNotes(draftStore(repository), sent);

function commitHook(confirmGists?: (entries: { path: string; gist: string; }[]) => Promise<boolean>, { clear = false } = {}) {
  const clearCommittedDrafts = clear ? vi.fn(clearDrafts) : vi.fn();
  const setRepositoryRevision = vi.fn();
  const setActionError = vi.fn();
  const { result } = renderHook(() => useWorkingNoteCommit({ documents: [], sourceId: home.id, t: ((key: string, params?: Record<string, string>) => `${key} ${JSON.stringify(params ?? {})}`) as never, stageWorkingNote, clearCommittedDrafts, setRepositoryRevision, setActionError, ...(confirmGists ? { confirmGists } : {}) }));
  return { ...result.current, clearCommittedDrafts, setRepositoryRevision, setActionError };
}

beforeEach(() => {
  localStorage.clear();
  updateWorkingNote(draftStore(home), base.path, { note: { ...base, content: '# A edited' }, base });
  updateWorkingNote(draftStore(other), 'trpg/b.md', { note: note('trpg/b.md', 'campaign~trpg', '# B', other.revision), base: null });
});
afterEach(() => {
  vi.unstubAllGlobals();
  commitExtra = () => ({});
});

it('commits the drafts of each repository as one commit on that repository', async () => {
  stubServer();
  const { commitWorkingNotes, clearCommittedDrafts, setRepositoryRevision } = commitHook();
  await commitWorkingNotes([change(base.path, home), change('trpg/b.md', other)], 'docs: update');
  expect(commits.map(commit => [commit.repository, commit.revision, commit.notes.map((item: any) => item.path)])).toEqual([[home.id, home.revision, [base.path]], [other.id, other.revision, ['trpg/b.md']]]);
  expect(clearCommittedDrafts.mock.calls.map(([repository, sent]) => [repository.id, Object.keys(sent)])).toEqual([[home.id, [base.path]], [other.id, ['trpg/b.md']]]);
  expect(setRepositoryRevision.mock.calls).toEqual([[home.id, `${home.id}-next`], [other.id, `${other.id}-next`]]);
});

it('stops at the first repository that fails and names the repositories already committed', async () => {
  stubServer(other.id);
  const { commitWorkingNotes, clearCommittedDrafts, setRepositoryRevision } = commitHook();
  await expect(commitWorkingNotes([change(base.path, home), change('trpg/b.md', other)], 'docs: update')).rejects.toThrow(/changes\.partialCommit .*me\/notes.*The repository changed/);
  expect(clearCommittedDrafts.mock.calls.map(([repository]) => repository.id)).toEqual([home.id]);
  expect(setRepositoryRevision.mock.calls).toEqual([[home.id, `${home.id}-next`]]);
  expect(Object.keys(readWorkingNotes(draftStore(other)))).toEqual(['trpg/b.md']);
});

it('refuses a repository the requester may not write', async () => {
  stubServer();
  repositories[1] = { ...other, write: false };
  try {
    const { commitWorkingNotes } = commitHook();
    await expect(commitWorkingNotes([change('trpg/b.md', other)], 'docs: update')).rejects.toThrow('changes.signInToCommit');
    expect(commits).toEqual([]);
  } finally {
    repositories[1] = other;
  }
});

it('refuses a new note whose path holds another person’s text, keeping both', async () => {
  stubServer();
  served.set('trpg/b.md', note('trpg/b.md', 'campaign~trpg', '# Theirs\n', other.revision));
  const { commitWorkingNotes, clearCommittedDrafts } = commitHook();
  await expect(commitWorkingNotes([change('trpg/b.md', other)], 'docs: update')).rejects.toThrow('files.moveTaken {"path":"trpg/b.md"}');
  expect(commits).toEqual([]);
  expect(clearCommittedDrafts).not.toHaveBeenCalled();
  expect(readWorkingNotes(draftStore(other))['trpg/b.md']).toMatchObject({ base: null, note: { content: '# B' } });
});

it('takes a new compilation whose commit’s answer was lost as committed, sends the other drafts, and settles the conversion that made it', async () => {
  stubServer();
  const path = 'trpg/desk.compilation.yml', content = 'version: 1\nid: desk\ntitle: Desk\narrangement: panes\nitems: []\n';
  updateWorkingNote(draftStore(other), path, { note: { ...note(path, 'campaign~trpg', content, other.revision), metadata: listedCompilationMetadata(path, content, { title: 'Desk', tags: [] }) }, base: null });
  served.set(path, noteFromRaw(content, path, 'campaign~trpg', other.revision));
  localStorage.setItem(conversionRecordKey(other.id), JSON.stringify({ group: [{ notebookId: 'campaign~trpg', path }] }));
  const { commitWorkingNotes } = commitHook(undefined, { clear: true });
  await commitWorkingNotes([change(path, other), change('trpg/b.md', other)], 'docs: convert');
  expect(commits.map(commit => commit.notes.map((item: any) => item.path))).toEqual([['trpg/b.md']]);
  expect(readWorkingNotes(draftStore(other))).toEqual({});
  expect(localStorage.getItem(conversionRecordKey(other.id))).toBeNull();
});

it('commits equal paths of two repositories to their own repositories', async () => {
  stubServer();
  const twin = note(base.path, 'campaign~trpg', '# Twin', other.revision);
  updateWorkingNote(draftStore(other), base.path, { note: twin, base: null });
  const { commitWorkingNotes } = commitHook();
  await commitWorkingNotes([change(base.path, other)], 'docs: update');
  expect(commits.map(commit => [commit.repository, commit.notes.map((item: any) => item.content)])).toEqual([[other.id, ['# Twin']]]);
  expect(Object.keys(readWorkingNotes(draftStore(home)))).toEqual([base.path]);
});

it('commits a document draft with the group of the repository that holds it', async () => {
  stubServer();
  const page = { version: 2, focuses: [{ id: 'reading', notebookId: 'trpg', name: 'Reading', root: { kind: 'pane', id: 'p1', tabs: [] } }] };
  localStorage.setItem(documentDraftKey(focusDocumentClient, other.id), JSON.stringify({ page, base: { version: 2, focuses: [] }, revision: other.revision }));
  const { commitWorkingNotes } = commitHook();
  await commitWorkingNotes([change('.github-notes-focus.yaml', other)], 'docs: focus');
  expect(commits.map(commit => [commit.repository, commit.documents.map((document: any) => document.path)])).toEqual([[other.id, ['.github-notes-focus.yaml']]]);
  // A draft saved before notebook keys stores the local id; the commit names the notebook by key for the server to store locally again.
  expect(commits[0].documents[0].page.focuses[0].notebookId).toBe('campaign~trpg');
  expect(localStorage.getItem(documentDraftKey(focusDocumentClient, other.id))).toBeNull();
});

// Review R-C004: the old Focus file's online deletion and the files its conversion drafted are committed together.
it('commits the old Focus file’s deletion only with every file its conversion drafted, and refuses a partial selection', async () => {
  stubServer();
  const oldPage = { version: 2, focuses: [{ id: 'desk', notebookId: 'trpg', name: 'Desk', root: { kind: 'pane', id: 'p1', tabs: [] } }] };
  localStorage.setItem(documentDraftKey(focusDeletionClient, other.id), JSON.stringify({ page: null, base: oldPage, revision: other.revision, id: 'del', ancestors: [], group: [{ notebookId: 'campaign~trpg', path: 'trpg/b.md' }] }));
  const { commitWorkingNotes } = commitHook();
  await expect(commitWorkingNotes([change('.github-notes-focus.yaml', other)], 'docs: convert')).rejects.toThrow(/changes\.focusConversionGroup .*trpg\/b\.md/);
  await expect(commitWorkingNotes([change('trpg/b.md', other)], 'docs: convert')).rejects.toThrow(/changes\.focusConversionGroup .*\.github-notes-focus\.yaml/);
  expect(commits).toEqual([]);
  await commitWorkingNotes([change('.github-notes-focus.yaml', other), change('trpg/b.md', other)], 'docs: convert');
  expect(commits.map(commit => [commit.notes.map((item: any) => item.path), commit.documents.map((document: any) => [document.path, document.page])])).toEqual([[['trpg/b.md'], [['.github-notes-focus.yaml', null]]]]);
});

it('commits a deletion as a delete entry when the note is as it was deleted', async () => {
  stubServer();
  updateWorkingNote(draftStore(home), base.path, deletionEntry(base));
  const { commitWorkingNotes, clearCommittedDrafts } = commitHook();
  await commitWorkingNotes([change(base.path, home)], 'docs: remove a');
  expect(commits[0].notes).toEqual([{ path: base.path, delete: true }]);
  expect(Object.keys(clearCommittedDrafts.mock.calls[0][1])).toEqual([base.path]);
});

it('blocks a deletion of a note that changed remotely since, keeping it in the trash', async () => {
  stubServer();
  updateWorkingNote(draftStore(home), base.path, deletionEntry({ ...base, content: '# Older A' }));
  const { commitWorkingNotes } = commitHook();
  await expect(commitWorkingNotes([change(base.path, home)], 'docs: remove a')).rejects.toThrow(`${base.path}: changes.deletedNoteChanged {}`);
  expect(commits).toEqual([]);
  expect(readWorkingNotes(draftStore(home))[base.path]).toMatchObject({ deleted: true, blocked: expect.stringContaining('Restore it from the trash') });
});

/*
 * A Gist not bound to a note is pushed only once the person confirms it (todo #31). A Gist this browser created for the note is its own confirmation.
 */
it('sends the Gist this app created for a note as its confirmation, and asks nothing', async () => {
  stubServer();
  rememberCreatedGist(home.id, base.path, 'new456');
  updateWorkingNote(draftStore(home), base.path, { note: { ...base, content: '# A edited', metadata: { gist: 'new456' } }, base });
  updateWorkingNote(draftStore(home), 'notes/life/c.md', { note: note('notes/life/c.md', 'notes~life', '# C', home.revision), base: null });
  const confirm = vi.fn(async () => true);
  const { commitWorkingNotes } = commitHook(confirm);
  await commitWorkingNotes([change(base.path, home), change('notes/life/c.md', home)], 'docs: update');
  expect(commits[0].confirmedGists).toEqual([{ path: base.path, gist: 'new456' }]);
  expect(confirm).not.toHaveBeenCalled();
  expect(syncs).toEqual([]);
});

it('confirms no Gist the note no longer names, nor one created for another repository', async () => {
  stubServer();
  rememberCreatedGist(home.id, base.path, 'old789');
  rememberCreatedGist(other.id, base.path, 'new456');
  updateWorkingNote(draftStore(home), base.path, { note: { ...base, content: '# A edited', metadata: { gist: 'new456' } }, base });
  const { commitWorkingNotes } = commitHook(vi.fn(async () => false));
  await commitWorkingNotes([change(base.path, home)], 'docs: update');
  expect(commits[0].confirmedGists).toBeUndefined();
});

it('asks about the Gists a commit did not push and sends the ones the person confirms, naming that commit', async () => {
  stubServer();
  commitExtra = body => ({ gistsNeedConfirm: [{ path: base.path, gist: 'victim' }], gists: [], revision: `${body.repository}-next` });
  const confirm = vi.fn(async () => true);
  const { commitWorkingNotes } = commitHook(confirm);
  await commitWorkingNotes([change(base.path, home)], 'docs: update');
  expect(confirm).toHaveBeenCalledWith([{ path: base.path, gist: 'victim' }]);
  expect(syncs).toEqual([{ repository: home.id, revision: `${home.id}-next`, notes: [{ path: base.path, gist: 'victim' }] }]);
});

/** The draft of the planted note: its text and a `gist` an agent named. */
const planted = () => updateWorkingNote(draftStore(home), base.path, { note: { ...base, content: '# A edited', metadata: { title: 'A', gist: 'victim' } }, base });
/** The server lists the planted note as unpublished on the first commit that names its Gist, and on no later one. */
const listPlanted = () => {
  commitExtra = body => body.notes.some((item: any) => item.metadata?.gist === 'victim') ? { gistsNeedConfirm: [{ path: base.path, gist: 'victim' }] } : {};
};
/** The draft a declined Gist leaves: the committed note without its `gist`, over the committed note. */
const declinedDraft = () => ({ note: expect.objectContaining({ path: base.path, content: '# A edited', metadata: { title: 'A' } }), base: expect.objectContaining({ revision: `${home.id}-next`, metadata: { title: 'A', gist: 'victim' } }) });

it('stages a draft without the Gist link when the person does not publish, whose commit pushes nothing', async () => {
  stubServer();
  planted();
  listPlanted();
  const confirm = vi.fn(async () => false);
  const { commitWorkingNotes } = commitHook(confirm, { clear: true });
  await commitWorkingNotes([change(base.path, home)], 'docs: update');
  expect(confirm).toHaveBeenCalledOnce();
  expect(syncs).toEqual([]);
  expect(readWorkingNotes(draftStore(home))[base.path]).toEqual(declinedDraft());
  // The person commits that draft like any change: the note no longer names the Gist, so nothing is asked or pushed.
  await commitWorkingNotes([change(base.path, home)], 'docs: drop the Gist link');
  expect(commits[1]).toMatchObject({ revision: `${home.id}-next`, notes: [{ path: base.path, metadata: { title: 'A' } }] });
  expect(commits[1].notes[0].metadata).not.toHaveProperty('gist');
  expect(commits[1].confirmedGists).toBeUndefined();
  expect(confirm).toHaveBeenCalledOnce();
  expect(syncs).toEqual([]);
});

it('stages the same draft without an asker, and says the notes were not published', async () => {
  stubServer();
  planted();
  listPlanted();
  const { commitWorkingNotes, setActionError } = commitHook(undefined, { clear: true });
  await commitWorkingNotes([change(base.path, home)], 'docs: update');
  expect(readWorkingNotes(draftStore(home))[base.path]).toEqual(declinedDraft());
  expect(setActionError).toHaveBeenCalledWith(expect.stringContaining('editor.gistNotConfirmed'));
  expect(syncs).toEqual([]);
});

it('asks about the repositories that committed when a later repository fails, before naming the failure', async () => {
  stubServer(other.id);
  planted();
  listPlanted();
  const confirm = vi.fn(async () => false);
  const { commitWorkingNotes } = commitHook(confirm, { clear: true });
  await expect(commitWorkingNotes([change(base.path, home), change('trpg/b.md', other)], 'docs: update')).rejects.toThrow(/changes\.partialCommit/);
  expect(confirm).toHaveBeenCalledWith([{ path: base.path, gist: 'victim' }]);
  expect(readWorkingNotes(draftStore(home))[base.path]).toEqual(declinedDraft());
});

it('publishes for the repositories that committed when a later repository fails, if the person confirms', async () => {
  stubServer(other.id);
  planted();
  listPlanted();
  const { commitWorkingNotes } = commitHook(vi.fn(async () => true), { clear: true });
  await expect(commitWorkingNotes([change(base.path, home), change('trpg/b.md', other)], 'docs: update')).rejects.toThrow(/changes\.partialCommit/);
  expect(syncs).toEqual([{ repository: home.id, revision: `${home.id}-next`, notes: [{ path: base.path, gist: 'victim' }] }]);
  expect(readWorkingNotes(draftStore(home))[base.path]).toBeUndefined();
});

it('counts closing the dialog with Escape as not publishing', async () => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
  stubServer();
  planted();
  listPlanted();
  const committed: Promise<void>[] = [];
  function Harness({ onCommit }: { onCommit: (done: Promise<void>) => void; }) {
    const { confirmGists, gistConfirmDialog } = useGistConfirm();
    const { commitWorkingNotes } = useWorkingNoteCommit({ documents: [], sourceId: home.id, t: ((key: string) => key) as never, stageWorkingNote, clearCommittedDrafts: clearDrafts, setRepositoryRevision: vi.fn(), setActionError: vi.fn(), confirmGists });
    return (
      <>
        <button type='button' onClick={() => onCommit(commitWorkingNotes([change(base.path, home)], 'docs: update'))}>commit</button>
        {gistConfirmDialog}
      </>
    );
  }
  render(
    <I18nProvider>
      <Harness onCommit={done => committed.push(done)} />
    </I18nProvider>,
  );
  fireEvent.click(screen.getByText('commit'));
  fireEvent(await screen.findByRole('dialog'), new Event('cancel', { cancelable: true }));
  await committed[0];
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(syncs).toEqual([]);
  expect(readWorkingNotes(draftStore(home))[base.path]).toEqual(declinedDraft());
});

/*
 * Collab-first (docs/specs/2026-11-16-collab-first-self-host A3.2.3): a draft of a note that is live now is merged into
 * the live note instead of committed, which the server would refuse as checked out; the rest of the drafts are committed.
 */
it('merges a draft of a note that is live now into the live note, and commits the rest', async () => {
  const live = { ...home, live: { kind: 'builtin' as const } };
  repositories[0] = live;
  try {
    updateWorkingNote(draftStore(live), 'notes/life/b.md', { note: note('notes/life/b.md', 'notes~life', '# B edited', home.revision), base: note('notes/life/b.md', 'notes~life', '# B', home.revision) });
    commits = [];
    const merges: any[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const body = init?.body ? JSON.parse(String(init.body)) : undefined;
        if (url === '/api/workspace?fresh=1') return new Response(JSON.stringify({ keyedConfig: null, local: false, defaultRepository: home.id, repositories, coreUpdate: false }));
        if (url === '/api/notes/read-batch') return new Response(JSON.stringify({ notes: body.paths.map((path: string) => path === base.path ? { ...base, live: { since: '2026-11-16T01:00:00.000Z', activeEditors: 1, editorUrl: 'http://localhost/a' } } : { ...base, path, content: '# B' }) }));
        if (url === '/api/live/merge') {
          merges.push(body);
          return new Response(JSON.stringify({ applied: true, contentHash: 'h'.repeat(64), checkout: {}, outcome: 'joined' }));
        }
        if (url === '/api/notes/commit') {
          commits.push(body);
          return new Response(JSON.stringify({ revision: `${body.repository}-next`, commit: { commitHash: 'x' } }));
        }
        throw new Error(`Unexpected request ${url}`);
      }),
    );
    const { commitWorkingNotes, clearCommittedDrafts } = commitHook();
    await commitWorkingNotes([change(base.path, live), change('notes/life/b.md', live)], 'docs: update');
    expect(merges.map(merge => [merge.path, merge.text.includes('# A edited')])).toEqual([[base.path, true]]);
    expect(commits.map(commit => commit.notes.map((item: any) => item.path))).toEqual([['notes/life/b.md']]);
    expect(clearCommittedDrafts.mock.calls.flatMap(([, sent]) => Object.keys(sent)).sort()).toEqual([base.path, 'notes/life/b.md']);
  } finally {
    repositories[0] = home;
  }
});

// cf16-F012: a live note's conflict draft in a commit is named in the app's words, not by its raw reason.
it('names a conflict draft of a live note in the app’s words when it is in a commit', async () => {
  stubServer();
  updateWorkingNote(draftStore(home), base.path, { note: { ...base, content: '# A mine' }, base, blocked: 'live-merge-conflict' });
  const { commitWorkingNotes } = commitHook();
  const error = await commitWorkingNotes([change(base.path, home)], 'docs: update').catch((thrown: Error) => thrown);
  expect((error as Error).message).toBe(`${base.path}: live.mergeConflict {}`);
  expect(commits).toEqual([]);
});

// Whiteboard slice 4: a compilation draft merges with the remote by entry, so cards moved on neighbouring lines both stand.
it('merges a compilation draft with the remote by entry, staging the merge for review and committing it', async () => {
  stubServer();
  const path = 'notes/life/board.compilation.yml';
  const yaml = (n1: string, n2: string) => `version: 1\nid: board\ntitle: Board\narrangement: board\nitems:\n  - id: n1\n    kind: note\n    path: notes/life/a.md\n  - id: n2\n    kind: note\n    path: notes/life/b.md\nboard:\n  cards:\n    - { item: n1, ${n1} }\n    - { item: n2, ${n2} }\n`;
  const listing = { id: 'board', title: 'Board', arrangement: 'board', itemCount: 2, board: { cards: 2, sections: 0, texts: 0, arrows: 0 } };
  const stored = { ...note(path, 'notes~life', yaml('x: 0, y: 0', 'x: 0, y: 160'), home.revision), metadata: listing };
  served.set(path, { ...stored, content: yaml('x: 0, y: 0', 'x: 0, y: 400') });
  updateWorkingNote(draftStore(home), path, { note: { ...stored, content: yaml('x: 48, y: 80', 'x: 0, y: 160'), metadata: { title: 'Board', tags: [] } }, base: stored });
  const { commitWorkingNotes } = commitHook();
  await expect(commitWorkingNotes([change(path, home)], 'board: move')).rejects.toThrow(/changes\.reviewRequired/);
  expect(commits).toEqual([]);
  expect(readWorkingNotes(draftStore(home))[path]).toMatchObject({ note: { content: yaml('x: 48, y: 80', 'x: 0, y: 400') }, base: { content: yaml('x: 0, y: 0', 'x: 0, y: 400') } });
  await commitWorkingNotes([change(path, home)], 'board: move');
  expect(commits.map(commit => commit.notes.map((item: any) => [item.path, item.content]))).toEqual([[[path, yaml('x: 48, y: 80', 'x: 0, y: 400')]]]);
});

it.each([['Remote changes conflict with this draft. Open the note and Refresh remote version.', 'changes.remoteConflict'], ['editor.remoteConflict', 'changes.remoteConflict'], ['Moved or deleted remotely. Open the note and refresh after it is restored.', 'editor.remoteNoteMovedOrDeleted'], ['live-merge-conflict', 'live.mergeConflict']])('says in the app’s words why a commit refuses a draft blocked as %s', async (blocked, key) => {
  stubServer();
  updateWorkingNote(draftStore(home), base.path, { note: { ...base, content: '# A mine' }, base, blocked });
  const { commitWorkingNotes } = commitHook();
  await expect(commitWorkingNotes([change(base.path, home)], 'docs: update')).rejects.toThrow(`${base.path}: ${key} {}`);
});

it('says in the app’s words that a note is gone, that it conflicts, and that the selected files changed', async () => {
  stubServer();
  const { commitWorkingNotes } = commitHook();
  await expect(commitWorkingNotes([change('notes/life/none.md', home)], 'docs: update')).rejects.toThrow('changes.selectionChanged {}');
  await expect(commitWorkingNotes([change('.mygitnotes-bookmarks.yaml', home)], 'docs: update')).rejects.toThrow('changes.legacyBookmarks {}');
  const gone = { ...base, id: 'gone', path: 'notes/life/gone.md' };
  updateWorkingNote(draftStore(home), gone.path, { note: { ...gone, content: '# Mine' }, base: gone });
  await expect(commitWorkingNotes([change(gone.path, home)], 'docs: update')).rejects.toThrow(`${gone.path}: editor.remoteNoteMovedOrDeleted {}`);
  updateWorkingNote(draftStore(home), base.path, { note: { ...base, content: '# Mine' }, base: { ...base, content: '# Older' } });
  await expect(commitWorkingNotes([change(base.path, home)], 'docs: update')).rejects.toThrow(`${base.path}: changes.remoteConflict {}`);
  expect(commits).toEqual([]);
});

it('names a hosted repository by its alias when a commit stops after it', async () => {
  stubServer(other.id);
  repositories[0] = { ...home, type: 'edition', repository: '1' };
  try {
    updateWorkingNote(draftStore(repositories[0]), base.path, { note: { ...base, content: '# Mine' }, base });
    updateWorkingNote(draftStore(other), 'trpg/b.md', { note: note('trpg/b.md', 'campaign~trpg', '# B', other.revision), base: null });
    const { commitWorkingNotes } = commitHook();
    await expect(commitWorkingNotes([change(base.path, home), change('trpg/b.md', other)], 'docs: update')).rejects.toThrow(`"repositories":"${home.alias}"`);
  } finally {
    repositories[0] = home;
  }
});
