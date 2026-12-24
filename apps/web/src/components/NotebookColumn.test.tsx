// @vitest-environment jsdom
import { createRef } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import type { NotebookFacets } from '@mygitnotes/core/note-query';
import type { FilterControls, ListFilters } from '../lib/filter-controls.js';
import { I18nProvider } from '../lib/i18n/index.js';
import { WebFeaturesProvider } from '../lib/web-features.js';
import type { FolderItem } from '../lib/types.js';
import { NotebookColumn, type NotebookColumnProps } from './NotebookColumn.js';
import { NotebookTree } from './NotebookTree.js';
import type { NoteSearchHandle } from './note-list-search.js';

const facets: Record<string, NotebookFacets> = { life: { total: 7, hidden: 0, statuses: {}, tags: {}, directories: {}, outlines: { total: 2, statuses: {}, tags: {} }, compilations: { total: 3, statuses: {}, tags: {} } } };
const notebooks = [{ id: 'life', title: 'Life notes', root: 'notes/life' }, { id: 'work', title: 'Work', root: 'notes/work' }, { id: 'thesis', title: 'Thesis', root: 'thesis' }];
const folders: FolderItem[] = [{ notebookId: 'life', path: 'tech', title: 'tech', order: 0 }, { notebookId: 'life', path: 'trpg', title: 'trpg', order: 1 }];

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem('github-notes:language', 'en');
  window.matchMedia = ((query: string) => ({ matches: false, media: query, onchange: null, addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false })) as typeof window.matchMedia;
});
afterEach(cleanup);

function controls(value: Partial<ListFilters> = {}, onChange: FilterControls['onChange'] = () => {}): FilterControls {
  return { value: { kind: 'note', notebookId: 'life', folders: [], descendants: true, tags: [], tagMode: 'any', q: '', status: null, showHidden: false, ...value }, neighbors: false, notebooks, folders, tags: [], statuses: [], count: 7, onChange, allNotebooks: false, onAllNotebooksChange: () => {}, onClear: () => {} };
}

function column(props: Partial<NotebookColumnProps> = {}, filters = controls()) {
  const all: NotebookColumnProps = { columnId: 'browse-sidebar', notebooks, selectedNotebookId: 'life', onSelectNotebook: () => {}, counts: { life: 7, work: 1, thesis: 4 }, current: <NotebookTree notebook={notebooks[0]} filters={filters} facets={facets} folders={folders} foldersLoading={false} foldersWritable selectedFolder={null} onSelectFolder={() => {}} onManageFiles={() => {}} expanded onToggleExpanded={() => {}} />, query: '', onQueryChange: () => {}, ...props };
  return <NotebookColumn {...all} />;
}

const wrap = (node: React.ReactNode, links = false) => (
  <I18nProvider>
    <MemoryRouter>
      <WebFeaturesProvider features={links ? [{ id: 'links', sidebarLinks: () => [{ id: 'docs', label: 'Docs', href: '/docs' }] }] : []}>{node}</WebFeaturesProvider>
    </MemoryRouter>
  </I18nProvider>
);

it('lists every notebook and switches with one click', () => {
  const onSelectNotebook = vi.fn();
  render(wrap(column({ onSelectNotebook })));
  const nav = screen.getByRole('navigation', { name: 'Notebooks' });
  expect(within(nav).getByRole('button', { name: /Work/ })).toBeInTheDocument();
  expect(within(nav).getByRole('button', { name: /Thesis/ })).toBeInTheDocument();
  fireEvent.click(within(nav).getByRole('button', { name: /Thesis/ }));
  expect(onSelectNotebook).toHaveBeenCalledWith('thesis');
});

// Compilations are listed on the 合輯 page, outlines there as books (slice 27): the notebook has neither row.
it("opens the current notebook into its folders, in the notebook's place, with no Outlines or Compilations row", () => {
  render(wrap(column({}, controls({}))));
  const rows = [...screen.getByRole('navigation', { name: 'Notebooks' }).querySelectorAll('.nav-tree-entry, .browse-notebook-row')].map(row => row.textContent?.replace(/\d+$/, '').trim());
  expect(rows).toEqual(['Life notes', 'tech', 'trpg', 'Work', 'Thesis']);
  expect(screen.queryByRole('button', { name: /Compilations/ })).toBeNull();
  expect(screen.queryByRole('button', { name: /Outlines/ })).toBeNull();
});

it("groups the notebooks under each repository's title when there are several", () => {
  render(wrap(column({ groups: [{ label: 'Personal', notebooks: ['life', 'thesis'] }, { label: 'Company', notebooks: ['work'] }] })));
  const headings = screen.getAllByRole('heading', { level: 3 }).map(heading => heading.textContent);
  expect(headings).toEqual(['Personal', 'Company']);
  const company = screen.getByRole('group', { name: 'Company' });
  expect(within(company).getByRole('button', { name: /Work/ })).toBeInTheDocument();
  expect(within(screen.getByRole('group', { name: 'Personal' })).getByRole('button', { name: /Thesis/ })).toBeInTheDocument();
});

it('marks a notebook its repository cannot serve', () => {
  render(wrap(column({ unavailableNotebooks: ['work'] })));
  expect(screen.getByRole('button', { name: /Work · Unavailable/ })).toBeInTheDocument();
});

it('searches the notes from its top, where Mod+K reaches the field', () => {
  const onQueryChange = vi.fn();
  const searchRef = createRef<NoteSearchHandle>();
  render(wrap(column({ onQueryChange, searchRef })));
  const field = screen.getByRole('searchbox', { name: /Search notes/ });
  fireEvent.change(field, { target: { value: 'casper' } });
  expect(onQueryChange).toHaveBeenCalledWith('casper');
  expect(screen.getByText('Ctrl+K')).toBeInTheDocument();
  act(() => searchRef.current?.focus());
  expect(document.activeElement).toBe(field);
});

it("puts an edition's links at its foot", () => {
  render(wrap(column(), true));
  const links = screen.getByRole('navigation', { name: 'Links' });
  expect(links.closest('.browse-notebooks-footer')).not.toBeNull();
  expect(within(links).getByRole('link', { name: 'Docs' })).toHaveAttribute('href', '/docs');
});

// The sidebar shows the folders or the note list; the search above them stays in both.
it('takes the notebooks out of reach while the note list covers them, keeping the search and the tree mounted', () => {
  const { rerender } = render(wrap(column()));
  const row = screen.getByRole('button', { name: /^tech/ });
  rerender(wrap(column({ foldersHidden: true })));
  expect(row.closest('[inert]')).not.toBeNull();
  expect(screen.getByRole('searchbox').closest('[inert]')).toBeNull();
  rerender(wrap(column()));
  expect(screen.getByRole('button', { name: /^tech/ })).toBe(row);
  expect(row.closest('[inert]')).toBeNull();
});

it('reports a notebook chosen from its row, the open one included, but not a folder unfolding', () => {
  const onChoose = vi.fn();
  const onSelectFolder = vi.fn();
  const tree = <NotebookTree notebook={notebooks[0]} filters={controls()} facets={facets} folders={[...folders, { notebookId: 'life', path: 'tech/web', title: 'web', order: 0 }]} foldersLoading={false} foldersWritable selectedFolder={null} onSelectFolder={onSelectFolder} onChoose={onChoose} onManageFiles={() => {}} expanded onToggleExpanded={() => {}} />;
  render(wrap(column({ current: tree, onChoose })));
  fireEvent.click(screen.getByRole('button', { name: /^Thesis/ }));
  expect(onChoose).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: /^Life notes/ }));
  expect(onChoose).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole('button', { name: /^tech/ }));
  expect(onChoose).toHaveBeenCalledTimes(3);
  expect(onSelectFolder).toHaveBeenLastCalledWith('tech');
  for (const chevron of document.querySelectorAll('.nav-tree-chevron')) fireEvent.click(chevron);
  expect(onChoose).toHaveBeenCalledTimes(3);
});

const marked = [{ id: 'life', title: 'Life notes', root: 'notes/life', icon: 'leaf', color: 'green' as const }, { id: 'work', title: 'Work', root: 'notes/work', color: 'red' as const }, { id: 'thesis', title: 'Thesis', root: 'thesis' }];
const hoverTip = async (element: Element) => {
  fireEvent.pointerEnter(element, { pointerType: 'mouse' });
  return screen.findByRole('tooltip', {}, { timeout: 2000 });
};

it('draws the mark in place of the book on a notebook row, and keeps the book where a notebook has none', () => {
  render(wrap(column({ notebooks: marked })));
  const work = screen.getByRole('button', { name: /Work/ });
  expect(work.querySelector('.notebook-mark')).toHaveAttribute('data-size', 'row');
  expect(work.querySelector('svg.lucide-book-open')).toBeNull();
  const thesis = screen.getByRole('button', { name: /Thesis/ });
  expect(thesis.querySelector('.notebook-mark')).toBeNull();
  expect(thesis.querySelector('svg')).not.toBeNull();
});

it('names a notebook row in a tooltip instead of a native title', async () => {
  render(wrap(column({ notebooks: marked })));
  const thesis = screen.getByRole('button', { name: /Thesis/ });
  expect(thesis).not.toHaveAttribute('title');
  expect(await hoverTip(thesis)).toHaveTextContent('Thesis4');
});

it("opens a notebook's context menu from its row", () => {
  const onNotebookContextMenu = vi.fn();
  render(wrap(column({ onNotebookContextMenu })));
  fireEvent.contextMenu(screen.getByRole('button', { name: /Thesis/ }));
  expect(onNotebookContextMenu).toHaveBeenLastCalledWith(expect.anything(), 'thesis');
});

it("draws the open notebook's mark on its row, names its rows by tooltip, and opens its context menu", async () => {
  const onContextMenu = vi.fn();
  render(wrap(<NotebookTree notebook={marked[1]} filters={controls()} facets={facets} folders={folders.map(folder => ({ ...folder, notebookId: 'work' }))} foldersLoading={false} foldersWritable selectedFolder={null} onSelectFolder={() => {}} onManageFiles={() => {}} expanded onToggleExpanded={() => {}} onContextMenu={onContextMenu} />));
  const row = screen.getByRole('button', { name: /^Work/ });
  expect(row.querySelector('.notebook-mark')).toHaveAttribute('data-color', 'red');
  expect(row).not.toHaveAttribute('title');
  fireEvent.contextMenu(row);
  expect(onContextMenu).toHaveBeenCalledOnce();
  const tech = screen.getByRole('button', { name: /^tech/ });
  expect(tech).not.toHaveAttribute('title');
  expect(await hoverTip(tech)).toHaveTextContent('tech');
  fireEvent.pointerLeave(tech, { pointerType: 'mouse' });
  const manage = screen.getAllByRole('button', { name: /Manage folder/ })[0];
  expect(manage).not.toHaveAttribute('title');
});
