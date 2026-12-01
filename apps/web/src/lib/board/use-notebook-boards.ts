import { useEffect, useMemo } from 'react';
import { type CompilationRow, isBoardRow } from '@mygitnotes/core/compilation';
import type { NoteListItem } from '@mygitnotes/core/note-query';
import { parseCompilationNote } from '../compilation-rows.js';
import type { NotebookConfig } from '../types.js';
import { useNoteList } from '../use-note-queries.js';

/**
 * Every compilation of a notebook with its text, read whole (page after page) with this page's working changes: the
 * 合輯 page's list, the former graph addresses it redirects, and a side panel's 「在 N 塊白板上」 read the same query.
 * `rows` holds the rows of the ones that open, and `boards` those of them that are boards (`isBoardRow`); null while the
 * list is still being read.
 */
export function useNotebookBoards(notebookId: string | null, notebooks: readonly NotebookConfig[]): { entries: NoteListItem[] | null; rows: CompilationRow[] | null; boards: CompilationRow[] | null; error: string; retry: () => void; } {
  const list = useNoteList(notebookId ? { notebookId, kind: 'compilation', showHidden: true, sort: 'updated', order: 'desc' } : null, { content: true });
  const { hasMore, loadingMore, loadMore } = list;
  useEffect(() => {
    if (!list.error && hasMore && !loadingMore) loadMore();
  }, [hasMore, loadingMore, loadMore, list.error]);
  const done = !list.loading && !list.placeholder && !list.error && !hasMore;
  const entries = useMemo(() => done ? [...list.notes, ...list.uncommitted] : null, [done, list.notes, list.uncommitted]);
  const rows = useMemo(() => entries ? entries.flatMap(entry => parseCompilationNote(entry, notebooks).row ?? []) : null, [entries, notebooks]);
  const boards = useMemo(() => rows ? rows.filter(isBoardRow) : null, [rows]);
  return { entries, rows, boards, retry: list.retry, error: list.error };
}

/** Every outline note of a notebook (without its text), read whole with this page's working changes: the 合輯 page's 大綱 tiles. Null while read. */
export function useNotebookOutlines(notebookId: string | null): { entries: NoteListItem[] | null; error: string; } {
  const list = useNoteList(notebookId ? { notebookId, kind: 'outline', showHidden: true, sort: 'updated', order: 'desc' } : null);
  const { hasMore, loadingMore, loadMore } = list;
  useEffect(() => {
    if (!list.error && hasMore && !loadingMore) loadMore();
  }, [hasMore, loadingMore, loadMore, list.error]);
  const done = !list.loading && !list.placeholder && !list.error && !hasMore;
  const entries = useMemo(() => done ? [...list.notes, ...list.uncommitted] : null, [done, list.notes, list.uncommitted]);
  return { entries, error: list.error };
}
