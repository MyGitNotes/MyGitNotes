// @vitest-environment jsdom
import { createElement, type ReactNode, useLayoutEffect } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type Location, MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { type CompilationRow, parseCompilation } from '@mygitnotes/core/compilation';
import type { NoteRef } from '@mygitnotes/core/note-query';
import { type CompilationActions, CompilationActionsProvider } from '../lib/compilation-actions.js';
import { compilationText } from '../lib/compilation-rows.js';
import { type CompilationConversionActions, CompilationConversionProvider } from '../lib/compilation-conversion.js';
import { PanelProvider } from '../lib/panel-context.js';
import { setNoteQueryScope } from '../lib/use-note-queries.js';
import { CompilationView, type CompilationViewProps } from './CompilationView.js';
import { openMenu } from './compilation-test-helpers.js';

/** Which note slots are near the part in view: none, so their editors stay out of these tests of the compilation's own controls. */
const nearSlots = vi.hoisted(() => ({ all: false, slots: new Set<string>() }));
vi.mock('../lib/near-viewport.js', async importOriginal => ({ ...await importOriginal<typeof import('../lib/near-viewport.js')>(), useNearViewport: (element: HTMLElement | null) => Boolean(element) && (nearSlots.all || nearSlots.slots.has(element!.dataset.inlineSlot ?? '')) }));
vi.mock('./NoteEditorHost.js', () => ({ HostedNoteEditor: ({ path, agentSection }: { path: string; agentSection?: { caret: boolean; }; }) => createElement('textarea', { 'aria-label': `Editor ${path}`, 'defaultValue': 'body', 'data-agent': agentSection && (agentSection.caret ? 'caret' : 'named') }) }));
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
  nearSlots.all = false;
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

/** Where the router is, read after every render. */
const at: { location?: Location; } = {};
function Probe() {
  const location = useLocation();
  useLayoutEffect(() => {
    at.location = location;
  }, [location]);
  return null;
}

function open(row: CompilationRow, visible = [noteA, noteB], all = visible, options: { readOnly?: boolean; failPaths?: boolean; missingFromLookup?: string; assets?: { path: string; name: string; }[]; raw?: string; active?: boolean; /** Where it opens: a Focus pane (its book's contents in a drawer), or the 合輯 page (its contents beside the book). */ frame?: 'pane' | 'page'; onOpenNote?: CompilationViewProps['onOpenNote']; createBoardNote?: CompilationActions['createBoardNote']; /** The workspace's 轉換, which the 合輯 page offers. */ conversion?: CompilationConversionActions; } = {}) {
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
    if (url.pathname === '/api/notes/graph') return Response.json({ nodes: [], links: [], revisions: {} });
    return Response.json(url.pathname === '/api/assets' ? { assets: options.assets ?? [] } : {});
  });
  vi.stubGlobal('fetch', requests);
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  const actions = { save, canWrite: () => !options.readOnly, remove: vi.fn(), create: vi.fn(), repository: () => undefined, ...(options.createBoardNote ? { createBoardNote: options.createBoardNote } : {}) };
  const wrapper = ({ children }: { children: ReactNode; }) => (
    <MemoryRouter>
      <Probe />
      <QueryClientProvider client={client}>
        <PanelProvider>
          <CompilationActionsProvider value={actions}>{options.conversion ? <CompilationConversionProvider value={options.conversion}>{children}</CompilationConversionProvider> : children}</CompilationActionsProvider>
        </PanelProvider>
      </QueryClientProvider>
    </MemoryRouter>
  );
  render(createElement(CompilationView, { path, notebookId, notebooks, folders, frame: options.frame ?? 'pane', level: options.frame === 'page' ? 0 : 1, onOpenNote: options.onOpenNote ?? (() => {}), ...(options.active ? { active: true } : {}) }), { wrapper });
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
// Owner report (0.53.0): the agent is told the section being read with its caret, so typing to the agent must not let that section go.
it('keeps the section focus was in named with its caret while focus goes to the agent panel, and lets it go when focus goes elsewhere', async () => {
  nearSlots.all = true;
  open(custom, [noteA, noteB], [noteA, noteB], { active: true });
  const editorB = await screen.findByLabelText('Editor notes/nb1/alpha/b.md', undefined, { timeout: 5000 });
  act(() => editorB.focus());
  await waitFor(() => expect(editorB).toHaveAttribute('data-agent', 'caret'));
  const panel = document.body.appendChild(document.createElement('section'));
  panel.className = 'pi-agent-panel';
  const message = panel.appendChild(document.createElement('textarea'));
  act(() => message.focus());
  expect(editorB).toHaveAttribute('data-agent', 'caret');
  const elsewhere = document.body.appendChild(document.createElement('button'));
  act(() => elsewhere.focus());
  await waitFor(() => expect(editorB).not.toHaveAttribute('data-agent', 'caret'));
  // jsdom keeps focus on a removed element, and the next test's menu then never opens: hand focus back to the body first.
  act(() => elsewhere.blur());
  panel.remove();
  elsewhere.remove();
});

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
  // Spec slice 4: the title row's ⋯ holds study and the file's own actions (the outline, Focus, rename and move where the host offers them).
  expect((await screen.findAllByRole('menuitem')).map(item => item.textContent)).toEqual(['Open on the Compilations page', 'Start studying', 'Edit compilation', 'Duplicate compilation', 'Delete compilation']);
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Edit compilation' }));
  const dialog = screen.getByRole('dialog', { name: 'Edit compilation' });
  fireEvent.change(within(dialog).getByRole('textbox', { name: 'Compilation name' }), { target: { value: 'Next readings' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Apply' }));
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  expect(written()).toMatchObject({ title: 'Next readings', description });
  // The settings write changes only the title: the description and the external field stay where they are.
  expect(save.mock.calls[0][1]).toBe(raw.replace('\ntitle: Reading\n', '\ntitle: Next readings\n'));
});

// Spec slice 4 and the owner's placements (design 2026-11-29, A1–A4, B1, C1, P1–P2): the compilation header is the Focus pane's note header.
// The title row carries the compilation's own properties, the second row only the note toolbar, and the list's controls go with the list.
it("keeps the title row's ⋯ there, and no list control in the header", async () => {
  open(custom);
  await screen.findByText('Body: Note A');
  const header = document.querySelector<HTMLElement>('.screen-lane-header')!;
  for (const name of [/^Start studying/, /^Arrange contents/, /^Add to outline/, /^Filters and sorting/, /^Add item/, /^Status/, /^List options/]) expect(within(header).queryByRole('button', { name })).toBeNull();
  expect(within(document.querySelector<HTMLElement>('.screen-lane-heading')!).getByRole('button', { name: 'More compilation actions: Reading' })).toBeInTheDocument();
});

it('gives the title row the note toolbar, and puts the list controls with the contents: status, add and the list ⋯ holding Arrange contents', async () => {
  open(custom, undefined, undefined, { frame: 'page' });
  await screen.findByText('Body: Note A');
  const second = document.querySelector<HTMLElement>('.screen-lane-heading > .focus-pane-note-actions')!;
  // One row: the header holds nothing beside its title row.
  expect(document.querySelector('.screen-lane-header')!.children).toHaveLength(1);
  expect(within(second).getByRole('group', { name: 'Reading mode' })).toBeInTheDocument();
  expect(within(second).queryByRole('combobox')).toBeNull();
  expect(within(second).queryByRole('button', { name: /Reading$/ })).toBeNull();
  const controls = screen.getByRole('group', { name: 'List controls: Reading' });
  expect(controls.closest('.compilation-book-aside')).not.toBeNull();
  expect(within(controls).getByRole('button', { name: 'Status: All' })).toBeInTheDocument();
  expect(within(controls).getByRole('button', { name: 'Add item: Reading' })).toBeInTheDocument();
  openMenu(within(controls).getByRole('button', { name: 'List options: Reading' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Arrange contents' }));
  expect(await screen.findByRole('dialog', { name: /Arrange contents/ })).toBeInTheDocument();
});

it('reads a file arranged as focus as a book, until the Notes page shows its own Focus', async () => {
  open({ ...custom, view: 'focus' });
  expect(await screen.findByText('Body: Note A')).toBeInTheDocument();
  expect(document.querySelector('.compilation-view')).toHaveAttribute('data-arrangement', 'book');
  expect(document.querySelector('.compilation-book-view')).not.toBeNull();
  expect(screen.getByRole('combobox', { name: 'Display: Reading' })).toHaveTextContent('Book');
});

it('switches the display from a Select of the five displays in the title row, with no tab buttons', async () => {
  // Radix's Select brings the chosen option into view as it opens.
  Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
  onTestFinished(() => void delete (Element.prototype as Partial<Element>).scrollIntoView);
  open(custom);
  await screen.findByText('Body: Note A');
  const title = document.querySelector<HTMLElement>('.screen-lane-heading')!;
  const display = within(title).getByRole('combobox', { name: 'Display: Reading' });
  expect(document.querySelector('.screen-view-tabs')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Whiteboard' })).toBeNull();
  act(() => display.focus());
  fireEvent.keyDown(display, { key: 'Enter' });
  const options = await screen.findAllByRole('option');
  expect(options.map(option => option.textContent)).toEqual(['Book', 'Whiteboard', 'Cards · Thumbnail', 'Cards · Small', 'Cards · Medium']);
  act(() => options[3].focus());
  fireEvent.keyDown(options[3], { key: 'Enter' });
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  // Only the arrangement line changes: a lane without `size` reads as small, so none is added.
  expect(save.mock.calls[0][1]).toBe(compilationText(custom).replace('arrangement: book\n', 'arrangement: lane\n'));
  expect(written().arrangement).toBe('lane');
  expect(written().size).toBeUndefined();
});

// Review R-C007: a named Focus changes page only through 轉換, so the pane's Select shows it in a display for this visit and writes nothing.
it('shows a named Focus in the display chosen for this visit, never writing its arrangement', async () => {
  Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
  onTestFinished(() => void delete (Element.prototype as Partial<Element>).scrollIntoView);
  open({ ...custom, view: 'focus', focus: { root: { kind: 'pane', id: 'p1', tabs: [{ item: 'a' }, { item: 'b' }] } } });
  await screen.findByText('Body: Note A');
  const display = within(document.querySelector<HTMLElement>('.screen-lane-heading')!).getByRole('combobox', { name: 'Display: Reading' });
  act(() => display.focus());
  fireEvent.keyDown(display, { key: 'Enter' });
  const options = await screen.findAllByRole('option');
  act(() => options[3].focus());
  fireEvent.keyDown(options[3], { key: 'Enter' });
  await waitFor(() => expect(document.querySelector('.screen-card')).not.toBeNull());
  await new Promise(resolve => setTimeout(resolve, 1200));
  expect(save).not.toHaveBeenCalled();
});

it("opens a Focus tab's contents from the first button of the title row, in a drawer headed by the name and count with the list controls; adding closes it first", async () => {
  open(custom);
  await screen.findByText('Body: Note A');
  const title = document.querySelector<HTMLElement>('.screen-lane-heading')!;
  const button = within(title).getByRole('button', { name: 'Show contents' });
  expect(title.querySelector('button')).toBe(button);
  fireEvent.click(button);
  const drawer = screen.getByRole('dialog', { name: 'Contents' });
  expect(within(drawer).getByRole('heading', { name: /^Reading/ })).toHaveTextContent('Reading2 items');
  const controls = within(drawer).getByRole('group', { name: 'List controls: Reading' });
  openMenu(within(controls).getByRole('button', { name: 'Add item: Reading' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: /Add an existing note/ }));
  expect(screen.queryByRole('dialog', { name: 'Contents' })).toBeNull();
  expect(await screen.findByRole('dialog', { name: /Reading/ })).toBeInTheDocument();
});

// Review R-C002: a named Focus's note items follow its tabs, so a note added to it from a pane's book gets a tab in its first pane.
it('adds a note to a named Focus shown in a pane with a tab, so the write keeps it', async () => {
  const focus = { root: { kind: 'pane' as const, id: 'p1', tabs: [{ item: 'a' }, { item: 'b' }] } };
  open({ ...custom, view: 'focus', focus }, [noteA, noteB, noteC]);
  await screen.findByText('Body: Note A');
  fireEvent.click(within(document.querySelector<HTMLElement>('.screen-lane-heading')!).getByRole('button', { name: 'Show contents' }));
  const controls = within(screen.getByRole('dialog', { name: 'Contents' })).getByRole('group', { name: 'List controls: Reading' });
  openMenu(within(controls).getByRole('button', { name: 'Add item: Reading' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: /Add an existing note/ }));
  fireEvent.click(await within(await screen.findByRole('dialog', { name: /Reading/ })).findByRole('button', { name: /Note C/ }));
  await waitFor(() => expect(save).toHaveBeenCalled(), { timeout: 2000 });
  const file = written();
  const added = file.items!.find(entry => 'path' in entry && entry.path === noteC.path);
  expect(added).toBeDefined();
  expect(file.focus?.root.kind === 'pane' && file.focus.root.tabs).toEqual([{ item: 'a' }, { item: 'b' }, { item: added!.id }]);
});

it("opens a lane's list from the title row, with its controls, and a row brings its card into view", async () => {
  const scrollIntoView = vi.fn();
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scrollIntoView });
  onTestFinished(() => void delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView);
  open({ ...dynamic, view: 'small' });
  await screen.findByText('Body: Note A');
  const title = document.querySelector<HTMLElement>('.screen-lane-heading')!;
  fireEvent.click(within(title).getByRole('button', { name: 'Show list' }));
  const drawer = screen.getByRole('dialog', { name: 'List' });
  const controls = within(drawer).getByRole('group', { name: 'List controls: Reading' });
  expect(within(controls).getByRole('button', { name: 'Sort: Title (A-Z)' })).toBeInTheDocument();
  fireEvent.click(within(drawer).getByRole('button', { name: 'Note B' }));
  expect(screen.queryByRole('dialog', { name: 'List' })).toBeNull();
  expect(scrollIntoView).toHaveBeenCalledTimes(1);
  expect(scrollIntoView.mock.contexts[0]).toHaveAttribute('data-screen-item', expect.stringContaining('b'));
});

describe("a Focus pane's list drawer of a 卡片盒 or a board is the book contents", () => {
  const showList = () => {
    fireEvent.click(within(document.querySelector<HTMLElement>('.screen-lane-heading')!).getByRole('button', { name: 'Show list' }));
    return screen.getByRole('dialog', { name: 'List' });
  };
  const ids = () => written().items!.map(entry => entry.id);

  it.each([['卡片盒', 'small'], ['board', 'board']] as const)('lists the chapters and items of a %s, reordered with Alt+arrows, added to and removed from', async (_, view) => {
    open({ ...custom, view });
    await waitFor(() => expect(document.querySelector('[data-screen-item="b"], [data-board-card="b"]')).not.toBeNull());
    let drawer = showList();
    expect(within(drawer).getByRole('button', { name: 'Chapter' })).toBeInTheDocument();
    expect(within(drawer).getByRole('button', { name: 'Add a section' })).toBeInTheDocument();
    fireEvent.keyDown(within(drawer).getByRole('button', { name: 'Note A' }), { key: 'ArrowDown', altKey: true });
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(ids()).toEqual(['heading', 'b', 'a']);
    drawer = screen.getByRole('dialog', { name: 'List' });
    fireEvent.click(within(drawer).getByRole('button', { name: 'Remove from compilation: Note B' }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(ids()).toEqual(['heading', 'a']);
  });

  it.each([['卡片盒', 'small'], ['board', 'board']] as const)("opens a new note added from the %s's list where a card's note opens, there being no book section to edit it in", async (_, view) => {
    const created = note('new', 'Untitled');
    const onOpenNote = vi.fn();
    open({ ...custom, view }, undefined, undefined, { onOpenNote, createBoardNote: async () => ({ note: created, rollback: async () => {} }) });
    await waitFor(() => expect(document.querySelector('[data-screen-item="b"], [data-board-card="b"]')).not.toBeNull());
    openMenu(within(showList()).getByRole('button', { name: 'Add a section' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /New note/ }));
    await waitFor(() => expect(onOpenNote).toHaveBeenCalledWith(expect.objectContaining({ path: created.path })));
    expect(written().items!.at(-1)).toMatchObject({ kind: 'note', path: created.path });
  });

  it('keeps a nested compilation one row, its items unexpanded (level 1)', async () => {
    const inner: CompilationRow = { id: 'inner', path: `${root}/inner.compilation.yml`, notebookId, name: 'Inner', kind: 'custom', view: 'book', items: [item('c', noteC)] };
    const nested = { id: inner.path, path: inner.path, notebookId, title: 'Inner', content: compilationText(inner), metadata: {}, tags: [] };
    open({ ...custom, view: 'small', items: [{ id: 'n', kind: 'note', notebookId, path: inner.path }, item('a', noteA)] }, [noteA, nested]);
    await waitFor(() => expect(document.querySelector('[data-screen-item="a"]')).not.toBeNull());
    const drawer = showList();
    expect(await within(drawer).findByRole('button', { name: 'Inner' })).toBeInTheDocument();
    expect(within(drawer).queryByRole('button', { name: 'Note C' })).toBeNull();
    expect(within(drawer).getAllByRole('listitem')).toHaveLength(2);
  });

  it('offers nothing that writes for a read-only one', async () => {
    open({ ...custom, view: 'small' }, undefined, undefined, { readOnly: true });
    await waitFor(() => expect(document.querySelector('[data-screen-item="b"]')).not.toBeNull());
    const drawer = showList();
    expect(within(drawer).queryByRole('button', { name: /Remove/ })).toBeNull();
    expect(within(drawer).queryByRole('button', { name: 'Add a section' })).toBeNull();
    expect(within(drawer).getByRole('button', { name: 'Note A' })).not.toHaveAttribute('aria-keyshortcuts');
  });
});

it("names a metadata sort in a dynamic list's sort chip, and labels a filter that names no tag, folder or status", async () => {
  open({ ...dynamic, source: { kind: 'filter', tags: [], match: 'any', folders: [], recursive: true, type: 'note', hidden: false, notebookId }, sort: { field: 'metadata.week', order: 'asc' } } as CompilationRow);
  await screen.findByText('Body: Note A');
  expect(document.querySelector('.screen-dynamic-label')).toHaveTextContent('Dynamic compilation · Cards from a filter');
  const title = document.querySelector<HTMLElement>('.screen-lane-heading')!;
  fireEvent.click(within(title).getByRole('button', { name: 'Show list' }));
  const controls = within(screen.getByRole('dialog', { name: 'List' })).getByRole('group', { name: 'List controls: Reading' });
  expect(within(controls).getByRole('button', { name: 'Sort: week (ascending)' })).toBeInTheDocument();
});

it("keeps a dynamic compilation's Edit order in its list ⋯", async () => {
  open({ ...dynamic, view: 'small' });
  await screen.findByText('Body: Note A');
  expect(screen.queryByRole('button', { name: /^Edit order/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Show list' }));
  openMenu(within(screen.getByRole('dialog', { name: 'List' })).getByRole('button', { name: 'List options: Reading' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Edit order' }));
  expect(screen.queryByRole('dialog', { name: 'List' })).toBeNull();
  expect(await screen.findByRole('dialog', { name: /Edit order/ })).toBeInTheDocument();
});

it.each([{ handle: 'Note A', expected: ['heading', 'b', 'a'] }, { handle: 'Chapter', expected: ['a', 'heading', 'b'] }])('saves a custom book contents move of $handle with Alt+Down, announcing it', async ({ handle, expected }) => {
  open(custom, undefined, undefined, { frame: 'page' });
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
  open(custom, undefined, undefined, { frame: 'page' });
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
  open(custom, undefined, undefined, { frame: 'page' });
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
  open(custom, undefined, undefined, { frame: 'page' });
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
  open({ ...custom, items: [{ id: 'folder', kind: 'folder', notebookId, path: `${root}/alpha` }] }, [noteA], undefined, { frame: 'page' });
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

// Spec slice 20: a lane is a display only. Its cards neither drag nor move by key; a click opens the note through the page's onOpenNote,
// which a Focus pane points at another pane (useCompilations) and the 合輯 page at its note panel.
it.each(['pane', 'page'] as const)('moves no lane card in a %s, and opens its note through onOpenNote', async frame => {
  const onOpenNote = vi.fn();
  open({ ...custom, view: 'small' }, undefined, undefined, { frame, onOpenNote });
  await screen.findByText('Body: Note A');
  expect(document.querySelector('.screen-lane [aria-keyshortcuts], .screen-lane [data-drag]')).toBeNull();
  const title = screen.getByRole('button', { name: 'Note A' });
  title.focus();
  fireEvent.keyDown(title, { key: 'ArrowRight', code: 'ArrowRight', altKey: true });
  fireEvent.click(title);
  await waitFor(() => expect(onOpenNote).toHaveBeenCalledTimes(1));
  expect(onOpenNote.mock.calls[0][0]).toMatchObject({ path: noteA.path, notebookId });
  expect(save).not.toHaveBeenCalled();
});

it('saves every dynamic member in manual order from the contents, including the unloaded members', async () => {
  const view = 'book';
  // A book's contents stand beside it on the 合輯 page, where the drag is.
  const requests = open({ ...dynamic, view }, [noteA, noteC], [noteA, noteB, noteC, noteD], { frame: 'page' });
  await screen.findByText('Body: Note A');
  expect(screen.queryByText('Body: Note B')).not.toBeInTheDocument();
  await drag('Note A', 'ArrowDown');
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  expect(requests.mock.calls.some(([url]) => url.includes('select=paths'))).toBe(true);
  expect(written()).toMatchObject({ sort: { field: 'manual', order: 'asc' }, manualOrder: [noteB.path, noteC.path, noteA.path, noteD.path] });
});

it('refuses a contents drag from one folder chapter to another', async () => {
  const view = 'book';
  const requests = open({ ...dynamic, view, group: 'folder' }, [noteA, noteC], undefined, { frame: 'page' });
  await screen.findByText('Body: Note A');
  expect(screen.queryByRole('group', { name: /^Move chapter heading:/ })).not.toBeInTheDocument();
  await drag('Note A', 'ArrowDown');
  expect(requests.mock.calls.some(([url]) => url.includes('select=paths'))).toBe(false);
  expect(save).not.toHaveBeenCalled();
});

it('keeps folder chapters fixed but can move an asset ahead of a note in its own chapter', async () => {
  const asset = { path: `${root}/alpha/diagram.pdf`, name: 'diagram.pdf' };
  open({ ...dynamic, view: 'book', group: 'folder' }, [noteA, noteB, noteC], undefined, { assets: [asset], frame: 'page' });
  await screen.findByText('Body: Note B');
  await drag('diagram.pdf', 'ArrowUp');
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  expect(written().manualOrder).toEqual([noteA.path, asset.path, noteB.path, noteC.path]);
  await waitFor(() => expect(within(screen.getByRole('navigation', { name: 'Contents' })).getAllByRole('button').map(button => button.textContent?.trim()).filter(text => ['Note A', 'diagram.pdf', 'Note B', 'Note C'].includes(text!))).toEqual(['Note A', 'diagram.pdf', 'Note B', 'Note C']));
});

it('reports a failed full-membership read without saving a partial order', async () => {
  open({ ...dynamic, view: 'book' }, [noteA, noteC], [noteA, noteB, noteC], { failPaths: true, frame: 'page' });
  await screen.findByText('Body: Note A');
  await drag('Note A', 'ArrowDown');
  expect(await screen.findByRole('alert')).toHaveTextContent('Membership unavailable');
  expect(save).not.toHaveBeenCalled();
});

it('does not write if a listed member disappears from the full lookup', async () => {
  open({ ...dynamic, view: 'book' }, [noteA, noteC], [noteA, noteB, noteC], { missingFromLookup: noteB.path, frame: 'page' });
  await screen.findByText('Body: Note A');
  await drag('Note A', 'ArrowDown');
  expect(await screen.findByRole('alert')).toHaveTextContent('Drag the item again');
  expect(save).not.toHaveBeenCalled();
});

it('reads a compilation arranged as Focus in a Focus pane as a book, Focus being top-level only, never as panes or lane cards', async () => {
  open({ ...custom, view: 'focus' });
  await waitFor(() => expect(document.querySelector('.compilation-book-view')).toBeInTheDocument());
  expect(await screen.findByRole('heading', { level: 3, name: 'Note A' })).toBeInTheDocument();
  expect(document.querySelector('.screen-card, .focus-pane')).toBeNull();
});

// Spec slice 18: a compilation tab in a Focus pane offers 在合輯頁打開, which shows it as the 合輯 page's open compilation; the page itself does not.
it('opens a compilation in a Focus pane on the 合輯 page from its ⋯, a new history entry; the 合輯 page offers no such entry', async () => {
  open(custom);
  openMenu(await screen.findByRole('button', { name: 'More compilation actions: Reading' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Open on the Compilations page' }));
  await waitFor(() => expect(at.location!.pathname + at.location!.search).toBe(`/compilations?${new URLSearchParams({ notebook: notebookId, compilation: path })}`));
  cleanup();
  open(custom, undefined, undefined, { frame: 'page' });
  openMenu(await screen.findByRole('button', { name: 'More compilation actions: Reading' }));
  await screen.findAllByRole('menuitem');
  expect(screen.queryByRole('menuitem', { name: 'Open on the Compilations page' })).toBeNull();
});

// Spec slice 25: the 合輯 page's ⋯ offers 轉成 Focus, disabled with the reason where it cannot be; a Focus pane offers it nowhere.
describe('轉成 Focus from the ⋯', () => {
  const conversion = () => ({ requestToFocus: vi.fn(async () => {}) });
  it('asks the workspace to convert the 合輯 page’s open compilation', async () => {
    const actions = conversion();
    open(custom, undefined, undefined, { frame: 'page', conversion: actions });
    openMenu(await screen.findByRole('button', { name: 'More compilation actions: Reading' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Turn into a Focus' }));
    expect(actions.requestToFocus).toHaveBeenCalledWith({ notebookId, path });
  });

  it('shows it disabled with the reason for a dynamic or a read-only compilation', async () => {
    open(dynamic, undefined, undefined, { frame: 'page', conversion: conversion() });
    openMenu(await screen.findByRole('button', { name: 'More compilation actions: Reading' }));
    const item = await screen.findByRole('menuitem', { name: 'Turn into a Focus' });
    expect(item).toHaveAttribute('aria-disabled', 'true');
    expect(item).toHaveAttribute('aria-description', 'A dynamic compilation’s notes come from its filter; it cannot become a Focus');
    cleanup();
    open(custom, undefined, undefined, { frame: 'page', readOnly: true, conversion: conversion() });
    openMenu(await screen.findByRole('button', { name: 'More compilation actions: Reading' }));
    expect(await screen.findByRole('menuitem', { name: 'Turn into a Focus' })).toHaveAttribute('aria-description', 'This compilation cannot be written, so it cannot become a Focus');
  });

  it('is not offered in a Focus pane', async () => {
    open(custom, undefined, undefined, { conversion: conversion() });
    openMenu(await screen.findByRole('button', { name: 'More compilation actions: Reading' }));
    await screen.findAllByRole('menuitem');
    expect(screen.queryByRole('menuitem', { name: 'Turn into a Focus' })).toBeNull();
  });
});

// Spec l.221: a named Focus nested in a Focus pane shows as a book; its ⋯ 「打開這個 Focus」 shows it on the Notes page, a history entry.
it('opens a named Focus in a Focus pane as its Focus on the Notes page from its ⋯, not on the 合輯 page', async () => {
  open({ ...custom, view: 'focus' });
  openMenu(await screen.findByRole('button', { name: 'More compilation actions: Reading' }));
  expect(screen.queryByRole('menuitem', { name: 'Open on the Compilations page' })).toBeNull();
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Open this Focus' }));
  await waitFor(() => expect(at.location!.pathname + at.location!.search).toBe(`/notebooks/${notebookId}?focus=reading`));
});
