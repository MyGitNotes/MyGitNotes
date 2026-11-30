// @vitest-environment jsdom
import { createElement, Fragment } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import type { NoteListItem, NoteRef } from '@mygitnotes/core/note-query';
import type { NoteItem } from '../lib/types.js';

const api = vi.hoisted(() => ({ saveNote: vi.fn(), deleteNote: vi.fn(), fetchGitStatus: vi.fn() }));
const save = vi.hoisted(() => vi.fn(async () => ({})));
const fixture = vi.hoisted(() => ({ entries: [] as unknown[] }));
vi.mock('../lib/api.js', () => api);
vi.mock('../lib/keyboard/platform.js', async importOriginal => ({ ...await importOriginal<typeof import('../lib/keyboard/platform.js')>(), keyEnvironment: { platform: 'mac', browser: 'chrome' } }));
vi.mock('../lib/compilation-actions.js', () => ({ useCompilationActions: () => ({ canWrite: () => true, create: vi.fn(), save, remove: vi.fn() }) }));
vi.mock('../lib/note-editing.js', () => ({ useEditorRegistry: () => () => () => {} }));
vi.mock('../lib/use-note-queries.js', () => ({ noteLookupOptions: () => ({ queryKey: ['lookup'] }), useNoteList: (query: { notebookId: string; } | null) => ({ notes: query ? fixture.entries.filter(entry => (entry as NoteListItem).notebookId === query.notebookId) : [], uncommitted: [], loading: false, placeholder: false, error: '', hasMore: false, loadingMore: false, loadMore: () => {}, retry: () => {} }), useNoteLookup: () => ({ notes: [], committed: [], loading: false, paused: false, error: '', updatedAt: 0, withheld: [] }), useNoteFacets: () => ({ facets: {}, loading: false, error: '' }) }));

const { KeyboardRoot } = await import('../lib/keyboard/KeyboardDispatcher.js');
const { useTranslation } = await import('../lib/i18n/index.js');
const { useAppCommands } = await import('../app/useAppCommands.js');
const { useBoardNoteCreation } = await import('../app/useBoardNoteCreation.js');
const { useQuickCard } = await import('../app/useQuickCard.js');
const { QuickCardNotice, QuickCardReadOnly, QuickCardSheet } = await import('./QuickCardSheet.js');

const notebooks = [{ id: 'a', title: 'A', root: 'notes/a' }];
const listed = (path: string, title: string, extra: Partial<NoteListItem> = {}): NoteListItem => ({ id: path, path, notebookId: 'a', title, tags: [], metadata: {}, ...extra });
/** A compilation file of notebook `a`, listed with its text, newest edit first in the order given. */
const compilation = (slug: string, title: string, body: string): NoteListItem => listed(`notes/a/${slug}.compilation.yml`, title, { kind: 'compilation', content: `version: 1\nid: ${slug}\ntitle: ${title}\n${body}` });
const entries = [compilation('book', 'Book A', 'arrangement: book\nitems:\n  - { id: i1, kind: note, path: notes/a/x.md }\n'), compilation('zettel', 'Zettel box', 'arrangement: lane\nsize: small\ncards:\n  folder: notes/a/zettel\nitems: []\n'), compilation('tagged', 'Tagged', 'arrangement: book\nsource: { kind: tag, tag: zettel }\n'), compilation('filter', 'Filtered', 'arrangement: book\nsource: { kind: filter, tags: [method], status: done }\n')];

/** The workspace's browser drafts, as `readDraft` and `updateDraft` keep them. */
const drafts = new Map<string, NoteItem>();

interface HarnessProps {
  page: 'notes' | 'compilations';
  writable?: boolean;
  remote?: boolean;
  live?: boolean;
  /** A phone: the sheet rises from the bottom, and offers 新增完整筆記. */
  phone?: boolean;
  onFullNote?: () => void;
  /** The card a capture address carries (`useWorkspaceNavigation`'s `capture`). */
  capture?: { title: string; body: string; } | null;
  endCapture?: () => void;
}

/** The app's wiring of 快速卡片: the palette command and its key, the sheet over the page, and the notice after a save. */
function Harness({ page, writable = true, remote = false, live = false, phone = false, onFullNote, capture = null, endCapture = () => {} }: HarnessProps) {
  const { t } = useTranslation();
  const queryClient = new QueryClient();
  vi.spyOn(queryClient, 'fetchQuery').mockResolvedValue({ notes: [] });
  const cards = useBoardNoteCreation({ config: { notebooks }, folders: [], foldersLoading: false, remote, canWriteNotebook: () => writable, repositoryFor: (() => ({ id: 'repo', write: true, live })) as never, readDraft: ((notebookId: string, path: string) => drafts.get(`${notebookId}:${path}`)) as never, updateDraft: ((notebookId: string, path: string, entry: unknown) => void (entry ? undefined : drafts.delete(`${notebookId}:${path}`))) as never, queryClient, queryScope: { sourceId: 'local:a', revisions: {}, repositories: { a: 'repo' }, drafts: {} }, stageWorkingNote: (note: NoteItem) => (drafts.set(`${note.notebookId}:${note.path}`, note), note), revisionFor: () => 'head', invalidateNotes: () => {}, setGitStatus: () => {}, facets: undefined, t });
  const quick = useQuickCard({ available: writable, capture, endCapture });
  useAppCommands({ t, setActiveTab: () => {}, openFiles: () => {}, canCreateNote: writable, createNote: () => {}, focusNoteSearch: () => {}, noteEditorOpen: false, pageCommands: [], quickCard: { available: writable, open: quick.open } });
  return createElement(Fragment, null, createElement('button', { type: 'button', onClick: () => quick.open() }, 'Plus'), createElement('button', { type: 'button', onClick: () => quick.open({ title: 'a', body: 'b\n\nhttps://x' }) }, 'Shared'), quick.request && createElement(QuickCardSheet, { key: quick.request.id, phone, onFullNote, initial: quick.request.card, notebooks, notebookId: 'a', first: page === 'compilations' ? 'notes/a/book.compilation.yml' : null, canWrite: () => writable, create: cards.createCard, newNotesLive: cards.newNotesLive, onSaved: quick.saved, onClose: quick.close }), quick.notice && createElement(QuickCardNotice, { result: quick.notice, drafts: remote ? drafts.size : undefined, onOpen: () => {}, onDismiss: quick.dismissNotice }), quick.readOnly && createElement(QuickCardReadOnly, { onDismiss: quick.dismissReadOnly }));
}

const show = (props: HarnessProps) => render(createElement(KeyboardRoot, null, createElement(Harness, props)));
/** Cmd+Option+N, as macOS reports it: Option turns N into a dead key, so the key is matched by its code. */
const pressQuickCard = () => {
  const event = new KeyboardEvent('keydown', { key: 'Dead', code: 'KeyN', metaKey: true, altKey: true, bubbles: true, cancelable: true });
  act(() => {
    document.body.dispatchEvent(event);
  });
  return event;
};
const sheet = () => screen.getByRole('dialog', { name: 'Quick card' });
const picker = () => within(sheet()).getByRole('radiogroup', { name: 'Compilations' });
const choice = (name: string) => within(picker()).getByRole('radio', { name: new RegExp(name) });
const write = (title: string, body: string) => {
  fireEvent.change(within(sheet()).getByRole('textbox', { name: 'Card title' }), { target: { value: title } });
  fireEvent.change(within(sheet()).getByRole('textbox', { name: 'Card text' }), { target: { value: body } });
};
const saveWithKeys = async () => {
  await act(async () => {
    fireEvent.keyDown(within(sheet()).getByRole('textbox', { name: 'Card text' }), { key: 'Enter', metaKey: true });
  });
};

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function(this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 10, 30, 15, 30, 12));
  fixture.entries = entries;
  drafts.clear();
  api.fetchGitStatus.mockResolvedValue({ status: {} });
  api.saveNote.mockImplementation(async input => ({ note: { ...input, id: input.metadata.id, title: 'Card', tags: input.metadata.tags ?? [] } }));
  api.deleteNote.mockResolvedValue({ success: true });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

it('opens with Cmd+Option+N on the Notes page and on the 合輯 page', () => {
  for (const page of ['notes', 'compilations'] as const) {
    const view = show({ page });
    expect(screen.queryByRole('dialog', { name: 'Quick card' })).toBeNull();
    expect(pressQuickCard().defaultPrevented).toBe(true);
    expect(sheet()).toBeInTheDocument();
    expect(within(sheet()).getByRole('textbox', { name: 'Card title' })).toHaveFocus();
    view.unmount();
  }
});

it('chooses 「不放（收件匣）」 on each opening, and lists below it the compilations that take cards, those shown as 卡片盒 first', () => {
  show({ page: 'notes' });
  pressQuickCard();
  expect(choice('None \\(inbox\\)')).toHaveAttribute('aria-checked', 'true');
  expect(within(picker()).getAllByRole('radio').map(radio => radio.querySelector('.filing-row-title')?.textContent)).toEqual(['None (inbox)', 'Zettel box', 'Book A', 'Tagged']);
  fireEvent.click(choice('Book A'));
  expect(choice('Book A')).toHaveAttribute('aria-checked', 'true');
  expect(choice('None \\(inbox\\)')).toHaveAttribute('aria-checked', 'false');
  fireEvent.click(within(sheet()).getByRole('button', { name: 'Close the card composer' }));
  expect(screen.queryByRole('dialog', { name: 'Quick card' })).toBeNull();
  pressQuickCard();
  expect(choice('None \\(inbox\\)')).toHaveAttribute('aria-checked', 'true');
});

it('puts the open compilation first on the 合輯 page', () => {
  show({ page: 'compilations' });
  pressQuickCard();
  expect(within(picker()).getAllByRole('radio').map(radio => radio.querySelector('.filing-row-title')?.textContent)).toEqual(['None (inbox)', 'Book A', 'Zettel box', 'Tagged']);
  expect(choice('None \\(inbox\\)')).toHaveAttribute('aria-checked', 'true');
});

it('saves to the inbox with Mod+Enter: <root>/inbox/<stamp>.md with the first status and the tags typed, then closes and says where it went', async () => {
  show({ page: 'notes' });
  pressQuickCard();
  write('An idea', 'Its text');
  fireEvent.change(within(sheet()).getByRole('textbox', { name: 'Tags' }), { target: { value: '#method, reading' } });
  await saveWithKeys();
  await waitFor(() => expect(api.saveNote).toHaveBeenCalledTimes(1));
  const input = api.saveNote.mock.calls[0][0];
  expect(input).toMatchObject({ path: 'notes/a/inbox/20261130153012.md', notebookId: 'a', createOnly: true, noCommit: true });
  expect(input.metadata).toEqual({ id: '20261130153012', tags: ['method', 'reading'], status: 'inbox' });
  expect(input.content).toContain('# An idea');
  expect(save).not.toHaveBeenCalled();
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Quick card' })).toBeNull());
  expect(screen.getByRole('status')).toHaveTextContent('Card saved in notes/a/inbox');
  expect(within(screen.getByRole('status')).getByRole('button', { name: 'Open' })).toBeInTheDocument();
});

it('picking a custom compilation writes the card to its folder and its item at the end', async () => {
  show({ page: 'notes' });
  pressQuickCard();
  write('Boxed', '');
  fireEvent.click(choice('Zettel box'));
  await act(async () => {
    fireEvent.click(within(sheet()).getByRole('button', { name: 'Save' }));
  });
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  expect(api.saveNote.mock.calls[0][0].path).toBe('notes/a/zettel/20261130153012.md');
  const [ref, content] = save.mock.calls[0] as unknown as [NoteRef, string];
  expect(ref).toMatchObject({ notebookId: 'a', path: 'notes/a/zettel.compilation.yml' });
  expect(content).toContain('path: notes/a/zettel/20261130153012.md');
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Card saved in notes/a/zettel and filed into “Zettel box”'));
});

it('a custom compilation without its own folder takes the card from the inbox, after its last item', async () => {
  show({ page: 'notes' });
  pressQuickCard();
  write('Into the book', '');
  fireEvent.click(choice('Book A'));
  await saveWithKeys();
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  expect(api.saveNote.mock.calls[0][0].path).toBe('notes/a/inbox/20261130153012.md');
  const content = (save.mock.calls[0] as unknown as [NoteRef, string])[1];
  expect(content.indexOf('path: notes/a/x.md')).toBeLessThan(content.indexOf('path: notes/a/inbox/20261130153012.md'));
});

it('picking a tag compilation adds its tag to the card and writes no item', async () => {
  show({ page: 'notes' });
  pressQuickCard();
  write('Tagged card', '');
  fireEvent.change(within(sheet()).getByRole('textbox', { name: 'Tags' }), { target: { value: 'reading' } });
  fireEvent.click(choice('Tagged'));
  await saveWithKeys();
  await waitFor(() => expect(api.saveNote).toHaveBeenCalledTimes(1));
  expect(api.saveNote.mock.calls[0][0].metadata.tags).toEqual(['zettel', 'reading']);
  expect(save).not.toHaveBeenCalled();
});

it('where new notes start live, refuses a custom compilation with the reason and takes the inbox and a tag compilation', () => {
  show({ page: 'notes', live: true });
  pressQuickCard();
  expect(choice('Book A')).toBeDisabled();
  expect(choice('Book A').closest('li')).toHaveTextContent('In this repository a new card has no path until it is checked in');
  expect(choice('Zettel box')).toBeDisabled();
  expect(choice('Tagged')).toBeEnabled();
  expect(choice('None \\(inbox\\)')).toBeEnabled();
});

it('in a hosted workspace stages the card as a draft, and the notice counts the drafts waiting for Changes', async () => {
  drafts.set('a:notes/a/other.md', listed('notes/a/other.md', 'Other') as NoteItem);
  show({ page: 'notes', remote: true });
  pressQuickCard();
  write('Hosted', '');
  await saveWithKeys();
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('2 drafts wait in Changes'));
  expect(api.saveNote).not.toHaveBeenCalled();
  expect(drafts.has('a:notes/a/inbox/20261130153012.md')).toBe(true);
});

it('gives a reader no quick card: the key stays with the page', () => {
  show({ page: 'notes', writable: false });
  expect(pressQuickCard().defaultPrevented).toBe(false);
  expect(screen.queryByRole('dialog', { name: 'Quick card' })).toBeNull();
});

it("on a phone rises as a bottom sheet from the bar's ＋, and saves to the inbox as on a desktop", async () => {
  show({ page: 'notes', phone: true, onFullNote: vi.fn() });
  fireEvent.click(screen.getByRole('button', { name: 'Plus' }));
  expect(sheet().classList).toContain('phone-sheet');
  expect(sheet().closest('.phone-sheet-layer')).toHaveAttribute('data-variant', 'bottom');
  expect(choice('None \\(inbox\\)')).toHaveAttribute('aria-checked', 'true');
  write('On the bus', 'A thought');
  await act(async () => {
    fireEvent.click(within(sheet()).getByRole('button', { name: 'Save' }));
  });
  await waitFor(() => expect(api.saveNote).toHaveBeenCalledTimes(1));
  expect(api.saveNote.mock.calls[0][0].path).toBe('notes/a/inbox/20261130153012.md');
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Quick card' })).toBeNull());
});

it('offers 新增完整筆記 on a phone: straight away when nothing is typed, after asking when text would be lost', () => {
  const onFullNote = vi.fn();
  show({ page: 'notes', phone: true, onFullNote });
  fireEvent.click(screen.getByRole('button', { name: 'Plus' }));
  fireEvent.click(within(sheet()).getByRole('button', { name: 'New full note' }));
  expect(onFullNote).toHaveBeenCalledTimes(1);
  onFullNote.mockClear();
  fireEvent.click(screen.getByRole('button', { name: 'Plus' }));
  write('Half a thought', '');
  fireEvent.click(within(sheet()).getByRole('button', { name: 'New full note' }));
  expect(onFullNote).not.toHaveBeenCalled();
  const ask = within(sheet()).getByRole('alertdialog', { name: 'Discard this unsaved card?' });
  fireEvent.click(within(ask).getByRole('button', { name: 'Discard' }));
  expect(onFullNote).toHaveBeenCalledTimes(1);
});

it('asks before a tap outside the phone sheet loses typed text', () => {
  show({ page: 'notes', phone: true, onFullNote: vi.fn() });
  fireEvent.click(screen.getByRole('button', { name: 'Plus' }));
  write('Typed', '');
  fireEvent.click(document.querySelector('.phone-sheet-backdrop')!);
  expect(within(sheet()).getByRole('alertdialog', { name: 'Discard this unsaved card?' })).toBeInTheDocument();
  fireEvent.click(within(sheet()).getByRole('button', { name: 'Discard' }));
  expect(screen.queryByRole('dialog', { name: 'Quick card' })).toBeNull();
});

it('a desktop sheet offers no 新增完整筆記', () => {
  show({ page: 'notes' });
  pressQuickCard();
  expect(within(sheet()).queryByRole('button', { name: 'New full note' })).toBeNull();
});

it('opens filled from a share: the title line and the body', () => {
  show({ page: 'notes', phone: true, onFullNote: vi.fn() });
  fireEvent.click(screen.getByRole('button', { name: 'Shared' }));
  expect(within(sheet()).getByRole('textbox', { name: 'Card title' })).toHaveValue('a');
  expect(within(sheet()).getByRole('textbox', { name: 'Card text' })).toHaveValue('b\n\nhttps://x');
  expect(within(sheet()).getByRole('button', { name: 'Save' })).toBeEnabled();
});

it('opens the sheet filled with the card a capture address carries, once', () => {
  const endCapture = vi.fn();
  show({ page: 'notes', phone: true, onFullNote: vi.fn(), capture: { title: 'Shared', body: 'https://x' }, endCapture });
  expect(within(sheet()).getByRole('textbox', { name: 'Card title' })).toHaveValue('Shared');
  expect(within(sheet()).getByRole('textbox', { name: 'Card text' })).toHaveValue('https://x');
  expect(endCapture).toHaveBeenCalledTimes(1);
});

it('says the workspace is read-only for a capture address a reader opens, and opens no sheet', () => {
  const endCapture = vi.fn();
  show({ page: 'notes', writable: false, capture: { title: 'Shared', body: '' }, endCapture });
  expect(screen.queryByRole('dialog', { name: 'Quick card' })).toBeNull();
  expect(screen.getByRole('status')).toHaveTextContent('This workspace is read-only.');
  expect(endCapture).toHaveBeenCalledTimes(1);
  fireEvent.click(within(screen.getByRole('status')).getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('status')).toBeNull();
});

// A compilation is full at 100 content items; its chapter headings are counted apart, as filing counts them (zk-F005).
it('counts only content items toward a full compilation, not its chapter headings', () => {
  const chaptered = (slug: string, title: string, notes: number) => compilation(slug, title, `arrangement: book\nitems:\n${['{ id: h1, kind: heading, title: One }', '{ id: h2, kind: heading, title: Two }', ...Array.from({ length: notes }, (_, index) => `{ id: n${index}, kind: note, path: notes/a/n${index}.md }`)].map(line => `  - ${line}`).join('\n')}\n`);
  fixture.entries = [chaptered('room', 'With room', 99), chaptered('full', 'Full', 100)];
  show({ page: 'notes' });
  pressQuickCard();
  expect(choice('With room')).toBeEnabled();
  expect(choice('Full')).toBeDisabled();
  expect(choice('Full').closest('li')).toHaveTextContent('100');
});
