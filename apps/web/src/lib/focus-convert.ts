import { type CompilationDisplay, type CompilationFilterSource, type CompilationRow, focusFromPanes, toFocusRefusal } from '@mygitnotes/core/compilation';
import type { FocusLayout } from '@mygitnotes/core/focus-page';
import type { NoteQuery } from '@mygitnotes/core/note-query';

/**
 * 轉換 (spec 2026-11-29-focus-compilation): a compilation moves between the Notes page's Focus menu and the 合輯 page by
 * changing its default display, keeping its path, id, items and `focus`. These are the choices its dialogs offer and
 * the rows they write; the writes themselves are `useCompilationConversion`'s.
 */

/** What a compilation made from the default Focus holds: its open notes (custom) or the Notes filters in force (dynamic). */
export type ConvertContents = 'open' | 'filter';

/** The answer of the 轉成合輯 dialog: the display, and for the default Focus the new compilation's name and contents. */
export interface ToCompilationAnswer {
  display: CompilationDisplay;
  name?: string;
  contents?: ConvertContents;
}

/** The Notes filter fields a dynamic compilation's source stores; the search text, live states and the list's own view are not stored. */
export type NotesFilter = Pick<NoteQuery, 'notebookId' | 'folders' | 'descendants' | 'tags' | 'tagMode' | 'status' | 'kind' | 'showHidden'>;

/**
 * The Notes filters in force as a dynamic compilation's source, in `notebookId`: undefined when they span every
 * notebook, which no source names. An empty filter is every note of the notebook; the file stores the oldest shape that
 * expresses it (`sourceFile`).
 */
export function notesFilterSource(filter: NotesFilter, notebookId: string): CompilationFilterSource | undefined {
  if (filter.notebookId === 'all') return undefined;
  return { kind: 'filter', tags: filter.tags, match: filter.tagMode, folders: filter.folders, recursive: filter.descendants, ...(filter.status ? { status: filter.status } : {}), type: filter.kind, hidden: filter.showHidden, notebookId };
}

/**
 * 轉成合輯 of the default Focus: a new compilation `name` (its path decided when it is written) in `display`, holding the
 * distinct notes of the panes as items in tree order with `focus` naming them by id (`open`), or the Notes filters in
 * force as its source (`filter`). Throws when the filter spans every notebook.
 */
export function defaultFocusCompilation({ layout, name, notebookId, notebookOf, display, contents, filter }: { layout: FocusLayout; name: string; notebookId: string; notebookOf: (path: string) => string; display: CompilationDisplay; contents: ConvertContents; filter: NotesFilter; }): CompilationRow {
  const base = { id: crypto.randomUUID(), name, notebookId, path: '', view: display };
  if (contents === 'filter') {
    const source = notesFilterSource(filter, notebookId);
    if (!source) throw new Error('A dynamic compilation draws from one notebook');
    return { ...base, kind: 'dynamic', source };
  }
  const { items, focus } = focusFromPanes(layout);
  return { ...base, kind: 'custom', items: items.map(item => ({ id: item.id, kind: 'note', path: (item as { path: string; }).path, notebookId: notebookOf((item as { path: string; }).path) })), focus };
}

/** Why 轉成 Focus is shown disabled: the compilation cannot be written, its notes come from a filter, or it holds more notes than a Focus holds tabs. */
export type ToFocusUnavailable = 'readOnly' | 'dynamic' | 'tab-limit';

/** Why `row` cannot be turned into a named Focus here, or undefined when it can. */
export function toFocusUnavailable(row: CompilationRow, writable: boolean): ToFocusUnavailable | undefined {
  return toFocusRefusal(row) ?? (writable ? undefined : 'readOnly');
}

/** How many notes (note and compilation items) a compilation turned into a Focus opens as tabs. */
export const focusTabsOf = (row: CompilationRow) => row.kind === 'custom' ? row.items.filter(item => item.kind === 'note').length : 0;
