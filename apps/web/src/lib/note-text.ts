import type { NoteRef } from '@mygitnotes/core/note-query';
import { parseNoteFile } from '@mygitnotes/core/note-file';
import type { NoteText } from './edition-commit.js';
import { fetchHistoryContent } from './history-api.js';
import { sameIgnoringTimestamps } from './merge-note.js';

/** A note's text as `commit` holds it at its present path; rejects when it does not, or when the file is too large to show. */
export async function noteTextAt({ notebookId, path }: NoteRef, commit: string): Promise<NoteText> {
  const read = await fetchHistoryContent({ path, notebookId }, { commit });
  if (!('content' in read)) throw new Error('This version cannot be shown.');
  const { content, metadata } = parseNoteFile(read.content, path);
  return { content, metadata };
}

/** Whether two texts are the same note to the person who wrote them: the times a save stamps and the blank ends a commit trims do not count. */
export const sameNoteText = (a: NoteText, b: NoteText) => a.content.trim() === b.content.trim() && sameIgnoringTimestamps(a.metadata, b.metadata);
