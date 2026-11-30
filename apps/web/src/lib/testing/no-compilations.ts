import { type CompilationRow, isNamedFocus } from '@mygitnotes/core/compilation';
import type { NamedFocusFiles } from '../use-named-focus-files.js';

/** A notebook without compilations, so without named Focus files: for a test of the default Focus or the old Focus file. */
export const NO_COMPILATIONS: NamedFocusFiles = {
  page: { rows: [] },
  invalid: [],
  change: () => true,
  save: async () => true,
  rowSaved: async () => true,
  hold: () => {
    throw new Error('No compilations to hold.');
  },
  capture: () => () => true,
  loading: false,
  saving: false,
  error: '',
  setError: () => {},
  writable: false,
  upgradeLoss: new Map(),
  listed: [],
};

/** A notebook's compilations as given, read once (`loading` while they are not); `change` answers as given and changes nothing. */
export const staticCompilations = (rows: CompilationRow[], extra: Partial<NamedFocusFiles> = {}): NamedFocusFiles => ({ ...NO_COMPILATIONS, page: { rows }, writable: true, listed: rows.map(row => ({ id: row.id, path: row.path, namedFocus: isNamedFocus(row) })), ...extra });

/** The row of a named Focus file `id` at `path` with the given note items and `focus`, as the controller reads it. */
export function namedFocusRow(id: string, notebookId: string, path: string, items: { id: string; path: string; }[], focus: CompilationRow['focus']): CompilationRow {
  return { id, name: id, notebookId, path, view: 'focus', kind: 'custom', items: items.map(item => ({ ...item, kind: 'note' as const, notebookId })), ...(focus ? { focus } : {}) };
}
