// @vitest-environment jsdom
import { createElement, type ReactNode } from 'react';
import { act, cleanup, render, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import type { CompilationRow } from '@mygitnotes/core/compilation';
import { emptyStudyWorkspace } from '@mygitnotes/core/study';
import { CompilationEditingProvider, useCompilationEditing } from '../lib/compilation-editing.js';
import { DocumentPanelProvider, useDocumentPanelOwner, useDocumentPanelRail } from '../lib/document-panel/rail.js';
import { PanelProvider } from '../lib/panel-context.js';
import type { NotebookConfig } from '../lib/types.js';
import { setNoteQueryScope } from '../lib/use-note-queries.js';
import type { StudyController } from '../lib/use-study-workspace.js';
import { CompilationBook } from './CompilationBook.js';

// Every section is near the part in view, so each is an editor, as on a desktop.
vi.mock('../lib/near-viewport.js', async importOriginal => ({ ...await importOriginal<typeof import('../lib/near-viewport.js')>(), useNearViewport: (element: HTMLElement | null) => Boolean(element) }));
vi.mock('../lib/note-editing.js', () => ({ useNoteEditing: () => ({ flushEditors: async () => true, saveEditors: async () => 'saved' as const, refreshNotes: async () => {}, editorProps: () => ({ readOnly: false }) }) }));
/** The hosted editor, standing in for the whole editor: whether its section owns the rail's document tools. */
vi.mock('./NoteEditorHost.js', () => ({ HostedNoteEditor: ({ documentPanel }: { documentPanel?: { owns: boolean; }; }) => createElement('textarea', { 'aria-label': 'Note content', 'defaultValue': 'body', 'data-rail': documentPanel?.owns ? 'owner' : undefined }) }));
const noteA = { id: 'notes/nb1/a.md', path: 'notes/nb1/a.md', notebookId: 'nb1', title: 'Note A', tags: [], metadata: {}, content: '# Chapter One\n\nThe body of note A.' };
const noteB = { ...noteA, id: 'notes/nb1/b.md', path: 'notes/nb1/b.md', title: 'Note B', content: '# Chapter Two\n\nThe body of note B.' };
vi.mock('../lib/compilation-queries.js', async importOriginal => ({ ...await importOriginal<typeof import('../lib/compilation-queries.js')>(), useLaneNotes: () => ({ notes: [noteA, noteB], loading: false, error: '', hasMore: false, loadingMore: false, loadMore: () => {} }) }));

const REVISION = 'e'.repeat(40);
const notebooks: NotebookConfig[] = [{ id: 'nb1', title: 'NB1', root: 'notes/nb1' }];
const row: CompilationRow = { id: 'row-1', path: 'notes/nb1/reading.compilation.yml', name: 'Reading', view: 'book', notebookId: 'nb1', kind: 'custom', items: [{ id: 'item-1', kind: 'note', notebookId: 'nb1', path: 'notes/nb1/a.md' }, { id: 'item-2', kind: 'note', notebookId: 'nb1', path: 'notes/nb1/b.md' }] };
const study: StudyController = { study: emptyStudyWorkspace(), save: async () => false, action: async () => false, reload: async () => {}, loading: false, saving: false, error: '', writable: false };
let client: QueryClient;

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ revision: REVISION, notes: [noteA, noteB] })));
  Element.prototype.scrollTo = vi.fn() as unknown as typeof Element.prototype.scrollTo;
  client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  setNoteQueryScope({ sourceId: 'github:me/notes', revisions: { 'github:me/notes': REVISION }, repositories: {}, drafts: {} });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

let rail: ReturnType<typeof useDocumentPanelRail>;
function Rail() {
  /* eslint-disable react/globals -- The test probe captures the hook's result for assertions after React commits. */
  rail = useDocumentPanelRail();
  /* eslint-enable react/globals */
  return null;
}
/** The 合輯 page's note panel, claiming the rail while it is open. */
function NotePanel({ open }: { open: boolean; }) {
  useDocumentPanelOwner(open ? { rank: 'panel', note: { notebookId: 'nb1', path: 'notes/nb1/c.md' } } : null);
  return null;
}
const Editing = ({ children }: { children: ReactNode; }) => createElement(CompilationEditingProvider, { value: useCompilationEditing() }, children);
const page = (panel: boolean) => createElement(QueryClientProvider, { client }, createElement(PanelProvider, null, createElement(DocumentPanelProvider, null, createElement(Rail), createElement(NotePanel, { open: panel }), createElement(Editing, null, createElement(CompilationBook, { row, nesting: 0, study, notebooks, assets: [], onOpen: () => {}, disabled: false, readOnly: false })))));
const sections = () => [...document.querySelectorAll<HTMLElement>('.compilation-book > .compilation-book-section')];
const owners = () => sections().map(section => within(section).getByLabelText('Note content').dataset.rail);

// Owner request (0.61.0): 「合輯右側，如果我正在 edit 某篇，右邊能不能保留有 note editor 的 pane btn」, the tools following the section seen.
it("offers in the rail the document tools of the section serving the book's toolbar: the one in view, then the one focus moves to; the note panel's while it is open", async () => {
  const view = render(page(false));
  await waitFor(() => expect(sections()).toHaveLength(2));
  await waitFor(() => expect(owners()).toEqual(['owner', undefined]));
  expect(rail?.enabled).toBe(true);
  act(() => within(sections()[1]).getByLabelText('Note content').focus());
  await waitFor(() => expect(owners()).toEqual([undefined, 'owner']));
  view.rerender(page(true));
  await waitFor(() => expect(owners()).toEqual([undefined, undefined]));
  expect(rail?.enabled).toBe(true);
  view.rerender(page(false));
  await waitFor(() => expect(owners()).toEqual([undefined, 'owner']));
});
