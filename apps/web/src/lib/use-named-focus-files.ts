import { useCallback, useEffect, useMemo } from 'react';
import type { CompilationRow } from '@mygitnotes/core/compilation';
import { entryKind, type NoteListItem } from '@mygitnotes/core/note-query';
import { isListedNamedFocus } from './board/listing.js';
import { overlayDraftRows } from './draft-overlay.js';
import { noteDrafts } from './note-templates.js';
import { fetchNoteQuery } from './notes-api.js';
import { type CompilationController, type CompilationWiring, useCompilationController, useNewCompilationRows } from './use-compilation.js';
import { noteQueryInput, type NoteQueryScope, scopedRevisions, useNoteList, useNoteLookup } from './use-note-queries.js';
import type { NotebookConfig } from './types.js';

/** A compilation of a notebook as its listing names it, without its content. */
export interface ListedCompilation {
  /** The file's `id`, when the listing read one. */
  id?: string;
  path: string;
  /** Whether it is a named Focus (`isListedNamedFocus`). */
  namedFocus: boolean;
}

/** The named Focus files of a notebook as one compilation controller, and every compilation of the notebook as listed. */
export interface NamedFocusFiles extends CompilationController {
  listed: readonly ListedCompilation[];
}

/** The listing of every compilation of a notebook, as `ListedCompilation`s; invalid files are left out, as they are no rows. */
export function listedCompilations(entries: readonly NoteListItem[]): ListedCompilation[] {
  return entries.filter(entry => entryKind(entry) === 'compilation' && !entry.invalid).map(entry => ({ ...(typeof entry.metadata.id === 'string' ? { id: entry.metadata.id } : {}), path: entry.path, namedFocus: isListedNamedFocus(entry.metadata) }));
}

/** The query of every compilation of a notebook, listed without content: what the Focus menu reads its named Focus files from. */
const compilationListing = (notebookId: string) => ({ notebookId, kind: 'compilation' as const, showHidden: true, sort: 'updated' as const, order: 'desc' as const });

/** Every compilation of `notebookId` as `useNamedFocusFiles` lists it (every page, this page's working changes applied), read outside React rendering. */
export async function fetchListedCompilations(scope: NoteQueryScope, notebookId: string): Promise<ListedCompilation[]> {
  const input = noteQueryInput(compilationListing(notebookId));
  const revisions = scopedRevisions(scope, notebookId);
  const rows: NoteListItem[] = [];
  let cursor: string | undefined;
  do {
    const page = await fetchNoteQuery(input, { revisions, cursor, content: false });
    rows.push(...page.notes);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  const overlay = overlayDraftRows(rows, input, noteDrafts(scope.drafts));
  return listedCompilations([...overlay.notes, ...overlay.uncommitted]);
}

/**
 * The named Focuses of `notebookId` for the Notes page: the notebook's compilations are listed without their content,
 * and only the files the listing names as named Focuses are read with it, into one controller that creates rows at the
 * notebook root. A notebook with many books and boards and a few named Focuses reads a few files, not all of them.
 */
export function useNamedFocusFiles(wiring: CompilationWiring, notebookId: string, notebooks: readonly NotebookConfig[]): NamedFocusFiles {
  const list = useNoteList(compilationListing(notebookId), { content: false });
  const { hasMore, loadingMore, loadMore } = list;
  useEffect(() => {
    if (hasMore && !loadingMore) loadMore();
  }, [hasMore, loadingMore, loadMore]);
  const listed = useMemo(() => listedCompilations([...list.notes, ...list.uncommitted]), [list.notes, list.uncommitted]);
  const refs = useMemo(() => listed.filter(entry => entry.namedFocus).map(entry => ({ notebookId, path: entry.path })), [listed, notebookId]);
  const files = useNoteLookup(refs, true, { keep: true });
  const placement = useNewCompilationRows(notebooks);
  // A new named Focus never takes the path of another compilation of the notebook, which this controller does not read, nor of a
  // draft the listing leaves out (a committed file edited here while the list could not be read, a file deleted here).
  const { newPath } = placement;
  const { drafted } = wiring.actions;
  const placeNew = useCallback((row: CompilationRow, taken: ReadonlySet<string>) => {
    const used = new Set([...taken, ...listed.map(entry => entry.path)]);
    let path = newPath!(row, used);
    while (drafted?.(row.notebookId, path)) path = newPath!(row, used.add(path));
    return path;
  }, [newPath, listed, drafted]);
  const controller = useCompilationController({ ...wiring, entries: files.notes, notebooks, loading: list.loading || hasMore || files.loading, error: list.error || files.error, registryKey: `named-focuses:${notebookId}`, ...placement, newPath: placeNew });
  return { ...controller, listed };
}
