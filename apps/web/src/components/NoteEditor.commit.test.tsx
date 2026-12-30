// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { type ChangeEvent, createElement, forwardRef, type ReactNode, useLayoutEffect, useState } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { flushSync } from 'react-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseNoteFile, serializeNoteFile } from '@mygitnotes/core/note-file';
import { noteRefKey } from '@mygitnotes/core/note-query';
import { DEFAULT_WORKSPACE_PREFERENCES } from '@mygitnotes/core/workspace-preferences';
import { useNoteSaving } from '../app/useNoteSaving.js';
import { useQuickNoteCommit } from '../app/useQuickNoteCommit.js';
import { useWorkingNoteCommit } from '../app/useWorkingNoteCommit.js';
import { noteExternalEdit } from '../lib/external-note-edits.js';
import { mergeNote, sameIgnoringTimestamps, sameValue } from '../lib/merge-note.js';
import { ApiError } from '../lib/api.js';
import { PanelProvider } from '../lib/panel-context.js';
import type { NewVersionRequest } from '../lib/history-api.js';
import type { NoteItem } from '../lib/types.js';
import { clearCommittedNotes, readWorkingNotes, stagedEntry, updateWorkingNote, type WorkingNote, type WorkingNotes } from '../lib/working-notes.js';
import { getLocalDraft, saveLocalDraft } from '../lib/storage.js';
import { draftScope, draftStore, type WorkspaceRepository } from '../lib/workspace-repositories.js';
import { noteLocation, NoteLocationProvider } from '../lib/note-location.js';
import { type NotePublishProps, type SendNote, type WebFeature, WebFeaturesProvider } from '../lib/web-features.js';
import { NoteEditor, type NoteEditorProps } from './NoteEditor.js';

// The editor, its draft store and the commit hooks together, against a server that stores and stamps notes as the real one does:
// a person's next commit of a note never conflicts with their own previous one, whatever they typed meanwhile.

/** The editor's own report of an edit, before anything is rendered. */
let editorChange: (content: string) => void;
vi.mock('./MarkdownEditor.js', () => ({ MarkdownEditor: forwardRef<unknown, { content: string; onChange: (content: string) => void; }>(({ content, onChange }, _ref) => (editorChange = onChange, createElement('textarea', { 'aria-label': 'Note content', value: content, onChange: (event: ChangeEvent<HTMLTextAreaElement>) => onChange(event.target.value) }))) }));

const PATH = 'notes/a.md', NOTEBOOK = 'notes~a';
const repository = { id: 'github:me/notes@main', alias: 'notes', type: 'github', repository: 'me/notes', branch: 'main', revision: 'r0', write: true, notebooks: [NOTEBOOK], title: 'notes', defaultNotebook: null, preferences: DEFAULT_WORKSPACE_PREFERENCES, config: null, configRevision: '' } as WorkspaceRepository;
const store = draftStore(repository);
const item = (raw: string, revision: string): NoteItem => ({ id: PATH, path: PATH, notebookId: NOTEBOOK, tags: [], ...parseNoteFile(raw, PATH), revision });

/** What the note's info panel last gave an edition's publish rows. */
let slot: NotePublishProps | undefined;
const pages: WebFeature = { id: 'pages', publish: props => (slot = props, null) };
const Located = ({ children }: { children?: ReactNode; }) => <NoteLocationProvider locate={ref => noteLocation('A', repository, ref.path)}>{children}</NoteLocationProvider>;

/** Every head's file, oldest first; null before the note exists. */
let heads: (string | null)[];
const head = () => `r${heads.length - 1}`;
const committed = () => heads.at(-1) === null ? undefined : item(heads.at(-1)!, head());
/** Holds the commit's answer, the workspace refresh after it, or the end of that refresh once the page has the committed note, or the read a refresh from the notice makes, until released. */
type Gate = 'commit' | 'refresh' | 'refreshed' | 'restore';
let gates: Partial<Record<Gate, Promise<void>>>;
const hold = (gate: Gate) => {
  let release = () => {};
  gates[gate] = new Promise<void>(resolve => (release = () => {
    gates[gate] = undefined;
    resolve();
  }));
  return () =>
    act(async () => {
      release();
      await vi.advanceTimersByTimeAsync(0);
    });
};
/** Runs once as the head's notes are answered. */
let atRead: (() => void) | undefined;
let staleHead: number | undefined, staleList: number | undefined, loseAnswer: boolean, failRead: boolean, readFailure: Error | undefined, errors: string[];

function stubServer() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      if (url === '/api/workspace?fresh=1') return Response.json({ keyedConfig: null, local: false, defaultRepository: repository.id, repositories: [{ ...repository, revision: head() }], coreUpdate: false });
      if (url === '/api/notes/read-batch') {
        if (failRead) {
          failRead = false;
          return Response.json({ error: 'Unavailable.' }, { status: 503 });
        }
        if (!atRead) return Response.json({ notes: [committed() ?? []].flat() });
        // Answered in one task with what happens then, so that nothing is rendered before the commit goes on, as in a browser.
        await new Promise(resolve => setTimeout(resolve, 5));
        const notes = [committed() ?? []].flat();
        atRead();
        atRead = undefined;
        return { ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }), json: async () => ({ notes }), text: async () => JSON.stringify({ notes }) } as Response;
      }
      if (url === '/api/notes/commit') {
        const [note] = body.notes;
        if (body.revision !== head()) return Response.json({ error: 'The repository changed.' }, { status: 409 });
        if (note.createOnly && heads.at(-1) !== null) return Response.json({ error: `A note already exists at ${PATH}.` }, { status: 409 });
        // The server's clock is not the browser's.
        heads.push(serializeNoteFile(PATH, note.metadata, note.content, Boolean(note.createOnly), new Date(Date.now() + 5000), heads.at(-1) ?? undefined));
        const revision = head();
        await gates.commit;
        if (loseAnswer) {
          loseAnswer = false;
          throw new TypeError('Failed to fetch');
        }
        return Response.json({ revision, commit: { commitHash: revision } });
      }
      throw new Error(`Unexpected request ${url}`);
    }),
  );
}

/** What the page does besides typing in the editor: the Changes dialog's commit, a draft another browser tab stored, and closing and opening the note. */
let page: { otherTabRefused: (content: string, drop?: boolean) => void; showStored: () => void; commitFromChanges: (version?: NewVersionRequest) => Promise<void>; otherTabTypes: (content: string) => void; otherTabStores: (content: string) => void; otherTabCommits: (content: string) => (step?: 'stored' | 'told') => void; reopen: () => void; };

/** What App does around an editor: the draft store, the committed note its queries hold, and the commit from the footer. */
function Host({ opened }: { opened: NoteItem; }) {
  const [shown, setShown] = useState(true);
  const [drafts, setDrafts] = useState<WorkingNotes>(() => readWorkingNotes(store));
  const [listed, setListed] = useState(committed);
  const [last, setLast] = useState(opened);
  const stageWorkingNote = (note: NoteItem, base: NoteItem | null, blocked?: string, _deleted?: boolean, sent?: WorkingNote['sent']) => {
    const previous = readWorkingNotes(store)[PATH];
    const entry = stagedEntry(previous, note, base, { blocked, sent });
    if (sameValue(previous, entry)) return note;
    const next = updateWorkingNote(store, PATH, entry);
    // `act` renders again before the save's promise settles, which a browser does not: a draft that stays absent must not render, or the editor saves forever.
    if (previous || next[PATH]) {
      setDrafts(next);
      setLast(note);
    }
    return note;
  };
  // The committed note is read again as the head moves, and once more by the footer's commit at its end.
  const refreshListed = async () => {
    await gates.refresh;
    setListed(staleList === undefined ? committed() : item(heads[staleList]!, `r${staleList}`));
  };
  const refreshWorkspace = async () => {
    await refreshListed();
    await gates.refreshed;
  };
  const t = ((key: string) => key) as never;
  const { handleSaveNote } = useNoteSaving({ canWriteNotebook: () => true, remote: true, readDraft: () => readWorkingNotes(store)[PATH], readCommittedNote: (async () => committed()) as never, t, stageWorkingNote, invalidateNotes: () => {}, setEditingNote: () => {}, setGitStatus: () => {}, defaultDraftScope: '' });
  const clearCommittedDrafts = (_repository: WorkspaceRepository, sent: WorkingNotes, landed?: Parameters<typeof clearCommittedNotes>[2]) => setDrafts(clearCommittedNotes(store, sent, landed));
  const { commitWorkingNotes } = useWorkingNoteCommit({ documents: [], sourceId: repository.id, t, stageWorkingNote, clearCommittedDrafts, setRepositoryRevision: () => void refreshListed(), setActionError: error => errors.push(String(error)) });
  const { commitNoteFile } = useQuickNoteCommit({ remote: true, repositoryFor: () => repository, refreshWorkspace: refreshWorkspace as never, clearCommittedDrafts, setRepositoryRevision: () => void refreshListed(), commitWorkingNotes, activeWorkingNotes: drafts, t });
  const draft = drafts[PATH];
  useLayoutEffect(() => {
    page = {
      commitFromChanges: version => commitWorkingNotes([{ path: PATH, repository: repository.id }], 'message', version),
      otherTabTypes: content => {
        const base = item(heads[0]!, 'r0');
        setDrafts(updateWorkingNote(store, PATH, { note: { ...base, content }, base }));
      },
      otherTabRefused: (content, drop) => {
        const draft = readWorkingNotes(store)[PATH], base = draft?.base ?? item(heads[0]!, 'r0');
        updateWorkingNote(store, PATH, { note: { ...(draft?.note ?? base), content }, base, blocked: 'editor.remoteConflict' });
        saveLocalDraft(`${draftScope(repository)}:conflict`, PATH, content, base.metadata);
        // Refreshed there as well: only the copy is left.
        if (drop) updateWorkingNote(store, PATH, null);
      },
      showStored: () => setDrafts(readWorkingNotes(store)),
      otherTabStores: content => {
        const draft = readWorkingNotes(store)[PATH], base = draft?.base ?? committed()!;
        updateWorkingNote(store, PATH, { note: { ...(draft?.note ?? base), content }, base });
      },
      otherTabCommits: content => {
        page.otherTabStores(content);
        const entry = readWorkingNotes(store)[PATH], onto = head();
        heads.push(serializeNoteFile(PATH, entry.note.metadata, content, false, new Date(Date.now() + 5000), heads.at(-1)!));
        const note = { sent: entry.note, base: entry.base, stored: committed()!, onto };
        // Its draft goes from the shared storage, then it tells the other tabs; either may reach this one first.
        return step => {
          if (step !== 'told') setDrafts(clearCommittedNotes(store, { [PATH]: entry }, { [PATH]: note }));
          if (step === 'stored') return;
          const channel = new BroadcastChannel('mygitnotes:committed-notes');
          channel.postMessage({ scope: draftScope(repository), notes: [note] });
          channel.close();
        };
      },
      reopen: () => {
        flushSync(() => setShown(false));
        setShown(true);
      },
    };
  });
  const props: Partial<NoteEditorProps> = {
    note: draft?.note ?? listed ?? last,
    remoteBase: draft?.base || listed,
    conflictReason: draft?.blocked,
    isDirty: Boolean(draft),
    onSave: params => handleSaveNote({ ...params, notebookId: NOTEBOOK }) as Promise<NoteItem>,
    onCommitFile: (path, version, through) => commitNoteFile(path, NOTEBOOK, version, through).catch(error => {
      errors.push((error as Error).message);
      throw error;
    }),
    onReadRemote: draft?.base === null || !listed ? undefined : async () => {
      if (readFailure) throw readFailure;
      if (staleHead !== undefined) return item(heads[staleHead]!, `r${staleHead}`);
      const latest = committed();
      if (!latest) throw new ApiError('Not found', 404);
      return latest;
    },
    onMarkConflict: (reason, note, base) => void stageWorkingNote(note, base, reason),
    onRestoreFile: async (_path, beforeDrop) => {
      await gates.restore;
      beforeDrop?.();
      setDrafts(updateWorkingNote(store, PATH, null));
      return committed() ?? null;
    },
    draftMode: true,
    autoSave: true,
    frame: 'pane',
    active: true,
    statuses: [],
    branch: 'main',
    draftScope: draftScope(repository),
  };
  return shown ? createElement(NoteEditor, props as NoteEditorProps) : null;
}

const START = '---\ntitle: Alpha\ncreated: 2026-01-01T00:00:00.000Z\nupdated: 2026-01-01T00:00:00.000Z\n---\n\n# Alpha\n';
const wait = (ms: number) => act(async () => void await vi.advanceTimersByTimeAsync(ms));
const text = () => (screen.getByLabelText('Note content') as HTMLTextAreaElement).value;
const type = async (value: string) => {
  fireEvent.change(screen.getByLabelText('Note content'), { target: { value } });
  await wait(100);
};
const commit = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Commit' }));
  fireEvent.click(screen.getByRole('button', { name: 'Click again to commit' }));
  await wait(0);
};
async function open(existing = true) {
  if (existing) heads = [START];
  else {
    heads = [null];
    updateWorkingNote(store, PATH, { note: { id: PATH, path: PATH, notebookId: NOTEBOOK, title: 'Alpha', tags: [], metadata: { title: 'Alpha' }, content: '# Alpha\n', revision: 'r0' }, base: null });
  }
  render(createElement(WebFeaturesProvider, { features: [pages] }, createElement(Located, null, createElement(PanelProvider, null, createElement(Host, { opened: committed() ?? readWorkingNotes(store)[PATH].note })))));
  await wait(0);
}
/** The person's text is the head's, nothing waits, and nobody was told of a change that no one else made. */
const settled = async (body: string) => {
  await wait(120_000);
  expect(errors).toEqual([]);
  expect(committed()!.content).toBe(body);
  expect(text()).toBe(body);
  expect(readWorkingNotes(store)).toEqual({});
  expect(screen.queryByText(/remote changes/i)).toBeNull();
};

/** Delivers at once: the tests hold the clock a real channel would answer on. */
class Channel {
  static open = new Set<Channel>();
  onmessage?: (event: { data: unknown; }) => void;
  constructor(readonly name: string) {
    Channel.open.add(this);
  }
  postMessage(data: unknown) {
    for (const other of Channel.open) if (other !== this && other.name === this.name) other.onmessage?.({ data: structuredClone(data) });
  }
  close() {
    Channel.open.delete(this);
  }
}

beforeEach(() => {
  vi.stubGlobal('BroadcastChannel', Channel);
  localStorage.clear();
  vi.useFakeTimers();
  gates = {};
  staleHead = staleList = undefined;
  loseAnswer = failRead = false;
  readFailure = undefined;
  atRead = undefined;
  errors = [];
  slot = undefined;
  stubServer();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it.each([['one final newline', '\n'], ['no final newline', ''], ['blank lines at the end', '\n\n\n']])('commits a note three times in a row when its text ends in %s', async (_name, end) => {
  await open();
  await type(`# Alpha\nFirst.${end}`);
  await commit();
  await type(`# Alpha\nFirst.\nSecond.${end}`);
  await commit();
  await type(`# Alpha\nFirst.\nSecond.\nThird.${end}`);
  await commit();
  await settled('# Alpha\nFirst.\nSecond.\nThird.\n');
  expect(heads).toHaveLength(4);
});

it.each([['an existing note', true], ['a new note', false]])('keeps what is typed while the commit of %s runs, and commits it next', async (_name, existing) => {
  await open(existing);
  await type('# Alpha\nFirst.');
  const answer = hold('commit');
  await commit();
  await type('# Alpha\nFirst, and more.');
  await answer();
  await wait(60_000);
  expect(text()).toBe('# Alpha\nFirst, and more.');
  await commit();
  await settled('# Alpha\nFirst, and more.\n');
  expect(heads).toHaveLength(3);
});

it.each([['an existing note', true], ['a new note', false]])('keeps what is typed after the commit of %s landed but before the page read it back', async (_name, existing) => {
  await open(existing);
  await type('# Alpha\nFirst.');
  const refreshed = hold('refresh');
  await commit();
  await type('# Alpha\nFirst, and more.');
  await refreshed();
  await wait(60_000);
  expect(text()).toBe('# Alpha\nFirst, and more.');
  await commit();
  await settled('# Alpha\nFirst, and more.\n');
  expect(heads).toHaveLength(3);
});

it.each([['one final newline', '\n'], ['no final newline', ''], ['blank lines at the end', '\n\n\n']])('commits a note again when the page has the committed note before the commit is done, its text ending in %s', async (_name, end) => {
  await open();
  for (const body of ['# Alpha\nFirst.', '# Alpha\nFirst.\nSecond.', '# Alpha\nFirst, again.\nSecond.']) {
    await type(body + end);
    const finished = hold('refreshed');
    await commit();
    await finished();
  }
  await settled('# Alpha\nFirst, again.\nSecond.\n');
});

it('commits a new note again right after its first commit', async () => {
  await open(false);
  await commit();
  await type('# Alpha\nFirst.');
  await commit();
  await settled('# Alpha\nFirst.\n');
});

it('leaves no draft when what was typed during the commit is taken back', async () => {
  await open();
  await type('# Alpha\nFirst.');
  const answer = hold('commit');
  await commit();
  await type('# Alpha\nFirst.x');
  await type('# Alpha\nFirst.');
  await answer();
  await settled('# Alpha\nFirst.\n');
});

it.each([['with', '\n'], ['without', '']])('stages an undo to the text from before the commit made while it runs, %s a final newline', async (_name, end) => {
  await open();
  await type(`# Alpha\nFirst.${end}`);
  const answer = hold('commit');
  await commit();
  await type('# Alpha\n');
  await answer();
  await wait(60_000);
  expect(text()).toBe('# Alpha\n');
  expect(readWorkingNotes(store)[PATH]).toMatchObject({ note: { content: '# Alpha\n' }, base: { revision: 'r1' } });
  await commit();
  await settled('# Alpha\n');
});

it('keeps an edit not rendered yet when the commit lands', async () => {
  await open();
  await type('# Alpha\nFirst.\n');
  let release = () => {};
  gates.commit = new Promise(resolve => (release = resolve));
  await commit();
  await act(async () => {
    fireEvent.change(screen.getByLabelText('Note content'), { target: { value: '# Alpha\nFirst, and more.\n' } });
    release();
    await vi.advanceTimersByTimeAsync(0);
  });
  await commit();
  await settled('# Alpha\nFirst, and more.\n');
});

it('commits a line added right after another tab committed the one above it', async () => {
  await open();
  act(() => page.otherTabTypes('# Alpha\nOther tab.'));
  await wait(100);
  act(() => page.otherTabCommits('# Alpha\nOther tab.')());
  await wait(0);
  expect(text()).toBe('# Alpha\nOther tab.\n');
  await type('# Alpha\nOther tab.\nThis tab.\n');
  await commit();
  await settled('# Alpha\nOther tab.\nThis tab.\n');
  expect(heads).toHaveLength(3);
});

it('never takes text behind another tab’s commit for an edit that undoes it', async () => {
  await open();
  act(() => page.otherTabTypes('# Alpha\nOther'));
  await wait(100);
  act(() => page.otherTabCommits('# Alpha\nOther tab.\n')());
  await wait(0);
  await type(`${text()}This tab.\n`);
  await commit();
  await settled('# Alpha\nOther tab.\nThis tab.\n');
});

it('goes on from another tab’s commit it hears of after going back to the text from before, more keystrokes ago than it remembers', async () => {
  await open();
  for (let length = 1; length <= 12; length++) {
    act(() => page.otherTabTypes(`# Alpha\n${'abcdefghijkl'.slice(0, length)}`));
    await wait(0);
  }
  const land = page.otherTabCommits('# Alpha\nabcdefghijkl');
  act(() => land('stored'));
  await wait(0);
  act(() => land('told'));
  await wait(0);
  expect(text()).toBe('# Alpha\nabcdefghijkl\n');
  await type('# Alpha\nabcdefghijkl\nMore.\n');
  await commit();
  await settled('# Alpha\nabcdefghijkl\nMore.\n');
});

it('keeps what is typed here while another tab’s commit runs as an edit of that commit', async () => {
  await open();
  act(() => page.otherTabTypes('# Alpha\nabc'));
  await wait(0);
  const land = page.otherTabCommits('# Alpha\nabc');
  await type('# Alpha\nabcx');
  act(() => land('stored'));
  await wait(0);
  act(() => land('told'));
  await type('# Alpha\nabcxy');
  await commit();
  await settled('# Alpha\nabcxy\n');
});

it('catches up with two commits of another tab made while this one slept behind its typing', async () => {
  await open();
  act(() => page.otherTabTypes('# Alpha\nabc'));
  await wait(0);
  const first = page.otherTabCommits('# Alpha\nabcdef');
  let second = first;
  act(() => {
    // Asleep, this tab renders nothing until both are over.
    first('stored');
    second = page.otherTabCommits('# Alpha\nabcdef\nghi');
    second('stored');
  });
  await wait(0);
  act(() => {
    first('told');
    second('told');
  });
  await settled('# Alpha\nabcdef\nghi\n');
});

it('shows a draft another tab made on the head from before the commit, and keeps its text when typing on', async () => {
  await open();
  await type('# Alpha\nFirst.\n');
  await commit();
  act(() => page.otherTabTypes('# Alpha\nFirst.\nOther tab.\n'));
  await wait(100);
  expect(text()).toBe('# Alpha\nFirst.\nOther tab.\n');
  await type('# Alpha\nFirst.\nOther tab.\nThis tab.\n');
  expect(readWorkingNotes(store)[PATH].note.content).toBe('# Alpha\nFirst.\nOther tab.\nThis tab.\n');
});

it.each([['with', '\n'], ['without', '']])('commits again from the editor after a commit from Changes, whatever was typed meanwhile, %s a final newline', async (_name, end) => {
  await open();
  await type(`# Alpha\nFirst.${end}`);
  const answer = hold('commit'), refreshed = hold('refresh');
  let sent = Promise.resolve();
  act(() => void (sent = page.commitFromChanges()));
  await wait(0);
  await type(`# Alpha\nFirst.\nSecond.${end}`);
  await answer();
  await act(() => sent);
  await type(`# Alpha\nFirst.\nSecond.\nThird.${end}`);
  await refreshed();
  await wait(60_000);
  await commit();
  await settled('# Alpha\nFirst.\nSecond.\nThird.\n');
  expect(heads).toHaveLength(3);
});

it.each([['an existing note', true], ['a new note', false]])('goes on in the editor opened again while the commit of %s runs', async (_name, existing) => {
  await open(existing);
  await type('# Alpha\nFirst.');
  const answer = hold('commit'), refreshed = hold('refresh');
  await commit();
  act(() => page.reopen());
  await wait(100);
  await answer();
  await type('# Alpha\nFirst.\nSecond.');
  await refreshed();
  await wait(60_000);
  await commit();
  await settled('# Alpha\nFirst.\nSecond.\n');
  expect(heads).toHaveLength(3);
});

it('does not put the text from before the commit back when a server still answers from the old head', async () => {
  await open();
  await type('# Alpha\nFirst.');
  await commit();
  staleHead = 0;
  await wait(120_000);
  expect(text()).toBe('# Alpha\nFirst.\n');
  await type('# Alpha\nFirst.\nSecond.\n');
  staleHead = undefined;
  await commit();
  await settled('# Alpha\nFirst.\nSecond.\n');
});

it('does not go back to the text the page opened on when the listing after a commit is that old', async () => {
  await open();
  heads.push(heads[0]);
  await wait(61_000);
  let body = '# Alpha\n';
  for (let count = 0; count < 12; count++) await type(body += 'x');
  staleList = 0;
  await commit();
  expect(text()).toBe(`${body}\n`);
  await type(`${body}\nMore.\n`);
  staleList = undefined;
  await commit();
  await settled(`${body}\nMore.\n`);
});

it.each([['an existing note with a final newline', true, '\n'], ['an existing note without one', true, ''], ['a new note with a final newline', false, '\n'], ['a new note without one', false, '']] as const)('goes on from a commit whose answer was lost once it is sent again: %s', async (_name, existing, end) => {
  await open(existing);
  await type(`# Alpha\nFirst.${end}`);
  loseAnswer = true;
  await commit();
  expect(errors.splice(0)).toEqual(['Failed to fetch']);
  const refreshed = hold('refresh');
  await commit();
  await type(`# Alpha\nFirst.\nSecond.${end}`);
  await refreshed();
  await commit();
  await settled('# Alpha\nFirst.\nSecond.\n');
  expect(heads).toHaveLength(3);
});

it('keeps what is typed while a new note’s lost commit is found again, and commits it next', async () => {
  await open(false);
  await type('# Alpha\nFirst.');
  loseAnswer = true;
  await commit();
  expect(errors.splice(0)).toEqual(['Failed to fetch']);
  atRead = () => editorChange('# Alpha\nFirst, and more.');
  await commit();
  await wait(200);
  expect(text()).toBe('# Alpha\nFirst, and more.');
  await commit();
  await settled('# Alpha\nFirst, and more.\n');
  expect(heads).toHaveLength(3);
});

it('keeps both texts when another person made a note at the new note’s path', async () => {
  await open(false);
  await type('# Alpha\nMine.');
  heads.push('# Theirs\n');
  await commit();
  expect(errors).toEqual(['files.moveTaken']);
  expect(committed()!.content).toBe('# Theirs\n');
  expect(text()).toBe('# Alpha\nMine.');
  expect(readWorkingNotes(store)[PATH]).toMatchObject({ base: null, note: { content: '# Alpha\nMine.' } });
});

it('never drops another person’s change that came in behind a lost answer, when a key is pressed as the head is read', async () => {
  await open();
  await type('# Alpha\n\nTop.\n\nMiddle.\n\nEnd.\n');
  await commit();
  await wait(200);
  await type('# Alpha\n\nTop, mine.\n\nMiddle.\n\nEnd.\n');
  loseAnswer = true;
  await commit();
  await wait(200);
  heads.push(heads.at(-1)!.replace('End.', 'End, theirs.'));
  atRead = () => editorChange('# Alpha\n\nTop, mine, more.\n\nMiddle.\n\nEnd.\n');
  await commit();
  await wait(200);
  await wait(61_000);
  expect(readWorkingNotes(store)[PATH].blocked).toBeUndefined();
  await commit();
  await wait(200);
  if (readWorkingNotes(store)[PATH]) await commit();
  await wait(200);
  expect(committed()!.content).toBe('# Alpha\n\nTop, mine, more.\n\nMiddle.\n\nEnd, theirs.\n');
  expect(text()).toBe(committed()!.content);
});

it('keeps typing that no storage took when another tab’s commit lands during its own', async () => {
  await open();
  await type('# Alpha\nFirst.\n');
  const answer = hold('commit');
  await commit();
  const land = page.otherTabCommits('# Alpha\nOther tab.\n');
  const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError');
  });
  await type('# Alpha\nFirst.\nTyped.\n');
  full.mockRestore();
  act(() => land());
  await wait(0);
  expect(text()).toContain('Typed.');
  await answer();
  await wait(61_000);
  expect(text()).toContain('Typed.');
});

it('says so when a new version has no change to commit', async () => {
  await open();
  await type('# Alpha\nFirst.');
  loseAnswer = true;
  await commit();
  let refused: Error | undefined;
  await act(async () => void await page.commitFromChanges({ path: PATH, name: 'v1', note: '', today: '2026-12-29' }).catch(error => (refused = error)));
  expect(refused?.message).toBe('history.versionAlreadyCommitted');
  expect(heads).toHaveLength(2);
});

it('still refuses to commit over another person’s change to the same line made after the first commit', async () => {
  await open();
  await type('# Alpha\nFirst.');
  const refreshed = hold('refresh');
  await commit();
  await type('# Alpha\nMine.');
  heads.push(heads.at(-1)!.replace('First.', 'Theirs.'));
  await refreshed();
  await commit();
  expect(errors.join()).toContain('changes.remoteConflict');
  expect(committed()!.content).toBe('# Alpha\nTheirs.\n');
  expect(text()).toBe('# Alpha\nMine.');
  expect(readWorkingNotes(store)[PATH].note.content).toBe('# Alpha\nMine.');
});

it.each([['once', 1], ['through several commits', 3]])('commits a new note typed on after its first answer was lost, %s', async (_name, times) => {
  await open(false);
  await type('# Alpha\nFirst.');
  loseAnswer = true;
  await commit();
  expect(committed()!.content).toBe('# Alpha\nFirst.\n');
  errors = [];
  let body = '# Alpha\nFirst.';
  for (let i = 0; i < times; i++) {
    body += `\nMore ${i}.`;
    await type(body);
    await commit();
  }
  await settled(`${body}\n`);
  expect(heads).toHaveLength(2 + times);
});

it('still refuses a new note typed on after a lost answer when the file holds another text', async () => {
  await open(false);
  await type('# Alpha\nFirst.');
  loseAnswer = true;
  await commit();
  heads.push(heads.at(-1)!.replace('First.', 'Theirs.'));
  await type('# Alpha\nFirst.\nSecond.');
  errors = [];
  await commit();
  expect(errors).toEqual(['files.moveTaken']);
  expect(committed()!.content).toBe('# Alpha\nTheirs.\n');
  expect(readWorkingNotes(store)[PATH]).toMatchObject({ base: null, note: { content: '# Alpha\nFirst.\nSecond.' } });
});

it('goes on from the text that landed when the head could not be read for a commit in between', async () => {
  await open(false);
  await type('# Alpha\nFirst.');
  loseAnswer = true;
  await commit();
  await type('# Alpha\nFirst.\nSecond.');
  failRead = true;
  await commit();
  expect(errors.at(-1)).toContain('A note already exists');
  await type('# Alpha\nFirst.\nSecond.\nThird.');
  errors = [];
  await commit();
  await settled('# Alpha\nFirst.\nSecond.\nThird.\n');
});

const notice = () => {
  const notices = document.querySelectorAll<HTMLElement>('.editor-notice');
  expect(notices).toHaveLength(1);
  return notices[0]!;
};
const actions = () => within(notice()).getAllByRole('button').map(button => button.textContent || button.getAttribute('aria-label'));

it.each([['the editor', commit], ['Changes', () => act(() => page.commitFromChanges().catch(() => {}))]])('says at once why a commit from %s was refused, and lets the person compare and keep their text', async (_name, send) => {
  const writeText = vi.fn(async () => {});
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }));
  await open();
  await type('# Alpha\nMine.');
  heads.push(START.replace('# Alpha\n', '# Alpha\nTheirs.\n'));
  await send();
  expect(notice()).toHaveTextContent('Remote changes conflict with your draft.');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(actions()).toEqual(['Compare', 'Copy my version', 'Refresh remote version', 'Download my draft']);
  fireEvent.click(screen.getByRole('button', { name: 'Compare' }));
  await wait(0);
  const diff = () => screen.getByLabelText('Your version against the note').textContent;
  expect(diff()).toMatch(/-Theirs\.[^]*\+Mine\./);
  fireEvent.click(screen.getByRole('button', { name: 'Copy my version' }));
  await wait(0);
  expect(writeText).toHaveBeenCalledWith(expect.stringContaining('# Alpha\nMine.'));
  // Taking the remote version over keeps the person's own beside it.
  fireEvent.click(screen.getByRole('button', { name: 'Refresh remote version' }));
  await wait(0);
  expect(text()).toBe('# Alpha\nTheirs.\n');
  expect(actions()).toEqual(['Compare', 'Copy my version', 'Download my draft', 'Dismiss notice']);
  fireEvent.click(screen.getByRole('button', { name: 'Compare' }));
  expect(diff()).toMatch(/-Theirs\.[^]*\+Mine\./);
  // The note is edited and committed from there on.
  await type('# Alpha\nTheirs.\nMine.\n');
  errors = [];
  await commit();
  expect(errors).toEqual([]);
  expect(committed()!.content).toBe('# Alpha\nTheirs.\nMine.\n');
});

const copy = () => getLocalDraft(`${draftScope(repository)}:conflict`, PATH)?.content;
const refresh = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Refresh remote version' }));
  await wait(0);
};
const OLDER = '# Alpha\nMine.', NEWER = '# Alpha\nMine, and an hour of typing in the other tab.';
/** This tab shows OLDER, saved; asleep since, it has not seen NEWER typed and refused in another tab over a conflicting head. */
async function sleepBehind(drop = false) {
  await open();
  await type(OLDER);
  heads.push(START.replace('# Alpha\n', '# Alpha\nTheirs.\n'));
  await wait(1000);
  page.otherTabRefused(NEWER, drop);
}

it.each([['the refused draft first', () => act(() => page.showStored())], ['the remote note first', () => act(() => void window.dispatchEvent(new Event('online')))]])('takes the newer text another tab stored when a tab that slept hears of %s', async (_name, wake) => {
  await sleepBehind();
  await wake();
  await wait(100);
  expect(text()).toBe(NEWER);
  expect(notice()).toHaveTextContent('Remote changes conflict with your draft.');
  expect(copy()).toBe(NEWER);
  expect(readWorkingNotes(store)[PATH].note.content).toBe(NEWER);
  await refresh();
  expect(text()).toBe('# Alpha\nTheirs.\n');
  expect(copy()).toBe(NEWER);
  fireEvent.click(screen.getByRole('button', { name: 'Compare' }));
  expect(screen.getByLabelText('Your version against the note')).toHaveTextContent('an hour of typing');
});

it.each(['before', 'while'])('keeps the newer text another tab adds to the refused draft %s the remote version is refreshed here', async when => {
  await sleepBehind();
  act(() => page.showStored());
  await wait(0);
  const release = hold('restore');
  if (when === 'while') await refresh();
  page.otherTabStores(`${NEWER} And more.`);
  if (when === 'before') await refresh();
  await release();
  expect(text()).toBe('# Alpha\nTheirs.\n');
  expect(copy()).toBe(`${NEWER} And more.`);
});

it('shows a blocked note with what another tab adds to its draft', async () => {
  await sleepBehind();
  act(() => page.showStored());
  await wait(0);
  act(() => {
    page.otherTabRefused(`${NEWER} And more.`);
    page.showStored();
  });
  await wait(0);
  expect(text()).toBe(`${NEWER} And more.`);
  expect(copy()).toBe(`${NEWER} And more.`);
});

it('does not put the older text of a tab that slept over the copy another tab left as it refreshed', async () => {
  await sleepBehind(true);
  act(() => void window.dispatchEvent(new Event('online')));
  await wait(100);
  expect(copy()).toBe(NEWER);
  // Its text is only behind: the note as it is now is shown, with the newer copy beside it.
  expect(text()).toBe('# Alpha\nTheirs.\n');
  expect(actions()).toEqual(['Compare', 'Copy my version', 'Download my draft', 'Dismiss notice']);
});

it('keeps the person’s text in the notice after a refresh when the browser cannot store the copy', async () => {
  const setItem = Storage.prototype.setItem;
  const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function(this: Storage, key: string, value: string) {
    if (key.includes(':conflict:')) throw new DOMException('full', 'QuotaExceededError');
    setItem.call(this, key, value);
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    await open();
    await type(OLDER);
    heads.push(START.replace('# Alpha\n', '# Alpha\nTheirs.\n'));
    await commit();
    await refresh();
    expect(text()).toBe('# Alpha\nTheirs.\n');
    expect(notice()).toHaveTextContent('This browser could not store it: copy or download it before you leave this note.');
    expect(actions()).toEqual(['Compare', 'Copy my version', 'Download my draft', 'Dismiss notice']);
    fireEvent.click(screen.getByRole('button', { name: 'Compare' }));
    expect(screen.getByLabelText('Your version against the note').textContent).toMatch(/-Theirs\.[^]*\+Mine\./);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss notice' }));
    expect(document.querySelector('.editor-notice')).toBeNull();
  } finally {
    full.mockRestore();
    vi.mocked(console.error).mockRestore();
  }
});

it.each([['is gone', () => new ApiError('Not found', 404), 'This note was deleted remotely.'], ['moved', () => new ApiError('Not found', 404, undefined, undefined, false, { movedTo: 'notes/b.md' }), 'This note was moved to notes/b.md.'], ['cannot be read', () => new ApiError('GitHub request failed (502).', 502), 'The remote version could not be read. Try comparing again later.'], ['is out of reach', () => new TypeError('Failed to fetch'), 'The server could not be reached, so there is nothing to compare with yet.']])('says in the app’s words when the note to compare with %s', async (_name, failure, words) => {
  await open();
  await type('# Alpha\nMine.');
  heads.push(START.replace('# Alpha\n', '# Alpha\nTheirs.\n'));
  await commit();
  readFailure = failure();
  fireEvent.click(screen.getByRole('button', { name: 'Compare' }));
  await wait(0);
  expect(notice()).toHaveTextContent(words);
  expect(notice()).not.toHaveTextContent(readFailure.message);
});

it('keeps what is typed while a commit is being refused', async () => {
  await open();
  await type('# Alpha\nMine.');
  heads.push(START.replace('# Alpha\n', '# Alpha\nTheirs.\n'));
  atRead = () => editorChange('# Alpha\nMine, and more.');
  await commit();
  await wait(200);
  expect(text()).toBe('# Alpha\nMine, and more.');
  expect(readWorkingNotes(store)[PATH]).toMatchObject({ blocked: expect.any(String), note: { content: '# Alpha\nMine, and more.' } });
});

it('says a note was deleted as soon as its commit is refused for that, offering the draft', async () => {
  await open();
  await type('# Alpha\nMine.');
  heads.push(null);
  await commit();
  expect(notice()).toHaveTextContent('This note was deleted remotely.');
  expect(actions()).toEqual(['Download my draft']);
  expect(text()).toBe('# Alpha\nMine.');
});

it('brings another person’s change to other lines in for review instead of dropping it', async () => {
  await open();
  await type('# Alpha\n\nTop.\n\nMiddle.\n\nEnd.\n');
  const refreshed = hold('refresh');
  await commit();
  await type('# Alpha\n\nTop, mine.\n\nMiddle.\n\nEnd.\n');
  heads.push(heads.at(-1)!.replace('End.', 'End, theirs.'));
  await commit();
  await refreshed();
  await wait(60_000);
  expect(text()).toBe('# Alpha\n\nTop, mine.\n\nMiddle.\n\nEnd, theirs.\n');
});

/** An edition's own route, which checks the text in on the head as Pro's does, and answers the commit. */
const editionRoute = (gate?: Promise<void>): SendNote & { sent: Parameters<SendNote>[0][]; } => {
  const sent: Parameters<SendNote>[0][] = [];
  return Object.assign(async (note: Parameters<SendNote>[0]) => {
    sent.push(note);
    if (note.revision !== head()) throw new Error('reconfirm');
    heads.push(serializeNoteFile(PATH, note.metadata, note.content, heads.at(-1) === null, new Date(Date.now() + 5000), heads.at(-1) ?? undefined));
    const revision = head();
    await gate;
    return { revision };
  }, { sent });
};
const openInfo = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Frontmatter' }));
  await wait(0);
  expect(slot?.commit).toBeDefined();
};
/** Presses the edition's button, holding what came of it. */
const press = async (send: SendNote) => {
  const outcome: { landed?: boolean; error?: string; } = {};
  void slot!.commit!(send).then(landed => (outcome.landed = landed), error => (outcome.error = (error as Error).message));
  await wait(0);
  return outcome;
};

it.each([['an existing note', true], ['a new note', false]])('goes on from the commit an edition made of %s, with what was typed meanwhile kept as an edit of it', async (_name, existing) => {
  await open(existing);
  await openInfo();
  await type('# Alpha\nFirst.');
  let answer = () => {};
  const route = editionRoute(new Promise<void>(resolve => (answer = resolve)));
  const outcome = await press(route);
  expect(route.sent).toMatchObject([{ content: '# Alpha\nFirst.', revision: 'r0' }]);
  await type('# Alpha\nFirst, and more.');
  await act(async () => answer());
  await wait(60_000);
  expect(outcome).toEqual({ landed: true });
  expect(text()).toBe('# Alpha\nFirst, and more.');
  expect(readWorkingNotes(store)[PATH].base).toMatchObject({ content: '# Alpha\nFirst.\n', revision: 'r1' });
  await commit();
  await settled('# Alpha\nFirst, and more.\n');
  expect(heads).toHaveLength(3);
});

it('hands an edition the committed note when nothing was typed, and leaves no draft behind', async () => {
  await open();
  await openInfo();
  const outcome = await press(async note => {
    expect(note).toMatchObject({ content: committed()!.content, revision: 'r0' });
    return { revision: 'r0' };
  });
  expect(outcome).toEqual({ landed: true });
  await settled(committed()!.content);
  expect(heads).toHaveLength(1);
});

it('keeps the draft on its base when an edition refuses it or commits nothing, and lets the person go on', async () => {
  await open();
  await openInfo();
  await type('# Alpha\nMine.');
  expect(
    await press(async () => {
      throw new Error('limit');
    }),
  ).toEqual({ error: 'limit' });
  expect(await press(async () => null)).toEqual({ landed: false });
  errors = [];
  expect(readWorkingNotes(store)[PATH]).toMatchObject({ note: { content: '# Alpha\nMine.' }, base: { revision: 'r0' } });
  expect(screen.queryByText('limit')).toBeNull();
  await commit();
  await settled('# Alpha\nMine.\n');
});

it('reads another person’s change into the text when an edition asks for it, and hands over both next', async () => {
  await open();
  await openInfo();
  await type('# Alpha\n\nBody.\n\nMine.');
  heads.push(START.replace('title: Alpha', 'title: Alpha\nstatus: done'));
  const route = editionRoute();
  expect(await press(route)).toEqual({ error: 'reconfirm' });
  errors = [];
  await act(async () => slot!.refresh!());
  expect(slot!.metadata.status).toBe('done');
  expect(await press(route)).toEqual({ landed: true });
  expect(route.sent[1]).toMatchObject({ content: '# Alpha\n\nBody.\n\nMine.', metadata: { status: 'done' }, revision: 'r1' });
  await wait(60_000);
  expect(readWorkingNotes(store)).toEqual({});
});

it('takes in an earlier request that landed after all, keeping the text typed since', async () => {
  await open();
  await openInfo();
  await type('# Alpha\nFirst.');
  const lost = { content: '# Alpha\nFirst.', metadata: slot!.metadata, revision: 'r0' };
  await type('# Alpha\nFirst, then this.');
  heads.push(serializeNoteFile(PATH, lost.metadata, lost.content, false, new Date(), START));
  expect(await press(async () => ({ revision: 'r1', sent: lost }))).toEqual({ landed: true });
  await wait(60_000);
  expect(text()).toBe('# Alpha\nFirst, then this.');
  expect(readWorkingNotes(store)[PATH].base).toMatchObject({ content: '# Alpha\nFirst.\n', revision: 'r1' });
});

it('sends an edition the commit the editor has read, for a draft that a move carried along with the one before it', async () => {
  // r0 holds the note at its old path and r1 the move, which leaves the draft at the new path on r0.
  heads = [START, START];
  const base = item(START, 'r0');
  updateWorkingNote(store, PATH, { note: { ...base, content: '# Alpha\n\nMine.\n' }, base });
  render(createElement(WebFeaturesProvider, { features: [pages] }, createElement(Located, null, createElement(PanelProvider, null, createElement(Host, { opened: readWorkingNotes(store)[PATH].note })))));
  await wait(61_000);
  await openInfo();
  const route = editionRoute();
  expect(await press(route)).toEqual({ landed: true });
  expect(route.sent).toMatchObject([{ content: '# Alpha\n\nMine.\n', revision: 'r1' }]);
  await settled('# Alpha\n\nMine.\n');
});

it.each([['nothing', ''], ['more', '# Alpha\nMore.']])('takes in a new note whose request landed before the workspace was read again, with %s typed since', async (_name, typed) => {
  await open(false);
  const { note } = readWorkingNotes(store)[PATH];
  heads.push(serializeNoteFile(PATH, note.metadata, note.content, true, new Date()));
  repository.revision = 'r1';
  try {
    act(() => page.reopen());
    await wait(100);
    await openInfo();
    if (typed) await type(typed);
    expect(await press(async () => ({ revision: 'r1', sent: { content: note.content, metadata: note.metadata, revision: 'r0' } }))).toEqual({ landed: true });
    await wait(60_000);
    if (!typed) return expect(readWorkingNotes(store)).toEqual({});
    expect(readWorkingNotes(store)[PATH].base).toMatchObject({ revision: 'r1' });
    await commit();
    await settled(`${typed}\n`);
  } finally {
    repository.revision = 'r0';
  }
});

/** An edition's route that merges as Pro's does: a text the head has gone on from is refused, to be confirmed again or settled. `from` is the first head with the note. */
const mergingRoute = (from = 0): SendNote & { sent: Parameters<SendNote>[0][]; } => {
  const sent: Parameters<SendNote>[0][] = [];
  const same = (a: Pick<NoteItem, 'content' | 'metadata'>, b: Pick<NoteItem, 'content' | 'metadata'>) => a.content.trim() === b.content.trim() && sameIgnoringTimestamps(a.metadata, b.metadata);
  return Object.assign(async (note: Parameters<SendNote>[0]) => {
    sent.push(note);
    const at = Number(note.revision.slice(1)), git = committed(), base = at < from || heads[at] == null ? null : item(heads[at]!, note.revision);
    if (git && same(git, note)) return { revision: head() };
    if (git && !base) throw new Error('conflict');
    if (git && base && !same(base, git)) {
      const both = mergeNote(base, note, git);
      if (both.conflict) throw new Error('conflict');
      if (!same(both.draft, note)) throw new Error('reconfirm');
    }
    heads.push(serializeNoteFile(PATH, note.metadata, note.content, !git, new Date(Date.now() + 5000), heads.at(-1) ?? undefined));
    return { revision: head() };
  }, { sent });
};
const THREE = START.replace('# Alpha\n', '# Alpha\n\nOne.\n\nTwo.\n\nThree.\n'), THEIRS = THREE.replace('Three.', 'Three, theirs.');
const THREE_BODY = '# Alpha\n\nOne.\n\nTwo.\n\nThree.\n';
const AGENT = '# Alpha\n\nOne, by the agent.\n\nTwo.\n\nThree.\n';
const show = async (opened: NoteItem) => {
  render(createElement(WebFeaturesProvider, { features: [pages] }, createElement(Located, null, createElement(PanelProvider, null, createElement(Host, { opened })))));
  await wait(0);
  await openInfo();
};
/** The editor has read somebody else's change, while the page's own lists are still at the head it was opened on. */
const readTheirs = async () => {
  heads = [THREE];
  await show(committed()!);
  staleList = 0;
  heads.push(THEIRS);
  await wait(61_000);
  expect(text()).toContain('Three, theirs.');
};
const stageOnOpened = (content: string, blocked?: string) => {
  const base = item(THREE, 'r0');
  updateWorkingNote(store, PATH, { note: { ...base, content }, base, ...(blocked ? { blocked } : {}) });
};
const agentEdits = async () => {
  stageOnOpened(AGENT);
  // As a browser renders it: the editor hears of the edit, then the page of the draft.
  await act(async () => noteExternalEdit(noteRefKey({ notebookId: NOTEBOOK, path: PATH })));
  await act(async () => page.showStored());
  await wait(500);
};

it('asks again rather than drop another person’s change when the agent edited the note as the page had listed it', async () => {
  await readTheirs();
  await agentEdits();
  expect(await press(mergingRoute())).toEqual({ error: 'reconfirm' });
  expect(committed()!.content).toContain('Three, theirs.');
});

it('asks again when the press itself edits the frontmatter after the agent', async () => {
  await readTheirs();
  await agentEdits();
  await act(async () => flushSync(() => slot!.setMetadata({ ...slot!.metadata, publish: 'alpha' })));
  expect(await press(mergingRoute())).toEqual({ error: 'reconfirm' });
  expect(committed()!.content).toContain('Three, theirs.');
});

it('keeps another person’s change when the agent’s edit is typed on and committed by the app', async () => {
  await readTheirs();
  await agentEdits();
  await type(text().replace('Two.', 'Two, mine.'));
  await commit();
  await wait(61_000);
  expect(text()).toContain('Three, theirs.');
  expect(committed()!.content).toContain('Three, theirs.');
});

const SHOWN_FIRST = 'Another tab changed this note.';

it('shows a draft another tab stored before an edition gets it, and then sends it on the commit it was made from', async () => {
  await readTheirs();
  stageOnOpened(AGENT);
  const route = mergingRoute();
  expect(await press(route)).toEqual({ error: SHOWN_FIRST });
  expect([text(), route.sent]).toEqual([AGENT, []]);
  expect(await press(route)).toEqual({ error: 'reconfirm' });
  expect(route.sent[0].revision).toBe('r0');
  expect(committed()!.content).toContain('Three, theirs.');
});

it('sends an edition nothing of a refused draft another tab stored, which waits for the person', async () => {
  await readTheirs();
  stageOnOpened(AGENT, 'editor.remoteConflict');
  const route = mergingRoute();
  expect(await press(route)).toEqual({ error: SHOWN_FIRST });
  expect(await press(route)).toEqual({ landed: false });
  expect([route.sent, slot!.locked]).toEqual([[], true]);
});

/** What another tab stores, or takes back, and this page hears of. */
const there = async (content: string | null, metadata?: Record<string, unknown>) => {
  if (content === null) updateWorkingNote(store, PATH, null);
  else {
    const base = item(THREE, 'r0');
    updateWorkingNote(store, PATH, { note: { ...base, content, metadata: metadata ?? base.metadata }, base });
  }
  act(() => page.showStored());
  await wait(500);
};

it('shows an edit made elsewhere twice, around another person’s change, before it is sent on the commit it was made from', async () => {
  heads = [THREE];
  await show(committed()!);
  staleList = 0;
  await there(AGENT);
  await there(null);
  heads.push(THEIRS);
  await wait(61_000);
  await there(AGENT);
  const route = mergingRoute();
  expect(await press(route)).toEqual({ error: SHOWN_FIRST });
  expect(text()).toBe(AGENT);
  expect(await press(route)).toEqual({ error: 'reconfirm' });
  expect(committed()!.content).toContain('Three, theirs.');
});

describe('a text another tab went back to, which this one does not show', () => {
  const one = (words: string) => THREE_BODY.replace('One.', words);
  it.each([['typed and deleted', ['One, first.', 'One, first. DELETED WORD', 'One, first.']], ['undid and redid', ['One, SECRET.', 'One, gone.', 'One, SECRET.']]])('is shown before an edition gets it: %s', async (_name, steps) => {
    heads = [THREE];
    await show(committed()!);
    for (const words of steps) await there(one(words));
    // The case itself: the page still shows the step before.
    expect(text()).toBe(one(steps[1]));
    const route = mergingRoute();
    expect(await press(route)).toEqual({ error: SHOWN_FIRST });
    expect([text(), route.sent, heads.length]).toEqual([one(steps[2]), [], 1]);
    expect(await press(route)).toEqual({ landed: true });
    expect(committed()!.content).toBe(one(steps[2]));
  });
  it('is shown first as well when only its status went back, as on a board beside the editor', async () => {
    heads = [THREE];
    await show(committed()!);
    const { metadata } = item(THREE, 'r0');
    for (const status of ['todo', 'done', 'todo']) await there(one('One, first.'), { ...metadata, status });
    expect(slot!.metadata.status).toBe('done');
    const route = mergingRoute();
    expect(await press(route)).toEqual({ error: SHOWN_FIRST });
    expect([slot!.metadata.status, route.sent]).toEqual(['todo', []]);
  });
  it('sends nothing of a note another tab deleted', async () => {
    heads = [THREE];
    await show(committed()!);
    await there(one('One, first.'));
    const base = item(THREE, 'r0');
    updateWorkingNote(store, PATH, { note: base, base, deleted: true });
    const route = mergingRoute();
    expect(await press(route)).toEqual({ error: SHOWN_FIRST });
    expect([route.sent, heads.length]).toEqual([[], 1]);
  });
});

it('never puts a new note over one that somebody made at its path before the page was loaded', async () => {
  heads = [null, THREE.replace('One.', 'Somebody else’s.')];
  const mine = item(THREE, 'r0');
  updateWorkingNote(store, PATH, { note: mine, base: null });
  repository.revision = 'r1';
  try {
    await show(mine);
    const route = mergingRoute(1);
    expect(await press(route)).toEqual({ error: 'conflict' });
    expect(route.sent[0].revision).toBe('r0');
    expect(heads).toHaveLength(2);
    expect(slot!.refresh).toBeUndefined();
  } finally {
    repository.revision = 'r0';
  }
});

it('takes in what somebody changed after a request that is found landed once it is sent again', async () => {
  heads = [null];
  const mine = item(THREE, 'r0');
  updateWorkingNote(store, PATH, { note: mine, base: null });
  heads.push(serializeNoteFile(PATH, mine.metadata, mine.content, true, new Date()), THEIRS);
  repository.revision = 'r2';
  try {
    await show(mine);
    expect(await press(async () => ({ revision: 'r1', sent: { content: mine.content, metadata: mine.metadata, revision: 'r0' } }))).toEqual({ landed: true });
    await wait(130_000);
    expect(text()).toContain('Three, theirs.');
    await type(text().replace('One.', 'One, mine.'));
    expect(await press(mergingRoute(1))).toEqual({ landed: true });
    expect(committed()!.content).toContain('One, mine.');
    expect(committed()!.content).toContain('Three, theirs.');
  } finally {
    repository.revision = 'r0';
  }
});
