import { createContext, useContext, useMemo } from 'react';
import { type AgentTarget, usePublishAgentTarget } from './session.js';

/**
 * Which section of a book the agent panel names: the slot of the note being read, and the compilation the book shows.
 * `slot` is null while the book has no section to name, or while the book is not the one in focus (an inactive pane).
 */
export interface BookAgentTarget {
  slot: string | null;
  /** The compilation's repository-relative path, in the notebook its sections are named in. */
  compilation: string;
}

export const BookAgentContext = createContext<BookAgentTarget | null>(null);

/**
 * A book section's part in naming the note to the agent: the compilation its editor names itself with while it is the
 * section being read, and, while that section has no editor to do so (a phone's section that reads), its note without a caret.
 */
export function useBookSectionAgent(slot: string, notebookId: string, path: string, editorShown: boolean): string | undefined {
  const book = useContext(BookAgentContext);
  const named = book?.slot === slot ? book.compilation : undefined;
  const target = useMemo<AgentTarget | null>(() => named === undefined ? null : { notebookId, path, compilation: named, rank: 'section' }, [named, notebookId, path]);
  usePublishAgentTarget(target, !editorShown);
  return named;
}
