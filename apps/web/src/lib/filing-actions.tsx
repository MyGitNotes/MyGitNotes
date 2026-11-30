import { createContext, useContext } from 'react';
import type { NoteListItem } from '@mygitnotes/core/note-query';

/** A note 放進合輯 files: what filing reads of it (its tags, status and metadata decide a dynamic compilation's membership) and its title. */
export type FilingNote = Pick<NoteListItem, 'notebookId' | 'path' | 'title' | 'tags' | 'metadata' | 'status' | 'kind' | 'live'>;

/** What the open workspace lets a note editor do to file its note (放進合輯); `open` shows the dialog. */
export interface FilingActions {
  /** Opens the 放進合輯 dialog for `notes`; `onFiled` runs once they were filed (a multi-select clears its selection). */
  open: (notes: FilingNote[], onFiled?: () => void) => void;
  /** Whether notes of a notebook may be filed: its repository may be written. */
  canFile: (notebookId: string) => boolean;
}

const Context = createContext<FilingActions | null>(null);
export const FilingActionsProvider = Context.Provider;
export const useFilingActions = () => useContext(Context);
