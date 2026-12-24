// @vitest-environment jsdom
import { createElement, forwardRef, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { emptyStudyWorkspace } from '@mygitnotes/core/study';
import { CompilationEditingProvider, useCompilationEditing } from '../lib/compilation-editing.js';
import { CompilationPaneActions } from '../lib/inline-toolbar.js';
import { NoteEditingProvider } from '../lib/note-editing.js';
import { PanelProvider } from '../lib/panel-context.js';
import { CompilationActionsMenu, type CompilationActionsMenuProps } from './CompilationActionsMenu.js';
import { openMenu } from './compilation-test-helpers.js';
import { CompilationBook } from './CompilationBook.js';

const notes = ['Alpha', 'Beta'].map(title => ({ id: title, path: `${title}.md`, notebookId: 'nb', content: `# ${title}`, title, metadata: {}, tags: [] }));
vi.mock('../lib/compilation-queries.js', async original => ({ ...await original<typeof import('../lib/compilation-queries.js')>(), useLaneNotes: () => ({ notes }) }));
vi.mock('../lib/use-note-queries.js', async original => ({ ...await original<typeof import('../lib/use-note-queries.js')>(), useNoteLookup: (refs: { path: string; }[]) => ({ notes: refs.map(ref => notes.find(n => n.path === ref.path)), committed: [] }) }));
// Only CodeMirror's layout is replaced; the book, hosted editors, actions and formatting toolbar are real.
vi.mock('./LiveMarkdownEditor.js', () => ({ LiveMarkdownEditor: forwardRef<unknown, { content: string; }>(({ content }, _ref) => createElement('textarea', { 'aria-label': 'Live body', defaultValue: content })) }));
function Book({ menu }: { menu?: ReactNode; }) {
  return (
    <CompilationEditingProvider value={useCompilationEditing()}>
      <CompilationBook menu={menu} nesting={0} row={{ id: 'book', kind: 'custom', view: 'book', name: 'Book', path: 'book.compilation.yml', notebookId: 'nb', items: notes.map(n => ({ id: n.id, kind: 'note', notebookId: 'nb', path: n.path })) }} notebooks={[{ id: 'nb', root: '', title: 'Notebook' }]} assets={[]} onOpen={() => {}} disabled={false} study={{ study: emptyStudyWorkspace(), save: async () => false, action: async () => false, reload: async () => {}, loading: false, saving: false, error: '', writable: false }} />
    </CompilationEditingProvider>
  );
}
afterEach(() => {
  cleanup();
  localStorage.clear();
});
const moved = vi.fn<(path: string) => void>();
const renderBook = (tabBar: HTMLElement | null = null, menu?: ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PanelProvider>
        <NoteEditingProvider register={() => () => {}} flushEditors={async () => true} saveEditors={async () => 'saved' as const} refreshNotes={async () => {}} closeZoom={() => {}} addToFocus={() => undefined} editorProps={note => ({ statuses: [], onSave: async () => note, onRestoreFile: async () => null, branch: 'main', draftScope: 'nb' })} moveNote={note => () => moved(note.path)}>
          <CompilationPaneActions.Provider value={tabBar}>
            <Book menu={menu} />
          </CompilationPaneActions.Provider>
        </NoteEditingProvider>
      </PanelProvider>
    </QueryClientProvider>,
  );
it('keeps the actions available in the Focus tab bar when the pane hides the compilation header', async () => {
  const tabBar = document.createElement('div');
  renderBook(tabBar);
  await screen.findAllByRole('textbox', { name: 'Live body' });
  expect(within(tabBar).getByRole('button', { name: 'Formatting toolbar' })).toBeTruthy();
  expect(within(tabBar).getByRole('button', { name: 'Paged' })).toBeTruthy();
  expect(document.querySelector('.screen-lane-header .note-controls')).toBeNull();
});

it('binds Focus actions in the compilation header and one optional format row immediately below it to the focused section', async () => {
  renderBook();
  const [alpha, beta] = await screen.findAllByRole('textbox', { name: 'Live body' });
  const header = document.querySelector<HTMLElement>('.screen-lane-header')!;
  const controls = within(header.querySelector<HTMLElement>('.focus-pane-note-actions')!);
  expect(controls.getByRole('button', { name: 'More actions' })).toBeInTheDocument();
  expect(controls.getByRole('button', { name: 'Line Numbers' })).toBeInTheDocument();
  // The Focus pane's mode group, unchanged; the book's reading modes are a group of their own.
  expect(within(controls.getByRole('group', { name: 'Editor mode' })).getAllByRole('button').map(button => button.getAttribute('aria-label'))).toEqual(['Live Preview', 'Source', 'Split view']);
  expect(within(controls.getByRole('group', { name: 'Reading mode' })).getByRole('button', { name: 'Paged' })).toBeInTheDocument();
  // Spec slice 4: the shared note toolbar is the Focus pane's without the commit status.
  expect(controls.queryByRole('status')).toBeNull();
  expect(controls.queryByText(/uncommitted|saved|commit/i)).toBeNull();
  const toggle = () => controls.getByRole('button', { name: 'Formatting toolbar' });
  const row = () => screen.queryAllByRole('toolbar', { name: 'Formatting toolbar' });
  expect(row()).toHaveLength(0);
  fireEvent.click(toggle());
  expect(row()).toHaveLength(1);
  expect(header.nextElementSibling).toContainElement(row()[0]);
  act(() => beta.focus());
  expect(toggle()).toHaveAttribute('aria-pressed', 'true');
  expect(row()).toHaveLength(1);
  fireEvent.click(controls.getByRole('button', { name: 'Source' }));
  expect(alpha).toBeInTheDocument();
  expect(beta).not.toBeInTheDocument();
  expect(screen.getByLabelText('Note content')).toHaveValue('# Beta');
  for (const section of document.querySelectorAll<HTMLElement>('[data-inline-slot]')) {
    expect(within(section).queryByRole('status')).toBeNull();
    expect(within(section).queryByText(/uncommitted|saved/i)).toBeNull();
  }
  fireEvent.click(toggle());
  expect(row()).toHaveLength(0);
});

describe("the one ⋯ of a book's title row", () => {
  const book = { onRename: vi.fn(), onEdit: vi.fn(), onCopy: vi.fn(), onDelete: vi.fn(), onStudy: vi.fn() };
  const menu = (props: Partial<CompilationActionsMenuProps> = {}) => <CompilationActionsMenu name='Book' disabled={false} writable {...book} {...props} />;
  const heading = () => within(document.querySelector<HTMLElement>('.screen-lane-heading')!);
  const dots = () => heading().getAllByRole('button').filter(button => button.querySelector('.lucide-ellipsis'));
  const open = async () => {
    openMenu(heading().getByRole('button', { name: 'More actions: Book' }));
    await screen.findByRole('menu');
  };
  const group = (name: string) => within(screen.getByRole('group', { name }));
  const names = (name: string) => group(name).getAllByRole('menuitem').map(item => item.textContent);
  const close = () => fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });

  it("lists the section's note first and then the compilation, each action on its own target, and follows the bound section", async () => {
    renderBook(null, menu());
    const [alpha, beta] = await screen.findAllByRole('textbox', { name: 'Live body' });
    act(() => alpha.focus());
    expect(dots()).toHaveLength(1);
    await open();
    expect(screen.getAllByRole('group').map(element => element.getAttribute('aria-labelledby')).map(id => document.getElementById(id!)!.textContent)).toEqual(['This note: Alpha', 'This compilation: Book']);
    expect(names('This note: Alpha')).toEqual(['Move note', 'Copy', 'Download (.md)', 'Download (PDF)']);
    expect(names('This compilation: Book')).toEqual(['Start studying', 'Rename', 'Edit compilation', 'Duplicate compilation', 'Delete compilation']);
    fireEvent.click(group('This note: Alpha').getByRole('menuitem', { name: 'Move note' }));
    expect(moved).toHaveBeenLastCalledWith('Alpha.md');
    act(() => beta.focus());
    await open();
    fireEvent.click(group('This note: Beta').getByRole('menuitem', { name: 'Move note' }));
    expect(moved).toHaveBeenLastCalledWith('Beta.md');
    await open();
    fireEvent.click(group('This compilation: Book').getByRole('menuitem', { name: 'Edit compilation' }));
    expect(book.onEdit).toHaveBeenCalledOnce();
    expect(dots()).toHaveLength(1);
  });

  it('keeps the note group where the compilation offers nothing, and a disabled action with its reason', async () => {
    const { unmount } = renderBook(null, menu({ writable: false, onStudy: undefined }));
    act(() => screen.getAllByRole('textbox', { name: 'Live body' })[0].focus());
    await open();
    expect(screen.getAllByRole('group')).toHaveLength(1);
    expect(screen.queryByRole('separator')).toBeInTheDocument();
    close();
    unmount();
    renderBook(null, menu({ writable: false, onStudy: undefined, toFocus: { reason: 'Because', onSelect: vi.fn() } }));
    await open();
    const item = screen.getByRole('menuitem', { name: 'Turn into a Focus' });
    expect(item).toHaveAttribute('aria-disabled', 'true');
    expect(item).toHaveAttribute('aria-description', 'Because');
  });

  it('says on the ⋯ that the note was copied, or was not', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValueOnce().mockRejectedValue(new Error('denied'));
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    renderBook(null, menu());
    act(() => screen.getAllByRole('textbox', { name: 'Live body' })[1].focus());
    await open();
    fireEvent.click(group('This note: Beta').getByRole('menuitem', { name: 'Copy' }));
    expect(await heading().findByRole('button', { name: 'Note copied' })).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith('# Beta');
    openMenu(heading().getByRole('button', { name: 'Note copied' }));
    fireEvent.click(group('This note: Beta').getByRole('menuitem', { name: 'Copy' }));
    expect(await heading().findByRole('button', { name: 'Copy failed' })).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it('leaves the note its own ⋯ in the Focus tab bar, where the title row and the compilation ⋯ are hidden', async () => {
    const tabBar = document.body.appendChild(document.createElement('div'));
    renderBook(tabBar, menu());
    await screen.findAllByRole('textbox', { name: 'Live body' });
    expect(within(tabBar).getByRole('button', { name: 'More actions' })).toBeInTheDocument();
    expect(heading().getByRole('button', { name: 'More compilation actions: Book' })).toBeInTheDocument();
    tabBar.remove();
  });
});
