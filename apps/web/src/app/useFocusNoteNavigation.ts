import { isCompilationPath } from '@mygitnotes/core/compilation';
import { type NoteListItem } from '@mygitnotes/core/note-query';
import { openInNotePanel } from '../lib/note-panel-links.js';
import type { NoteItem } from '../lib/types.js';
import type { OpenPlacement, OpenResult } from '../lib/use-note-focus.js';
import type { WorkspaceState } from './workspace-state.js';
import type { useFocusPanes } from './useFocusPanes.js';
import type { useNoteActions } from './useNoteActions.js';

interface Params {
  noteFocus: ReturnType<typeof useFocusPanes>['noteFocus'];
  selectedNotebookId: WorkspaceState['selectedNotebookId'];
  /** Whether a notebook lies in the repository of the selected one, whose Focus opens its notes too. */
  sameRepository: (notebookId: string) => boolean;
  setFocusNarrowView: ReturnType<typeof useFocusPanes>['setFocusNarrowView'];
  handleOpenNote: ReturnType<typeof useNoteActions>['handleOpenNote'];
  setAddingToFocus: ReturnType<typeof useFocusPanes>['setAddingToFocus'];
  /** Whether a note is a template file of its notebook, which opens in zoom only and never in a Focus pane. */
  isTemplate?: (note: Pick<NoteListItem, 'notebookId' | 'path'>) => boolean;
  /** Runs an open of the note at a path in the Focus, so the address bar can name it in a new history entry. */
  trackOpen?: (path: string, open: () => Promise<OpenResult>) => Promise<OpenResult>;
}

export function useFocusNoteNavigation({ noteFocus, selectedNotebookId, sameRepository, setFocusNarrowView, handleOpenNote, setAddingToFocus, isTemplate, trackOpen = (_path, open) => open() }: Params) {
  /** Whether the Focus takes a note: one of any notebook of its repository, never a template. */
  const focusable = (note: Pick<NoteListItem, 'notebookId' | 'path'>) => (note.notebookId === selectedNotebookId || sameRepository(note.notebookId)) && !isTemplate?.(note);
  /** In a displayed Focus a note of the repository opens in a pane: the active one, or `source` or beside it per `placement`; false leaves it to zoom. */
  const openInFocus = async (note: NoteListItem, source?: string, placement?: OpenPlacement) => {
    if (!noteFocus.shown || !focusable(note)) return false;
    const result = await trackOpen(note.path, () => noteFocus.openNote(note.path, source, placement));
    if (result === 'opened') setFocusNarrowView('focus');
    return result === 'opened' || result === 'blocked';
  };
  const openFromBrowse = async (note: NoteListItem) => {
    if (!await openInFocus(note)) await handleOpenNote(note);
  };
  const openLink = async (note: NoteListItem, anchor?: string, source?: HTMLElement) => {
    // On the 合輯 page a link followed in a book section or in the note panel opens in the note panel, replacing its note.
    if (!isCompilationPath(note.path) && openInNotePanel(source, note)) return;
    const pane = source?.closest<HTMLElement>('[data-focus-pane]')?.dataset.focusPane;
    // A link opens as a tab of the pane it was clicked in; a link to a compilation opens it on the 合輯 page.
    if (pane === undefined || isCompilationPath(note.path) || !await openInFocus(note, pane, 'here')) await handleOpenNote(note, anchor);
  };
  const zoomFocusNote = (path: string) => {
    const note = noteFocus.notes.get(path);
    if (note) void handleOpenNote(note);
  };
  const addToFocus = (note: NoteItem) => focusable(note) ? () => setAddingToFocus({ tab: { kind: 'note', path: note.path }, label: note.title }) : undefined;

  return { openInFocus, openFromBrowse, openLink, zoomFocusNote, addToFocus };
}
