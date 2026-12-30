// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NoteItem } from '../lib/types.js';
import { useBoardNoteCreation } from './useBoardNoteCreation.js';
const api = vi.hoisted(() => ({ saveNote: vi.fn(), deleteNote: vi.fn(), fetchGitStatus: vi.fn() }));
vi.mock('../lib/api.js', () => api);
type Params = Parameters<typeof useBoardNoteCreation>[0];

/** A workspace's browser drafts, as `readDraft` and `updateDraft` keep them. */
function drafts() {
  const store = new Map<string, { note: NoteItem; base: NoteItem | null; }>();
  const key = (notebookId: string, path: string) => `${notebookId}:${path}`;
  return { store, readDraft: ((notebookId: string, path: string) => store.get(key(notebookId, path))) as unknown as Params['readDraft'], updateDraft: ((notebookId: string, path: string, entry: { note: NoteItem; base: NoteItem | null; } | null) => void (entry ? store.set(key(notebookId, path), entry) : store.delete(key(notebookId, path)))) as unknown as Params['updateDraft'], stage: (note: NoteItem, base: NoteItem | null) => (store.set(key(note.notebookId, note.path), { note, base }), note) };
}

function params(overrides: Partial<Params> = {}): Params & { kept: ReturnType<typeof drafts>; } {
  const queryClient = new QueryClient();
  vi.spyOn(queryClient, 'fetchQuery').mockResolvedValue({ notes: [] });
  const kept = drafts();
  return { kept, config: { notebooks: [{ id: 'a', root: 'notes/a', title: 'A' }, { id: 'b', root: 'notes/b', title: 'B', statuses: ['seed', 'done'] }] }, folders: [{ notebookId: 'b', path: 'reading', title: 'Reading', order: 0 }], foldersLoading: false, remote: false, canWriteNotebook: () => true, repositoryFor: (() => ({ id: 'repo', write: true })) as unknown as Params['repositoryFor'], readDraft: kept.readDraft, updateDraft: kept.updateDraft, queryClient, queryScope: { sourceId: 'local:a', revisions: {}, repositories: { a: 'repo', b: 'repo' }, drafts: {} }, stageWorkingNote: vi.fn(kept.stage), revisionFor: () => 'head', invalidateNotes: vi.fn(), setGitStatus: vi.fn(), facets: undefined, t: (key: string) => ({ 'createNote.untitled': 'Untitled', 'createNote.body': 'Write your note here.', 'board.cardLive': 'live', 'outline.readOnly': 'read-only' } as Record<string, string>)[key] ?? key, ...overrides } as Params & { kept: ReturnType<typeof drafts>; };
}

beforeEach(() => {
  vi.clearAllMocks();
  api.fetchGitStatus.mockResolvedValue({ status: {} });
  api.saveNote.mockImplementation(async input => ({ note: { ...input, id: 'new', title: 'Untitled', tags: input.metadata.tags } }));
  api.deleteNote.mockResolvedValue({ success: true });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('creates the note in the notebook asked, not the selected one, with that notebook’s initial status', async () => {
  const input = params();
  const { result } = renderHook(useBoardNoteCreation, { initialProps: input });
  const { note } = await result.current.createBoardNote({ notebookId: 'b', folder: 'reading', tag: 'virtue' });
  expect(api.saveNote).toHaveBeenCalledWith(expect.objectContaining({ path: 'notes/b/reading/untitled.md', notebookId: 'b', createOnly: true, noCommit: true }));
  expect(api.saveNote.mock.calls[0][0].metadata).toEqual({ id: 'untitled', tags: ['virtue'], status: 'seed' });
  expect(note.path).toBe('notes/b/reading/untitled.md');
  expect(input.invalidateNotes).toHaveBeenCalled();
});

it('gives the receipt back once the file is written, whatever the page did meanwhile', async () => {
  let written!: () => void;
  api.saveNote.mockImplementation(input => new Promise(resolve => written = () => resolve({ note: { ...input, id: 'new', title: 'Untitled', tags: [] } })));
  const input = params();
  const hook = renderHook(useBoardNoteCreation, { initialProps: input });
  const receipt = hook.result.current.createBoardNote({ notebookId: 'a' });
  await vi.waitFor(() => expect(api.saveNote).toHaveBeenCalled());
  // The page moves to another notebook and workspace scope while the write is out.
  hook.rerender({ ...input, queryScope: { sourceId: 'local:b', revisions: {}, repositories: { b: 'other' }, drafts: {} } });
  written();
  const { note, rollback } = await receipt;
  expect(note.path).toBe('notes/a/untitled.md');
  await rollback();
  expect(api.deleteNote).toHaveBeenCalledWith('notes/a/untitled.md', { noCommit: true, notebookId: 'a' });
});

it('rolls a local note back by deleting its uncommitted file, and says when it could not', async () => {
  const { result } = renderHook(useBoardNoteCreation, { initialProps: params() });
  const { rollback } = await result.current.createBoardNote({ notebookId: 'a' });
  api.deleteNote.mockRejectedValueOnce(new Error('The file is locked.'));
  await expect(rollback()).rejects.toThrow('The file is locked.');
});

it('in a hosted workspace stages a new browser draft, and rolls back by dropping only that draft', async () => {
  const input = params({ remote: true });
  const { result } = renderHook(useBoardNoteCreation, { initialProps: input });
  const { note, rollback } = await result.current.createBoardNote({ notebookId: 'b' });
  expect(api.saveNote).not.toHaveBeenCalled();
  expect(input.stageWorkingNote).toHaveBeenCalledWith(expect.objectContaining({ path: 'notes/b/untitled.md', notebookId: 'b', status: 'seed' }), null);
  // Says when it was made, which tells it from the next card at this path.
  expect(note.metadata.created).toEqual(expect.any(String));
  expect(input.kept.store.has(`b:${note.path}`)).toBe(true);
  await rollback();
  // Never in Git, so nothing is deleted there: the draft is simply gone.
  expect(api.deleteNote).not.toHaveBeenCalled();
  expect(input.kept.store.size).toBe(0);
});

it('numbers past existing notes and the hosted workspace’s drafts', async () => {
  const input = params({ remote: true });
  input.kept.stage({ id: 'untitled-2', path: 'notes/a/untitled-2.md', notebookId: 'a', title: 'x', content: '', metadata: {}, tags: [] }, null);
  vi.mocked(input.queryClient.fetchQuery).mockResolvedValue({ notes: [{ path: 'notes/a/untitled.md' }] });
  const { result } = renderHook(useBoardNoteCreation, { initialProps: input });
  expect((await result.current.createBoardNote({ notebookId: 'a' })).note.path).toBe('notes/a/untitled-3.md');
});

it('creates nothing where new notes start live, in a read-only notebook, or in a folder that is not there', async () => {
  const live = params({ repositoryFor: (() => ({ id: 'repo', write: true, live: true })) as unknown as Params['repositoryFor'] });
  const { result } = renderHook(useBoardNoteCreation, { initialProps: live });
  expect(result.current.newNotesLive('a')).toBe(true);
  await expect(result.current.createBoardNote({ notebookId: 'a' })).rejects.toThrow('live');
  const readOnly = renderHook(useBoardNoteCreation, { initialProps: params({ canWriteNotebook: () => false }) });
  await expect(readOnly.result.current.createBoardNote({ notebookId: 'a' })).rejects.toThrow('read-only');
  const missing = renderHook(useBoardNoteCreation, { initialProps: params() });
  await expect(missing.result.current.createBoardNote({ notebookId: 'a', folder: 'reading' })).rejects.toThrow('createNote.invalidFolder');
  expect(api.saveNote).not.toHaveBeenCalled();
});

describe('createCard', () => {
  /** The notes written so far answer the name lookup, as the server would. */
  function writtenNotes(input: ReturnType<typeof params>) {
    vi.mocked(input.queryClient.fetchQuery).mockImplementation(async () => ({ notes: api.saveNote.mock.calls.map(([saved]) => ({ path: saved.path })) }));
  }
  const at = (second: number) => vi.setSystemTime(new Date(2026, 10, 30, 15, 30, second));
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    at(12);
  });

  it('writes a timestamp-named card in the notebook’s inbox folder, which need not exist yet, with the heading, body and first status', async () => {
    const input = params();
    const { result } = renderHook(useBoardNoteCreation, { initialProps: input });
    const { note } = await result.current.createCard({ notebookId: 'b', title: 'Habits form slowly', body: 'A first thought.' });
    expect(api.saveNote).toHaveBeenCalledWith(expect.objectContaining({ path: 'notes/b/inbox/20261130153012.md', notebookId: 'b', createOnly: true, noCommit: true, content: '# Habits form slowly\n\nA first thought.\n' }));
    expect(api.saveNote.mock.calls[0][0].metadata).toEqual({ id: '20261130153012', tags: [], status: 'seed' });
    expect(note.path).toBe('notes/b/inbox/20261130153012.md');
    expect(input.invalidateNotes).toHaveBeenCalled();
  });

  it('takes the body’s first line as the title when none is typed, else the untitled word, and keeps the tags given once each', async () => {
    const { result } = renderHook(useBoardNoteCreation, { initialProps: params() });
    await result.current.createCard({ notebookId: 'a', title: ' ', body: 'Seen on the train\nmore', tags: ['zettel', ' zettel ', ''] });
    expect(api.saveNote.mock.calls[0][0].content).toBe('# Seen on the train\n\nSeen on the train\nmore\n');
    expect(api.saveNote.mock.calls[0][0].metadata.tags).toEqual(['zettel']);
    at(13);
    await result.current.createCard({ notebookId: 'a', title: '', body: '' });
    expect(api.saveNote.mock.calls[1][0].content).toBe('# Untitled\n');
  });

  it('writes in a folder the card is made for, inside the notebook, though the notebook does not list it yet', async () => {
    const { result } = renderHook(useBoardNoteCreation, { initialProps: params() });
    await result.current.createCard({ notebookId: 'b', folder: 'notes/b/zettel/cards/', title: 'x', body: '' });
    expect(api.saveNote.mock.calls[0][0].path).toBe('notes/b/zettel/cards/20261130153012.md');
    await expect(result.current.createCard({ notebookId: 'b', folder: 'notes/a/inbox', title: 'x', body: '' })).rejects.toThrow('card.invalidFolder');
    await expect(result.current.createCard({ notebookId: 'b', folder: 'notes/b/../a', title: 'x', body: '' })).rejects.toThrow('card.invalidFolder');
    expect(api.saveNote).toHaveBeenCalledTimes(1);
  });

  it('gives a second card in the same second the name with -2', async () => {
    const input = params();
    writtenNotes(input);
    const { result } = renderHook(useBoardNoteCreation, { initialProps: input });
    await result.current.createCard({ notebookId: 'a', title: 'one', body: '' });
    const { note } = await result.current.createCard({ notebookId: 'a', title: 'two', body: '' });
    expect(note.path).toBe('notes/a/inbox/20261130153012-2.md');
    expect(api.saveNote.mock.calls[1][0].metadata.id).toBe('20261130153012-2');
  });

  it('writes 25 cards in one folder over 25 seconds: no untitled cap', async () => {
    const input = params();
    writtenNotes(input);
    const { result } = renderHook(useBoardNoteCreation, { initialProps: input });
    for (let second = 0; second < 25; second++) {
      at(second);
      await result.current.createCard({ notebookId: 'a', title: '', body: '' });
    }
    expect(new Set(api.saveNote.mock.calls.map(([saved]) => saved.path)).size).toBe(25);
    expect(api.saveNote.mock.calls[24][0].path).toBe('notes/a/inbox/20261130153024.md');
  });

  it('writes a card in a repository where new notes start live, as anywhere (only a custom compilation, whose item needs its path, refuses it)', async () => {
    const live = renderHook(useBoardNoteCreation, { initialProps: params({ repositoryFor: (() => ({ id: 'repo', write: true, live: true })) as unknown as Params['repositoryFor'] }) });
    const { note } = await live.result.current.createCard({ notebookId: 'a', title: 'x', body: '', tags: ['habit'] });
    expect(note.path).toBe('notes/a/inbox/20261130153012.md');
    expect(api.saveNote.mock.calls[0][0]).toMatchObject({ path: 'notes/a/inbox/20261130153012.md', createOnly: true });
    // The 卡片 tool's blank note still waits for its check-in there.
    await expect(live.result.current.createBoardNote({ notebookId: 'a' })).rejects.toThrow('live');
  });

  it('refuses in a read-only notebook', async () => {
    const readOnly = renderHook(useBoardNoteCreation, { initialProps: params({ canWriteNotebook: () => false }) });
    await expect(readOnly.result.current.createCard({ notebookId: 'a', title: 'x', body: '' })).rejects.toThrow('read-only');
    expect(api.saveNote).not.toHaveBeenCalled();
  });

  it('in a hosted workspace stages a browser draft, numbered past another draft of that second, and rolls back by dropping it', async () => {
    const input = params({ remote: true });
    input.kept.stage({ id: '20261130153012', path: 'notes/b/inbox/20261130153012.md', notebookId: 'b', title: 'x', content: '', metadata: {}, tags: [] }, null);
    const { result } = renderHook(useBoardNoteCreation, { initialProps: input });
    const { note, rollback } = await result.current.createCard({ notebookId: 'b', title: 'Card', body: 'Body', tags: ['zettel'] });
    expect(api.saveNote).not.toHaveBeenCalled();
    expect(input.stageWorkingNote).toHaveBeenCalledWith(expect.objectContaining({ id: '20261130153012-2', path: 'notes/b/inbox/20261130153012-2.md', notebookId: 'b', title: 'Card', status: 'seed', tags: ['zettel'] }), null);
    expect(input.kept.store.has(`b:${note.path}`)).toBe(true);
    await rollback();
    expect(api.deleteNote).not.toHaveBeenCalled();
    expect([...input.kept.store.keys()]).toEqual(['b:notes/b/inbox/20261130153012.md']);
  });
});
