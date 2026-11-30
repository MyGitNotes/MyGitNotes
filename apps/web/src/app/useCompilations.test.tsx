// @vitest-environment jsdom
import { cleanup, render, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { NoteListItem } from '@mygitnotes/core/note-query';
import type { CompilationViewProps } from '../components/CompilationView.js';
import { useCompilations } from './useCompilations.js';

vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }));

const views = vi.fn<(props: CompilationViewProps) => void>();
vi.mock('../components/CompilationView.js', () => ({
  CompilationView: (props: CompilationViewProps) => {
    views(props);
    return null;
  },
}));
vi.mock('./useCompilationActionsValue.js', () => ({ useCompilationActionsValue: () => ({}) }));

const note = (notebookId: string, path: string) => ({ id: path, path, notebookId, title: path, tags: [], metadata: {} }) as NoteListItem;
const openInFocus = vi.fn<(note: NoteListItem, pane?: string, placement?: string) => Promise<boolean>>();
const handleOpenNote = vi.fn();
const compilations = () => renderHook(() => useCompilations({ config: { notebooks: [{ id: 'thesis', title: 'Thesis', root: 'notes/thesis' }] }, folders: [], selectedNotebookId: 'thesis', openInFocus, handleOpenNote, flushEditors: async () => true, boardNotes: { createBoardNote: vi.fn(), newNotesLive: () => false }, t: (key: string) => key } as never)).result.current;
const shown = (path: string, pane: string, notebookId = 'thesis') => {
  render(compilations().renderCompilation(path, notebookId, pane));
  return views.mock.lastCall![0];
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it('opens a card of a board in a Focus pane in another pane, beside it, and a card the Focus cannot take in zoom', async () => {
  const props = shown('notes/thesis/chapter.compilation.yml', 'pane-1');
  expect(props.frame).toBe('pane');
  // A compilation tab in a pane is nesting level 1.
  expect(props.level).toBe(1);
  // A Focus pane has no side panel: its cards open in the Focus.
  expect(props.sidePanel).toBeUndefined();
  openInFocus.mockResolvedValueOnce(true);
  const own = note('thesis', 'notes/thesis/a.md');
  props.onOpenNote(own);
  await waitFor(() => expect(openInFocus).toHaveBeenCalledWith(own, 'pane-1', 'beside'));
  expect(handleOpenNote).not.toHaveBeenCalled();
  // A note of another notebook has no place in this notebook's Focus, so it opens in zoom.
  openInFocus.mockResolvedValueOnce(false);
  const other = note('reading', 'notes/reading/b.md');
  props.onOpenNote(other);
  await waitFor(() => expect(handleOpenNote).toHaveBeenCalledWith(other, undefined));
});

// A compilation in a pane's compilation is a reference to it: it opens on the 合輯 page, not in another pane.
it('opens a compilation item of a compilation in a pane where compilations open, never in another pane', async () => {
  const props = shown('notes/thesis/chapter.compilation.yml', 'pane-1');
  const nested = note('thesis', 'notes/thesis/music.compilation.yml');
  props.onOpenNote(nested);
  await waitFor(() => expect(handleOpenNote).toHaveBeenCalledWith(nested, undefined));
  expect(openInFocus).not.toHaveBeenCalled();
});

// Spec 2026-11-29-focus-compilation slice 23: the Focus opens notes of every notebook of its repository, compilations too.
it('renders a compilation tab of another notebook of the repository with its own notebook', () => {
  const props = shown('notes/reading/shelf.compilation.yml', 'pane-1', 'reading');
  expect(props.notebookId).toBe('reading');
  expect(props.path).toBe('notes/reading/shelf.compilation.yml');
});
