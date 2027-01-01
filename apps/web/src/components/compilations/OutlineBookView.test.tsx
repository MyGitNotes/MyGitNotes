// @vitest-environment jsdom
import { createElement, type ReactNode, useEffect } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import type { NoteListItem } from '@mygitnotes/core/note-query';
import { resetBookReadingMode } from '../../lib/book-reading.js';
import { CompilationEditingProvider, useCompilationEditing } from '../../lib/compilation-editing.js';
import type { NotebookConfig } from '../../lib/types.js';
import { setNoteQueryScope } from '../../lib/use-note-queries.js';
import { openMenu } from '../compilation-test-helpers.js';
import { OutlineBookView } from './OutlineBookView.js';

const flushEditors = vi.fn<() => Promise<boolean>>();
vi.mock('../../lib/note-editing.js', () => ({ useNoteEditing: () => ({ flushEditors, saveEditors: async () => 'saved' as const, refreshNotes: async () => {}, editorProps: () => ({ readOnly: false }) }) }));
vi.mock('../../lib/near-viewport.js', async importOriginal => ({ ...await importOriginal<typeof import('../../lib/near-viewport.js')>(), useNearViewport: (element: HTMLElement | null) => Boolean(element) }));
vi.mock('../NoteEditorHost.js', () => ({
  HostedNoteEditor: ({ path, onSession }: { path: string; onSession?: (session: { content: string; title: string; dirty: boolean; locked: boolean; } | null) => void; }) => {
    useEffect(() => {
      // The editor's title is the note's, so a section titled by its note keeps that title once its editor is there.
      onSession?.({ content: 'body', title: stored.get(path)?.title ?? path, dirty: false, locked: false });
      return () => onSession?.(null);
    }, [onSession, path]);
    return createElement('textarea', { 'aria-label': `Editor of ${path}`, 'defaultValue': 'body' });
  },
}));

const REVISION = 'f'.repeat(40);
const notebooks: NotebookConfig[] = [{ id: 'thesis', title: 'Thesis', root: 'notes/thesis' }];
const OUTLINE = 'notes/thesis/plan.outline.md';
const outlineText = ['---', 'title: 論文計畫', '---', '', '- 第一章 導論 [intro](intro.md)', '  先談問題，再談方法。', '  - [方法](method.md)', '    - 細節 [圖一](assets/figure.png)', '- 第二章', '  - 不存在 [gone](gone.md)', '  - 延伸 [網站](https://example.com/page)', ''].join('\n');
const note = (path: string, title: string, content: string): NoteListItem => ({ id: path, path, notebookId: 'thesis', title, tags: [], metadata: {}, content });
const stored = new Map([note(OUTLINE, '論文計畫', outlineText), note('notes/thesis/intro.md', 'Intro note', '# Intro note\n\nWhy.'), note('notes/thesis/method.md', 'Method', '# Method\n\nHow.')].map(entry => [entry.path, entry]));
const sidePanel = { focusNotebook: 'thesis', openInFocus: vi.fn<(note: NoteListItem) => void>(), fullscreen: vi.fn() };
let client: QueryClient;

beforeEach(() => {
  localStorage.clear();
  resetBookReadingMode();
  flushEditors.mockReset().mockResolvedValue(true);
  sidePanel.openInFocus.mockReset();
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  Element.prototype.scrollTo = vi.fn() as unknown as typeof Element.prototype.scrollTo;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      if (String(input).includes('/notes/lookup')) {
        const asked = (JSON.parse(String(init?.body)) as { notes: { path: string; }[]; }).notes;
        return Response.json({ revision: REVISION, notes: asked.flatMap(ref => stored.get(ref.path) ?? []) });
      }
      return Response.json({ revision: REVISION, notes: [], assets: [] });
    }),
  );
  client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  setNoteQueryScope({ sourceId: 'github:me/notes', revisions: { 'github:me/notes': REVISION }, repositories: {}, drafts: {} });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const Editing = ({ children }: { children: ReactNode; }) => createElement(CompilationEditingProvider, { value: useCompilationEditing() }, children);
function view(path = OUTLINE) {
  const wrapper = ({ children }: { children: ReactNode; }) => (
    <MemoryRouter initialEntries={[`/compilations?notebook=thesis&compilation=${encodeURIComponent(path)}`]}>
      <QueryClientProvider client={client}>
        <Editing>{children}</Editing>
      </QueryClientProvider>
    </MemoryRouter>
  );
  return render(<OutlineBookView notebookId='thesis' path={path} notebooks={notebooks} folders={[]} onOpenNote={vi.fn()} sidePanel={sidePanel} trailing={<button type='button'>Back to compilations</button>} />, { wrapper });
}
const heading = (name: string) => screen.getAllByRole('heading', { name }).find(element => element.matches('.compilation-book-heading'))!;

it('reads the outline as a book: top items as chapters, their children as book sections, theirs as subsections', async () => {
  view();
  // A linked item is its note, titled with the item's text beside the link, or (once it has loaded) the note's own title.
  await waitFor(() => expect(heading('Method')).toBeInTheDocument());
  expect(heading('第一章 導論').tagName).toBe('H2');
  expect(heading('Method').tagName).toBe('H3');
  expect(heading('細節').tagName).toBe('H4');
  // The notes are the book's note editors, as in any book.
  expect(screen.getByRole('textbox', { name: 'Editor of notes/thesis/intro.md' })).toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: 'Editor of notes/thesis/method.md' })).toBeInTheDocument();
  // The header names the outline by its title.
  expect(within(document.querySelector('.screen-lane-header')!).getByRole('heading', { level: 3 })).toHaveTextContent('論文計畫');
  // Each chapter is a part of the book: the contents list them all, and the next part is the next chapter.
  const contents = [...document.querySelectorAll('.compilation-book-aside li')].map(row => [row.querySelector('.compilation-book-jump')?.textContent, row.getAttribute('data-level')]);
  expect(contents).toEqual([['第一章 導論', '0'], ['Method', '1'], ['細節', '2'], ['第二章', '0'], ['不存在', '1'], ['延伸', '1']]);
  await act(async () => fireEvent.click(screen.getByRole('button', { name: /Next section/ })));
  await waitFor(() => expect(heading('第二章').tagName).toBe('H2'));
  expect(heading('不存在').tagName).toBe('H3');
  expect(heading('延伸').tagName).toBe('H3');
});

it('keeps the page’s ✕ over an outline that no longer exists, which has no header', async () => {
  view('notes/thesis/gone.outline.md');
  expect(await screen.findByText('This outline no longer exists.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Back to compilations' })).toBeInTheDocument();
});

it('shows a 註記 under its entry, asset and web links as link rows, and 找不到 for a link to a note that is not there', async () => {
  view();
  await waitFor(() => expect(heading('第一章 導論')).toBeInTheDocument());
  expect(heading('第一章 導論').closest('.compilation-book-section')).toHaveTextContent('先談問題，再談方法。');
  expect(heading('細節').closest('.compilation-book-section')).toContainElement(screen.getByRole('button', { name: '圖一' }));
  await act(async () => fireEvent.click(screen.getByRole('button', { name: /Next section/ })));
  await waitFor(() => expect(heading('延伸').closest('.compilation-book-section')).toContainElement(screen.getByRole('link', { name: '網站' })));
  expect(screen.getByRole('link', { name: '網站' })).toHaveAttribute('href', 'https://example.com/page');
  await waitFor(() => expect(heading('不存在').closest('.compilation-book-section')).toHaveTextContent('This item may have moved or been deleted.'));
});

it('is read-only: no display Select, no reordering of the contents, and 轉成 Focus disabled with its reason', async () => {
  view();
  await waitFor(() => expect(heading('第一章 導論')).toBeInTheDocument());
  expect(screen.queryByRole('combobox', { name: /Display/ })).toBeNull();
  expect(document.querySelector('[aria-roledescription="sortable"]')).toBeNull();
  expect(screen.queryByRole('group', { name: /List controls/ })).toBeNull();
  openMenu(screen.getByRole('button', { name: 'More actions: 論文計畫' }));
  const toFocus = await screen.findByRole('menuitem', { name: 'Turn into a Focus' });
  expect(toFocus).toHaveAttribute('data-disabled');
  expect(toFocus).toHaveAccessibleDescription('An outline read as a book is read-only, so it cannot become a Focus');
  // The reason shows on the disabled item itself, which takes no hover.
  expect(within(toFocus).getByText('An outline read as a book is read-only, so it cannot become a Focus')).toBeVisible();
  expect(screen.queryByRole('menuitem', { name: /Delete|Rename|Copy/ })).toBeNull();
});

it('opens the outline note on the Notes page, in its Focus, from 編輯大綱 once the sections are saved', async () => {
  view();
  await waitFor(() => expect(heading('第一章 導論')).toBeInTheDocument());
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Edit outline' })));
  expect(flushEditors).toHaveBeenCalled();
  expect(sidePanel.openInFocus).toHaveBeenCalledWith(expect.objectContaining({ notebookId: 'thesis', path: OUTLINE }));
});

it('says so when the outline note is not there', async () => {
  view('notes/thesis/gone.outline.md');
  expect(await screen.findByRole('alert')).toHaveTextContent('This outline no longer exists.');
});
