// @vitest-environment jsdom
import { createElement, type ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { type CompilationRow, parseCompilation } from '@mygitnotes/core/compilation';
import type { NoteRef } from '@mygitnotes/core/note-query';
import { CompilationActionsProvider } from '../lib/compilation-actions.js';
import { compilationText } from '../lib/compilation-rows.js';
import { PanelProvider } from '../lib/panel-context.js';
import { setNoteQueryScope } from '../lib/use-note-queries.js';
import { CompilationView } from './CompilationView.js';

/** Which note slots are near the part in view: none, so their editors stay out of these tests of the compilation's own controls. */
const nearSlots = vi.hoisted(() => ({ all: false, slots: new Set<string>() }));
vi.mock('../lib/near-viewport.js', async importOriginal => ({ ...await importOriginal<typeof import('../lib/near-viewport.js')>(), useNearViewport: (element: HTMLElement | null) => Boolean(element) && (nearSlots.all || nearSlots.slots.has(element!.dataset.inlineSlot ?? '')) }));
vi.mock('./NoteEditorHost.js', () => ({ HostedNoteEditor: ({ path }: { path: string; }) => createElement('textarea', { 'aria-label': `Editor ${path}`, 'defaultValue': 'body' }) }));
vi.mock('../lib/note-editing.js', async importOriginal => ({ ...await importOriginal<typeof import('../lib/note-editing.js')>(), useEditorRegistry: () => () => () => {}, useNoteEditing: () => editing }));

const notebookId = 'nb1';
const root = 'notes/nb1';
const path = `${root}/reading.compilation.yml`;
const notebooks = [{ id: notebookId, title: 'NB1', root }];
const folders: [] = [];
const note = (filename: string, title: string) => ({ id: filename, path: `${root}/${filename}.md`, notebookId, title, content: `Body: ${title}`, metadata: {}, tags: [] });
const noteA = note('alpha/a', 'Note A');
const noteB = note('alpha/b', 'Note B');
const noteC = note('beta/c', 'Note C');
const noteD = note('alpha/d', 'Note D');
const item = (id: string, ref: NoteRef) => ({ ...ref, kind: 'note' as const, id });
const custom: CompilationRow = { id: 'reading', path, notebookId, name: 'Reading', kind: 'custom', view: 'book', items: [{ id: 'heading', kind: 'heading', title: 'Chapter' }, item('a', noteA), item('b', noteB)] };
const dynamic: CompilationRow = { id: 'reading', path, notebookId, name: 'Reading', kind: 'dynamic', view: 'small', source: { kind: 'folder', path: root, notebookId, recursive: true }, sort: { field: 'title', order: 'asc' } };
const save = vi.fn<(ref: NoteRef, text: string) => Promise<void>>();
const editing = { flushEditors: async () => true, refreshNotes: async () => {}, editorProps: () => ({ readOnly: false }), addToFocus: () => undefined };

beforeEach(() => {
  save.mockReset().mockResolvedValue();
  HTMLDialogElement.prototype.showModal ??= function(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close ??= function(this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
  setNoteQueryScope({ sourceId: 'test', revisions: {}, repositories: {}, drafts: {} });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function open(row: CompilationRow, visible = [noteA, noteB], all = visible, options: { readOnly?: boolean; failPaths?: boolean; missingFromLookup?: string; assets?: { path: string; name: string; }[]; raw?: string; } = {}) {
  const stored = { id: row.id, path, notebookId, title: row.name, content: options.raw ?? compilationText(row), metadata: {}, tags: [] };
  const requests = vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input, 'http://localhost');
    if (url.pathname === '/api/notes/lookup') {
      const refs = JSON.parse(String(init?.body)).notes as NoteRef[];
      return Response.json({ notes: [stored, ...all].filter(result => result.path !== options.missingFromLookup && refs.some(ref => result.path === ref.path)) });
    }
    if (url.pathname === '/api/notes/query') {
      if (url.searchParams.get('select') === 'paths' && options.failPaths) return Response.json({ error: 'Membership unavailable' }, { status: 503 });
      return Response.json(url.searchParams.get('select') === 'paths' ? { notes: all.map(({ notebookId, path }) => ({ notebookId, path })) } : { notes: visible, total: all.length, nextCursor: visible.length < all.length ? 'next' : null });
    }
    return Response.json(url.pathname === '/api/assets' ? { assets: options.assets ?? [] } : {});
  });
  vi.stubGlobal('fetch', requests);
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  const actions = { save, canWrite: () => !options.readOnly, remove: vi.fn(), create: vi.fn(), repository: () => undefined };
  const wrapper = ({ children }: { children: ReactNode; }) => (
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <PanelProvider>
          <CompilationActionsProvider value={actions}>{children}</CompilationActionsProvider>
        </PanelProvider>
      </QueryClientProvider>
    </MemoryRouter>
  );
  render(createElement(CompilationView, { path, notebookId, notebooks, folders, frame: 'pane', onOpenNote: () => {} }), { wrapper });
  const book = row.view === 'book';
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function(this: HTMLElement) {
    if (this.classList.contains('screen-drag-overlay-frame')) {
      const style = this.parentElement!.style;
      return new DOMRect(Number.parseFloat(style.left), Number.parseFloat(style.top), Number.parseFloat(style.width), Number.parseFloat(style.height));
    }
    const slot = this.closest(book ? '.compilation-book-contents li' : '.screen-card-slot');
    const index = slot ? [...slot.parentElement!.children].indexOf(slot) : 0;
    return new DOMRect(book ? 0 : index * 200, book ? index * 40 : 0, 180, book ? 35 : 300);
  });
  return requests;
}

/** The row or card title (or divider, by its label) that Alt+arrows move: a contents row in a book, a card title in a lane. */
async function movable(name: string, root: HTMLElement = document.body) {
  return await waitFor(() => {
    const found = [...root.querySelectorAll<HTMLElement>('[aria-keyshortcuts]')].find(element => element.getAttribute('aria-label') === name || element.textContent?.trim() === name);
    expect(found).toBeTruthy();
    return found!;
  });
}

async function drag(name: string, direction: 'ArrowDown' | 'ArrowRight' | 'ArrowUp' | 'ArrowLeft', root: HTMLElement = document.body) {
  const control = await movable(name, root);
  control.focus();
  fireEvent.keyDown(control, { key: direction, code: direction, altKey: true });
}

const written = () => parseCompilation(save.mock.calls.at(-1)![1], [root]);

// Owner report (0.51.0): 「description 跑出來了，怎麼和本來的 note editor 不一樣？」 A Focus pane shows no paragraph under its header; the description is the title's tooltip.
it("keeps the description out of the header, in the title's tooltip, and preserves it and external YAML when applying compilation settings", async () => {
  const description = 'Notes for the next session';
  const external = 'translationKey: "reading"\n';
  const raw = `description: ${description}\n${external}${compilationText(custom)}`;
  open(custom, undefined, undefined, { raw });
  const title = await screen.findByText('Reading', { selector: '.screen-lane-heading h3 *' });
  expect(screen.queryByText(description)).toBeNull();
  expect(document.querySelector('.screen-lane-description')).toBeNull();
  fireEvent.keyDown(document, { key: 'Tab' });
  fireEvent.focus(title);
  expect(await screen.findByRole('tooltip')).toHaveTextContent(description);
  fireEvent.blur(title);
  fireEvent.keyDown(screen.getByRole('button', { name: 'More compilation actions: Reading' }), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Edit compilation' }));
  const dialog = screen.getByRole('dialog', { name: 'Edit compilation' });
  fireEvent.change(within(dialog).getByRole('textbox', { name: 'Compilation name' }), { target: { value: 'Next readings' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Apply' }));
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  expect(written()).toMatchObject({ title: 'Next readings', description });
  expect(save.mock.calls[0][1].endsWith(external)).toBe(true);
});

it.each([{ handle: 'Note A', expected: ['heading', 'b', 'a'] }, { handle: 'Chapter', expected: ['a', 'heading', 'b'] }])('saves a custom book contents move of $handle with Alt+Down, announcing it', async ({ handle, expected }) => {
  open(custom);
  await screen.findByText('Body: Note A');
  const contents = screen.getByRole('navigation', { name: 'Contents' });
  expect(within(contents).queryByRole('button', { name: /^Move (item|chapter heading):/ })).not.toBeInTheDocument();
  await drag(handle, 'ArrowDown', contents);
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  expect(written().items?.map(entry => entry.id)).toEqual(expected);
  expect(document.querySelector('[aria-live="polite"]')).toHaveTextContent(`${handle} moved after ${handle === 'Note A' ? 'Note B' : 'Note A'}`);
  // The moved row keeps keyboard focus for the next move.
  await waitFor(() => expect(within(contents).getByRole('button', { name: handle })).toHaveFocus());
});

it('does not move the first contents row up, nor on a plain arrow', async () => {
  open(custom);
  await screen.findByText('Body: Note A');
  const contents = screen.getByRole('navigation', { name: 'Contents' });
  await drag('Chapter', 'ArrowUp', contents);
  fireEvent.keyDown(await movable('Note A', contents), { key: 'ArrowDown', code: 'ArrowDown' });
  await new Promise(resolve => setTimeout(resolve, 10));
  expect(save).not.toHaveBeenCalled();
});

const pointer = (target: HTMLElement | Document, type: string, y: number, pointerType = 'mouse') => {
  fireEvent(target, new PointerEvent(type, { bubbles: true, cancelable: true, isPrimary: true, pointerType, button: 0, clientX: 10, clientY: y }));
};

it('drags a contents row by the row itself, and a click without movement still jumps', async () => {
  open(custom);
  await screen.findByText('Body: Note A');
  const contents = screen.getByRole('navigation', { name: 'Contents' });
  const row = within(contents).getByRole('button', { name: 'Note A' });
  const scrollTo = vi.fn();
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: scrollTo });
  onTestFinished(() => void delete (HTMLElement.prototype as Partial<HTMLElement>).scrollTo);
  // A press and release in place is a click: it jumps and saves nothing.
  pointer(row, 'pointerdown', 55);
  pointer(document, 'pointerup', 55);
  fireEvent.click(row);
  await waitFor(() => expect(scrollTo).toHaveBeenCalled());
  expect(save).not.toHaveBeenCalled();
  // Moving past the threshold drags the row onto Note B.
  pointer(row, 'pointerdown', 55);
  pointer(document, 'pointermove', 65);
  pointer(document, 'pointermove', 95);
  pointer(document, 'pointerup', 95);
  // dnd-kit keeps its document click suppressor for 50 ms after pointerup.
  await new Promise(resolve => setTimeout(resolve, 55));
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  expect(written().items?.map(entry => entry.id)).toEqual(['heading', 'b', 'a']);
});

it('drags a contents row on touch after a long press, and a touch swipe starts no drag', async () => {
  open(custom);
  await screen.findByText('Body: Note A');
  const row = within(screen.getByRole('navigation', { name: 'Contents' })).getByRole('button', { name: 'Note A' });
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', y: number) => fireEvent[type](row, { touches: type === 'touchEnd' ? [] : [{ clientX: 10, clientY: y }], changedTouches: [{ clientX: 10, clientY: y }] });
  // A touch pointer alone never drags: that is a swipe over the list.
  pointer(row, 'pointerdown', 55, 'touch');
  pointer(document, 'pointermove', 95, 'touch');
  pointer(document, 'pointerup', 95, 'touch');
  touch('touchStart', 55);
  touch('touchMove', 95);
  touch('touchEnd', 95);
  await new Promise(resolve => setTimeout(resolve, 300));
  expect(save).not.toHaveBeenCalled();
  touch('touchStart', 55);
  await new Promise(resolve => setTimeout(resolve, 300));
  touch('touchMove', 65);
  touch('touchMove', 95);
  touch('touchEnd', 95);
  // dnd-kit keeps its document click suppressor for 50 ms after the drop.
  await new Promise(resolve => setTimeout(resolve, 55));
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  expect(written().items?.map(entry => entry.id)).toEqual(['heading', 'b', 'a']);
});

it('keeps the contents drawer open after moving a row', async () => {
  open(custom);
  await screen.findByText('Body: Note A');
  fireEvent.click(screen.getByRole('button', { name: 'Show contents' }));
  const drawer = screen.getByRole('dialog', { name: 'Contents' });
  await drag('Note A', 'ArrowDown', drawer);
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  expect(drawer).toBeInTheDocument();
  expect(written().items?.map(entry => entry.id)).toEqual(['heading', 'b', 'a']);
});

it('leaves a pinned folder’s note sections as plain jump rows that travel with the folder row', async () => {
  open({ ...custom, items: [{ id: 'folder', kind: 'folder', notebookId, path: `${root}/alpha` }] }, [noteA]);
  const contents = await screen.findByRole('navigation', { name: 'Contents' });
  expect(await within(contents).findByRole('button', { name: 'Note A' })).not.toHaveAttribute('aria-keyshortcuts');
  expect(within(contents).getByRole('button', { name: 'alpha' })).toHaveAttribute('aria-keyshortcuts', 'Alt+ArrowUp Alt+ArrowDown');
  const [folderRow, sectionRow] = within(contents).getAllByRole('listitem');
  expect(folderRow).toHaveClass('compilation-book-movable');
  expect(sectionRow).not.toHaveClass('compilation-book-movable');
});

it.each(['small', 'book'] as const)('hides %s handles on read-only or study-filtered compilations', async view => {
  open({ ...custom, view }, undefined, undefined, { readOnly: true });
  await screen.findByText('Body: Note A');
  expect(document.querySelector('[aria-keyshortcuts], [data-drag], .compilation-book-movable')).toBeNull();
  cleanup();
  open({ ...custom, view, study: { status: 'Review', filter: 'all', dueFirst: false } });
  expect(await screen.findByRole('region', { name: custom.name })).toBeInTheDocument();
  expect(document.querySelector('[aria-keyshortcuts], [data-drag], .compilation-book-movable')).toBeNull();
});

it('moves a lane card from its title with Alt+Right, with no grip or toggle in the header', async () => {
  open({ ...custom, view: 'small' });
  await screen.findByText('Body: Note A');
  expect(screen.queryByRole('button', { name: 'Toggle drag handles' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^Move (item|chapter heading):/ })).not.toBeInTheDocument();
  await drag('Note A', 'ArrowRight');
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  expect(written().items?.map(entry => entry.id)).toEqual(['heading', 'b', 'a']);
});

it.each(['small', 'book'] as const)('saves every dynamic member in manual order from %s, including the unloaded members', async view => {
  const requests = open({ ...dynamic, view }, [noteA, noteC], [noteA, noteB, noteC, noteD]);
  await screen.findByText('Body: Note A');
  expect(screen.queryByText('Body: Note B')).not.toBeInTheDocument();
  await drag('Note A', view === 'book' ? 'ArrowDown' : 'ArrowRight');
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  expect(requests.mock.calls.some(([url]) => url.includes('select=paths'))).toBe(true);
  expect(written()).toMatchObject({ sort: { field: 'manual', order: 'asc' }, manualOrder: [noteB.path, noteC.path, noteA.path, noteD.path] });
});

it.each(['small', 'book'] as const)('refuses a %s drag from one folder chapter to another', async view => {
  const requests = open({ ...dynamic, view, group: 'folder' }, [noteA, noteC]);
  await screen.findByText('Body: Note A');
  expect(screen.queryByRole('group', { name: /^Move chapter heading:/ })).not.toBeInTheDocument();
  await drag('Note A', view === 'book' ? 'ArrowDown' : 'ArrowRight');
  expect(requests.mock.calls.some(([url]) => url.includes('select=paths'))).toBe(false);
  expect(save).not.toHaveBeenCalled();
});

it('keeps folder chapters fixed but can move an asset ahead of a note in its own chapter', async () => {
  const asset = { path: `${root}/alpha/diagram.pdf`, name: 'diagram.pdf' };
  open({ ...dynamic, group: 'folder' }, [noteA, noteB, noteC], undefined, { assets: [asset] });
  await screen.findByText('Body: Note B');
  await drag('diagram.pdf', 'ArrowLeft');
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  expect(written().manualOrder).toEqual([noteA.path, asset.path, noteB.path, noteC.path]);
  await waitFor(() => expect([...document.querySelectorAll('.screen-card-title')].map(card => card.textContent)).toEqual(['Note A', 'diagram.pdf', 'Note B', 'Note C']));
});

it('reports a failed full-membership read without saving a partial order', async () => {
  open(dynamic, [noteA, noteC], [noteA, noteB, noteC], { failPaths: true });
  await screen.findByText('Body: Note A');
  await drag('Note A', 'ArrowRight');
  expect(await screen.findByRole('alert')).toHaveTextContent('Membership unavailable');
  expect(save).not.toHaveBeenCalled();
});

it('does not write if a listed member disappears from the full lookup', async () => {
  open(dynamic, [noteA, noteC], [noteA, noteB, noteC], { missingFromLookup: noteB.path });
  await screen.findByText('Body: Note A');
  await drag('Note A', 'ArrowRight');
  expect(await screen.findByRole('alert')).toHaveTextContent('Drag the item again');
  expect(save).not.toHaveBeenCalled();
});

it('reads a compilation arranged as Focus in a Focus pane as a book, Focus being top-level only, never as panes or lane cards', async () => {
  open({ ...custom, view: 'focus' });
  await waitFor(() => expect(document.querySelector('.compilation-book-view')).toBeInTheDocument());
  expect(await screen.findByRole('heading', { level: 3, name: 'Note A' })).toBeInTheDocument();
  expect(document.querySelector('.screen-card, .focus-pane')).toBeNull();
});
