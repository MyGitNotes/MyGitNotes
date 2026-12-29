import { createContext, type ReactNode, useContext } from 'react';
import type { NoteListItem } from '@mygitnotes/core/note-query';
import type { NoteItem } from './types.js';

/** What the open workspace lets a compilation do to its file; every write goes through the note actions. */
export interface CompilationActions {
  /** Whether this browser holds an uncommitted draft at a path, or in a demo a note committed there, which the server does not know: a new file must not take it. */
  drafted?: (notebookId: string, path: string) => boolean;
  /** The ids those drafts and demo commits of the notebook's repository hold, which the server does not know either: two files with one id open neither. */
  draftedIds?: (notebookId: string) => string[];
  /** Whether the notebook's repository may be written. */
  canWrite: (notebookId: string) => boolean;
  /** Writes a changed compilation: the YAML, with the title, tags and status the listings show. */
  save: (note: Pick<NoteListItem, 'path' | 'notebookId'>, content: string, metadata: Record<string, unknown>) => Promise<unknown>;
  /** Writes a new compilation file; a taken path fails. */
  create: (notebookId: string, path: string, content: string, metadata: Record<string, unknown>) => Promise<NoteItem>;
  /** Deletes a compilation like a note. */
  remove: (note: NoteListItem) => Promise<void>;
  /** The repository that keeps the Study data of a notebook. */
  repository: (notebookId: string) => string | undefined;
  /** Starts a note in the folder or tag a dynamic compilation draws from. */
  createNote?: (context?: { notebookId?: string; folder?: string; tag?: string; }) => void;
  /**
   * Creates a blank note as the New note action does, in the notebook given (at its root, or in the folder or with the
   * tag given) without opening it: a board's 卡片 tool places it, writes the board, then opens it in the side panel,
   * and rolls it back when the board cannot hold it.
   */
  createBoardNote?: (context: { notebookId: string; folder?: string; tag?: string; }) => Promise<BoardNoteReceipt>;
  /**
   * Writes a card (卡片盒筆記法) without opening it: named by the second it was written, in `folder` (a repository path inside the
   * notebook, made with the card when new) or the notebook's inbox folder, with the tags given; rolled back like the 卡片 tool's note.
   */
  createCard?: (card: { notebookId: string; folder?: string; tags?: string[]; title: string; body: string; }) => Promise<BoardNoteReceipt>;
  /** Whether a notebook's new notes start as pending live notes, with no Git path until their first check-in. */
  newNotesLive?: (notebookId: string) => boolean;
  /**
   * A member note's status, set from its contents row as the notes list sets it: the statuses its notebook offers, and the write
   * the notes list makes (refused for a note edited live or with unreadable frontmatter). Absent, the rows only show it.
   */
  noteStatus?: { statuses: (notebookId: string) => readonly string[]; update: (note: NoteListItem, status: string) => Promise<boolean>; };
}

/** A note the 卡片 tool created, and how to take it away again: a hosted draft is dropped, a local file deleted. */
export interface BoardNoteReceipt {
  note: NoteItem;
  rollback: () => Promise<void>;
}

const CompilationActionsContext = createContext<CompilationActions | null>(null);

export function CompilationActionsProvider({ value, children }: { value: CompilationActions; children: ReactNode; }) {
  return <CompilationActionsContext.Provider value={value}>{children}</CompilationActionsContext.Provider>;
}

/** The workspace's compilation actions where a view may also stand without them (a book's contents only show statuses then). */
export function useOptionalCompilationActions(): CompilationActions | null {
  return useContext(CompilationActionsContext);
}

export function useCompilationActions(): CompilationActions {
  const actions = useContext(CompilationActionsContext);
  if (!actions) throw new Error('useCompilationActions must be used within a CompilationActionsProvider');
  return actions;
}
