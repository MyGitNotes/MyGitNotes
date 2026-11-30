// @vitest-environment jsdom
import { createElement, type ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { type CompilationRow, parseCompilation } from '@mygitnotes/core/compilation';
import type { NoteRef } from '@mygitnotes/core/note-query';
import { type CompilationActions, CompilationActionsProvider } from '../lib/compilation-actions.js';
import { compilationText } from '../lib/compilation-rows.js';
import { PanelProvider } from '../lib/panel-context.js';
import { setNoteQueryScope } from '../lib/use-note-queries.js';
import { CompilationView } from './CompilationView.js';

const editing = { flushEditors: async () => true, refreshNotes: async () => {}, editorProps: () => ({ readOnly: false }), addToFocus: () => undefined };
/** Which note slots are near the part in view: none, so sections read as they render until one is asked to take focus. */
const nearSlots = vi.hoisted(() => ({ all: false, slots: new Set<string>() }));
vi.mock('../lib/near-viewport.js', async importOriginal => ({ ...await importOriginal<typeof import('../lib/near-viewport.js')>(), useNearViewport: (element: HTMLElement | null) => Boolean(element) && (nearSlots.all || nearSlots.slots.has(element!.dataset.inlineSlot ?? '')) }));
vi.mock('../lib/note-editing.js', async importOriginal => ({ ...await importOriginal<typeof import('../lib/note-editing.js')>(), useEditorRegistry: () => () => () => {}, useNoteEditing: () => editing }));
// The hosted editor is a textarea holding the note's content, as the source editor is.
vi.mock('./NoteEditorHost.js', async () => {
  const { createElement } = await import('react');
  return { HostedNoteEditor: ({ path }: { path: string; }) => createElement('textarea', { 'aria-label': `Editor ${path}`, 'defaultValue': '# Untitled\n\nWrite your note here.\n' }) };
});

const notebookId = 'nb1';
const root = 'notes/nb1';
const path = `${root}/reading.compilation.yml`;
const notebooks = [{ id: notebookId, title: 'NB1', root }];
const note = (filename: string, title: string, tags: string[] = []) => ({ id: filename, path: `${root}/${filename}.md`, notebookId, title, content: `Body: ${title}`, metadata: {}, tags });
const noteA = note('a', 'Note A');
const noteB = note('b', 'Note B');
const noteC = note('c', 'Note C');
const item = (id: string, ref: NoteRef) => ({ ...ref, kind: 'note' as const, id });
const custom: CompilationRow = { id: 'reading', path, notebookId, name: 'Reading', kind: 'custom', view: 'book', items: [{ id: 'heading', kind: 'heading', title: 'Chapter' }, item('a', noteA), item('b', noteB)] };
const dynamic: CompilationRow = { id: 'reading', path, notebookId, name: 'Reading', kind: 'dynamic', view: 'book', source: { kind: 'folder', path: `${root}/drafts`, notebookId, recursive: true }, sort: { field: 'title', order: 'asc' } };
const save = vi.fn<(ref: NoteRef, text: string) => Promise<void>>();

beforeEach(() => {
  save.mockReset().mockResolvedValue();
  HTMLDialogElement.prototype.showModal ??= function(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close ??= function(this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
  setNoteQueryScope({ sourceId: 'test', revisions: {}, repositories: {}, drafts: {} });
  for (const name of ['ResizeObserver', 'IntersectionObserver']) {
    vi.stubGlobal(
      name,
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
  }
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Opens `row` in a Focus pane over a workspace holding `notes` (all of them listed by the dynamic query and the note search). */
function open(row: CompilationRow, notes = [noteA, noteB, noteC], options: { readOnly?: boolean; assets?: { path: string; name: string; }[]; /** A Focus pane (its book's contents in a drawer), or the 合輯 page (its contents beside the book). */ frame?: 'pane' | 'page'; } = {}) {
  const files = [...notes];
  const stored = { id: row.id, path, notebookId, title: row.name, content: compilationText(row), metadata: {}, tags: [] };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(input, 'http://localhost');
      if (url.pathname === '/api/notes/lookup') {
        const refs = JSON.parse(String(init?.body)).notes as NoteRef[];
        return Response.json({ notes: [stored, ...files].filter(result => refs.some(ref => result.path === ref.path)) });
      }
      if (url.pathname === '/api/notes/query') {
        const listed = row.kind === 'dynamic' ? files.filter(file => file.path.startsWith(`${root}/drafts/`)) : files;
        return Response.json(url.searchParams.get('select') === 'paths' ? { notes: listed.map(({ notebookId, path }) => ({ notebookId, path })) } : { notes: listed, total: listed.length, nextCursor: null });
      }
      return Response.json(url.pathname === '/api/assets' ? { assets: (options.assets ?? []).map(asset => ({ ...asset, size: 10, mtime: 1 })) } : {});
    }),
  );
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  // The 卡片 tool's creation: an untitled note at the notebook root, or in the folder or with the tag asked.
  const createBoardNote = vi.fn<NonNullable<CompilationActions['createBoardNote']>>(async ({ folder, tag }) => {
    const created = { ...note(folder ? `${folder}/untitled` : 'untitled', 'Untitled', tag ? [tag] : []), content: '# Untitled\n\nWrite your note here.\n' };
    files.push(created);
    await client.invalidateQueries();
    return { note: created, rollback: async () => {} };
  });
  const actions: CompilationActions = { save, canWrite: () => !options.readOnly, remove: vi.fn(), create: vi.fn(), repository: () => undefined, createNote: vi.fn(), createBoardNote, newNotesLive: () => false };
  const wrapper = ({ children }: { children: ReactNode; }) => (
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <PanelProvider>
          <CompilationActionsProvider value={actions}>{children}</CompilationActionsProvider>
        </PanelProvider>
      </QueryClientProvider>
    </MemoryRouter>
  );
  render(createElement(CompilationView, { path, notebookId, notebooks, folders: [], frame: options.frame ?? 'pane', level: options.frame === 'page' ? 0 : 1, onOpenNote: () => {} }), { wrapper });
  return { createBoardNote, actions };
}

const written = () => parseCompilation(save.mock.calls.at(-1)![1], [root]);
const writtenIds = () => written().items?.map(entry => entry.kind === 'heading' ? `#${entry.title}` : entry.kind === 'note' ? entry.path.slice(root.length + 1) : entry.kind === 'asset' ? entry.path.slice(root.length + 1) : entry.id);
/** The insertion lines, in order. */
const lines = () => screen.queryAllByRole('button', { name: 'Insert here' });
/** Opens the insert menu from `trigger` and chooses `choice`. */
async function choose(trigger: HTMLElement, choice: string) {
  trigger.focus();
  fireEvent.keyDown(trigger, { key: 'Enter' });
  fireEvent.click(await screen.findByRole('menuitem', { name: new RegExp(`^${choice}`) }));
}
/** The line just above the section titled `title` in the book body. */
const lineBefore = (title: string) => {
  const heading = screen.getAllByRole('button', { name: title }).find(button => button.matches('.compilation-book-title, .screen-card-title'))!;
  const slot = heading.closest('.compilation-book-section, .screen-card-slot')!;
  const gap = slot.previousElementSibling!;
  expect(gap).toHaveClass('compilation-insert-gap');
  return within(gap as HTMLElement).getByRole('button', { name: 'Insert here' });
};

it('shows an insertion line between the sections of a book, focusable, opening the one menu', async () => {
  // Its contents stand beside the book on the 合輯 page.
  open(custom, undefined, { frame: 'page' });
  await screen.findByText('Body: Note B');
  // Between the heading and its first section, and between the two sections; none above the first chapter.
  expect(lines()).toHaveLength(2);
  const line = lineBefore('Note B');
  line.focus();
  expect(line).toHaveFocus();
  fireEvent.keyDown(line, { key: 'Enter' });
  const menu = await screen.findByRole('menu');
  expect(within(menu).getAllByRole('menuitem').map(entry => entry.querySelector('span > span')?.textContent)).toEqual(['New note', 'Add an existing note…', 'New chapter', 'Add an asset or video…']);
  // The end of the book and of its contents offer the same menu.
  expect(screen.getAllByRole('button', { name: 'Add a section' })).toHaveLength(2);
  expect(within(screen.getByRole('navigation', { name: 'Contents' })).getByRole('button', { name: 'Add a section' })).toBeInTheDocument();
});

it('adds an existing note at the line chosen, not at the end', async () => {
  open(custom);
  await screen.findByText('Body: Note B');
  await choose(lineBefore('Note B'), 'Add an existing note');
  const dialog = await screen.findByRole('dialog');
  // The place decides the chapter, so the picker asks for none.
  expect(within(dialog).queryByText('Chapter', { selector: 'label *, label' })).not.toBeInTheDocument();
  fireEvent.click(await within(dialog).findByRole('button', { name: /Note C/ }));
  await waitFor(() => expect(save).toHaveBeenCalled(), { timeout: 2000 });
  expect(writtenIds()).toEqual(['#Chapter', 'a.md', 'c.md', 'b.md']);
});

it('adds an asset at the line chosen, the picker opening on files', async () => {
  open(custom, [noteA, noteB, noteC], { assets: [{ path: `${root}/diagram.png`, name: 'diagram.png' }] });
  await screen.findByText('Body: Note B');
  await choose(lineBefore('Note A'), 'Add an asset or video');
  fireEvent.click(await within(await screen.findByRole('dialog')).findByRole('button', { name: /diagram\.png/ }));
  await waitFor(() => expect(save).toHaveBeenCalled(), { timeout: 2000 });
  expect(writtenIds()).toEqual(['#Chapter', 'diagram.png', 'a.md', 'b.md']);
});

it('adds a chapter heading at the line chosen, titled in place: Enter saves, Escape on an empty title cancels', async () => {
  open(custom);
  await screen.findByText('Body: Note B');
  await choose(lineBefore('Note B'), 'New chapter');
  let title = await screen.findByRole('textbox', { name: 'New chapter title' });
  expect(title).toHaveFocus();
  fireEvent.keyDown(title, { key: 'Escape' });
  expect(screen.queryByRole('textbox', { name: 'New chapter title' })).not.toBeInTheDocument();
  await choose(lineBefore('Note B'), 'New chapter');
  title = await screen.findByRole('textbox', { name: 'New chapter title' });
  fireEvent.change(title, { target: { value: 'Second part' } });
  fireEvent.keyDown(title, { key: 'Enter' });
  await waitFor(() => expect(save).toHaveBeenCalled(), { timeout: 2000 });
  expect(writtenIds()).toEqual(['#Chapter', 'a.md', '#Second part', 'b.md']);
  // The new chapter is a section of its own: the reader stays in the one it was added in, which now ends by naming it next.
  expect(await within(screen.getByRole('navigation', { name: 'Sections' })).findByRole('button', { name: /^Next section\s*Second part/ })).toBeInTheDocument();
});

it("creates a new note at the line chosen and focuses its section's editor, its placeholder selected", async () => {
  const { createBoardNote } = open(custom);
  await screen.findByText('Body: Note B');
  await choose(lineBefore('Note B'), 'New note');
  await waitFor(() => expect(createBoardNote).toHaveBeenCalledWith({ notebookId, folder: '' }));
  await waitFor(() => expect(save).toHaveBeenCalled(), { timeout: 2000 });
  expect(writtenIds()).toEqual(['#Chapter', 'a.md', 'untitled.md', 'b.md']);
  const editor = await screen.findByRole('textbox', { name: `Editor ${root}/untitled.md` }) as HTMLTextAreaElement;
  expect(editor.closest('.compilation-book-section')).toHaveAttribute('data-inline-slot');
  await waitFor(() => expect(editor).toHaveFocus());
  expect(editor.value.slice(editor.selectionStart, editor.selectionEnd)).toBe('Write your note here.');
});

it("offers a dynamic compilation only a new note at its end, made in its source folder, then focuses its section's editor", async () => {
  const drafted = note('drafts/one', 'Draft one');
  const { createBoardNote } = open(dynamic, [drafted]);
  await screen.findByText('Body: Draft one');
  expect(lines()).toHaveLength(0);
  const [end] = screen.getAllByRole('button', { name: 'Add a section' });
  end.focus();
  fireEvent.keyDown(end, { key: 'Enter' });
  expect(within(await screen.findByRole('menu')).getAllByRole('menuitem').map(entry => entry.querySelector('span > span')?.textContent)).toEqual(['New note']);
  fireEvent.click(screen.getByRole('menuitem', { name: /^New note/ }));
  await waitFor(() => expect(createBoardNote).toHaveBeenCalledWith({ notebookId, folder: 'drafts' }));
  const editor = await screen.findByRole('textbox', { name: `Editor ${root}/drafts/untitled.md` });
  await waitFor(() => expect(editor).toHaveFocus());
  expect(save).not.toHaveBeenCalled();
});

it('shows nothing to insert with in a compilation that cannot be written', async () => {
  open(custom, [noteA, noteB, noteC], { readOnly: true });
  await screen.findByText('Body: Note B');
  expect(lines()).toHaveLength(0);
  expect(screen.queryByRole('button', { name: 'Add a section' })).not.toBeInTheDocument();
});

it('hides the insertion lines while a section is dragged', async () => {
  // Its contents stand beside the book on the 合輯 page.
  open(custom, undefined, { frame: 'page' });
  await screen.findByText('Body: Note B');
  expect(lines()).toHaveLength(2);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function(this: HTMLElement) {
    if (this.classList.contains('screen-drag-overlay-frame')) {
      const style = this.parentElement!.style;
      return new DOMRect(Number.parseFloat(style.left), Number.parseFloat(style.top), Number.parseFloat(style.width), Number.parseFloat(style.height));
    }
    const slot = this.closest('.compilation-book-contents li');
    const index = slot ? [...slot.parentElement!.children].indexOf(slot) : 0;
    return new DOMRect(0, index * 40, 180, 35);
  });
  const row = within(screen.getByRole('navigation', { name: 'Contents' })).getByRole('button', { name: 'Note A' });
  const pointer = (target: HTMLElement | Document, type: string, y: number) => fireEvent(target, new PointerEvent(type, { bubbles: true, cancelable: true, isPrimary: true, pointerType: 'mouse', button: 0, clientX: 10, clientY: y }));
  pointer(row, 'pointerdown', 55);
  pointer(document, 'pointermove', 65);
  pointer(document, 'pointermove', 75);
  // Checked while the pointer is still down: dnd-kit's auto-scroll keeps a busy timer through a held drag.
  expect(lines()).toHaveLength(0);
  pointer(document, 'pointerup', 55);
  // dnd-kit keeps its document click suppressor for 50 ms after the drop.
  await new Promise(resolve => setTimeout(resolve, 60));
  await waitFor(() => expect(lines()).toHaveLength(2));
});

it('shows the line between the cards of a lane, and adds at that place', async () => {
  open({ ...custom, view: 'small' });
  await screen.findByText('Body: Note B');
  // Between the divider and the first card, and between the cards; the lane ends with its own row.
  expect(lines()).toHaveLength(2);
  expect(screen.getByRole('button', { name: 'Add a section' })).toBeInTheDocument();
  await choose(lineBefore('Note B'), 'Add an existing note');
  fireEvent.click(await within(await screen.findByRole('dialog')).findByRole('button', { name: /Note C/ }));
  await waitFor(() => expect(save).toHaveBeenCalled(), { timeout: 2000 });
  expect(writtenIds()).toEqual(['#Chapter', 'a.md', 'c.md', 'b.md']);
});
