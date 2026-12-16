// @vitest-environment jsdom
import { type ReactNode, useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import type { NotebookFacets } from '@mygitnotes/core/note-query';
import type { CompilationRow } from '@mygitnotes/core/compilation';
import { emptyStudyWorkspace } from '@mygitnotes/core/study';
import { CompilationEditingProvider, useCompilationEditing } from '../lib/compilation-editing.js';
import { setNoteQueryScope } from '../lib/use-note-queries.js';
import type { StudyController } from '../lib/use-study-workspace.js';
import { CompilationBook } from './CompilationBook.js';
import type { FilterControls, ListFilters } from '../lib/filter-controls.js';
import { I18nProvider } from '../lib/i18n/index.js';
import { type BrowseColumnsLayout, type BrowsePresentation } from '../lib/browse-columns.js';
import { listFacets } from '../lib/list-facets.js';
import { useBrowseColumns } from '../app/useBrowseColumns.js';
import { BrowseColumns, LIST_COLUMN_ID, NOTEBOOK_COLUMN_ID } from './BrowseColumns.js';
import { NotebookColumn } from './NotebookColumn.js';
import { NotebookTree } from './NotebookTree.js';
import { NoteListColumn } from './NoteListColumn.js';
import { ListFilterButtons } from './ListFilterButtons.js';
import type { FolderItem } from '../lib/types.js';

vi.mock('../lib/note-editing.js', async importOriginal => ({ ...await importOriginal<typeof import('../lib/note-editing.js')>(), useNoteEditing: () => ({ flushEditors: async () => true, saveEditors: async () => 'saved' as const, refreshNotes: async () => {}, editorProps: () => ({ readOnly: true }) }) }));

const kind = { total: 0, statuses: {}, tags: {} };
const facets: Record<string, NotebookFacets> = { life: { total: 7, hidden: 1, statuses: { todo: 3, done: 4 }, tags: { work: 2 }, directories: {}, outlines: kind, compilations: kind }, work: { total: 1, hidden: 0, statuses: {}, tags: {}, directories: {}, outlines: kind, compilations: kind } };
const notebooks = [{ id: 'life', title: 'Life', root: 'notes/life', statuses: ['todo', 'done'] }, { id: 'work', title: 'Work', root: 'notes/work' }];
const folders: FolderItem[] = [{ notebookId: 'life', path: 'projects', title: 'projects', order: 0 }, { notebookId: 'work', path: 'clients', title: 'clients', order: 0 }];

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem('github-notes:language', 'en');
  window.matchMedia = ((query: string) => ({ matches: false, media: query, onchange: null, addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false })) as typeof window.matchMedia;
  window.innerWidth = 1440;
});
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

function controls(value: Partial<ListFilters> = {}): FilterControls {
  return { value: { kind: 'note', notebookId: 'life', folders: [], descendants: true, tags: [], tagMode: 'any', q: '', status: null, showHidden: false, ...value }, neighbors: false, notebooks, folders, tags: ['work'], statuses: ['todo', 'done'], count: 7, onChange: () => {}, allNotebooks: false, onAllNotebooksChange: () => {}, onClear: () => {} };
}

interface PageProps {
  layout?: BrowseColumnsLayout;
  presentation?: BrowsePresentation;
  /** The note the Focus shows, if any. */
  note?: string;
  notebookId?: string;
  folder?: string | null;
  onToggleNotebooks?: () => void;
  onToggleList?: () => void;
  measure?: (element: HTMLElement | null) => void;
  /** The board folded into the list column beside the Focus. */
  boardFolded?: boolean;
}

/** The Notes page's three columns as the app composes them, under the header's notebooks toggle left of the logo. */
function Page({ layout = { notebooks: 'open', list: true }, presentation = 'list', note, notebookId = 'life', folder = null, onToggleNotebooks = () => {}, onToggleList = () => {}, measure, boardFolded }: PageProps) {
  const notebook = notebooks.find(nb => nb.id === notebookId)!;
  const filters = controls({ notebookId, folders: folder ? [`${notebook.root}/${folder}`] : [] });
  return (
    <I18nProvider>
      <header>
        <button type='button' aria-controls={NOTEBOOK_COLUMN_ID} aria-expanded={layout.notebooks === 'open'} onClick={onToggleNotebooks}>{layout.notebooks === 'open' ? 'Collapse notebooks' : 'Expand notebooks'}</button>
      </header>
      <BrowseColumns
        layout={layout}
        measure={measure}
        presentation={presentation}
        focusOpen={Boolean(note)}
        boardFolded={boardFolded}
        fold={<button type='button'>Open in Focus</button>}
        notebooks={<NotebookColumn mode={layout.notebooks} columnId={NOTEBOOK_COLUMN_ID} notebooks={notebooks} selectedNotebookId={notebookId} onSelectNotebook={() => {}} counts={{ life: 7, work: 1 }} current={<NotebookTree notebook={notebook} filters={filters} facets={facets} folders={folders} foldersLoading={false} foldersWritable selectedFolder={folder} onSelectFolder={() => {}} onManageFiles={() => {}} expanded onToggleExpanded={() => {}} />} query='' onQueryChange={() => {}} onOpenSearch={() => {}} />}
        list={
          <NoteListColumn columnId={LIST_COLUMN_ID} notebookTitle={notebook.title} path={folder ? [folder] : []} count={folder ? 2 : 7} presentation={presentation} onPresentationChange={() => {}} onCollapse={presentation === 'list' || boardFolded ? onToggleList : undefined} chips={<ListFilterButtons filters={filters} counts={listFacets(filters, facets)} notebookId={notebookId} sortField='updated' sortOrder='desc' onSortChange={() => {}} sortable showHidden={false} hiddenNoteCount={1} onShowHiddenChange={() => {}} />}>
            <ul>
              <li aria-current={note === 'a' ? 'true' : undefined}>Note A</li>
              <li aria-current={note === 'b' ? 'true' : undefined}>Note B</li>
            </ul>
          </NoteListColumn>
        }
        note={note ? <article>{'Note '}{note}</article> : <p>No note open</p>}
        restore={<button type='button' data-column-toggle='' aria-controls={LIST_COLUMN_ID} aria-expanded='false' onClick={onToggleList}>Show note list</button>}
      />
    </I18nProvider>
  );
}

const notebooksColumn = () => document.getElementById(NOTEBOOK_COLUMN_ID)!;
const listColumn = () => document.getElementById(LIST_COLUMN_ID)!;

/** A column's chrome: the elements and attributes that make up its structure and styling, without the rows of its lists and tree. */
function chrome(column: HTMLElement): string[] {
  const out: string[] = [];
  const walk = (element: Element, depth: number) => {
    const attributes = [...element.attributes].filter(attribute => !['aria-current', 'aria-pressed', 'aria-selected', 'title', 'value'].includes(attribute.name)).map(attribute => `${attribute.name}=${attribute.value}`).sort();
    out.push(`${'  '.repeat(depth)}${element.tagName.toLowerCase()} ${attributes.join(' ')}`);
    // The rows of the notebooks, the tree, the path's segments and the list are content.
    if (element.matches('[data-browse-content]')) return;
    for (const child of element.children) walk(child, depth + 1);
  };
  walk(column, 0);
  return out;
}

describe('the three columns', () => {
  it('keeps column 1 and column 2 the same elements with the same classes when a note opens, closes, and the folder or notebook changes', () => {
    const { rerender } = render(<Page />);
    const first = { notebooks: notebooksColumn(), list: listColumn(), notebooksChrome: chrome(notebooksColumn()), listChrome: chrome(listColumn()) };
    expect(first.notebooks).toHaveClass('browse-column-notebooks');
    expect(first.list).toHaveClass('browse-column-list');
    const same = () => {
      expect(notebooksColumn()).toBe(first.notebooks);
      expect(listColumn()).toBe(first.list);
      expect(chrome(notebooksColumn())).toEqual(first.notebooksChrome);
      expect(chrome(listColumn())).toEqual(first.listChrome);
    };
    rerender(<Page note='a' />);
    expect(screen.getByText('Note a')).toBeInTheDocument();
    same();
    rerender(<Page />);
    same();
    rerender(<Page note='b' folder='projects' />);
    expect(screen.getByText('Note b')).toBeInTheDocument();
    same();
    rerender(<Page note='b' notebookId='work' />);
    same();
  });

  it('lays out all three columns (A1), the notebooks rail (A2), and the rail beside the note once the list folds too (A3)', () => {
    const { rerender } = render(<Page note='a' />);
    const root = document.querySelector('.browse-columns')!;
    expect(root).toHaveAttribute('data-notebooks', 'open');
    expect(root).toHaveAttribute('data-list', 'open');
    expect(notebooksColumn()).toBeVisible();
    expect(listColumn()).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Show note list' })).not.toBeInTheDocument();
    // The notebooks column's toggle is the header's, not the column's.
    expect(notebooksColumn().querySelector('[data-column-toggle]')).toBeNull();

    rerender(<Page note='a' layout={{ notebooks: 'rail', list: true }} />);
    expect(root).toHaveAttribute('data-notebooks', 'rail');

    rerender(<Page note='a' layout={{ notebooks: 'rail', list: false }} />);
    expect(root).toHaveAttribute('data-notebooks', 'rail');
    expect(root).toHaveAttribute('data-list', 'closed');
    expect(notebooksColumn()).toBeVisible();
    expect(listColumn()).not.toBeVisible();
    expect(screen.getByText('Note a')).toBeVisible();
    // The way back sits left of the note's title.
    expect(screen.getByRole('button', { name: 'Show note list' }).closest('.browse-column-note')).not.toBeNull();
  });

  it('gives the visible list the empty Focus space, retaining the way back when folded', () => {
    const { rerender } = render(<Page />);
    expect(document.querySelector('.browse-column-note')).not.toBeVisible();
    expect(listColumn()).toBeVisible();
    rerender(<Page layout={{ notebooks: 'open', list: false }} />);
    expect(screen.getByRole('button', { name: 'Show note list' })).toBeVisible();
    expect(listColumn()).not.toBeVisible();
  });

  it('gives the board all remaining space when no note is open, even if the List was folded', () => {
    render(<Page presentation='kanban' layout={{ notebooks: 'rail', list: false }} />);
    expect(notebooksColumn()).toBeVisible();
    expect(listColumn()).toBeVisible();
    expect(listColumn().parentElement).toHaveAttribute('data-board', 'true');
    expect(listColumn().parentElement).not.toHaveAttribute('data-split');
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
    expect(screen.queryByText('No note open')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Show note list' })).not.toBeInTheDocument();
  });

  it('puts the Focus beside the board at full height and remembers the keyboard resize across mounts', () => {
    const { rerender, unmount } = render(<Page presentation='kanban' />);
    const board = listColumn();
    rerender(<Page note='a' presentation='kanban' layout={{ notebooks: 'open', list: false }} />);
    expect(listColumn()).toBe(board);
    const divider = screen.getByRole('separator');
    const focus = screen.getByRole('article');
    expect(board.parentElement).toHaveAttribute('data-split', 'true');
    expect(board.nextElementSibling).toBe(divider);
    expect(divider.nextElementSibling).toContainElement(focus);
    expect(focus).toBeVisible();
    expect(divider).toHaveAttribute('aria-orientation', 'vertical');
    expect(divider).toHaveAttribute('aria-valuenow', '60');
    fireEvent.keyDown(divider, { key: 'Home' });
    expect(divider.getAttribute('aria-valuenow')).toBe(divider.getAttribute('aria-valuemin'));
    fireEvent.keyDown(divider, { key: 'ArrowLeft' });
    expect(divider.getAttribute('aria-valuenow')).toBe(divider.getAttribute('aria-valuemin'));
    fireEvent.keyDown(divider, { key: 'End' });
    const max = Number(divider.getAttribute('aria-valuemax'));
    expect(divider).toHaveAttribute('aria-valuenow', String(max));
    fireEvent.keyDown(divider, { key: 'ArrowLeft' });
    expect(divider).toHaveAttribute('aria-valuenow', String(max - 5));
    fireEvent.keyDown(divider, { key: 'ArrowRight' });
    fireEvent.keyDown(divider, { key: 'ArrowLeft' });
    expect(divider).toHaveAttribute('aria-valuenow', String(max - 5));
    expect(screen.queryByRole('button', { name: 'Hide note list' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Show note list' })).not.toBeInTheDocument();
    unmount();
    render(<Page note='a' presentation='kanban' />);
    expect(screen.getByRole('separator')).toHaveAttribute('aria-valuenow', String(max - 5));
  });

  it('offers to fold the board at the Focus’s top left while they stand side by side, and only then', () => {
    const { rerender } = render(<Page presentation='kanban' />);
    expect(screen.queryByRole('button', { name: 'Open in Focus' })).not.toBeInTheDocument();
    rerender(<Page note='a' presentation='kanban' />);
    expect(screen.getByRole('button', { name: 'Open in Focus' }).closest('.browse-column-note')).toContainElement(screen.getByRole('article'));
    rerender(<Page note='a' presentation='list' />);
    expect(screen.queryByRole('button', { name: 'Open in Focus' })).not.toBeInTheDocument();
  });

  it('folds the board into the list column beside the Focus, which then folds and returns as the list does, keeping the same elements', () => {
    const { rerender } = render(<Page note='a' presentation='kanban' />);
    const list = listColumn();
    const focus = screen.getByRole('article');
    rerender(<Page note='a' presentation='kanban' boardFolded />);
    expect(listColumn()).toBe(list);
    expect(screen.getByRole('article')).toBe(focus);
    expect(list.parentElement).not.toHaveAttribute('data-board');
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open in Focus' })).not.toBeInTheDocument();
    expect(list).toBeVisible();
    rerender(<Page note='a' presentation='kanban' boardFolded layout={{ notebooks: 'open', list: false }} />);
    expect(list).not.toBeVisible();
    expect(screen.getByRole('button', { name: 'Show note list' })).toBeVisible();
    // Without a note the board stands alone again, whatever was folded.
    rerender(<Page presentation='kanban' boardFolded layout={{ notebooks: 'open', list: false }} />);
    expect(list).toBeVisible();
    expect(list.parentElement).toHaveAttribute('data-board', 'true');
  });

  it('drops the board height kept for the old board above the Focus', () => {
    window.localStorage.setItem('github-notes:kanban-board-share', '30');
    render(<Page note='a' presentation='kanban' />);
    const divider = screen.getByRole('separator');
    expect(divider).toHaveAttribute('aria-valuenow', '60');
    fireEvent.keyDown(divider, { key: 'ArrowRight' });
    expect(window.localStorage.getItem('github-notes:kanban-board-share')).toBeNull();
    expect(JSON.parse(window.localStorage.getItem('mygitnotes:kanban')!)).toMatchObject({ boardShare: 65 });
  });
});

/** The page with its columns' real state, as the app keeps it. */
function Stateful() {
  const columns = useBrowseColumns({ panes: 1 });
  return <Page note='a' layout={columns.layout} measure={columns.measure} onToggleNotebooks={columns.toggleNotebooks} onToggleList={columns.toggleList} />;
}

describe('folding by hand', () => {
  it('folds the list alone, keeping the keyboard on the toggle that brings it back', () => {
    render(<Stateful />);
    const collapseList = screen.getByRole('button', { name: 'Hide note list' });
    expect(collapseList).toHaveAttribute('aria-expanded', 'true');
    expect(collapseList).toHaveAttribute('aria-controls', LIST_COLUMN_ID);
    collapseList.focus();
    fireEvent.click(collapseList);
    expect(listColumn()).not.toBeVisible();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Show note list' }));

    // Folding the notebooks column to its rail leaves the list folded, and the rail stays beside the note.
    fireEvent.click(screen.getByRole('button', { name: 'Collapse notebooks' }));
    expect(document.querySelector('.browse-columns')).toHaveAttribute('data-notebooks', 'rail');
    expect(notebooksColumn()).toBeVisible();
    expect(listColumn()).not.toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Show note list' }));
    expect(listColumn()).toBeVisible();
    expect(document.querySelector('.browse-columns')).toHaveAttribute('data-notebooks', 'rail');
  });

  it('keeps the folded columns for the next visit in this browser', () => {
    const first = render(<Stateful />);
    fireEvent.click(screen.getByRole('button', { name: 'Collapse notebooks' }));
    expect(document.querySelector('.browse-columns')).toHaveAttribute('data-notebooks', 'rail');
    first.unmount();
    render(<Stateful />);
    expect(document.querySelector('.browse-columns')).toHaveAttribute('data-notebooks', 'rail');
    expect(screen.getByRole('button', { name: 'Expand notebooks' })).toBeInTheDocument();
  });
});

describe('narrow pages', () => {
  it('folds the notebooks column to its rail below 1100px, respects opening it by hand, and opens it again once there is room', () => {
    window.innerWidth = 1000;
    render(<Stateful />);
    expect(document.querySelector('.browse-columns')).toHaveAttribute('data-notebooks', 'rail');
    fireEvent.click(screen.getByRole('button', { name: 'Expand notebooks' }));
    expect(document.querySelector('.browse-columns')).toHaveAttribute('data-notebooks', 'open');
    act(() => {
      window.innerWidth = 1440;
      window.dispatchEvent(new Event('resize'));
    });
    expect(document.querySelector('.browse-columns')).toHaveAttribute('data-notebooks', 'open');
    act(() => {
      window.innerWidth = 1050;
      window.dispatchEvent(new Event('resize'));
    });
    expect(document.querySelector('.browse-columns')).toHaveAttribute('data-notebooks', 'rail');
    // Folding by itself is not the person's choice: on a wide page the column is open again.
    act(() => {
      window.innerWidth = 1440;
      window.dispatchEvent(new Event('resize'));
    });
    expect(document.querySelector('.browse-columns')).toHaveAttribute('data-notebooks', 'open');
    expect(JSON.parse(window.localStorage.getItem('mygitnotes:browse-columns') ?? '{}')).toEqual({ notebooksCollapsed: false, listCollapsed: false });
  });

  it('folds the notebooks column when the panes of a Focus need the room', () => {
    function Panes({ panes }: { panes: number; }) {
      const columns = useBrowseColumns({ panes });
      return <Page note='a' layout={columns.layout} measure={element => columns.measure(element && Object.assign(element, { getBoundingClientRect: () => ({ width: 1391 }) as DOMRect }))} />;
    }
    const { rerender } = render(<Panes panes={1} />);
    expect(document.querySelector('.browse-columns')).toHaveAttribute('data-notebooks', 'open');
    rerender(<Panes panes={2} />);
    expect(document.querySelector('.browse-columns')).toHaveAttribute('data-notebooks', 'rail');
    // The list stays.
    expect(listColumn()).toBeVisible();
  });
});

it('runs the column toggles from the keyboard: Mod+\\ the notebooks column, Mod+Shift+\\ the list', async () => {
  const { KeyboardRoot } = await import('../lib/keyboard/KeyboardDispatcher.js');
  const { useRegisterCommands } = await import('../lib/commands/registry.js');
  const { browseColumnCommands } = await import('../app/useBrowseColumns.js');
  const { useTranslation } = await import('../lib/i18n/index.js');
  function WithKeys() {
    const columns = useBrowseColumns({ panes: 1 });
    const { t } = useTranslation();
    useRegisterCommands(browseColumnCommands(columns, t));
    return <Page note='a' layout={columns.layout} onToggleList={columns.toggleList} onToggleNotebooks={columns.toggleNotebooks} />;
  }
  render(
    <I18nProvider>
      <KeyboardRoot>
        <WithKeys />
      </KeyboardRoot>
    </I18nProvider>,
  );
  const press = (init: KeyboardEventInit) => {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: '\\', code: 'Backslash', ctrlKey: true, ...init });
    act(() => {
      document.body.dispatchEvent(event);
    });
    return event;
  };
  const root = () => document.querySelector('.browse-columns')!;
  expect(press({ shiftKey: true }).defaultPrevented).toBe(true);
  expect(root()).toHaveAttribute('data-list', 'closed');
  expect(root()).toHaveAttribute('data-notebooks', 'open');
  press({ shiftKey: true });
  expect(root()).toHaveAttribute('data-list', 'open');
  press({});
  expect(root()).toHaveAttribute('data-notebooks', 'rail');
  expect(root()).toHaveAttribute('data-list', 'open');
  press({});
  expect(root()).toHaveAttribute('data-notebooks', 'open');
  expect(root()).toHaveAttribute('data-list', 'open');
});

it('names the list toggle as a button with its state', () => {
  const onToggle = vi.fn();
  render(<Page onToggleList={onToggle} />);
  const toggle = screen.getByRole('button', { name: 'Hide note list' });
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  fireEvent.click(toggle);
  expect(onToggle).toHaveBeenCalledOnce();
});

const bookRow: CompilationRow = { id: 'reading', path: 'notes/life/reading.compilation.yml', name: 'Reading', view: 'book', notebookId: 'life', kind: 'custom', items: [{ id: 'item-a', kind: 'note', notebookId: 'life', path: 'notes/life/a.md' }] };
const study: StudyController = { study: emptyStudyWorkspace(), save: async () => false, action: async () => false, reload: async () => {}, loading: false, saving: false, error: '', writable: false };
const folderNotes: Record<string, string[]> = { '': ['Note A', 'Note B'], projects: ['Plan'] };

/** The Notes page as the app composes it, a book open in the active Focus pane, and the tree's folder pick choosing the list. */
function BookPage() {
  const [folder, setFolder] = useState<string | null>(null);
  const notebook = notebooks[0];
  const filters = controls({ folders: folder ? [`${notebook.root}/${folder}`] : [] });
  const titles = folderNotes[folder ?? ''];
  return (
    <BrowseColumns
      layout={{ notebooks: 'open', list: true }}
      presentation='list'
      focusOpen
      fold={null}
      notebooks={<NotebookColumn mode='open' columnId={NOTEBOOK_COLUMN_ID} notebooks={notebooks} selectedNotebookId='life' onSelectNotebook={() => {}} current={<NotebookTree notebook={notebook} filters={filters} facets={facets} folders={folders} foldersLoading={false} foldersWritable selectedFolder={folder} onSelectFolder={setFolder} onManageFiles={() => {}} expanded onToggleExpanded={() => {}} />} query='' onQueryChange={() => {}} onOpenSearch={() => {}} />}
      list={
        <NoteListColumn columnId={LIST_COLUMN_ID} notebookTitle={notebook.title} path={folder ? [folder] : []} count={titles.length} presentation='list' onPresentationChange={() => {}} onCollapse={() => {}} chips={null}>
          <ul aria-label='Notes'>{titles.map(title => <li key={title}>{title}</li>)}</ul>
        </NoteListColumn>
      }
      note={<CompilationBook row={bookRow} nesting={1} study={study} notebooks={notebooks} assets={[]} onOpen={() => {}} disabled={false} readOnly focusPane={{ active: true }} />}
      restore={null}
    />
  );
}

// Owner decisions 9 and 10 (2026-11-30): with the book 類屬立基與同一性 open in a Focus pane, the list column showed 「… › 目錄」 and a folder
// pick never brought the folder's notes back. The list column is always the notes list; the book keeps its contents in its own drawer.
describe('a book open in the active Focus pane', () => {
  const REVISION = 'e'.repeat(40);
  let client: QueryClient;
  beforeEach(() => {
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ revision: REVISION, notes: [{ id: 'a', path: 'notes/life/a.md', notebookId: 'life', title: 'Note A', tags: [], metadata: {}, content: '# Chapter One\n\nBody.' }] })));
    Element.prototype.scrollTo = vi.fn() as unknown as typeof Element.prototype.scrollTo;
    client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
    setNoteQueryScope({ sourceId: 'github:me/notes', revisions: { 'github:me/notes': REVISION }, repositories: {}, drafts: {} });
  });
  afterEach(() => vi.unstubAllGlobals());
  const Editing = ({ children }: { children: ReactNode; }) => <CompilationEditingProvider value={useCompilationEditing()}>{children}</CompilationEditingProvider>;

  it("leaves the list column the notes list with its path and count, and a folder pick lists that folder's notes; never 「… › Contents」", async () => {
    render(
      <QueryClientProvider client={client}>
        <I18nProvider>
          <Editing>
            <BookPage />
          </Editing>
        </I18nProvider>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Chapter One' })).toBeInTheDocument());
    const list = within(listColumn());
    const path = () => list.getByRole('heading', { level: 2 });
    expect(path()).toHaveTextContent('Life');
    expect(path()).not.toHaveTextContent('Contents');
    expect(list.getByText('2 notes')).toBeInTheDocument();
    expect(list.getAllByRole('listitem').map(item => item.textContent)).toEqual(['Note A', 'Note B']);
    expect(list.queryByRole('navigation', { name: 'Contents' })).not.toBeInTheDocument();

    fireEvent.click(within(notebooksColumn()).getByRole('button', { name: /^projects/ }));
    await waitFor(() => expect(path()).toHaveTextContent('Life› projects'));
    expect(list.getByText('1 note')).toBeInTheDocument();
    expect(list.getAllByRole('listitem').map(item => item.textContent)).toEqual(['Plan']);
    expect(path()).not.toHaveTextContent('Contents');
    expect(list.queryByRole('navigation', { name: 'Contents' })).not.toBeInTheDocument();
  });
});
