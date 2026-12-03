// @vitest-environment jsdom
import { createElement, forwardRef, useEffect, useImperativeHandle } from 'react';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type * as Y from 'yjs';
import { noteRefKey } from '@mygitnotes/core/note-query';
import { PanelProvider } from '../../lib/panel-context.js';
import { PhoneNotesProvider } from '../../lib/phone-notes.js';
import type { NoteItem } from '../../lib/types.js';
import { forgetCheckedIn, type LiveNoteEditing, takeLiveEditRequest } from '../../lib/live-api.js';
import { MentionLinksScope, useMentionLinks } from '../../lib/mention-links.js';
import { OutlineActionsProvider, type OutlineInsertionRequest } from '../../lib/outline-actions.js';
import { NoteEditor, type NoteEditorProps } from '../NoteEditor.js';

/* 加連結 and 加入大綱 into a note the built-in collab editor shows: the edit goes into the live text, through the collab editor. */

interface FakeConfig {
  document: Y.Doc;
  onStatus?: (event: { status: string; }) => void;
  onSynced?: (event: { state: boolean; }) => void;
}
const fake = vi.hoisted(() => ({ providers: [] as { configuration: FakeConfig; }[] }));
vi.mock('@hocuspocus/provider', () => ({
  HocuspocusProvider: class {
    configuration: FakeConfig;
    constructor(configuration: FakeConfig) {
      this.configuration = configuration;
      fake.providers.push(this);
    }
    destroy() {}
    connect() {}
    disconnect() {}
    on() {}
  },
}));
vi.mock('../MarkdownEditor.js', () => ({ MarkdownEditor: forwardRef<unknown, { content: string; readOnly: boolean; }>(({ content, readOnly }, _ref) => createElement('textarea', { 'aria-label': 'Note content', value: content, readOnly, onChange: () => {} })) }));
// The collab editor's view, as its binding does: an edit at offsets of the whole file goes into the shared text.
vi.mock('../LiveMarkdownEditor.js', () => ({
  LiveMarkdownEditor: forwardRef<unknown, { collab?: { text: string; }; }>(({ collab }, ref) => {
    useImperativeHandle(ref, () => ({
      ready: () => true,
      insert: (inserted: string, at: number, to = at) => {
        const shared = fake.providers.at(-1)!.configuration.document.getText('content');
        shared.doc!.transact(() => {
          shared.delete(at, to - at);
          shared.insert(at, inserted);
        });
      },
      goToLine: () => {},
      revealRange: () => {},
      getCurrentLine: () => 1,
      getSelection: () => null,
      focus: () => {},
      insertBlock: () => {},
      format: () => {},
      outline: () => {},
    }));
    return createElement('textarea', { 'aria-label': 'Live note content', value: collab?.text ?? '', readOnly: true, onChange: () => {} });
  }),
}));

const note: NoteItem = { id: 'a', path: 'notes/life/a.md', notebookId: 'notes~life', title: 'Alpha', tags: [], metadata: { title: 'Alpha' }, content: '# Alpha\n', revision: 'r1' };
const view = { id: 'abc', notebookId: 'notes~life', path: 'notes/life/a.md', pending: false, editorUrl: 'http://localhost/x', since: '2026-11-16T01:00:00.000Z', activeEditors: 1, conflict: null };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const errors: string[] = [];

beforeEach(() => {
  errors.length = 0;
  localStorage.clear();
  localStorage.setItem('github-notes:language', 'en');
  fake.providers.length = 0;
  window.matchMedia = ((query: string) => ({ matches: false, media: query, onchange: null, addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false })) as typeof window.matchMedia;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url === '/api/live/checkout') return json({ checkout: view, outcome: 'created' });
      if (url === '/api/live/socket-ticket') return json({ ticket: 't'.padEnd(32, 'x'), document: 'abc.1' });
      return json({ error: 'unexpected' }, 500);
    }),
  );
});
afterEach(async () => {
  cleanup();
  const { unsyncedLiveStore } = await import('../../lib/live-unsynced.js');
  for (const entry of await unsyncedLiveStore().list()) await unsyncedLiveStore().delete(entry.key);
  forgetCheckedIn(noteRefKey(note));
  takeLiveEditRequest(noteRefKey(note));
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Asks, as the panel's 加連結 does, to link the note's mention of 「Target」 once the note is shown. */
function Ask() {
  const request = useMentionLinks()?.request;
  useEffect(() => request?.({ notebookId: note.notebookId, path: note.path }, { notebookId: note.notebookId, path: 'notes/life/target.md', title: 'Target' }), [request]);
  return null;
}
const live: LiveNoteEditing = { editor: { kind: 'builtin' }, onRefetch: vi.fn() };
const mount = (frame: NoteEditorProps['frame'] = 'pane') =>
  render(
    <MentionLinksScope open={async () => true} onError={message => errors.push(message)}>
      <PhoneNotesProvider value={{ back: () => {}, changesCount: 0 }}>
        <PanelProvider>
          <Ask />
          <NoteEditor {...{ note, frame, active: true, statuses: [], autoSave: true, onSave: async () => note, onRestoreFile: async () => null, branch: 'main', draftScope: 'src:main', onClose: () => {}, live } as NoteEditorProps} />
        </PanelProvider>
      </PhoneNotesProvider>
    </MentionLinksScope>,
  );
const shared = () => fake.providers.at(-1)!.configuration.document.getText('content');
/** Syncs the live document with `seed`, connected. */
const sync = (seed: string) =>
  act(() => {
    const config = fake.providers.at(-1)!.configuration;
    config.document.getText('content').insert(0, seed);
    config.onStatus?.({ status: 'connected' });
    config.onSynced?.({ state: true });
  });

it('links the first unlinked mention in the live text once the document is synced, at its place in the body under the frontmatter', async () => {
  mount();
  await act(async () => {});
  await waitFor(() => expect(fake.providers.length).toBe(1));
  // Nothing is written, nor refused, while the document is still syncing.
  await act(async () => void await new Promise(resolve => setTimeout(resolve, 600)));
  expect(errors).toEqual([]);
  sync('---\ntitle: Alpha\n---\n\n# Alpha\n\nSee `Target` and Target here, Target there.\n');
  await waitFor(() => expect(shared().toString()).toBe('---\ntitle: Alpha\n---\n\n# Alpha\n\nSee `Target` and [Target](target.md) here, Target there.\n'));
  expect(errors).toEqual([]);
});

it('keeps the message, writing nothing, when the live text cannot be written (its frontmatter does not parse)', async () => {
  mount();
  await act(async () => {});
  await waitFor(() => expect(fake.providers.length).toBe(1));
  const seed = '---\ntitle: [unclosed\n---\n\nSee Target here.\n';
  sync(seed);
  await waitFor(() => expect(errors).toEqual(['This note cannot be written now, so no link was added.']));
  expect(shared().toString()).toBe(seed);
});

it('adds the link 加入大綱 asked for at the end of the live text once the document is synced, refusing nothing while it syncs', async () => {
  const outlineError = vi.fn();
  const request: OutlineInsertionRequest = { id: 1, destination: { notebookId: note.notebookId, path: note.path }, source: { notebookId: note.notebookId, path: 'notes/life/source.md', title: 'Source' } };
  let claimed = false;
  render(
    <OutlineActionsProvider value={{ add: () => {}, canAdd: () => true, pending: claimed ? null : request, cancel: () => {}, error: outlineError, consume: () => !claimed && (claimed = true) }}>
      <PhoneNotesProvider value={{ back: () => {}, changesCount: 0 }}>
        <PanelProvider>
          <NoteEditor {...{ note, frame: 'pane', documentPanel: { owns: true, target: null, mode: null, onChange: () => {} }, active: true, statuses: [], autoSave: true, onSave: async () => note, onRestoreFile: async () => null, branch: 'main', draftScope: 'src:main', onClose: () => {}, live } as NoteEditorProps} />
        </PanelProvider>
      </PhoneNotesProvider>
    </OutlineActionsProvider>,
  );
  await act(async () => {});
  await waitFor(() => expect(fake.providers.length).toBe(1));
  await act(async () => void await new Promise(resolve => setTimeout(resolve, 600)));
  expect(outlineError).not.toHaveBeenCalled();
  const seed = '---\ntitle: Alpha\n---\n\n# Alpha\n\nBody.\n';
  sync(seed);
  await waitFor(() => expect(shared().toString()).toBe(`${seed}\n- [Source](source.md)\n`));
  expect(outlineError).not.toHaveBeenCalled();
});
