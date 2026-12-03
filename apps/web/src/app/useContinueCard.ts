import { useRef, useState } from 'react';
import { type CompilationRow, isCompilationPath } from '@mygitnotes/core/compilation';
import type { NoteListItem, NoteRef } from '@mygitnotes/core/note-query';
import { linkNotebooksOf, noteMarkdownLink } from '../lib/workspace-links.js';
import type { FilingActions, FilingNote } from '../lib/filing-actions.js';

/**
 * 接續這張卡 (Folgezettel): a card that continues note A, written as any card is (`createCard`), whose body starts with 「接續：」 and a
 * link to A, and whose item comes right after A's in a custom compilation. A itself is not written.
 */

/**
 * The text a card continuing `note` starts with: the prefix (「接續：」) and the link to the note, from the folder the card goes to in
 * `notebookId`, among the notebooks of its repository.
 */
export function continuationBody(folder: string, note: Pick<NoteRef, 'path'> & { title: string; }, prefix: string, notebookId?: string): string {
  const card = [folder.replace(/\/+$/, ''), 'card.md'].filter(Boolean).join('/');
  return `${prefix}${noteMarkdownLink(card, note.path, note.title, linkNotebooksOf(card, notebookId))}\n\n`;
}

/** The id of `note`'s item in a custom compilation (its first, when it is pinned twice); undefined when the compilation holds no item of it. */
export function noteItemId(row: CompilationRow, note: NoteRef): string | undefined {
  if (row.kind !== 'custom' || isCompilationPath(note.path)) return undefined;
  return row.items.find(item => item.kind === 'note' && item.notebookId === note.notebookId && item.path === note.path)?.id;
}

/** The note the open request continues, and where the card opens once written (the active pane when not given). */
export interface ContinueRequest {
  id: number;
  note: FilingNote;
  open?: (card: NoteListItem) => void;
}

interface Params {
  canWriteNotebook: (notebookId: string) => boolean;
  /** Opens a card where the Notes page opens a note: its active pane (the note screen on a phone). */
  openCard: (card: NoteListItem) => void;
}

/**
 * 接續這張卡 on the Notes page, the `useFileIntoCompilation` pattern: one request at a time, opened from a note's ⋯ (a Focus pane, zoom,
 * the phone note sheet). Its dialog (`ContinueCardDialog`) continues in the one custom compilation holding the note without asking, and
 * otherwise asks; `continued` then opens the card where the request says, else in the active pane.
 */
export function useContinueCard({ canWriteNotebook, openCard }: Params) {
  const [request, setRequest] = useState<ContinueRequest | null>(null);
  const serial = useRef(0);
  const value: Pick<FilingActions, 'continueCard'> = {
    continueCard: (note, open) => {
      if (!canWriteNotebook(note.notebookId)) return;
      setRequest({ id: ++serial.current, note, ...(open ? { open } : {}) });
    },
  };
  const continued = (card: NoteListItem) => {
    const open = request?.open ?? openCard;
    setRequest(null);
    open(card);
  };
  return { value, request, close: () => setRequest(null), continued };
}
