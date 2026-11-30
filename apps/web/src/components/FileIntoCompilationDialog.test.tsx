// @vitest-environment jsdom
import { createElement } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import type { NoteListItem, NoteRef } from '@mygitnotes/core/note-query';

const save = vi.hoisted(() => vi.fn(async () => ({})));
const fixture = vi.hoisted(() => ({ entries: [] as unknown[], notes: [] as unknown[], links: [] as { source: string; target: string; }[] }));
vi.mock('../lib/compilation-actions.js', () => ({ useCompilationActions: () => ({ canWrite: () => true, create: vi.fn(), save, remove: vi.fn() }) }));
vi.mock('../lib/note-editing.js', () => ({ useEditorRegistry: () => () => () => {} }));
vi.mock('../lib/use-note-queries.js', () => ({ useNoteList: (query: { notebookId: string; } | null) => ({ notes: query ? fixture.entries.filter(entry => (entry as NoteListItem).notebookId === query.notebookId) : [], uncommitted: [], loading: false, placeholder: false, error: '', hasMore: false, loadingMore: false, loadMore: () => {}, retry: () => {} }), useNoteLookup: (refs: NoteRef[]) => ({ notes: fixture.notes.filter(note => refs.some(ref => ref.path === (note as NoteRef).path && ref.notebookId === (note as NoteRef).notebookId)), committed: [], loading: false, paused: false, error: '', updatedAt: 0, withheld: [] }), useNoteFacets: () => ({ facets: {}, loading: false, error: '' }), useNoteGraph: (enabled = true) => ({ graph: enabled ? { nodes: [], links: fixture.links } : undefined, loading: false, error: '' }) }));
const { FileIntoCompilationDialog, FilingNotice } = await import('./FileIntoCompilationDialog.js');

const notebooks = [{ id: 'a', title: 'A', root: 'notes/a' }, { id: 'b', title: 'B', root: 'notes/b' }];
const listed = (path: string, title: string, extra: Partial<NoteListItem> = {}): NoteListItem => ({ id: path, path, notebookId: path.startsWith('notes/b/') ? 'b' : 'a', title, tags: [], metadata: {}, ...extra });
/** A compilation file of notebook `a`, listed with its text, newest edit first in the order given. */
const compilation = (slug: string, title: string, body: string): NoteListItem => listed(`notes/a/${slug}.compilation.yml`, title, { kind: 'compilation', content: `version: 1\nid: ${slug}\ntitle: ${title}\n${body}` });
const items = (...lines: string[]) => `items:\n${lines.map(line => `  - ${line}`).join('\n')}\n`;

const card = listed('notes/a/card.md', 'Card', { tags: ['method'], status: 'inbox' });
const entries = [compilation('book', 'Book A', `arrangement: book\ntags: [method]\n${items('{ id: h1, kind: heading, title: First chapter }', '{ id: i1, kind: note, path: notes/a/x.md }', '{ id: i2, kind: note, path: notes/a/y.md }')}`), compilation('inbox-box', 'Inbox box', `arrangement: lane\nsize: small\n${items('{ id: k1, kind: note, path: notes/a/x.md }')}`), compilation('tagged', 'Tagged', 'arrangement: book\nsource: { kind: tag, tag: zettel }\n'), compilation('folder', 'Archive folder', 'arrangement: book\nsource: { kind: folder, path: notes/a/archive }\n'), compilation('elsewhere', 'Elsewhere', 'arrangement: book\nsource: { kind: folder, path: notes/b/archive }\n'), compilation('filter', 'Filtered', 'arrangement: book\nsource: { kind: filter, tags: [method], status: done }\n'), compilation('holding', 'Holding', `arrangement: book\n${items('{ id: c1, kind: note, path: notes/a/card.md }')}`), compilation('linked-box', 'Linked box', `arrangement: lane\nsize: medium\n${items('{ id: l1, kind: note, path: notes/a/linked.md }')}`), compilation('linked-book', 'Linked book', `arrangement: book\n${items('{ id: m1, kind: note, path: notes/a/linked.md }', '{ id: m2, kind: note, path: notes/a/linked2.md }')}`)];

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function(this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
  fixture.entries = entries;
  fixture.notes = [listed('notes/a/x.md', 'Note X'), listed('notes/a/y.md', 'Note Y'), listed('notes/a/linked.md', 'Linked'), listed('notes/a/linked2.md', 'Linked 2')];
  fixture.links = [{ source: 'a:notes/a/linked.md', target: 'a:notes/a/card.md' }, { source: 'a:notes/a/card.md', target: 'a:notes/a/linked2.md' }];
});
afterEach(() => {
  cleanup();
  save.mockClear();
});

const dialog = (notes: NoteListItem[] = [card]) => {
  const apply = { tag: vi.fn(async () => true), move: vi.fn(async () => true) };
  const onFiled = vi.fn();
  render(createElement(FileIntoCompilationDialog, { notes, notebooks, canWrite: () => true, apply, onFiled, onClose: () => {} }));
  return { apply, onFiled };
};
const rows = () => within(screen.getByRole('list', { name: 'Compilations' })).getAllByRole('listitem');
const row = (title: string) => rows().find(item => within(item).queryByText(title))!;
const titles = () => rows().map(item => item.querySelector('.filing-row-title')?.textContent);

it('lists every compilation of the notebook, those shown as 卡片盒 first and marked, then by suggestion and last edit', () => {
  dialog();
  expect(titles()).toEqual(['Linked box', 'Inbox box', 'Linked book', 'Book A', 'Tagged', 'Archive folder', 'Elsewhere', 'Filtered', 'Holding']);
  expect(within(row('Linked box')).getByText('Cards')).toBeInTheDocument();
  expect(within(row('Inbox box')).getByText('Cards')).toBeInTheDocument();
  expect(within(row('Book A')).queryByText('Cards')).toBeNull();
});

it('keeps the rows where they were shown when the note graph arrives later, adding only the reasons (zk-F004②)', () => {
  fixture.links = [];
  const props = { notes: [card], notebooks, canWrite: () => true, apply: { tag: vi.fn(async () => true), move: vi.fn(async () => true) }, onFiled: vi.fn(), onClose: () => {} };
  const { rerender } = render(createElement(FileIntoCompilationDialog, props));
  const before = ['Inbox box', 'Linked box', 'Book A', 'Tagged', 'Archive folder', 'Elsewhere', 'Filtered', 'Holding', 'Linked book'];
  expect(titles()).toEqual(before);
  fixture.links = [{ source: 'a:notes/a/linked.md', target: 'a:notes/a/card.md' }, { source: 'a:notes/a/card.md', target: 'a:notes/a/linked2.md' }];
  rerender(createElement(FileIntoCompilationDialog, props));
  expect(titles()).toEqual(before);
  expect(row('Linked book')).toHaveTextContent('2 linked cards here');
});

it('gives a suggestion its reason: linked cards counted, a shared tag named', () => {
  dialog();
  expect(row('Linked book')).toHaveTextContent('2 linked cards here');
  expect(row('Linked box')).toHaveTextContent('1 linked cards here');
  expect(row('Book A')).toHaveTextContent('Tag #method');
  expect(row('Inbox box')).not.toHaveTextContent('linked');
});

it('disables a compilation that holds the note (已在), a general filter and a folder of another notebook, each with its reason', () => {
  dialog();
  expect(within(row('Holding')).getByRole('button')).toBeDisabled();
  expect(row('Holding')).toHaveTextContent('Already in');
  expect(within(row('Filtered')).getByRole('button')).toBeDisabled();
  expect(row('Filtered')).toHaveTextContent('Its notes are decided by its filter.');
  expect(within(row('Elsewhere')).getByRole('button')).toBeDisabled();
  expect(row('Elsewhere')).toHaveTextContent('“Elsewhere” is in another notebook; notes cannot move across notebooks.');
  expect(within(row('Book A')).getByRole('button')).toBeEnabled();
});

it('files into a custom compilation after the card chosen: one note item written, nothing else', async () => {
  const { apply, onFiled } = dialog();
  fireEvent.click(within(row('Book A')).getByRole('button'));
  const after = screen.getByRole('radiogroup', { name: 'After which card' });
  expect(within(after).getByRole('radio', { name: 'At the end' })).toBeChecked();
  expect(within(after).getAllByRole('radio').map(radio => radio.closest('label')?.textContent)).toEqual(['At the end', 'End of chapter “First chapter”', 'Note X', 'Note Y']);
  fireEvent.click(within(after).getByRole('radio', { name: 'Note X' }));
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'File' }));
  });
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  const [ref, content] = save.mock.calls[0] as unknown as [NoteRef, string];
  expect(ref).toMatchObject({ notebookId: 'a', path: 'notes/a/book.compilation.yml' });
  const at = (path: string) => content.indexOf(`path: ${path}`);
  expect(at('notes/a/x.md')).toBeLessThan(at('notes/a/card.md'));
  expect(at('notes/a/card.md')).toBeLessThan(at('notes/a/y.md'));
  expect(content.match(/kind: note/g)).toHaveLength(3);
  expect(apply.tag).not.toHaveBeenCalled();
  expect(apply.move).not.toHaveBeenCalled();
  expect(onFiled).toHaveBeenCalledWith(expect.objectContaining({ notebookId: 'a', path: 'notes/a/book.compilation.yml', title: 'Book A', added: 1, skipped: 0 }));
});

it('files at a chapter’s end when the chapter is chosen', async () => {
  dialog();
  fireEvent.click(within(row('Book A')).getByRole('button'));
  fireEvent.click(screen.getByRole('radio', { name: 'End of chapter “First chapter”' }));
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'File' }));
  });
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  const content = (save.mock.calls[0] as unknown as [NoteRef, string])[1];
  expect(content.indexOf('path: notes/a/y.md')).toBeLessThan(content.indexOf('path: notes/a/card.md'));
});

it('adds the tag of a tag compilation, after saying so', async () => {
  const { apply, onFiled } = dialog();
  fireEvent.click(within(row('Tagged')).getByRole('button'));
  expect(screen.getByText('Adds the tag #zettel to the note.')).toBeInTheDocument();
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'File' }));
  });
  expect(apply.tag).toHaveBeenCalledExactlyOnceWith([card], 'zettel');
  expect(save).not.toHaveBeenCalled();
  expect(onFiled).toHaveBeenCalledWith(expect.objectContaining({ title: 'Tagged', added: 1 }));
});

it('moves the note into a folder compilation’s folder, after saying so', async () => {
  const { apply } = dialog();
  fireEvent.click(within(row('Archive folder')).getByRole('button'));
  expect(screen.getByText('Moves the note to archive.')).toBeInTheDocument();
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'File' }));
  });
  expect(apply.move).toHaveBeenCalledExactlyOnceWith([card], 'a', 'archive');
  expect(save).not.toHaveBeenCalled();
});

it('offers the notebooks of the note’s repository, the note’s first, and a search once there are more than ten rows', () => {
  fixture.entries = [...entries, compilation('extra', 'Extra', 'arrangement: book\nitems: []\n'), { ...listed('notes/b/other.compilation.yml', 'In B', { kind: 'compilation' }), content: `version: 1\nid: inb\ntitle: In B\narrangement: book\nitems: []\n` }];
  dialog();
  expect(screen.getByRole('combobox', { name: 'Notebook' })).toHaveTextContent('A');
  expect(titles()).toHaveLength(10);
  expect(screen.queryByRole('searchbox', { name: 'Search compilations' })).toBeNull();
  fixture.entries = [...fixture.entries, compilation('more', 'More', 'arrangement: book\nitems: []\n')];
  cleanup();
  dialog();
  const search = screen.getByRole('searchbox', { name: 'Search compilations' });
  fireEvent.change(search, { target: { value: 'box' } });
  expect(titles()).toEqual(['Linked box', 'Inbox box']);
});

it('says where the notes went, how many were skipped, and opens the compilation', () => {
  const onOpen = vi.fn();
  render(createElement(FilingNotice, { result: { notebookId: 'a', path: 'notes/a/book.compilation.yml', title: 'Book A', added: 2, skipped: 1 }, onOpen, onDismiss: () => {} }));
  expect(screen.getByRole('status')).toHaveTextContent('Filed into “Book A”');
  expect(screen.getByRole('status')).toHaveTextContent('1 already in it, skipped');
  fireEvent.click(screen.getByRole('button', { name: 'Open' }));
  expect(onOpen).toHaveBeenCalledOnce();
});
