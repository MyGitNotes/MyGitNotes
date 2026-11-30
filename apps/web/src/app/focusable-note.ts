import type { NoteRef } from '@mygitnotes/core/note-query';

interface FocusableNote {
  selectedNotebookId: string;
  /** Whether a notebook belongs to the open notebook's repository. */
  sameRepository: (notebookId: string) => boolean;
  /** Whether a note is a template file of its notebook, which opens in zoom only. */
  isTemplate?: (note: NoteRef) => boolean;
}

/** Whether the Focus takes a note: one of any notebook of its repository, never a template. */
export const focusableNote = ({ selectedNotebookId, sameRepository, isTemplate }: FocusableNote) => (note: NoteRef): boolean => (note.notebookId === selectedNotebookId || sameRepository(note.notebookId)) && !isTemplate?.(note);
