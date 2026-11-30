import { useMemo } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import { type NoteListItem, type NoteRef, noteRefKey } from '@mygitnotes/core/note-query';
import { findUnlinkedMention, MENTION_MIN_TITLE } from './backlinks.js';
import { noteLookupOptions, notePageOptions, useNoteQueryScope } from './use-note-queries.js';

/** The list search's candidates for 提到但沒連, of every notebook of the repository together. */
export const MENTION_CANDIDATES = 50;

export interface UnlinkedMentions {
  /** The notes that mention the title outside links, code and frontmatter, by title. */
  notes: NoteListItem[];
  /** The title is too short to look for. */
  short: boolean;
  loading: boolean;
  error: string;
}

/**
 * 提到但沒連 of `note`: the list search for `title` in the notebooks of the note's repository (`NoteQuery.q`), at most
 * {@link MENTION_CANDIDATES} candidates, each confirmed on its text (`lookupNotes` with content), without the note itself
 * and the notes `skip` names (by `noteRefKey`: the notes that already link here).
 */
export function useUnlinkedMentions(note: NoteRef, title: string, skip: ReadonlySet<string>): UnlinkedMentions {
  const scope = useNoteQueryScope();
  const wanted = title.trim();
  const short = [...wanted].length < MENTION_MIN_TITLE;
  const repository = scope.repositories[note.notebookId];
  const notebookIds = repository ? Object.keys(scope.repositories).filter(id => scope.repositories[id] === repository).sort() : [note.notebookId];
  const pages = useQueries({ queries: notebookIds.map(notebookId => ({ ...notePageOptions(scope, { notebookId, q: wanted }, { limit: MENTION_CANDIDATES }), enabled: !short && Boolean(scope.sourceId) })) });
  const searched = !short && pages.every(page => page.isSuccess);
  const self = noteRefKey(note);
  const candidates = useMemo(() => (searched ? pages.flatMap(page => page.data!.notes).filter(found => noteRefKey(found) !== self).slice(0, MENTION_CANDIDATES) : []), [searched, pages, self]);
  const lookup = useQuery(noteLookupOptions(scope, candidates, true));
  const notes = useMemo(() => (lookup.data?.notes ?? []).filter(found => !skip.has(noteRefKey(found)) && found.content !== undefined && findUnlinkedMention(found.content, wanted)).sort((a, b) => a.title.localeCompare(b.title) || a.path.localeCompare(b.path)), [lookup.data, skip, wanted]);
  const failed = pages.find(page => page.error)?.error ?? lookup.error;
  return { notes, short, loading: !short && !failed && (!searched || (candidates.length > 0 && lookup.isPending)), error: failed ? (failed as Error).message : '' };
}
