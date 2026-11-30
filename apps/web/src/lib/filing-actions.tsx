import { createContext, useContext } from 'react';
import type { NoteListItem } from '@mygitnotes/core/note-query';
import { pendingNote } from './board/add.js';

/** A note 放進合輯 files: what filing reads of it (its tags, status and metadata decide a dynamic compilation's membership) and its title. */
export type FilingNote = Pick<NoteListItem, 'notebookId' | 'path' | 'title' | 'tags' | 'metadata' | 'status' | 'kind' | 'live'>;

/** What the open workspace lets a note editor do to file its note (放進合輯); `open` shows the dialog. */
export interface FilingActions {
  /** Opens the 放進合輯 dialog for `notes`; `onFiled` runs once they were filed (a multi-select clears its selection). */
  open: (notes: FilingNote[], onFiled?: () => void) => void;
  /** Whether notes of a notebook may be filed: its repository may be written. */
  canFile: (notebookId: string) => boolean;
  /**
   * 接續這張卡 on the Notes page: a card after `note` in the one custom compilation holding it, else in the one chosen from them all
   * (or in none). The card opens through `open`, else in the active pane.
   */
  continueCard: (note: FilingNote, open?: (card: NoteListItem) => void) => void;
}

const Context = createContext<FilingActions | null>(null);
export const FilingActionsProvider = Context.Provider;
export const useFilingActions = () => useContext(Context);

/** The 合輯 page's open compilation, for 接續這張卡 from a note it shows (its note panel, a book section). */
export interface ContinueHere {
  /** Continues `note` right after its item in the open compilation; false when the compilation holds no item of it. */
  continueCard: (note: Pick<NoteListItem, 'notebookId' | 'path' | 'title'>) => boolean;
  /** Opens a card written elsewhere where the page opens notes: its note panel. */
  open: (card: NoteListItem) => void;
  /** A note row's ⋯ in the contents column: continues the note of item `itemId`, titled `title`. */
  continueItem: (itemId: string, title: string) => void;
  /** Why the compilation takes no card now: new notes start live where its card goes (open question E2). */
  refused?: string;
}

const HereContext = createContext<ContinueHere | null>(null);
export const ContinueHereProvider = HereContext.Provider;
export const useContinueHere = () => useContext(HereContext);

/**
 * 接續這張卡 for a note shown here: in the 合輯 page's open compilation when it holds the note, else as the Notes page continues it,
 * the card then opening where this page opens notes. Undefined where the note cannot be continued: its notebook cannot be written, or
 * it is a pending live note with no path to link to yet.
 */
export function useContinueAction(note: FilingNote): (() => void) | undefined {
  const filing = useFilingActions();
  const here = useContinueHere();
  if (!filing?.canFile(note.notebookId) || pendingNote(note)) return undefined;
  return () => {
    if (!here?.continueCard(note)) filing.continueCard(note, here?.open);
  };
}
