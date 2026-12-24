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
import { BROWSE_COLUMNS_STORAGE_KEY, type BrowsePresentation, notesStageAvailable } from '../lib/browse-columns.js';
import { listFacets } from '../lib/list-facets.js';
import { browseColumnCommands, useBrowseColumns } from '../app/useBrowseColumns.js';
import { BrowseColumns, LIST_COLUMN_ID, SIDEBAR_ID } from './BrowseColumns.js';
import { NotebookColumn } from './NotebookColumn.js';
import { NotebookTree } from './NotebookTree.js';
import { NoteListColumn } from './NoteListColumn.js';
import { ListFilterButtons } from './ListFilterButtons.js';
import { BACK_HOLD_MS } from './NoteListColumn.js';
import { FoldedNoteDots } from './FoldedNoteDots.js';
import { NOTE_MOVE_DRAG_TYPE } from '../lib/note-drag.js';
import { TOUCH_NOTE_OVER } from '../lib/touch-note-drag.js';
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
  vi.useRealTimers();
});

function controls(value: Partial<ListFilters> = {}): FilterControls {
  return { value: { kind: 'note', notebookId: 'life', folders: [], descendants: true, tags: [], tagMode: 'any', q: '', status: null, showHidden: false, ...value }, neighbors: false, notebooks, folders, tags: ['work'], statuses: ['todo', 'done'], count: 7, onChange: () => {}, allNotebooks: false, onAllNotebooksChange: () => {}, onClear: () => {} };
}

interface PageProps {
  presentation?: BrowsePresentation;
  /** The note the Focus shows, if any. */
  note?: string;
  notebookId?: string;
  folder?: string | null;
  /** The board folded into the list column beside the Focus. */
  boardFolded?: boolean;
}

const listNote = { notebookId: 'life', path: 'notes/life/a.md', title: 'Note A', tags: [], metadata: {}, status: 'todo' };

/** The Notes page as the app composes it, with the sidebar's real state, under the header's toggle left of the logo. */
function Page({ presentation = 'list', note, notebookId: initialNotebook = 'life', folder: initialFolder = null, boardFolded = false }: PageProps) {
  const focusOpen = Boolean(note);
  const columns = useBrowseColumns({ available: notesStageAvailable({ presentation, focusOpen, boardFolded }) });
  const [chosenNotebook, setNotebook] = useState<string>();
  const [chosenFolder, setFolder] = useState<string | null>();
  const notebookId = chosenNotebook ?? initialNotebook;
  const folder = chosenFolder === undefined ? initialFolder : chosenFolder;
  const [folded, setFolded] = useState(false);
  const notebook = notebooks.find(nb => nb.id === notebookId)!;
  const filters = controls({ notebookId, folders: folder ? [`${notebook.root}/${folder}`] : [] });
  const choose = () => columns.showStage('notes');
  return (
    <>
      <header>
        <button type='button' data-sidebar-toggle='' aria-controls={SIDEBAR_ID} aria-expanded={!columns.collapsed} onClick={columns.toggleSidebar}>{columns.collapsed ? 'Expand sidebar' : 'Collapse sidebar'}</button>
      </header>
      <BrowseColumns
        collapsed={columns.collapsed}
        available={columns.available}
        stage={columns.stage}
        peeking={columns.peeking}
        presentation={presentation}
        focusOpen={focusOpen}
        fold={<button type='button' data-board-fold=''>Open in Focus</button>}
        sidebar={
          <NotebookColumn
            columnId={SIDEBAR_ID}
            foldersHidden={columns.stage === 'notes'}
            onChoose={choose}
            notebooks={notebooks}
            selectedNotebookId={notebookId}
            onSelectNotebook={setNotebook}
            counts={{ life: 7, work: 1 }}
            current={
              <NotebookTree
                notebook={notebook}
                filters={filters}
                facets={facets}
                folders={folders}
                foldersLoading={false}
                foldersWritable
                selectedFolder={folder}
                onSelectFolder={setFolder}
                onChoose={choose}
                onManageFiles={() => {}}
                expanded={!folded}
                onToggleExpanded={() => setFolded(value => !value)}
              />
            }
            query=''
            onQueryChange={columns.queryEntered}
          />
        }
        list={
          <NoteListColumn notebookTitle={notebook.title} path={folder ? [folder] : []} count={folder ? 2 : 7} presentation={presentation} onPresentationChange={() => {}} back={columns.available ? { onBack: () => columns.showStage('folders'), onDragHold: columns.peekFolders } : undefined} chips={<ListFilterButtons filters={filters} counts={listFacets(filters, facets)} notebookId={notebookId} sortField='updated' sortOrder='desc' onSortChange={() => {}} sortable showHidden={false} hiddenNoteCount={1} onShowHiddenChange={() => {}} />} expandBoard={boardFolded && presentation === 'kanban' ? { onExpand: () => {} } : undefined}>
            <ul>
              <li tabIndex={0} draggable aria-current={note === 'a' ? 'true' : undefined}>Note A</li>
              <li aria-current={note === 'b' ? 'true' : undefined}>Note B</li>
            </ul>
          </NoteListColumn>
        }
        note={note ? <article tabIndex={0}>{'Note '}{note}</article> : <p>No note open</p>}
        restore={<FoldedNoteDots notes={[listNote as never]} openPath={null} onOpenNote={() => {}} />}
      />
    </>
  );
}

const App = (props: PageProps) => (
  <I18nProvider>
    <Page {...props} />
  </I18nProvider>
);

const sidebarColumn = () => document.getElementById(SIDEBAR_ID)!;
const listColumn = () => document.getElementById(LIST_COLUMN_ID)!;
const root = () => document.querySelector('.browse-columns')!;
const inReach = (element: Element) => !element.closest('[hidden], [inert]');
const back = () => screen.getByRole('button', { name: /^Back to folders/ });
const folderRow = (name: RegExp) => within(sidebarColumn()).getByRole('button', { name });
const stored = () => JSON.parse(window.localStorage.getItem(BROWSE_COLUMNS_STORAGE_KEY) ?? 'null') as unknown;
/** Presses `element` as a person does: the keyboard goes to it first. */
const press = (element: HTMLElement) => {
  act(() => element.focus());
  fireEvent.click(element);
};

describe('the one sidebar', () => {
  it('keeps the sidebar, its search and the note list the same elements when a note opens, closes, and the folder or notebook changes', () => {
    const { rerender } = render(<App />);
    const first = [sidebarColumn(), listColumn(), screen.getByRole('searchbox')];
    const states: PageProps[] = [{ note: 'a' }, {}, { note: 'b', folder: 'projects' }, { note: 'b', notebookId: 'work' }];
    for (const state of states) {
      rerender(<App {...state} />);
      expect([sidebarColumn(), listColumn(), screen.getByRole('searchbox')]).toEqual(first);
    }
  });

  it('shows the folders beside the table, which has no way back to show', () => {
    render(<App />);
    expect(root()).toHaveAttribute('data-stage', 'folders');
    expect(inReach(folderRow(/^projects/))).toBe(true);
    expect(inReach(listColumn())).toBe(true);
    expect(screen.queryByRole('button', { name: /^Back to folders/ })).not.toBeInTheDocument();
    expect(within(listColumn()).getByRole('heading', { level: 2 })).toHaveTextContent('Life');
    expect(document.querySelector('.browse-column-note')).toHaveAttribute('hidden');
  });

  it('shows the note list beside a note, one back button in its header showing the folder and the count', () => {
    render(<App note='a' folder='projects' />);
    expect(root()).toHaveAttribute('data-stage', 'notes');
    expect(inReach(listColumn())).toBe(true);
    expect(sidebarColumn().querySelector('.browse-stage-folders')).toHaveAttribute('inert');
    expect(inReach(screen.getByRole('searchbox'))).toBe(true);
    expect(back()).toHaveTextContent('projects');
    expect(back()).not.toHaveTextContent('Life');
    expect(back()).toHaveTextContent('2 notes');
    expect(back()).toHaveAccessibleName('Back to folders: Life › projects');
  });

  it('has no fold button in the list header and no rail', () => {
    render(<App note='a' />);
    expect(within(listColumn()).queryByRole('button', { name: /note list$/i })).not.toBeInTheDocument();
    expect(document.querySelector('.browse-rail')).toBeNull();
  });

  it('goes back to the folders, the keyboard on the chosen folder, and on to the list when one is chosen, even the one already chosen', () => {
    render(<App note='a' folder='projects' />);
    press(back());
    expect(root()).toHaveAttribute('data-stage', 'folders');
    expect(listColumn()).toHaveAttribute('inert');
    expect(document.activeElement).toBe(folderRow(/^projects/));
    press(folderRow(/^projects/));
    expect(root()).toHaveAttribute('data-stage', 'notes');
    expect(document.activeElement).toBe(back());
    // The open notebook's own row, then another notebook's.
    press(back());
    press(folderRow(/^Life/));
    expect(root()).toHaveAttribute('data-stage', 'notes');
    press(back());
    press(folderRow(/^Work/));
    expect(root()).toHaveAttribute('data-stage', 'notes');
  });

  it('gives the keyboard to the search when the chosen folder is out of the tree', () => {
    render(<App note='a' folder='projects' />);
    press(back());
    fireEvent.click(sidebarColumn().querySelector('.nav-tree-chevron')!);
    // Unfolding and folding do not switch.
    expect(root()).toHaveAttribute('data-stage', 'folders');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'ca' } });
    press(back());
    expect(document.activeElement).toBe(screen.getByRole('searchbox'));
  });

  it('turns to the note list as something is typed in the search, the cursor staying there', () => {
    render(<App note='a' />);
    press(back());
    const field = screen.getByRole('searchbox');
    act(() => field.focus());
    fireEvent.change(field, { target: { value: 'ca' } });
    expect(root()).toHaveAttribute('data-stage', 'notes');
    expect(document.activeElement).toBe(field);
  });
});

describe('collapsing the sidebar', () => {
  it("hides it whole, keeping the status dots at the note's left edge without a button of their own, and the keyboard on the header's button", () => {
    render(<App note='a' />);
    act(() => back().focus());
    fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    expect(inReach(sidebarColumn())).toBe(false);
    expect(inReach(listColumn())).toBe(false);
    const toggle = screen.getByRole('button', { name: 'Expand sidebar' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(document.activeElement).toBe(toggle);
    const strip = document.querySelector<HTMLElement>('.browse-column-restore')!;
    expect(strip.closest('.browse-column-note')).not.toBeNull();
    expect(within(strip).getAllByRole('button').map(button => button.getAttribute('aria-label'))).toEqual(['Note A']);
  });

  it('gives the keyboard from a status dot to the back button when the sidebar opens again', () => {
    window.localStorage.setItem(BROWSE_COLUMNS_STORAGE_KEY, '{"stage":"notes","collapsed":true}');
    render(<App note='a' />);
    act(() => document.querySelector<HTMLElement>('.browse-folded-note')!.focus());
    fireEvent.click(screen.getByRole('button', { name: 'Expand sidebar' }));
    expect(document.querySelector('.browse-column-restore')).toBeNull();
    expect(document.activeElement).toBe(back());
  });

  it('keeps the table in reach, with no dots beside it', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    expect(inReach(sidebarColumn())).toBe(false);
    expect(inReach(listColumn())).toBe(true);
    expect(document.querySelector('.browse-column-restore')).toBeNull();
  });

  it('stays collapsed for the next visit in this browser', () => {
    const first = render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    first.unmount();
    render(<App />);
    expect(root()).toHaveAttribute('data-collapsed', 'true');
  });
});

describe('the board', () => {
  it('takes all the room beside the sidebar when no note is open', () => {
    render(<App presentation='kanban' />);
    expect(root()).toHaveAttribute('data-stage', 'folders');
    expect(inReach(listColumn())).toBe(true);
    expect(listColumn().parentElement).toHaveAttribute('data-board', 'true');
    expect(listColumn().parentElement).not.toHaveAttribute('data-split');
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
    expect(screen.queryByText('No note open')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Back to folders/ })).not.toBeInTheDocument();
  });

  it('puts the Focus beside the board at full height and remembers the keyboard resize across mounts', () => {
    const { rerender, unmount } = render(<App presentation='kanban' />);
    const board = listColumn();
    rerender(<App note='a' presentation='kanban' />);
    expect(listColumn()).toBe(board);
    const divider = screen.getByRole('separator');
    const focus = screen.getByRole('article');
    expect(root()).toHaveAttribute('data-stage', 'folders');
    expect(screen.queryByRole('button', { name: /^Back to folders/ })).not.toBeInTheDocument();
    expect(board.parentElement).toHaveAttribute('data-split', 'true');
    expect(board.nextElementSibling).toBe(divider);
    expect(divider.nextElementSibling).toContainElement(focus);
    expect(inReach(focus)).toBe(true);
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
    unmount();
    render(<App note='a' presentation='kanban' />);
    expect(screen.getByRole('separator')).toHaveAttribute('aria-valuenow', String(max - 5));
  });

  it('offers to fold the board at the Focus’s top left while they stand side by side, and only then', () => {
    const { rerender } = render(<App presentation='kanban' />);
    expect(screen.queryByRole('button', { name: 'Open in Focus' })).not.toBeInTheDocument();
    rerender(<App note='a' presentation='kanban' />);
    expect(screen.getByRole('button', { name: 'Open in Focus' }).closest('.browse-column-note')).toContainElement(screen.getByRole('article'));
    rerender(<App note='a' presentation='list' />);
    expect(screen.queryByRole('button', { name: 'Open in Focus' })).not.toBeInTheDocument();
  });

  it('folds into the sidebar as its second stage, with its expand button, keeping the same elements', () => {
    const { rerender } = render(<App note='a' presentation='kanban' />);
    const list = listColumn();
    const focus = screen.getByRole('article');
    rerender(<App note='a' presentation='kanban' boardFolded />);
    expect(listColumn()).toBe(list);
    expect(screen.getByRole('article')).toBe(focus);
    expect(list.parentElement).not.toHaveAttribute('data-board');
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open in Focus' })).not.toBeInTheDocument();
    expect(root()).toHaveAttribute('data-stage', 'notes');
    expect(back()).toBeInTheDocument();
    expect(within(list).getByRole('button', { name: 'Expand board' })).toBeInTheDocument();
    // Without a note the board stands alone again.
    rerender(<App presentation='kanban' boardFolded />);
    expect(list.parentElement).toHaveAttribute('data-board', 'true');
    expect(root()).toHaveAttribute('data-stage', 'folders');
  });

  it('drops the board height kept for the old board above the Focus', () => {
    window.localStorage.setItem('github-notes:kanban-board-share', '30');
    render(<App note='a' presentation='kanban' />);
    const divider = screen.getByRole('separator');
    expect(divider).toHaveAttribute('aria-valuenow', '60');
    fireEvent.keyDown(divider, { key: 'ArrowRight' });
    expect(window.localStorage.getItem('github-notes:kanban-board-share')).toBeNull();
    expect(JSON.parse(window.localStorage.getItem('mygitnotes:kanban')!)).toMatchObject({ boardShare: 65 });
  });
});

describe('a note dragged over the back button', () => {
  const drag = { dataTransfer: { types: [NOTE_MOVE_DRAG_TYPE] } };
  const hold = (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms);
    });
  const setup = () => {
    vi.useFakeTimers();
    render(<App note='a' />);
    return within(listColumn()).getByText('Note A');
  };
  const dragEnd = (source: HTMLElement) => fireEvent.dragEnd(source);

  it('shows the folders after a moment, the dragged row staying drawn, and returns to the list when the drag ends', () => {
    const source = setup();
    fireEvent.dragOver(back(), drag);
    hold(BACK_HOLD_MS - 1);
    fireEvent.dragOver(back(), drag);
    expect(root()).toHaveAttribute('data-stage', 'notes');
    hold(1);
    expect(root()).toHaveAttribute('data-stage', 'folders');
    expect(inReach(folderRow(/^projects/))).toBe(true);
    expect(source.isConnected).toBe(true);
    expect(source.closest('[hidden], [inert]')).toBeNull();
    expect(listColumn()).toHaveAttribute('data-peek', 'true');
    dragEnd(source);
    expect(root()).toHaveAttribute('data-stage', 'notes');
    expect(listColumn()).not.toHaveAttribute('data-peek');
    expect(stored()).toBeNull();
  });

  it('does nothing for a drag that leaves before then, or that carries no note to move', () => {
    const source = setup();
    fireEvent.dragOver(back(), drag);
    hold(BACK_HOLD_MS / 2);
    fireEvent.dragLeave(back(), { relatedTarget: null });
    hold(BACK_HOLD_MS);
    fireEvent.dragOver(back(), { dataTransfer: { types: ['text/plain'] } });
    hold(BACK_HOLD_MS);
    fireEvent.dragOver(back(), drag);
    dragEnd(source);
    hold(BACK_HOLD_MS);
    expect(root()).toHaveAttribute('data-stage', 'notes');
  });

  it('takes a note dragged by touch too', () => {
    setup();
    expect(back()).toHaveAttribute('data-note-drop');
    const over = (on: boolean) =>
      act(() => {
        back().dispatchEvent(new CustomEvent(TOUCH_NOTE_OVER, { detail: on }));
      });
    over(true);
    hold(BACK_HOLD_MS / 2);
    over(false);
    hold(BACK_HOLD_MS);
    expect(root()).toHaveAttribute('data-stage', 'notes');
    over(true);
    hold(BACK_HOLD_MS);
    expect(root()).toHaveAttribute('data-stage', 'folders');
    act(() => {
      document.body.dispatchEvent(new Event('touchend', { bubbles: true }));
    });
    expect(root()).toHaveAttribute('data-stage', 'notes');
  });
});

it('runs the sidebar from the keyboard: Mod+\\ collapses it, Mod+Shift+\\ switches its stage', async () => {
  const { KeyboardRoot } = await import('../lib/keyboard/KeyboardDispatcher.js');
  const { useRegisterCommands } = await import('../lib/commands/registry.js');
  const { useTranslation } = await import('../lib/i18n/index.js');
  function Commands({ available }: { available: boolean; }) {
    const columns = useBrowseColumns({ available });
    const { t } = useTranslation();
    useRegisterCommands(browseColumnCommands(columns, t));
    return <output data-collapsed={String(columns.collapsed)} data-stage={columns.stage} />;
  }
  const view = (available: boolean) => (
    <I18nProvider>
      <KeyboardRoot>
        <Commands available={available} />
      </KeyboardRoot>
    </I18nProvider>
  );
  const { rerender } = render(view(true));
  const key = (init: KeyboardEventInit) => {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: '\\', code: 'Backslash', ctrlKey: true, ...init });
    act(() => {
      document.body.dispatchEvent(event);
    });
    return event;
  };
  const state = () => document.querySelector('output')!.dataset;
  expect(key({ shiftKey: true }).defaultPrevented).toBe(true);
  expect(state()).toMatchObject({ stage: 'folders', collapsed: 'false' });
  key({});
  expect(state()).toMatchObject({ collapsed: 'true' });
  // Collapsed, the stage chord opens the sidebar where it was.
  key({ shiftKey: true });
  expect(state()).toMatchObject({ stage: 'folders', collapsed: 'false' });
  key({ shiftKey: true });
  expect(state()).toMatchObject({ stage: 'notes' });
  // Where the list is the main content the chord does nothing, and never falls through to collapsing.
  rerender(view(false));
  expect(key({ shiftKey: true }).defaultPrevented).toBe(false);
  expect(state()).toMatchObject({ collapsed: 'false' });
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
      collapsed={false}
      available
      stage='notes'
      peeking={false}
      presentation='list'
      focusOpen
      fold={null}
      sidebar={<NotebookColumn columnId={SIDEBAR_ID} notebooks={notebooks} selectedNotebookId='life' onSelectNotebook={() => {}} current={<NotebookTree notebook={notebook} filters={filters} facets={facets} folders={folders} foldersLoading={false} foldersWritable selectedFolder={folder} onSelectFolder={setFolder} onManageFiles={() => {}} expanded onToggleExpanded={() => {}} />} query='' onQueryChange={() => {}} />}
      list={
        <NoteListColumn notebookTitle={notebook.title} path={folder ? [folder] : []} count={titles.length} presentation='list' onPresentationChange={() => {}} back={{ onBack: () => {}, onDragHold: () => {} }} chips={null}>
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

    fireEvent.click(within(sidebarColumn()).getByRole('button', { name: /^projects/ }));
    await waitFor(() => expect(path()).toHaveTextContent('projects'));
    expect(within(path()).getByRole('button')).toHaveAccessibleName('Back to folders: Life › projects');
    expect(list.getByText('1 note')).toBeInTheDocument();
    expect(list.getAllByRole('listitem').map(item => item.textContent)).toEqual(['Plan']);
    expect(path()).not.toHaveTextContent('Contents');
    expect(list.queryByRole('navigation', { name: 'Contents' })).not.toBeInTheDocument();
  });
});
