import type { CompilationRow } from './compilation.js';
import { sourceTakes } from './compilation-source.js';
import type { FilterableNote } from './note-query.js';

type MemberNote = FilterableNote;
/**
 * Membership, the one test for every caller (lane cards, boards holding a note, study, the order dialog); folder
 * shortcuts stay shortcuts. A pinned note matches by its own notebook and path, a dynamic member by its source's
 * filter, read as the server reads it for the source's query (`sourceNoteQuery`).
 */
export function compilationNotes<T extends MemberNote>(row: CompilationRow, notes: T[]): T[] {
  const takes = row.kind === 'dynamic' ? sourceTakes(row.source) : undefined;
  return notes.filter(note => {
    if (row.study?.status && note.status !== row.study.status) return false;
    if (row.kind === 'custom') return row.items.some(item => item.kind === 'note' && item.path === note.path && item.notebookId === note.notebookId);
    // A filter that takes compilations takes its own file too; a compilation is never a member of itself.
    return takes!(note) && !(note.path === row.path && note.notebookId === row.notebookId);
  });
}
export function compilationNotePaths<T extends MemberNote>(row: CompilationRow, notes: T[]): string[] {
  return compilationNotes(row, notes).map(note => note.path);
}
