// @vitest-environment jsdom
import { createElement, useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import type { NoteListItem, NoteRef } from '@mygitnotes/core/note-query';

const save = vi.hoisted(() => vi.fn(async () => ({})));
const fixture = vi.hoisted(() => ({ entries: [] as unknown[] }));
vi.mock('../lib/compilation-actions.js', () => ({ useCompilationActions: () => ({ canWrite: () => true, create: vi.fn(), save, remove: vi.fn() }) }));
vi.mock('../lib/note-editing.js', () => ({ useEditorRegistry: () => () => () => {} }));
vi.mock('../lib/use-note-queries.js', () => ({ useNoteList: (query: { notebookId: string; } | null) => ({ notes: query ? fixture.entries : [], uncommitted: [], loading: false, placeholder: false, error: '', hasMore: false, loadingMore: false, loadMore: () => {}, retry: () => {} }), useNoteLookup: () => ({ notes: [], committed: [], loading: false, paused: false, error: '', updatedAt: 0, withheld: [] }), useNoteFacets: () => ({ facets: {}, loading: false, error: '' }), useNoteGraph: () => ({ graph: undefined, loading: false, error: '' }) }));
const { BulkActionsToolbar } = await import('./BulkActionsToolbar.js');
const { FileIntoCompilationDialog } = await import('./FileIntoCompilationDialog.js');

const notebooks = [{ id: 'a', title: 'A', root: 'notes/a' }];
const note = (name: string): NoteListItem => ({ id: name, path: `notes/a/${name}.md`, notebookId: 'a', title: name, tags: [], metadata: {} });
const book = (...held: string[]): NoteListItem => ({ ...note('book'), path: 'notes/a/book.compilation.yml', title: 'Book', kind: 'compilation', content: `version: 1\nid: book\ntitle: Book\narrangement: book\nitems:${held.length ? held.map((name, index) => `\n  - { id: h${index}, kind: note, path: notes/a/${name}.md }`).join('') : ' []'}\n` });

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function(this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
});
afterEach(() => {
  cleanup();
  save.mockClear();
});

const toolbarProps = { count: 3, statuses: [], availableTags: [], busy: false, canMove: true, onSetStatus: vi.fn(), onAddTag: vi.fn(), onRemoveTag: vi.fn(), onMove: vi.fn(), onClear: vi.fn() };

/** The multi-select bar and the 放進合輯 dialog it opens on the selected notes, as the Notes page wires them. */
function Harness({ selected, onFiled }: { selected: NoteListItem[]; onFiled: (result: unknown) => void; }) {
  const [filing, setFiling] = useState(false);
  return (
    <>
      <BulkActionsToolbar {...toolbarProps} count={selected.length} readOnly={false} onFileInto={() => setFiling(true)} />
      {filing && <FileIntoCompilationDialog notes={selected} notebooks={notebooks} canWrite={() => true} apply={{ tag: vi.fn(), move: vi.fn() }} onFiled={onFiled} onClose={() => setFiling(false)} />}
    </>
  );
}

const fileIntoBook = async (selected: NoteListItem[]) => {
  const onFiled = vi.fn();
  render(createElement(Harness, { selected, onFiled }));
  fireEvent.click(screen.getByRole('button', { name: 'File into compilation…' }));
  fireEvent.click(within(screen.getByRole('list', { name: 'Compilations' })).getByRole('button'));
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'File' }));
  });
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  return { onFiled, content: (save.mock.calls[0] as unknown as [NoteRef, string])[1] };
};
const order = (content: string) => [...content.matchAll(/path: notes\/a\/(\w+)\.md/g)].map(match => match[1]);

it('offers 放進合輯 on the multi-select bar of a writable notebook only', () => {
  const onFileInto = vi.fn();
  render(createElement(BulkActionsToolbar, { ...toolbarProps, readOnly: false, onFileInto }));
  fireEvent.click(screen.getByRole('button', { name: 'File into compilation…' }));
  expect(onFileInto).toHaveBeenCalledOnce();
  cleanup();
  render(createElement(BulkActionsToolbar, { ...toolbarProps, readOnly: true, onFileInto }));
  expect(screen.queryByRole('button', { name: 'File into compilation…' })).toBeNull();
});

it('files three selected notes into a custom compilation as three items in selection order', async () => {
  fixture.entries = [book()];
  const { content, onFiled } = await fileIntoBook([note('gamma'), note('alpha'), note('beta')]);
  expect(order(content)).toEqual(['gamma', 'alpha', 'beta']);
  expect(onFiled).toHaveBeenCalledWith(expect.objectContaining({ added: 3, skipped: 0 }));
});

it('skips a selected note the compilation already holds, and counts it', async () => {
  fixture.entries = [book('alpha')];
  const { content, onFiled } = await fileIntoBook([note('gamma'), note('alpha'), note('beta')]);
  expect(order(content)).toEqual(['alpha', 'gamma', 'beta']);
  expect(onFiled).toHaveBeenCalledWith(expect.objectContaining({ title: 'Book', added: 2, skipped: 1 }));
});
