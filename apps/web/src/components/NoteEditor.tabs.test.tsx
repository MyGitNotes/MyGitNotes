// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { type ChangeEvent, createElement, forwardRef, useLayoutEffect, useState } from 'react';
import { act, cleanup, fireEvent, render, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { parseNoteFile, serializeNoteFile } from '@mygitnotes/core/note-file';
import { DEFAULT_WORKSPACE_PREFERENCES } from '@mygitnotes/core/workspace-preferences';
import { useNoteSaving } from '../app/useNoteSaving.js';
import { useQuickNoteCommit } from '../app/useQuickNoteCommit.js';
import { useWorkingNoteCommit } from '../app/useWorkingNoteCommit.js';
import { sameValue } from '../lib/merge-note.js';
import { ApiError } from '../lib/api.js';
import { PanelProvider } from '../lib/panel-context.js';
import type { NoteItem } from '../lib/types.js';
import { clearCommittedNotes, readWorkingNotes, stagedEntry, updateWorkingNote, type WorkingNote, type WorkingNotes } from '../lib/working-notes.js';
import { getLocalDraft, saveLocalDraft } from '../lib/storage.js';
import { draftScope, draftStore, type WorkspaceRepository } from '../lib/workspace-repositories.js';
import { NoteEditor, type NoteEditorProps } from './NoteEditor.js';

vi.mock('./MarkdownEditor.js', () => ({ MarkdownEditor: forwardRef<unknown, { content: string; onChange: (content: string) => void; }>(({ content, onChange }, _ref) => createElement('textarea', { 'aria-label': 'Note content', value: content, onChange: (event: ChangeEvent<HTMLTextAreaElement>) => onChange(event.target.value) })) }));

const PATH = 'notes/a.md', NOTEBOOK = 'notes~a';
const repository = { id: 'github:me/notes@main', alias: 'notes', type: 'github', repository: 'me/notes', branch: 'main', revision: 'r0', write: true, notebooks: [NOTEBOOK], title: 'notes', defaultNotebook: null, preferences: DEFAULT_WORKSPACE_PREFERENCES, config: null, configRevision: '' } as WorkspaceRepository;
const store = draftStore(repository);
const CONFLICT = `${draftScope(repository)}:conflict`;
const item = (raw: string, revision: string): NoteItem => ({ id: PATH, path: PATH, notebookId: NOTEBOOK, tags: [], ...parseNoteFile(raw, PATH), revision });
let heads: (string | null)[];
const head = () => `r${heads.length - 1}`;
const committed = () => heads.at(-1) === null ? undefined : item(heads.at(-1)!, head());
let restoreGate: Record<string, Promise<void> | undefined>;
/** Tabs that hear no storage events now. */
let asleep: Set<string>;
interface Tab {
  container: HTMLElement;
  /** Takes in what storage holds, as a `storage` event does. */
  hear: () => void;
  close: () => void;
}
const tabs = new Map<string, Tab>();
const tab = (name: string) => tabs.get(name)!;
const written = (from: string) => {
  for (const [name, { hear }] of tabs) if (name !== from && !asleep.has(name)) hear();
};
function stubServer() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      if (url === '/api/workspace?fresh=1') return Response.json({ keyedConfig: null, local: false, defaultRepository: repository.id, repositories: [{ ...repository, revision: head() }], coreUpdate: false });
      if (url === '/api/notes/read-batch') return Response.json({ notes: [committed() ?? []].flat() });
      if (url === '/api/notes/commit') {
        const [note] = body.notes;
        if (body.revision !== head()) return Response.json({ error: 'The repository changed.' }, { status: 409 });
        if (note.createOnly && heads.at(-1) !== null) return Response.json({ error: 'exists' }, { status: 409 });
        heads.push(serializeNoteFile(PATH, note.metadata, note.content, Boolean(note.createOnly), new Date(Date.now() + 5000), heads.at(-1) ?? undefined));
        return Response.json({ revision: head(), commit: { commitHash: head() } });
      }
      throw new Error(`Unexpected request ${url}`);
    }),
  );
}
/** `pinned`: zoom opened from a list, whose `note` prop follows only this tab's own saves (editingNote). */
function Host({ opened, name, pinned }: { opened: NoteItem; name: string; pinned?: boolean; }) {
  const [drafts, setDrafts] = useState<WorkingNotes>(() => readWorkingNotes(store));
  const [listed, setListed] = useState(committed);
  const [last, setLast] = useState(opened);
  const put = (entry: WorkingNote | null) => {
    const next = updateWorkingNote(store, PATH, entry);
    setDrafts(next);
    setTimeout(() => written(name), 0);
    return next;
  };
  const stageWorkingNote = (note: NoteItem, base: NoteItem | null, blocked?: string, _deleted?: boolean, sent?: WorkingNote['sent']) => {
    const previous = readWorkingNotes(store)[PATH];
    const entry = stagedEntry(previous, note, base, { blocked, sent });
    if (sameValue(previous, entry)) return note;
    const next = updateWorkingNote(store, PATH, entry);
    setTimeout(() => written(name), 0);
    setDrafts(next);
    setLast(note);
    return note;
  };
  const refreshListed = async () => setListed(committed());
  const t = ((key: string) => key) as never;
  const { handleSaveNote } = useNoteSaving({ canWriteNotebook: () => true, remote: true, readDraft: () => readWorkingNotes(store)[PATH], readCommittedNote: (async () => committed()) as never, t, stageWorkingNote, invalidateNotes: () => {}, setEditingNote: () => {}, setGitStatus: () => {}, defaultDraftScope: '' });
  const { commitWorkingNotes } = useWorkingNoteCommit({
    documents: [],
    sourceId: repository.id,
    t,
    stageWorkingNote,
    clearCommittedDrafts: (_r, sent, landed) => {
      setDrafts(clearCommittedNotes(store, sent, landed));
      setTimeout(() => written(name), 0);
    },
    setRepositoryRevision: () => void refreshListed(),
    setActionError: () => {},
  });
  const { commitNoteFile } = useQuickNoteCommit({ remote: true, repositoryFor: () => repository, refreshWorkspace: refreshListed as never, clearCommittedDrafts: () => {}, setRepositoryRevision: () => {}, commitWorkingNotes, activeWorkingNotes: drafts, t });
  const draft = drafts[PATH];
  useLayoutEffect(() => {
    tab(name).hear = () => setDrafts(readWorkingNotes(store));
  });
  const props: Partial<NoteEditorProps> = {
    note: pinned ? last : draft?.note ?? listed ?? last,
    remoteBase: draft?.base || listed,
    conflictReason: draft?.blocked,
    isDirty: Boolean(draft),
    onSave: params => handleSaveNote({ ...params, notebookId: NOTEBOOK }) as Promise<NoteItem>,
    onCommitFile: (path, version) => commitNoteFile(path, NOTEBOOK, version),
    onReadRemote: draft?.base === null || !listed ? undefined : async () => {
      const latest = committed();
      if (!latest) throw new ApiError('Not found', 404);
      return latest;
    },
    onMarkConflict: (reason, note, base) => void stageWorkingNote(note, base, reason),
    onRestoreFile: (async (_path: string, beforeDrop?: () => boolean) => {
      await restoreGate[name];
      const latest = committed() ?? null;
      if (beforeDrop?.() === false) return null;
      put(null);
      if (latest) setLast(latest);
      return latest;
    }) as never,
    draftMode: true,
    autoSave: true,
    frame: 'pane',
    active: true,
    statuses: [],
    branch: 'main',
    draftScope: draftScope(repository),
  };
  return createElement(NoteEditor, props as NoteEditorProps);
}
const START = '---\ntitle: Alpha\ncreated: 2026-01-01T00:00:00.000Z\nupdated: 2026-01-01T00:00:00.000Z\n---\n\n# Alpha\n';
const wait = (ms: number) => act(async () => void await vi.advanceTimersByTimeAsync(ms));
const openTab = async (name: string, pinned?: boolean) => {
  const container = document.body.appendChild(document.createElement('div'));
  tabs.set(name, { container, hear: () => {}, close: () => {} });
  const view = render(createElement(PanelProvider, null, createElement(Host, { name, pinned, opened: readWorkingNotes(store)[PATH]?.note ?? committed()! })), { container });
  tab(name).close = () => {
    view.unmount();
    tabs.delete(name);
  };
  await wait(0);
};
const on = (name: string) => within(tab(name).container);
const text = (name: string) => (on(name).getByLabelText('Note content') as HTMLTextAreaElement).value;
const type = async (name: string, value: string) => {
  fireEvent.change(on(name).getByLabelText('Note content'), { target: { value } });
  await wait(100);
};
const press = async (name: string, label: string) => {
  fireEvent.click(on(name).getByRole('button', { name: label }));
  await wait(10);
};
const notices = (name: string) => [...tab(name).container.querySelectorAll('.editor-notice')].map(notice => notice.textContent).join(' | ');
const copy = () => getLocalDraft(CONFLICT, PATH)?.content;
const draft = () => {
  const d = readWorkingNotes(store)[PATH];
  return d && { content: d.note.content, blocked: d.blocked };
};
class Channel {
  postMessage() {}
  close() {}
}
beforeEach(() => {
  vi.stubGlobal('BroadcastChannel', Channel);
  localStorage.clear();
  vi.useFakeTimers();
  heads = [START];
  restoreGate = {};
  asleep = new Set();
  tabs.clear();
  stubServer();
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const theirs = () => heads.push(START.replace('# Alpha\n', '# Alpha\nTheirs.\n'));

const OLD = '# Alpha\nMine.', NEW = '# Alpha\nMine, and an hour of typing in B.';
/** The text a tab's Compare sets against the note. */
const compared = async (name: string) => {
  await press(name, 'Compare');
  return on(name).getByLabelText('Your version against the note').textContent;
};
const commit = async (name: string) => {
  await press(name, 'Commit');
  await press(name, 'Click again to commit');
  await wait(100);
};
const refresh = async (name: string) => {
  await press(name, 'Refresh remote version');
  await wait(100);
};
const refused = (content: string) => {
  const base = committed()!;
  updateWorkingNote(store, PATH, { note: { ...base, content }, base, blocked: 'editor.remoteConflict' });
};

// Two editors of one note over one storage: the newest text the person typed, once refused, is in the note's draft or in the copy kept beside it.

it('keeps the refused text as the copy when the person types on after a refresh, while the other tab met the conflict itself', async () => {
  await openTab('A');
  await type('A', NEW);
  await openTab('B');
  theirs();
  await wait(61_000);
  await refresh('B');
  expect(copy()).toBe(NEW);
  await type('B', '# Alpha\nTheirs. x\n');
  await wait(100);
  expect(copy()).toBe(NEW);
  expect(notices('A')).not.toContain('conflict');
});

it.each([['the remote has changed', false], ['the remote has the note no more', true]])('keeps the newest text as the copy when a tab that slept on an older one wakes and %s', async (_name, gone) => {
  await openTab('A');
  await type('A', OLD);
  await openTab('B');
  asleep.add('A');
  const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  await type('B', NEW);
  await wait(5000);
  theirs();
  hidden.mockRestore();
  await commit('B');
  tab('B').close();
  await openTab('B');
  await refresh('B');
  expect(copy()).toBe(NEW);
  if (gone) heads.push(null);
  await wait(3000);
  asleep.delete('A');
  await act(async () => tab('A').hear());
  await wait(61_000);
  expect(copy()).toBe(NEW);
  expect(draft()?.content ?? '').not.toContain('Mine.');
  if (gone) return;
  expect(text('A')).toBe('# Alpha\nTheirs.\n');
  expect(await compared('A')).toContain('an hour of typing in B');
});

it('does not bring a refused draft back a minute after another tab refreshed it away', async () => {
  await openTab('A');
  await type('A', OLD);
  await openTab('B');
  await type('B', NEW);
  theirs();
  await commit('B');
  await refresh('B');
  await wait(61_000);
  expect(draft()).toBeUndefined();
  expect(text('A')).toBe('# Alpha\nTheirs.\n');
  expect(text('B')).toBe('# Alpha\nTheirs.\n');
  await type('B', '# Alpha\nTheirs.\nBy hand.\n');
  await wait(100);
  expect(copy()).toBe(NEW);
});

it('offers the refused draft another tab refreshed away, not the copy of an earlier conflict', async () => {
  saveLocalDraft(CONFLICT, PATH, '# Alpha\nAn old conflict, last week.', committed()!.metadata);
  await vi.advanceTimersByTimeAsync(1000);
  refused(NEW);
  theirs();
  await openTab('A');
  await openTab('B');
  await refresh('B');
  expect(copy()).toBe(NEW);
  expect(await compared('A')).toContain('an hour of typing in B');
});

it('leaves what was typed after another tab’s refresh when a slower refresh here ends', async () => {
  refused(NEW);
  theirs();
  await openTab('A');
  await openTab('B');
  let release = () => {};
  restoreGate.A = new Promise<void>(resolve => (release = resolve));
  await press('A', 'Refresh remote version');
  await refresh('B');
  await type('B', '# Alpha\nTheirs. x\n');
  release();
  await wait(100);
  expect(draft()?.content).toBe('# Alpha\nTheirs. x\n');
  expect(copy()).toBe(NEW);
  // This tab goes on from it too, so a key typed here does not put the refused text back.
  expect(text('A')).toBe('# Alpha\nTheirs. x\n');
});

it('shows the remote note when a slower refresh here ends after another tab’s', async () => {
  refused(NEW);
  theirs();
  await openTab('A');
  await openTab('B');
  let release = () => {};
  restoreGate.A = new Promise<void>(resolve => (release = resolve));
  await press('A', 'Refresh remote version');
  await refresh('B');
  release();
  await wait(1000);
  expect(text('A')).toBe('# Alpha\nTheirs.\n');
  expect(copy()).toBe(NEW);
});

it('offers the newest refused draft in a tab that slept, not the copy of an earlier conflict it opened with', async () => {
  saveLocalDraft(CONFLICT, PATH, '# Alpha\nAn old conflict, last week.', committed()!.metadata);
  await vi.advanceTimersByTimeAsync(1000);
  await openTab('A');
  await type('A', OLD);
  await openTab('B');
  asleep.add('A');
  const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  await type('B', NEW);
  theirs();
  await commit('B');
  await refresh('B');
  hidden.mockRestore();
  asleep.delete('A');
  await act(async () => tab('A').hear());
  await wait(61_000);
  expect(text('A')).toBe('# Alpha\nTheirs.\n');
  expect(await compared('A')).toContain('an hour of typing in B');
});

it.each([['has not changed', () => {}], ['has changed', () => theirs()], ['has the note no more', () => heads.push(null)]])('keeps the text shown as the copy when the browser’s storage was cleared and the remote %s', async (_name, change) => {
  await openTab('A');
  await type('A', NEW);
  await wait(5000);
  localStorage.clear();
  change();
  await wait(61_000);
  expect(copy()).toBe(NEW);
  expect(notices('A')).not.toBe('');
  // Where the note is gone, the text is a draft of its path again, which Changes lists.
  if (!committed()) expect(draft()?.content).toBe(NEW);
});

it.each([['text', '# Alpha\n', '# Alpha\nTheirs.\n'], ['frontmatter', 'title: Alpha\n', 'title: Alpha\nstatus: done\n']])('takes a remote change of the %s of a note nobody edited here without a copy or a notice', async (_name, from, to) => {
  await openTab('A');
  heads.push(START.replace(from, to));
  await wait(61_000);
  expect(copy()).toBeUndefined();
  expect(notices('A')).toBe('');
});

it('makes no copy of committed text when another person edits the note after the commit', async () => {
  await openTab('A');
  await type('A', NEW);
  await commit('A');
  heads.push(heads.at(-1)!.replace('# Alpha\n', '# Alpha, theirs\n'));
  await wait(61_000);
  expect(text('A')).toContain('# Alpha, theirs');
  expect(copy()).toBeUndefined();
  expect(notices('A')).toBe('');
});

it('keeps offering a copy this browser could not store when another person edits the note', async () => {
  await openTab('A');
  await type('A', NEW);
  theirs();
  const set = Storage.prototype.setItem;
  const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function(this: Storage, key: string, value: string) {
    if (key.includes(':conflict:') && value.includes('an hour of typing')) throw new DOMException('full', 'QuotaExceededError');
    set.call(this, key, value);
  });
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    await wait(61_000);
    await refresh('A');
    expect(notices('A')).toContain('could not store');
    heads.push(START.replace('# Alpha\n', '# Alpha\nTheirs again.\n'));
    await wait(61_000);
    expect(notices('A')).toContain('could not store');
    expect(await compared('A')).toContain('an hour of typing in B');
  } finally {
    full.mockRestore();
    quiet.mockRestore();
  }
});

it('stores the copy once the dropped draft has left room for it', async () => {
  await openTab('A');
  await type('A', NEW);
  theirs();
  const set = Storage.prototype.setItem;
  const size = (key: string) => localStorage.getItem(key) === null ? 0 : key.length + localStorage.getItem(key)!.length;
  const used = () => Object.keys(localStorage).reduce((sum, key) => sum + size(key), 0);
  const limit = used() + 200;
  const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function(this: Storage, key: string, value: string) {
    if (used() - size(key) + key.length + value.length > limit) throw new DOMException('full', 'QuotaExceededError');
    set.call(this, key, value);
  });
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    await commit('A');
    expect(copy()).toBeUndefined();
    await refresh('A');
    expect(copy()).toBe(NEW);
    expect(notices('A')).not.toContain('could not store');
  } finally {
    full.mockRestore();
    quiet.mockRestore();
  }
});

it.each([['text', NEW, {}], ['frontmatter', OLD, { status: 'done' }]])('leaves a newer copy that differs in its %s, and says it is there', async (_name, content, changed) => {
  await openTab('A');
  await type('A', OLD);
  theirs();
  await wait(1000);
  saveLocalDraft(CONFLICT, PATH, content, { ...committed()!.metadata, ...changed });
  const newer = getLocalDraft(CONFLICT, PATH);
  await wait(61_000);
  await refresh('A');
  expect(getLocalDraft(CONFLICT, PATH)).toEqual(newer);
  expect(notices('A')).toContain('Another tab stored a newer draft');
  expect(notices('A')).not.toContain('could not store');
});
