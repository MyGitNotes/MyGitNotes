// @vitest-environment jsdom
import { createElement, Fragment } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import type { NoteListItem, NoteRef } from '@mygitnotes/core/note-query';

const save = vi.hoisted(() => vi.fn(async () => ({})));
const fixture = vi.hoisted(() => ({ entries: [] as unknown[], notes: [] as unknown[] }));
vi.mock('../lib/compilation-actions.js', () => ({ useCompilationActions: () => ({ canWrite: () => true, create: vi.fn(), save, remove: vi.fn() }) }));
vi.mock('../lib/note-editing.js', () => ({ useEditorRegistry: () => () => () => {} }));
vi.mock('../lib/use-note-queries.js', () => ({ useNoteList: (query: { notebookId: string; } | null) => ({ notes: query ? fixture.entries.filter(entry => (entry as NoteListItem).notebookId === query.notebookId) : [], uncommitted: [], loading: false, placeholder: false, error: '', hasMore: false, loadingMore: false, loadMore: () => {}, retry: () => {} }), useNoteLookup: (refs: NoteRef[]) => ({ notes: fixture.notes.filter(note => refs.some(ref => ref.path === (note as NoteRef).path && ref.notebookId === (note as NoteRef).notebookId)), committed: [], loading: false, paused: false, error: '', updatedAt: 0, withheld: [] }), useNoteFacets: () => ({ facets: {}, loading: false, error: '' }) }));
const { useContinueCard } = await import('./useContinueCard.js');
const { ContinueCardDialog } = await import('../components/ContinueCardDialog.js');

const notebooks = [{ id: 'a', title: 'A', root: 'notes/a' }];
const listed = (path: string, title: string, extra: Partial<NoteListItem> = {}): NoteListItem => ({ id: path, path, notebookId: 'a', title, tags: [], metadata: {}, ...extra });
/** A compilation file of notebook `a`, listed with its text, newest edit first in the order given. */
const compilation = (slug: string, title: string, body: string): NoteListItem => listed(`notes/a/${slug}.compilation.yml`, title, { kind: 'compilation', content: `version: 1\nid: ${slug}\ntitle: ${title}\n${body}` });
const items = (...lines: string[]) => `items:\n${lines.map(line => `  - ${line}`).join('\n')}\n`;

const noteA = listed('notes/a/a.md', 'Note A', { content: '# Note A\n\nThe first idea.\n' });
const noteB = listed('notes/a/b.md', 'Note B');
const one = compilation('one', 'One', `arrangement: book\n${items('{ id: x1, kind: note, path: notes/a/x.md }', '{ id: a1, kind: note, path: notes/a/a.md }', '{ id: y1, kind: note, path: notes/a/y.md }')}`);
const two = compilation('two', 'Two', `arrangement: lane\nsize: small\n${items('{ id: z1, kind: note, path: notes/a/z.md }')}`);
const three = compilation('three', 'Three', `arrangement: book\n${items('{ id: a3, kind: note, path: notes/a/a.md }', '{ id: z3, kind: note, path: notes/a/z.md }')}`);
const tagged = compilation('tagged', 'Tagged', 'arrangement: book\nsource: { kind: tag, tag: zettel }\n');

let cards = 0;
/** The card writer: each card gets the next stamp in the folder asked, as `createCard` names them. */
const createCard = vi.fn(async ({ notebookId, folder = 'notes/a/inbox', title }: { notebookId: string; folder?: string; tags?: string[]; title: string; body: string; }) => {
  const stem = `2026113015301${cards++}`;
  return { note: { ...listed(`${folder}/${stem}.md`, title, { notebookId, id: stem }), content: `# ${title}\n` }, rollback: vi.fn(async () => {}) };
});
const openCard = vi.fn();

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function(this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
  fixture.entries = [one, two, tagged];
  fixture.notes = [noteA, noteB, listed('notes/a/x.md', 'Note X'), listed('notes/a/y.md', 'Note Y'), listed('notes/a/z.md', 'Note Z')];
  cards = 0;
});
afterEach(() => {
  cleanup();
  save.mockClear();
  createCard.mockClear();
  openCard.mockClear();
});

/** The Notes page's 接續這張卡 for `note`: the hook App holds, and its dialog while one is asked. */
function Continuing({ note, live }: { note: NoteListItem; live: boolean; }) {
  const continuing = useContinueCard({ canWriteNotebook: () => true, openCard });
  return createElement(Fragment, null, createElement('button', { type: 'button', onClick: () => continuing.value.continueCard(note) }, 'Go'), continuing.request && createElement(ContinueCardDialog, { key: continuing.request.id, note: continuing.request.note, notebooks, canWrite: () => true, newNotesLive: () => live, create: createCard, onContinued: continuing.continued, onClose: continuing.close }));
}
const start = async (note: NoteListItem, live = false) => {
  render(createElement(Continuing, { note, live }));
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
  });
};
/** The text of the compilation file written last, and where a path stands in it. */
const written = () => (save.mock.calls.at(-1) as unknown as [NoteRef, string]);
const position = (path: string) => written()[1].indexOf(`path: ${path}`);

it('continues a note held by exactly one custom compilation there without asking: the card right after it, its body starting with the link', async () => {
  await start(noteA);
  await waitFor(() => expect(openCard).toHaveBeenCalledOnce());
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(createCard).toHaveBeenCalledExactlyOnceWith({ notebookId: 'a', folder: 'notes/a/inbox', tags: [], title: 'Untitled', body: expect.stringMatching(/^Continues: \[Note A\]\(\.\.\/a\.md\)/) });
  expect(save).toHaveBeenCalledTimes(1);
  expect(written()[0]).toMatchObject({ notebookId: 'a', path: 'notes/a/one.compilation.yml' });
  expect(position('notes/a/a.md')).toBeLessThan(position('notes/a/inbox/20261130153010.md'));
  expect(position('notes/a/inbox/20261130153010.md')).toBeLessThan(position('notes/a/y.md'));
  // A itself is not written: the only write is the compilation's.
  expect(save.mock.calls.every(call => (call as unknown as [NoteRef])[0].path.endsWith('.compilation.yml'))).toBe(true);
  expect(openCard).toHaveBeenCalledWith(expect.objectContaining({ path: 'notes/a/inbox/20261130153010.md' }));
});

it('asks for a note in two custom compilations, those holding it first, and continues in the one chosen', async () => {
  fixture.entries = [one, two, three, tagged];
  await start(noteA);
  const dialog = await screen.findByRole('dialog', { name: 'Continue this card' });
  expect(createCard).not.toHaveBeenCalled();
  const choices = within(dialog).getAllByRole('radio');
  expect(choices.map(choice => choice.querySelector('.filing-row-title')?.textContent)).toEqual(['Not in a compilation', 'One', 'Three', 'Two']);
  expect(within(dialog).queryByText('Tagged')).toBeNull();
  expect(choices[1]).toHaveTextContent('This card is here');
  expect(choices[1]).toHaveAttribute('aria-checked', 'true');
  fireEvent.click(choices[2]);
  await act(async () => {
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }));
  });
  await waitFor(() => expect(openCard).toHaveBeenCalledOnce());
  expect(written()[0]).toMatchObject({ path: 'notes/a/three.compilation.yml' });
  expect(position('notes/a/a.md')).toBeLessThan(position('notes/a/inbox/20261130153010.md'));
  expect(position('notes/a/inbox/20261130153010.md')).toBeLessThan(position('notes/a/z.md'));
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('asks for a note in none, and 「不放進合輯」 writes the card with the link and no item', async () => {
  await start(noteB);
  const dialog = await screen.findByRole('dialog', { name: 'Continue this card' });
  expect(within(dialog).getByRole('radio', { name: 'Not in a compilation' })).toHaveAttribute('aria-checked', 'true');
  await act(async () => {
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }));
  });
  await waitFor(() => expect(openCard).toHaveBeenCalledOnce());
  expect(createCard).toHaveBeenCalledExactlyOnceWith({ notebookId: 'a', folder: 'notes/a/inbox', tags: [], title: 'Untitled', body: expect.stringMatching(/^Continues: \[Note B\]\(\.\.\/b\.md\)/) });
  expect(save).not.toHaveBeenCalled();
});

it('puts a card at the end of a custom compilation chosen that does not hold the note, in its cards folder', async () => {
  fixture.entries = [compilation('box', 'Box', `arrangement: lane\nsize: small\ncards:\n  folder: notes/a/zettel\n${items('{ id: z1, kind: note, path: notes/a/z.md }')}`)];
  await start(noteB);
  const dialog = await screen.findByRole('dialog', { name: 'Continue this card' });
  fireEvent.click(within(dialog).getByRole('radio', { name: /Box/ }));
  await act(async () => {
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }));
  });
  await waitFor(() => expect(openCard).toHaveBeenCalledOnce());
  expect(createCard).toHaveBeenCalledWith(expect.objectContaining({ folder: 'notes/a/zettel', body: expect.stringMatching(/^Continues: \[Note B\]\(\.\.\/b\.md\)/) }));
  expect(position('notes/a/z.md')).toBeLessThan(position('notes/a/zettel/20261130153010.md'));
});

it('asks where new notes start live, its custom compilation refused with the reason, and still writes the card outside it', async () => {
  await start(noteA, true);
  const dialog = await screen.findByRole('dialog', { name: 'Continue this card' });
  const held = within(dialog).getByRole('radio', { name: /One/ });
  expect(held).toBeDisabled();
  expect(held).toHaveTextContent('In this repository a new card has no path until it is checked in');
  expect(within(dialog).getByRole('radio', { name: 'Not in a compilation' })).toHaveAttribute('aria-checked', 'true');
  await act(async () => {
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }));
  });
  await waitFor(() => expect(createCard).toHaveBeenCalledOnce());
  expect(save).not.toHaveBeenCalled();
});

// A compilation write that fails leaves no card behind it: the card is taken back, as a quick card's is (zk-F002).
it('takes the card back when its compilation cannot be saved, and opens nothing', async () => {
  save.mockRejectedValueOnce(new Error('The compilation changed elsewhere.'));
  await start(noteA);
  await waitFor(() => expect(save).toHaveBeenCalledOnce());
  const receipt = await (createCard.mock.results[0].value as Promise<{ rollback: () => Promise<void>; }>);
  await waitFor(() => expect(receipt.rollback).toHaveBeenCalledOnce());
  expect(openCard).not.toHaveBeenCalled();
  expect(await screen.findByRole('alert')).toBeInTheDocument();
});

// A compilation is full at 100 content items; its chapter headings are counted apart, as filing counts them (zk-F005).
it('counts only content items toward a full compilation, not its chapter headings', async () => {
  const chaptered = (slug: string, title: string, notes: number) => compilation(slug, title, `arrangement: book\n${items('{ id: h1, kind: heading, title: One }', '{ id: h2, kind: heading, title: Two }', ...Array.from({ length: notes }, (_, index) => `{ id: n${index}, kind: note, path: notes/a/n${index}.md }`))}`);
  fixture.entries = [chaptered('room', 'With room', 99), chaptered('full', 'Full', 100)];
  await start(noteB);
  const dialog = await screen.findByRole('dialog', { name: 'Continue this card' });
  expect(within(dialog).getByRole('radio', { name: /With room/ })).toBeEnabled();
  expect(within(dialog).getByRole('radio', { name: /Full/ })).toBeDisabled();
});
