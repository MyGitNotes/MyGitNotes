import { type CompilationRow, contentItems, nestedDisplay } from '@mygitnotes/core/compilation';
import type { NoteListItem } from '@mygitnotes/core/note-query';
import { parseCompilationNote, type ParsedCompilation } from './compilation-rows.js';
import { laneNoteQuery } from './compilation-queries.js';
import type { NotebookConfig } from './types.js';
import { useNotePaths } from './use-note-queries.js';

/**
 * A compilation shown inside another, read from its note as the lane or book loaded it. Parsed once per loaded copy
 * of the note, as a board redraws its cards on every camera move.
 */
const parsedNotes = new WeakMap<NoteListItem, { notebooks: readonly NotebookConfig[]; parsed: ParsedCompilation; }>();
export function nestedCompilation(note: NoteListItem, notebooks: readonly NotebookConfig[]): ParsedCompilation | undefined {
  if (typeof note.content !== 'string') return undefined;
  const cached = parsedNotes.get(note);
  if (cached?.notebooks === notebooks) return cached.parsed;
  const parsed = parseCompilationNote(note, notebooks);
  parsedNotes.set(note, { notebooks, parsed });
  return parsed;
}

/**
 * How deep a compilation shows: 0 for the one a page opens, 1 for one shown inside it or as a tab in a Focus pane. Its compilation items
 * expand only at 0 (`nestedItemShows`), so nothing nests more than one level.
 */
export type NestingLevel = 0 | 1;

/** The display a nested compilation's card names: its own default display, a Focus one as a book. */
export const nestedCardDisplay = (row: CompilationRow) => nestedDisplay(row.view);

/**
 * How many items a nested compilation's card counts: a custom one's items, chapter headings aside, at once; a
 * dynamic one's members, read from its source as the lane would.
 */
export function useNestedCount(row: CompilationRow | undefined): { count?: number; loading: boolean; } {
  const members = useNotePaths(row?.kind === 'dynamic' ? laneNoteQuery({ ...row, study: undefined }) : null);
  if (!row) return { loading: false };
  if (row.kind === 'custom') return { count: contentItems(row.items).length, loading: false };
  return members.loading ? { loading: true } : { count: members.notes.length, loading: false };
}
