import { useCallback, useEffect, useMemo } from 'react';
import type { CompilationRow } from '@mygitnotes/core/compilation';
import type { NoteListItem } from '@mygitnotes/core/note-query';
import { isListedNamedFocus } from './board/listing.js';
import { type CompilationController, type CompilationWiring, useCompilationController, useNewCompilationRows } from './use-compilation.js';
import { useNoteList, useNoteLookup } from './use-note-queries.js';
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
  return entries.filter(entry => entry.kind === 'compilation' && !entry.invalid).map(entry => ({ ...(typeof entry.metadata.id === 'string' ? { id: entry.metadata.id } : {}), path: entry.path, namedFocus: isListedNamedFocus(entry.metadata) }));
}

/**
 * The named Focuses of `notebookId` for the Notes page: the notebook's compilations are listed without their content,
 * and only the files the listing names as named Focuses are read with it, into one controller that creates rows at the
 * notebook root. A notebook with many books and boards and a few named Focuses reads a few files, not all of them.
 */
export function useNamedFocusFiles(wiring: CompilationWiring, notebookId: string, notebooks: readonly NotebookConfig[]): NamedFocusFiles {
  const list = useNoteList({ notebookId, kind: 'compilation', showHidden: true, sort: 'updated', order: 'desc' }, { content: false });
  const { hasMore, loadingMore, loadMore } = list;
  useEffect(() => {
    if (hasMore && !loadingMore) loadMore();
  }, [hasMore, loadingMore, loadMore]);
  const listed = useMemo(() => listedCompilations([...list.notes, ...list.uncommitted]), [list.notes, list.uncommitted]);
  const refs = useMemo(() => listed.filter(entry => entry.namedFocus).map(entry => ({ notebookId, path: entry.path })), [listed, notebookId]);
  const files = useNoteLookup(refs, true, { keep: true });
  const placement = useNewCompilationRows(notebooks);
  // A new named Focus never takes the path of another compilation of the notebook, which this controller does not read.
  const { newPath } = placement;
  const placeNew = useCallback((row: CompilationRow, taken: ReadonlySet<string>) => newPath!(row, new Set([...taken, ...listed.map(entry => entry.path)])), [newPath, listed]);
  const controller = useCompilationController({ ...wiring, entries: files.notes, notebooks, loading: list.loading || hasMore || files.loading, error: list.error || files.error, registryKey: `named-focuses:${notebookId}`, ...placement, newPath: placeNew });
  return { ...controller, listed };
}
