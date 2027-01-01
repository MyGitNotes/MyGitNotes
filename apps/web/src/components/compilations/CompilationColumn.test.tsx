// @vitest-environment jsdom
import { createElement, type ReactNode, useLayoutEffect } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type Location, MemoryRouter, type NavigationType, useLocation, useNavigationType } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { type CompilationRow, parseCompilation } from '@mygitnotes/core/compilation';
import type { NoteListItem, NoteRef } from '@mygitnotes/core/note-query';
import { CompilationActionsProvider } from '../../lib/compilation-actions.js';
import { COMPILATION_COLUMNS_STORAGE_KEY } from '../../lib/compilation-columns.js';
import { compilationText } from '../../lib/compilation-rows.js';
import { openInNotePanel } from '../../lib/note-panel-links.js';
import { PanelProvider } from '../../lib/panel-context.js';
import { compilationsQuery, compilationsRoute } from '../../lib/routes.js';
import { setNoteQueryScope } from '../../lib/use-note-queries.js';
import { chooseDisplay, openMenu, stubScrollIntoView } from '../compilation-test-helpers.js';
import { CompilationsPageInApp } from './compilations-page-test-helper.js';
import type { CompilationsPageProps } from './CompilationsPage.js';

/** No section is near the view, so the book shows its notes' text and mounts no editor. */
vi.mock('../../lib/near-viewport.js', async importOriginal => ({ ...await importOriginal<typeof import('../../lib/near-viewport.js')>(), useNearViewport: () => false }));
const hosted = vi.fn<(props: { notebookId: string; path: string; }) => void>();
vi.mock('../NoteEditorHost.js', () => ({
  HostedNoteEditor: (props: { notebookId: string; path: string; }) => {
    hosted(props);
    return createElement('textarea', { 'aria-label': `Editor ${props.path}`, 'defaultValue': 'body' });
  },
}));
const editing = { flushEditors: vi.fn(async () => true), refreshNotes: async () => {}, editorProps: () => ({ readOnly: false }), addToFocus: () => undefined };
vi.mock('../../lib/note-editing.js', async importOriginal => ({ ...await importOriginal<typeof import('../../lib/note-editing.js')>(), useEditorRegistry: () => () => () => {}, useNoteEditing: () => editing }));

const notebookId = 'nb1';
const root = 'notes/nb1';
const notebooks = [{ id: notebookId, title: 'NB1', root }];
const READING = `${root}/reading.compilation.yml`;
const OTHER = `${root}/other.compilation.yml`;
const INNER = `${root}/inner.compilation.yml`;
const note = (filename: string, title: string, tags: string[] = []): NoteListItem => ({ id: filename, path: `${root}/${filename}.md`, notebookId, title, content: `Body: ${title}`, metadata: {}, tags });
const noteA = note('alpha/a', 'Note A', ['t']);
const noteB = note('alpha/b', 'Note B', ['t']);
const noteC = note('beta/c', 'Note C');
const item = (id: string, ref: NoteRef) => ({ ...ref, kind: 'note' as const, id });
const book: CompilationRow = { id: 'reading', path: READING, notebookId, name: 'Reading', kind: 'custom', view: 'book', items: [{ id: 'heading', kind: 'heading', title: 'Chapter' }, item('a', noteA), item('b', noteB)] };
const other: CompilationRow = { id: 'other', path: OTHER, notebookId, name: 'Other', kind: 'custom', view: 'book', items: [item('c', noteC)] };
const tagged: CompilationRow = { id: 'reading', path: READING, notebookId, name: 'Reading', kind: 'dynamic', view: 'small', source: { kind: 'tag', tag: 't', notebookId }, sort: { field: 'title', order: 'asc' } };
const sidePanel = { focusNotebook: notebookId, openInFocus: vi.fn(), fullscreen: vi.fn() };
const onOpenNote = vi.fn();
const save = vi.fn<(ref: NoteRef, text: string) => Promise<void>>();
const updateStatus = vi.fn<(note: NoteListItem, status: string) => Promise<boolean>>();
type CardRequest = { notebookId: string; folder?: string; tags?: string[]; title: string; body: string; };
let cardCount = 0;
/** The card writer: each card gets the next stamp in the folder asked, as `createCard` names them. */
const createCard = vi.fn(async ({ notebookId, folder, tags = [], title }: CardRequest) => {
  const stem = `2026113015301${cardCount++}`;
  const note = { id: stem, path: `${folder}/${stem}.md`, notebookId, title, content: `# ${title}\n`, metadata: {}, tags };
  return { note, rollback: vi.fn(async () => {}) };
});

const at: { location?: Location; type?: NavigationType; } = {};
function Probe() {
  const location = useLocation(), type = useNavigationType();
  useLayoutEffect(() => {
    at.location = location;
    at.type = type;
  }, [location, type]);
  return null;
}
const address = () => at.location!.pathname + at.location!.search;
const query = () => compilationsQuery(at.location!.search);

/**
 * Opens the 合輯 page at `url`, its compilation files and notes answered by a stubbed fetch: `files` are the notebook's compilations (the
 * listing and their reads), `notes` every note a lookup or a member query finds.
 */
function openPage(url: string, { files = [book, other], notes = [noteA, noteB, noteC], readOnly = false, live = false, onCreate = vi.fn(), onSelectNotebook = vi.fn() }: { files?: CompilationRow[]; notes?: NoteListItem[]; readOnly?: boolean; live?: boolean; onCreate?: CompilationsPageProps['onCreate']; onSelectNotebook?: CompilationsPageProps['onSelectNotebook']; } = {}) {
  const stored = files.map(row => ({ id: row.path, path: row.path, notebookId, title: row.name, kind: 'compilation', content: compilationText(row), metadata: {}, tags: [] }));
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(input, 'http://localhost');
      if (url.pathname === '/api/notes/lookup') {
        const refs = JSON.parse(String(init?.body)).notes as NoteRef[];
        return Response.json({ notes: [...stored, ...notes].filter(result => refs.some(ref => ref.path === result.path)) });
      }
      if (url.pathname === '/api/notes/query') {
        if (url.searchParams.get('kind') === 'compilation') return Response.json({ notes: stored, total: stored.length, nextCursor: null });
        if (url.searchParams.get('kind') === 'outline') return Response.json({ notes: [], total: 0, nextCursor: null });
        const members = notes.filter(entry => entry.tags.includes('t'));
        return Response.json(url.searchParams.get('select') === 'paths' ? { notes: members.map(({ notebookId, path }) => ({ notebookId, path })) } : { notes: members, total: members.length, nextCursor: null });
      }
      if (url.pathname === '/api/notes/graph') return Response.json({ nodes: [], links: [], revisions: {} });
      return Response.json(url.pathname === '/api/assets' ? { assets: [] } : {});
    }),
  );
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  const actions = { save, canWrite: () => !readOnly, remove: vi.fn(), create: vi.fn(), repository: () => undefined, createCard, newNotesLive: () => live, noteStatus: { statuses: () => ['todo', 'done'], update: updateStatus } };
  const wrapper = ({ children }: { children: ReactNode; }) => (
    <MemoryRouter initialEntries={[url]}>
      <Probe />
      <QueryClientProvider client={client}>
        <PanelProvider>
          <CompilationActionsProvider value={actions}>{children}</CompilationActionsProvider>
        </PanelProvider>
      </QueryClientProvider>
    </MemoryRouter>
  );
  return render(createElement(CompilationsPageInApp, { notebookId, notebooks: [...notebooks, { id: 'nb2', title: 'NB2', root: 'notes/nb2' }], folders: [], writable: !readOnly, sidePanel, onOpenNote, onCreate, onSelectNotebook }), { wrapper });
}

/** The contents column of the open compilation. */
const column = () => screen.findByRole('complementary', { name: 'Compilation column' });
/** One of the column's two stages; the one that does not show is `inert`. */
const stage = (name: 'list' | 'contents') => document.querySelector<HTMLElement>(`[data-${name}-stage]`)!;
const shownStage = () => [...document.querySelectorAll<HTMLElement>('.compilations-stage:not([inert])')].map(element => element.hasAttribute('data-contents-stage') ? 'contents' : 'list');
const toList = () => fireEvent.click(within(stage('contents')).getByRole('button', { name: /^Back to all compilations: / }));
const stored = () => JSON.parse(localStorage.getItem(COMPILATION_COLUMNS_STORAGE_KEY) ?? 'null');
/** A row of the contents column, once the compilation's notes have loaded. */
const row = async (title: string) =>
  within(
    await waitFor(() => {
      const target = document.querySelector<HTMLElement>('.compilations-contents-body');
      expect(target).not.toBeNull();
      return target!;
    }),
  ).findByRole('button', { name: title });
const written = () => parseCompilation(save.mock.calls.at(-1)![1], [root]);
/** The media queries that match: a tablet is at most 1160px wide. */
function viewport(width: number) {
  vi.stubGlobal('matchMedia', (media: string) => {
    const max = /max-width:\s*(\d+)px/.exec(media);
    return { matches: max ? width <= Number(max[1]) : false, media, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} };
  });
}

beforeEach(() => {
  save.mockReset().mockResolvedValue();
  updateStatus.mockReset().mockResolvedValue(true);
  createCard.mockClear();
  cardCount = 0;
  hosted.mockReset();
  onOpenNote.mockReset();
  sidePanel.openInFocus.mockReset();
  editing.flushEditors.mockClear();
  localStorage.clear();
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
});

describe('the contents column', () => {
  it("holds the open compilation's chapters and items; the book draws no contents of its own", async () => {
    openPage(compilationsRoute(notebookId, READING));
    expect(await row('Note B')).toBeInTheDocument();
    expect(await row('Chapter')).toBeInTheDocument();
    expect(await row('Note A')).toBeInTheDocument();
    expect(document.querySelector('.compilation-book-aside')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back to compilations' }));
    await waitFor(() => expect(address()).toBe(compilationsRoute(notebookId)));
    expect(at.type).toBe('PUSH');
  });

  it("leads each note row with the notes list's status dot, which sets the note's status; a chapter has none", async () => {
    stubScrollIntoView();
    openPage(compilationsRoute(notebookId, READING), { notes: [noteA, { ...noteB, status: 'done' }, noteC] });
    await row('Note B');
    const contents = await column();
    const dot = within(contents).getByRole('combobox', { name: 'Status for Note A' });
    expect(dot).toHaveClass('status-cell-dot');
    expect(dot.querySelector('.status-dot')).toHaveClass('status-dot-empty');
    expect(within(contents).getByRole('combobox', { name: 'Status for Note B' })).toHaveTextContent('done');
    expect(within(contents).queryByRole('combobox', { name: 'Status for Chapter' })).toBeNull();
    act(() => dot.focus());
    fireEvent.keyDown(dot, { key: 'Enter' });
    const option = await screen.findByRole('option', { name: 'todo' });
    act(() => option.focus());
    fireEvent.keyDown(option, { key: 'Enter' });
    await waitFor(() => expect(updateStatus).toHaveBeenCalledWith(expect.objectContaining({ path: noteA.path }), 'todo'));
    expect(query().compilation).toBe(READING);
  });

  it('shows the status dots of a read-only notebook without letting them change', async () => {
    openPage(compilationsRoute(notebookId, READING), { readOnly: true });
    await row('Note B');
    expect(within(await column()).getByRole('combobox', { name: 'Status for Note A' })).toBeDisabled();
  });

  it("lists a dynamic compilation's members with its filter as chips that cannot be removed, and its list ⋯ edits the filter", async () => {
    openPage(compilationsRoute(notebookId, READING), { files: [tagged] });
    expect(await row('Note A')).toBeInTheDocument();
    expect(await row('Note B')).toBeInTheDocument();
    const chips = within(await column()).getByRole('group', { name: 'Filter of this compilation' });
    expect(chips).toHaveTextContent('#t');
    expect(within(chips).queryAllByRole('button')).toHaveLength(0);
    openMenu(within(await column()).getByRole('button', { name: 'List options: Reading' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Edit filter' }));
    expect(await screen.findByRole('dialog', { name: 'Edit compilation' })).toBeInTheDocument();
  });

  it('narrows its rows by a search for this visit, and collapses to a dot per book section', async () => {
    openPage(compilationsRoute(notebookId, READING));
    await row('Note B');
    fireEvent.change(within(await column()).getByRole('searchbox', { name: 'Search contents' }), { target: { value: 'b' } });
    expect(within(await column()).queryByRole('button', { name: 'Note A' })).toBeNull();
    expect(within(await column()).getByRole('button', { name: 'Note B' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    const dots = await screen.findByRole('list', { name: 'Sections of the book' });
    expect(within(dots).getAllByRole('button').map(dot => dot.getAttribute('aria-label'))).toEqual(['Chapter', 'Note A', 'Note B']);
    fireEvent.click(screen.getByRole('button', { name: 'Expand sidebar' }));
    expect(screen.queryByRole('list', { name: 'Sections of the book' })).toBeNull();
    // The search holds for the visit, collapsed or not.
    expect(await row('Note B')).toBeInTheDocument();
    expect(within(await column()).getByRole('searchbox', { name: 'Search contents' })).toHaveValue('b');
    expect(within(await column()).queryByRole('button', { name: 'Note A' })).toBeNull();
  });

  it('switches to another row in a new history entry only after saving the editor', async () => {
    openPage(compilationsRoute(notebookId, READING));
    const other = await within(await column()).findByRole('button', { name: 'Other' });
    editing.flushEditors.mockResolvedValueOnce(false);
    await act(async () => fireEvent.click(other));
    expect(editing.flushEditors).toHaveBeenCalled();
    expect(query().compilation).toBe(READING);
    fireEvent.click(other);
    await waitFor(() => expect(query().compilation).toBe(OTHER));
    expect(at.type).toBe('PUSH');
  });
});

describe('the two stages', () => {
  const backslash = (shiftKey = false) => fireEvent.keyDown(document.activeElement ?? document.body, { key: '\\', code: 'Backslash', ctrlKey: true, shiftKey });

  it('goes back to the list with the compilation, its editors and its address left as they are', async () => {
    openPage(compilationsRoute(notebookId, READING));
    await row('Note B');
    const book = document.querySelector('.compilation-book')!, rowB = await row('Note B'), url = address();
    expect(shownStage()).toEqual(['contents']);
    toList();
    expect(shownStage()).toEqual(['list']);
    expect(address()).toBe(url);
    expect(editing.flushEditors).not.toHaveBeenCalled();
    expect(document.querySelector('.compilation-book') === book).toBe(true);
    expect(book.isConnected).toBe(true);
    // The hidden contents keep their rows, and with them their scroll.
    expect(rowB.isConnected).toBe(true);
    const list = within(stage('list'));
    expect(list.getAllByRole('button', { name: /^(Reading|Other)$/ }).map(button => button.textContent)).toEqual(['Other', 'Reading']);
    expect(list.getByRole('button', { name: 'Reading' })).toHaveAttribute('aria-current', 'location');
    // The open one only shows its contents again.
    fireEvent.click(list.getByRole('button', { name: 'Reading' }));
    expect(shownStage()).toEqual(['contents']);
    expect(address()).toBe(url);
    expect(document.querySelector('.compilation-book') === book).toBe(true);
  });

  it('shows the contents of whichever compilation is chosen, from the list or a tile', async () => {
    openPage(compilationsRoute(notebookId, READING));
    await row('Note B');
    toList();
    fireEvent.click(within(stage('list')).getByRole('button', { name: 'Other' }));
    await waitFor(() => expect(query().compilation).toBe(OTHER));
    expect(shownStage()).toEqual(['contents']);
    expect(await row('Note C')).toBeInTheDocument();
    toList();
    fireEvent.click(screen.getByRole('button', { name: 'Back to compilations' }));
    await waitFor(() => expect(query().compilation).toBeNull());
    expect(stored()).toEqual({ stage: 'list', collapsed: false });
    fireEvent.click(document.querySelector<HTMLElement>(`[data-compilation-tile="${READING}"]`)!);
    expect(await row('Note B')).toBeInTheDocument();
    expect(shownStage()).toEqual(['contents']);
  });

  it('stays at the list while an editor cannot be saved', async () => {
    openPage(compilationsRoute(notebookId, READING));
    await row('Note B');
    toList();
    editing.flushEditors.mockResolvedValueOnce(false);
    fireEvent.click(within(stage('list')).getByRole('button', { name: 'Other' }));
    await waitFor(() => expect(editing.flushEditors).toHaveBeenCalled());
    await editing.flushEditors.mock.results[0].value;
    expect(shownStage()).toEqual(['list']);
    expect(query().compilation).toBe(READING);
  });

  it('keeps text typed in the card composer while the list shows', async () => {
    openPage(compilationsRoute(notebookId, READING));
    await row('Note B');
    openMenu(within(await column()).getByRole('button', { name: 'Add item: Reading' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /New card/ }));
    const title = await within(stage('contents')).findByRole('textbox', { name: 'Card title' });
    fireEvent.change(title, { target: { value: 'Half written' } });
    toList();
    backslash();
    backslash();
    backslash(true);
    expect(within(stage('contents')).getByRole('textbox', { name: 'Card title' })).toHaveValue('Half written');
  });

  const halfWritten = async () => {
    openMenu(within(stage('contents')).getByRole('button', { name: 'Add item: Reading' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /New card/ }));
    fireEvent.change(await within(stage('contents')).findByRole('textbox', { name: 'Card title' }), { target: { value: 'Half written' } });
  };
  const ask = () => within(stage('contents')).getByRole('alertdialog');

  it('asks before a half-written card is lost to another compilation or ✕, showing the question first', async () => {
    openPage(compilationsRoute(notebookId, READING));
    await row('Note B');
    await halfWritten();
    toList();
    fireEvent.click(within(stage('list')).getByRole('button', { name: 'Other' }));
    expect(shownStage()).toEqual(['contents']);
    expect(query().compilation).toBe(READING);
    fireEvent.click(within(ask()).getByRole('button', { name: 'Keep writing' }));
    expect(within(stage('contents')).getByRole('textbox', { name: 'Card title' })).toHaveValue('Half written');
    // Collapsed, the sidebar comes back to ask.
    backslash();
    fireEvent.click(screen.getByRole('button', { name: 'Back to compilations' }));
    expect(ask()).toBeInTheDocument();
    expect(document.querySelector('.compilations-page')).not.toHaveAttribute('data-collapsed');
    expect(query().compilation).toBe(READING);
    // Left unanswered and asked again, the question takes the focus again.
    toList();
    fireEvent.click(within(stage('list')).getByRole('button', { name: 'Other' }));
    expect(within(ask()).getByRole('button', { name: 'Keep writing' })).toHaveFocus();
    fireEvent.click(within(ask()).getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(query().compilation).toBe(OTHER));
  });

  it('asks for a new compilation too, and creates one however often the card is discarded meanwhile', async () => {
    let created = (_path: string) => {};
    const onCreate = vi.fn(() => new Promise<string>(resolve => created = resolve));
    openPage(compilationsRoute(notebookId, READING), { onCreate });
    await row('Note B');
    await halfWritten();
    toList();
    fireEvent.click(within(stage('list')).getByRole('button', { name: 'New compilation' }));
    expect(onCreate).not.toHaveBeenCalled();
    const discard = within(ask()).getByRole('button', { name: 'Discard' });
    fireEvent.click(discard);
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    await act(async () => fireEvent.click(discard));
    expect(onCreate).toHaveBeenCalledTimes(1);
    created(OTHER);
    await waitFor(() => expect(query().compilation).toBe(OTHER));
  });

  it('asks before a half-written card is lost to another notebook, which is then chosen with the sidebar at its first stage', async () => {
    const onSelectNotebook = vi.fn();
    openPage(compilationsRoute(notebookId, READING), { onSelectNotebook });
    await row('Note B');
    await halfWritten();
    toList();
    fireEvent.click(within(stage('list')).getByRole('button', { name: 'NB2' }));
    expect(shownStage()).toEqual(['contents']);
    expect(onSelectNotebook).not.toHaveBeenCalled();
    fireEvent.click(within(ask()).getByRole('button', { name: 'Keep writing' }));
    expect(onSelectNotebook).not.toHaveBeenCalled();
    toList();
    fireEvent.click(within(stage('list')).getByRole('button', { name: 'NB2' }));
    fireEvent.click(within(ask()).getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(onSelectNotebook).toHaveBeenCalledWith('nb2'));
    expect(shownStage()).toEqual(['list']);
    expect(stored()).toEqual({ stage: 'list', collapsed: false });
  });

  it('chooses another notebook at the first stage, from the drawer too', async () => {
    viewport(1024);
    const onSelectNotebook = vi.fn();
    openPage(compilationsRoute(notebookId, READING), { onSelectNotebook });
    await screen.findByText('Body: Note B');
    fireEvent.click(screen.getByRole('button', { name: 'Show contents' }));
    toList();
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Compilation column' })).getByRole('button', { name: 'NB2' }));
    expect(onSelectNotebook).toHaveBeenCalledWith('nb2');
    expect(stored()).toMatchObject({ stage: 'list' });
  });

  it('opens a closed drawer to ask, the focus on the question', async () => {
    viewport(1024);
    openPage(compilationsRoute(notebookId, READING));
    await screen.findByText('Body: Note B');
    const contentsButton = () => screen.getByRole('button', { name: 'Show contents' });
    fireEvent.click(contentsButton());
    await halfWritten();
    fireEvent.click(within(stage('contents')).getByRole('button', { name: 'Close contents' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back to compilations' }));
    expect(within(ask()).getByRole('button', { name: 'Keep writing' })).toHaveFocus();
    expect(query().compilation).toBe(READING);
  });

  it('remembers the stage and the collapse across reloads, apart from the Notes page', async () => {
    openPage(compilationsRoute(notebookId, READING));
    await row('Note B');
    toList();
    cleanup();
    openPage(compilationsRoute(notebookId, READING));
    await row('Note B');
    expect(shownStage()).toEqual(['list']);
    fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    expect(await column()).toHaveAttribute('inert');
    cleanup();
    openPage(compilationsRoute(notebookId, READING));
    expect(await column()).toHaveAttribute('inert');
    expect(await screen.findByRole('list', { name: 'Sections of the book' })).toBeInTheDocument();
    expect(stored()).toEqual({ stage: 'list', collapsed: true });
    expect(localStorage.getItem('mygitnotes:browse-columns')).toBeNull();
  });

  it('has the list alone while no compilation is open, without forgetting the contents', async () => {
    openPage(compilationsRoute(notebookId, READING));
    await row('Note B');
    fireEvent.click(screen.getByRole('button', { name: 'Back to compilations' }));
    await waitFor(() => expect(query().compilation).toBeNull());
    expect(stage('contents')).toBeNull();
    expect(shownStage()).toEqual(['list']);
    backslash(true);
    fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    expect(stored()).toEqual({ stage: 'contents', collapsed: true });
    // Collapsed with nothing open, no dots.
    expect(document.querySelector('.compilations-contents-dots')).toBeNull();
    cleanup();
    openPage(compilationsRoute(notebookId, READING));
    await waitFor(() => expect(stage('contents')).not.toBeNull());
    expect(shownStage()).toEqual(['contents']);
  });

  it('reorders the contents after a round trip through the list', async () => {
    openPage(compilationsRoute(notebookId, READING));
    await row('Note B');
    toList();
    fireEvent.click(within(stage('list')).getByRole('button', { name: 'Reading' }));
    fireEvent.keyDown(await row('Note A'), { key: 'ArrowDown', altKey: true });
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(written().items!.map(entry => entry.id)).toEqual(['heading', 'b', 'a']);
  });

  it('switches and collapses by the keyboard, the focus going to what stands for the control that went', async () => {
    openPage(compilationsRoute(notebookId, READING));
    const noteB = await row('Note B');
    act(() => noteB.focus());
    backslash(true);
    expect(shownStage()).toEqual(['list']);
    expect(within(stage('list')).getByRole('button', { name: 'Reading' })).toHaveFocus();
    backslash(true);
    expect(within(stage('contents')).getByRole('button', { name: 'Back to all compilations: Reading' })).toHaveFocus();
    backslash();
    expect(await column()).toHaveAttribute('inert');
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toHaveFocus();
    // Collapsed, ⌘⇧\ only brings the sidebar back, at the stage it had.
    backslash(true);
    expect(await column()).not.toHaveAttribute('inert');
    expect(shownStage()).toEqual(['contents']);
  });

  it('collapses from the header alone: the column has no fold button of its own', async () => {
    openPage(compilationsRoute(notebookId, READING));
    await row('Note B');
    expect(within(await column()).queryByRole('button', { name: /[Cc]ollapse sidebar|[Ff]old|Close contents/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Collapse sidebar' })).toHaveAttribute('aria-controls', (await column()).id);
  });

  it('scrolls the list, and nothing else, to the open compilation', async () => {
    const original = Element.prototype.getBoundingClientRect;
    const rect = (top: number, bottom: number) => ({ top, bottom, left: 0, right: 0, width: 0, height: bottom - top, x: 0, y: top, toJSON: () => ({}) });
    Element.prototype.getBoundingClientRect = function(this: Element) {
      if (this.classList.contains('compilations-list-scroll')) return rect(0, 200);
      return this.getAttribute('aria-current') === 'location' && this.classList.contains('nav-tree-entry') ? rect(500, 530) : original.call(this);
    };
    onTestFinished(() => void (Element.prototype.getBoundingClientRect = original));
    openPage(compilationsRoute(notebookId, READING));
    await row('Note B');
    await waitFor(() => expect(document.querySelector('.compilations-list-scroll')!.scrollTop).toBe(330));
  });
});

describe('the contents column is the book contents in every display', () => {
  const order = () => written().items!.map(entry => entry.id);

  it('reorders a 卡片盒 from the column (Alt+ArrowDown), the only place its order is edited: the file and the lane follow', async () => {
    openPage(compilationsRoute(notebookId, READING), { files: [{ ...book, view: 'small' }] });
    await screen.findByText('Body: Note B');
    const lane = () => [...document.querySelectorAll<HTMLElement>('[data-screen-item]')].map(card => card.dataset.screenItem);
    expect(lane()).toEqual(['a', 'b']);
    expect(within(await column()).getByRole('button', { name: 'Chapter' })).toBeInTheDocument();
    fireEvent.keyDown(await row('Note A'), { key: 'ArrowDown', altKey: true });
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(order()).toEqual(['heading', 'b', 'a']);
    await waitFor(() => expect(lane()).toEqual(['b', 'a']));
  });

  it("lists a board's chapters and items, reordered from the column too", async () => {
    openPage(compilationsRoute(notebookId, READING), { files: [{ ...book, view: 'board' }] });
    await waitFor(() => expect(document.querySelector('[data-board-card="b"]')).not.toBeNull());
    expect(within(await column()).getByRole('button', { name: 'Chapter' })).toBeInTheDocument();
    fireEvent.keyDown(await row('Note B'), { key: 'ArrowUp', altKey: true });
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(order()).toEqual(['heading', 'b', 'a']);
  });

  it('adds a chapter from the column of a 卡片盒, its title typed in the column', async () => {
    openPage(compilationsRoute(notebookId, READING), { files: [{ ...book, view: 'small' }] });
    await row('Note B');
    openMenu(within(await column()).getByRole('button', { name: 'Add a section' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /New chapter/ }));
    const title = await within(await column()).findByRole('textbox', { name: 'New chapter title' });
    fireEvent.change(title, { target: { value: 'Part two' } });
    fireEvent.keyDown(title, { key: 'Enter' });
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(written().items!.at(-1)).toMatchObject({ kind: 'heading', title: 'Part two' });
  });

  it('offers nothing that writes for a read-only compilation, in any display', async () => {
    openPage(compilationsRoute(notebookId, READING), { files: [{ ...book, view: 'small' }], readOnly: true });
    const contents = await column();
    await row('Note B');
    expect(within(contents).queryByRole('button', { name: 'Add a section' })).toBeNull();
    expect(within(contents).getByRole('button', { name: 'Note A' })).not.toHaveAttribute('aria-keyshortcuts');
  });
});

describe("a row's 從合輯移除 in the contents column", () => {
  const ids = () => written().items!.map(entry => entry.id);

  it.each([['book', 'book'], ['卡片盒', 'small'], ['board', 'board']] as const)('removes an item from a custom compilation in the %s display, the note kept', async (_, view) => {
    openPage(compilationsRoute(notebookId, READING), { files: [{ ...book, view }] });
    await row('Note B');
    fireEvent.click(within(await column()).getByRole('button', { name: 'Remove from compilation: Note A' }));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(ids()).toEqual(['heading', 'b']);
    await waitFor(() => expect(within(screen.getByRole('complementary', { name: 'Compilation column' })).queryByRole('button', { name: 'Note A' })).toBeNull());
  });

  it("removes a chapter's heading alone, its items kept", async () => {
    openPage(compilationsRoute(notebookId, READING), { files: [{ ...book, view: 'small' }] });
    await row('Note B');
    fireEvent.click(within(await column()).getByRole('button', { name: 'Remove chapter heading (items stay): Chapter' }));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(ids()).toEqual(['a', 'b']);
  });

  it('is not offered for a read-only or a dynamic compilation', async () => {
    openPage(compilationsRoute(notebookId, READING), { readOnly: true });
    await row('Note B');
    expect(within(await column()).queryByRole('button', { name: /Remove/ })).toBeNull();
    cleanup();
    openPage(compilationsRoute(notebookId, READING), { files: [tagged] });
    await row('Note B');
    expect(within(await column()).queryByRole('button', { name: /Remove/ })).toBeNull();
  });
});

describe('新增卡片 in the contents column', () => {
  /** The list's ＋: 加入 in a custom compilation, a new note in a dynamic one. */
  const ADD = /^(Add item|Create note in compilation): Reading$/;
  const box: CompilationRow = { ...book, view: 'small', cards: { folder: `${root}/zettel` } };
  /** Chooses 「新增卡片」 in the column's ＋ menu, which a 卡片盒 lists first. */
  const startCard = async () => {
    openMenu(within(await column()).getByRole('button', { name: ADD }));
    const choices = await screen.findAllByRole('menuitem');
    expect(choices[0]).toHaveTextContent('New card');
    fireEvent.click(choices[0]);
    return within(await column()).findByRole('textbox', { name: 'Card title' });
  };
  const paths = () => written().items!.filter(entry => entry.kind === 'note').map(entry => 'path' in entry ? entry.path : '');

  it("writes two cards with two Mod+Enter saves into the compilation's cards folder, their items at the end in order", async () => {
    openPage(compilationsRoute(notebookId, READING), { files: [box] });
    await row('Note B');
    const title = await startCard();
    fireEvent.change(title, { target: { value: 'First card' } });
    fireEvent.keyDown(title, { key: 'Enter', metaKey: true });
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(createCard).toHaveBeenLastCalledWith({ notebookId, folder: `${root}/zettel`, tags: [], title: 'First card', body: '' });
    await waitFor(() => expect(title).toHaveValue(''));
    fireEvent.change(within(await column()).getByRole('textbox', { name: 'Card text' }), { target: { value: 'Second thought' } });
    fireEvent.keyDown(title, { key: 'Enter', ctrlKey: true });
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(createCard).toHaveBeenLastCalledWith({ notebookId, folder: `${root}/zettel`, tags: [], title: '', body: 'Second thought' });
    expect(paths()).toEqual([noteA.path, noteB.path, `${root}/zettel/20261130153010.md`, `${root}/zettel/20261130153011.md`]);
    // The composer stays for the next card.
    expect(within(await column()).getByRole('textbox', { name: 'Card title' })).toBeInTheDocument();
  });

  it("writes a card of a compilation without cards to the notebook's inbox folder", async () => {
    openPage(compilationsRoute(notebookId, READING), { files: [{ ...book, view: 'small' }] });
    await row('Note B');
    const title = await startCard();
    fireEvent.change(title, { target: { value: 'Inboxed' } });
    fireEvent.keyDown(title, { key: 'Enter', metaKey: true });
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(createCard).toHaveBeenCalledWith(expect.objectContaining({ folder: `${root}/inbox` }));
    expect(paths().at(-1)).toBe(`${root}/inbox/20261130153010.md`);
  });

  it("gives a tag compilation's card its tag and writes no item", async () => {
    openPage(compilationsRoute(notebookId, READING), { files: [tagged] });
    await row('Note B');
    const title = await startCard();
    fireEvent.change(title, { target: { value: 'Tagged' } });
    fireEvent.keyDown(title, { key: 'Enter', metaKey: true });
    await waitFor(() => expect(createCard).toHaveBeenCalledWith({ notebookId, folder: `${root}/inbox`, tags: ['t'], title: 'Tagged', body: '' }));
    await waitFor(() => expect(title).toHaveValue(''));
    expect(save).not.toHaveBeenCalled();
  });

  it('shows 「新增卡片」 disabled with the reason in a general-filter compilation', async () => {
    const filtered: CompilationRow = { ...tagged, source: { kind: 'filter', tags: ['t', 'u'], match: 'any', folders: [], recursive: true, type: 'note', hidden: false, notebookId } };
    openPage(compilationsRoute(notebookId, READING), { files: [filtered] });
    await row('Note B');
    openMenu(within(await column()).getByRole('button', { name: ADD }));
    const card = await screen.findByRole('menuitem', { name: /New card/ });
    expect(card).toHaveAttribute('aria-disabled', 'true');
    expect(card).toHaveTextContent("This compilation's notes are chosen by its filter; a new card would not appear here.");
    fireEvent.click(card);
    expect(within(await column()).queryByRole('textbox', { name: 'Card title' })).toBeNull();
  });

  it('opens the card in the note panel (note=) with 存檔並打開', async () => {
    openPage(compilationsRoute(notebookId, READING), { files: [box] });
    await row('Note B');
    const title = await startCard();
    fireEvent.change(title, { target: { value: 'Open me' } });
    fireEvent.click(within(await column()).getByRole('button', { name: 'Save and open' }));
    await waitFor(() => expect(query().note).toBe(`${root}/zettel/20261130153010.md`));
    expect(at.type).toBe('PUSH');
    expect(await screen.findByRole('complementary', { name: 'Note panel' })).toBeInTheDocument();
  });

  it('refuses a card in a custom compilation where new notes start live, whose item would need a path, and writes one into a tag compilation there', async () => {
    openPage(compilationsRoute(notebookId, READING), { files: [box], live: true });
    await row('Note B');
    openMenu(within(await column()).getByRole('button', { name: ADD }));
    const card = await screen.findByRole('menuitem', { name: /New card/ });
    expect(card).toHaveAttribute('aria-disabled', 'true');
    expect(card).toHaveTextContent('In this repository a new card has no path until it is checked in, so it cannot join a custom compilation yet.');
    fireEvent.click(card);
    expect(within(await column()).queryByRole('textbox', { name: 'Card title' })).toBeNull();
    expect(createCard).not.toHaveBeenCalled();
    cleanup();
    openPage(compilationsRoute(notebookId, READING), { files: [tagged], live: true });
    await row('Note B');
    const title = await startCard();
    fireEvent.change(title, { target: { value: 'Live tagged' } });
    fireEvent.keyDown(title, { key: 'Enter', metaKey: true });
    await waitFor(() => expect(createCard).toHaveBeenCalledWith({ notebookId, folder: `${root}/inbox`, tags: ['t'], title: 'Live tagged', body: '' }));
  });

  it('is not offered for a read-only compilation', async () => {
    openPage(compilationsRoute(notebookId, READING), { files: [box], readOnly: true });
    await row('Note B');
    expect(within(await column()).queryByRole('button', { name: ADD })).toBeNull();
  });
});

describe("a note row's ⋯ 接續這張卡 in the contents column", () => {
  const continueFrom = async (title: string) => {
    openMenu(within(await column()).getByRole('button', { name: `More actions: ${title}` }));
    return screen.findByRole('menuitem', { name: /Continue this card/ });
  };

  it.each([['book', 'book'], ['卡片盒', 'small'], ['board', 'board']] as const)('writes a card right after the note in the %s display, its body starting with the link, and opens it in the note panel', async (_, view) => {
    openPage(compilationsRoute(notebookId, READING), { files: [{ ...book, view }] });
    await row('Note B');
    fireEvent.click(await continueFrom('Note A'));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(createCard).toHaveBeenCalledExactlyOnceWith({ notebookId, folder: `${root}/inbox`, tags: [], title: 'Untitled', body: expect.stringMatching(/^Continues: \[Note A\]\(\.\.\/alpha\/a\.md\)/) });
    const items = written().items!;
    expect(items.map(entry => entry.kind === 'note' ? entry.path : entry.id)).toEqual(['heading', noteA.path, `${root}/inbox/20261130153010.md`, noteB.path]);
    await waitFor(() => expect(query().note).toBe(`${root}/inbox/20261130153010.md`));
    expect(await screen.findByRole('complementary', { name: 'Note panel' })).toBeInTheDocument();
  });

  it('is offered on note rows of a writable custom compilation only: not on a chapter heading, a read-only or a dynamic compilation', async () => {
    openPage(compilationsRoute(notebookId, READING));
    await row('Note B');
    expect(within(await column()).getByRole('button', { name: 'More actions: Note B' })).toBeInTheDocument();
    expect(within(await column()).queryByRole('button', { name: 'More actions: Chapter' })).toBeNull();
    cleanup();
    openPage(compilationsRoute(notebookId, READING), { readOnly: true });
    await row('Note B');
    expect(within(await column()).queryByRole('button', { name: /More actions/ })).toBeNull();
    cleanup();
    openPage(compilationsRoute(notebookId, READING), { files: [tagged] });
    await row('Note B');
    expect(within(await column()).queryByRole('button', { name: /More actions/ })).toBeNull();
  });

  it('refuses with the reason where new notes start live, writing nothing', async () => {
    openPage(compilationsRoute(notebookId, READING), { live: true });
    await row('Note B');
    const choice = await continueFrom('Note A');
    expect(choice).toHaveAttribute('aria-disabled', 'true');
    expect(choice).toHaveTextContent('In this repository a new card has no path until it is checked in');
    fireEvent.click(choice);
    expect(createCard).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });
});

describe('a row of the contents column goes to its item in the display', () => {
  it('scrolls the book to its book section', async () => {
    const scrollTo = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: scrollTo });
    onTestFinished(() => void delete (HTMLElement.prototype as Partial<HTMLElement>).scrollTo);
    openPage(compilationsRoute(notebookId, READING));
    await screen.findByText('Body: Note B');
    fireEvent.click(await row('Note B'));
    await waitFor(() => expect(scrollTo).toHaveBeenCalled());
    expect(scrollTo.mock.contexts.at(-1)).toHaveClass('compilation-book');
  });

  it('keeps the book section at the top while the sections above it settle their height, so the first jump lands', async () => {
    const scrollTo = vi.fn<(options: ScrollToOptions) => void>();
    Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: scrollTo });
    onTestFinished(() => void delete (HTMLElement.prototype as Partial<HTMLElement>).scrollTo);
    openPage(compilationsRoute(notebookId, READING));
    await screen.findByText('Body: Note B');
    // The resize observers the jump makes, to report the sections above settling.
    const made: ResizeObserverCallback[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: ResizeObserverCallback) {
          made.push(callback);
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    const heading = document.querySelector<HTMLElement>('[data-book-anchor="chapter:b"]')!;
    let at = 900;
    heading.getBoundingClientRect = () => ({ top: at, bottom: at + 20, left: 0, right: 0, width: 0, height: 20, x: 0, y: at, toJSON: () => ({}) });
    fireEvent.click(await row('Note B'));
    await waitFor(() => expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 900 })));
    // The glide ends; the sections above it then settle shorter.
    fireEvent(document.querySelector('.compilation-book')!, new Event('scrollend'));
    at = 550;
    act(() => made.forEach(callback => callback([], {} as ResizeObserver)));
    expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ top: 550 }));
  });

  it('centres and selects the card on a board', async () => {
    openPage(compilationsRoute(notebookId, READING), { files: [{ ...book, view: 'board' }] });
    await waitFor(() => expect(document.querySelector('[data-board-card="b"]')).not.toBeNull());
    fireEvent.click(await row('Note B'));
    await waitFor(() => expect(document.querySelector('[data-board-card="b"]')).toHaveAttribute('data-selected', 'true'));
  });

  it('scrolls the lane to its card', async () => {
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scrollIntoView });
    onTestFinished(() => void delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView);
    openPage(compilationsRoute(notebookId, READING), { files: [{ ...book, view: 'small' }] });
    await screen.findByText('Body: Note B');
    fireEvent.click(await row('Note B'));
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalled());
    expect(scrollIntoView.mock.contexts.at(-1)).toHaveAttribute('data-screen-item', 'b');
  });

  it('scrolls the book to a folder item’s chapter and stays on the 合輯 page', async () => {
    const scrollTo = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: scrollTo });
    onTestFinished(() => void delete (HTMLElement.prototype as Partial<HTMLElement>).scrollTo);
    const folder: CompilationRow = { ...book, items: [{ id: 'folder', kind: 'folder', notebookId, path: `${root}/alpha` }] };
    const route = compilationsRoute(notebookId, READING);
    openPage(route, { files: [folder] });
    fireEvent.click(await row('alpha'));
    await waitFor(() => expect(scrollTo).toHaveBeenCalled());
    expect(scrollTo.mock.contexts.at(-1)).toHaveClass('compilation-book');
    expect(address()).toBe(route);
  });
});

describe('the display area', () => {
  it('writes the default display of a writable compilation from the Select, the address unchanged', async () => {
    openPage(compilationsRoute(notebookId, READING));
    await screen.findByText('Body: Note A');
    await chooseDisplay('Reading', 'Whiteboard');
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(written().arrangement).toBe('board');
    expect(query().display).toBeNull();
  });

  it('shows a read-only compilation in the display the Select chose for this visit (display=), writing nothing', async () => {
    openPage(compilationsRoute(notebookId, READING), { readOnly: true });
    await screen.findByText('Body: Note A');
    await chooseDisplay('Reading', 'Cards · Small');
    await waitFor(() => expect(query().display).toBe('small'));
    expect(at.type).toBe('REPLACE');
    await waitFor(() => expect(document.querySelector('.compilation-view')).toHaveAttribute('data-arrangement', 'small'));
    expect(save).not.toHaveBeenCalled();
  });

  it('draws the display the address asks for, any of them, without writing it', async () => {
    openPage(compilationsRoute(notebookId, READING, { display: 'medium' }));
    await waitFor(() => expect(document.querySelector('.compilation-view')).toHaveAttribute('data-arrangement', 'medium'));
    expect(screen.getByRole('combobox', { name: 'Display: Reading' })).toHaveTextContent('Cards · Medium');
    expect(save).not.toHaveBeenCalled();
  });

  it('expands a compilation item of the open compilation (level 0) as a chapter of its items', async () => {
    const inner: CompilationRow = { id: 'inner', path: INNER, notebookId, name: 'Inner', kind: 'custom', view: 'book', items: [item('c', noteC)] };
    const outer: CompilationRow = { ...book, items: [{ id: 'nested', kind: 'note', notebookId, path: INNER }, item('a', noteA)] };
    openPage(compilationsRoute(notebookId, READING), { files: [outer, inner] });
    expect(await screen.findByText('Body: Note C')).toBeInTheDocument();
    expect(await row('Inner')).toBeInTheDocument();
  });
});

describe('the note panel', () => {
  it('opens a board card in the note panel (note=), whose 開進 Focus hands the note to the Notes page', async () => {
    openPage(compilationsRoute(notebookId, READING), { files: [{ ...book, view: 'board' }] });
    await waitFor(() => expect(document.querySelector('[data-board-card="a"] .board-card-excerpt')).toHaveTextContent('Body: Note A'));
    fireEvent.click(document.querySelector<HTMLElement>('[data-board-card="a"]')!);
    const panel = await screen.findByRole('complementary', { name: 'Note panel' });
    expect(query().note).toBe(noteA.path);
    expect(at.type).toBe('PUSH');
    expect(within(panel).getByRole('textbox', { name: `Editor ${noteA.path}` })).toBeInTheDocument();
    const focus = within(panel).getByRole('button', { name: 'Open in Focus' });
    await waitFor(() => expect(focus).toBeEnabled());
    fireEvent.click(focus);
    expect(sidePanel.openInFocus).toHaveBeenCalledWith(expect.objectContaining({ path: noteA.path }));
  });

  it('opens a lane card in the note panel too', async () => {
    openPage(compilationsRoute(notebookId, READING), { files: [{ ...book, view: 'small' }] });
    const title = await waitFor(() => {
      const found = document.querySelector<HTMLElement>('[data-screen-item="b"] .screen-card-title');
      expect(found).not.toBeNull();
      return found!;
    });
    fireEvent.click(title);
    await screen.findByRole('complementary', { name: 'Note panel' });
    expect(query().note).toBe(noteB.path);
    expect(onOpenNote).not.toHaveBeenCalled();
  });

  it('opens a link followed in a book section in the note panel, and a link in the panel replaces its note', async () => {
    openPage(compilationsRoute(notebookId, READING));
    await screen.findByText('Body: Note A');
    const section = document.querySelector<HTMLElement>('.compilation-book')!;
    let taken = false;
    act(() => void (taken = openInNotePanel(section, noteC)));
    expect(taken).toBe(true);
    const panel = await screen.findByRole('complementary', { name: 'Note panel' });
    expect(query().note).toBe(noteC.path);
    act(() => void openInNotePanel(within(panel).getByRole('textbox'), noteB));
    await waitFor(() => expect(query().note).toBe(noteB.path));
    // Outside the 合輯 page's display a link is left to the page that followed it.
    expect(openInNotePanel(document.body, noteA)).toBe(false);
  });
});

describe('a tablet', () => {
  const contentsButton = () => within(document.querySelector<HTMLElement>('.screen-lane-heading')!).getByRole('button', { name: 'Show contents' });
  const drawer = () => screen.queryByRole('dialog', { name: 'Compilation column' });

  it("keeps the column as a drawer opened from the header's 目錄 button; a row closes it, and so does choosing a compilation", async () => {
    viewport(1024);
    const scrollTo = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: scrollTo });
    onTestFinished(() => void delete (HTMLElement.prototype as Partial<HTMLElement>).scrollTo);
    openPage(compilationsRoute(notebookId, READING));
    await screen.findByText('Body: Note B');
    expect(screen.queryByRole('complementary', { name: 'Compilation column' })).toBeNull();
    expect(drawer()).toBeNull();
    expect(screen.queryByRole('button', { name: /(Collapse|Expand) sidebar/ })).toBeNull();
    fireEvent.click(contentsButton());
    expect(shownStage()).toEqual(['contents']);
    expect(within(drawer()!).getByRole('searchbox', { name: 'Search contents' })).toHaveFocus();
    fireEvent.click(within(drawer()!).getByRole('button', { name: 'Note B' }));
    await waitFor(() => expect(drawer()).toBeNull());
    await waitFor(() => expect(scrollTo).toHaveBeenCalled());
    fireEvent.click(contentsButton());
    toList();
    expect(shownStage()).toEqual(['list']);
    expect(drawer()).not.toBeNull();
    fireEvent.click(within(stage('list')).getByRole('button', { name: 'Other' }));
    await waitFor(() => expect(query().compilation).toBe(OTHER));
    expect(drawer()).toBeNull();
    expect(shownStage()).toEqual(['contents']);
  });

  it('closes the drawer with ✕, Escape and ⌘\\, the focus back on 目錄, and leaves what is remembered of the collapse', async () => {
    viewport(1024);
    localStorage.setItem(COMPILATION_COLUMNS_STORAGE_KEY, JSON.stringify({ stage: 'contents', collapsed: true }));
    openPage(compilationsRoute(notebookId, READING));
    await screen.findByText('Body: Note B');
    const backslash = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: '\\', code: 'Backslash', ctrlKey: true });
    fireEvent.click(contentsButton());
    fireEvent.click(within(stage('contents')).getByRole('button', { name: 'Close contents' }));
    expect(drawer()).toBeNull();
    expect(contentsButton()).toHaveFocus();
    backslash();
    expect(drawer()).not.toBeNull();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(drawer()).toBeNull();
    backslash();
    backslash();
    expect(drawer()).toBeNull();
    expect(stored()).toEqual({ stage: 'contents', collapsed: true });
  });

  it('lays the note panel over the display below its header, whose Select, ⋯ and ✕ stay reachable', async () => {
    viewport(1024);
    // The display frame starts 10px down the page; its header ends 70px down.
    const rect = (top: number, bottom: number) => ({ top, bottom, left: 0, right: 1024, width: 1024, height: bottom - top, x: 0, y: top, toJSON: () => ({}) });
    const original = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function(this: Element) {
      if (this.classList.contains('board-with-panel')) return rect(10, 760);
      if (this.classList.contains('screen-lane-header')) return rect(10, 70);
      return original.call(this);
    };
    onTestFinished(() => void (Element.prototype.getBoundingClientRect = original));
    openPage(compilationsRoute(notebookId, READING), { files: [{ ...book, view: 'board' }] });
    await waitFor(() => expect(document.querySelector('[data-board-card="a"] .board-card-excerpt')).toHaveTextContent('Body: Note A'));
    fireEvent.click(document.querySelector<HTMLElement>('[data-board-card="a"]')!);
    await screen.findByRole('complementary', { name: 'Note panel' });
    await waitFor(() => expect(document.querySelector<HTMLElement>('.board-with-panel')!.style.getPropertyValue('--note-panel-top')).toBe('60px'));
  });
});

it('leaves a compilation that no longer exists by ✕ where no sidebar stands, to the overview with its notebook switcher', async () => {
  viewport(900);
  openPage(compilationsRoute(notebookId, `${root}/gone.compilation.yml`));
  expect(await screen.findByText('This compilation no longer exists.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Back to compilations' }));
  expect(await screen.findByRole('combobox', { name: 'Notebooks' })).toBeInTheDocument();
  expect(query().compilation).toBeNull();
});

it('has no chevron on an open notebook with nothing to unfold', async () => {
  openPage(compilationsRoute(notebookId), { files: [] });
  await waitFor(() => expect(document.querySelector('.sidebar-notebook-group .nav-tree-entry')).toBeInTheDocument());
  await waitFor(() => expect(document.querySelector('.sidebar-notebook-group [aria-expanded]')).toBeNull());
  cleanup();
  openPage(compilationsRoute(notebookId));
  await waitFor(() => expect(document.querySelector('.sidebar-notebook-group [aria-expanded]')).toBeInTheDocument());
});
