import { createContext, useContext, useMemo } from 'react';
import { type AgentTarget, usePublishAgentTarget } from './session.js';

/**
 * Which section of a book the agent panel names: the slot of the note being read, and the compilation the book shows.
 * `slot` is null while the book has no section to name, or while the book is not the one in focus (an inactive pane).
 */
export interface BookAgentTarget {
  slot: string | null;
  /** Whether that section is named because it edits or has (or last had) focus, so its caret is the person's to send. */
  caret: boolean;
  /** The compilation's repository-relative path, in the notebook its sections are named in. */
  compilation: string;
}

export const BookAgentContext = createContext<BookAgentTarget | null>(null);

/** What a book's named section tells its editor: the compilation, and whether its caret goes with it. */
export interface BookSectionAgent {
  compilation: string;
  caret: boolean;
}

/**
 * A book section's part in naming the note to the agent: the compilation its editor names itself with while it is the
 * section being read, and, while that section has no editor to do so (a phone's section that reads), its note without a caret.
 */
export function useBookSectionAgent(slot: string, notebookId: string, path: string, editorShown: boolean): BookSectionAgent | undefined {
  const book = useContext(BookAgentContext);
  const named = book?.slot === slot ? book.compilation : undefined;
  const caret = book?.slot === slot && book.caret;
  const section = useMemo(() => named === undefined ? undefined : { compilation: named, caret }, [named, caret]);
  const target = useMemo<AgentTarget | null>(() => named === undefined ? null : { notebookId, path, compilation: named, rank: 'section' }, [named, notebookId, path]);
  usePublishAgentTarget(target, !editorShown);
  return section;
}
