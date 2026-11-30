import { useEffect, useMemo, useRef, useState } from 'react';
import { type CompilationRow, focusFromPanes, isNamedFocus, namedFocusPanes, toFocusRefusal, withFocusPanes } from '@mygitnotes/core/compilation';
import { type Focus, type FocusLayout, focusPanes, notebookFocuses, relocateFocusLayout } from '@mygitnotes/core/focus-page';
import type { NamedFocusFiles } from './use-named-focus-files.js';
import type { FocusPageController } from './use-focus-page.js';

type Custom = Extract<CompilationRow, { kind: 'custom'; }>;

/** A Focus of the Focus menu besides the default one. */
export interface NamedFocusEntry extends Focus {
  /**
   * An old named Focus of `.github-notes-focus.yaml`, listed and shown read-only until the file is converted; else a
   * named Focus file (a custom compilation arranged as Focus) at `path`.
   */
  legacy: boolean;
  /**
   * Shown but never written from the Notes page: an old named Focus, or a file whose tabs and untabbed note items pass
   * the tab limit, whose panes show only some of its notes, so a write would drop the others.
   */
  readOnly: boolean;
  path?: string;
}

/** A notebook of the repository, by the folder that holds its notes. */
export interface FocusNotebook {
  id: string;
  root: string;
}

/** The notebook of `notebooks` whose root holds `path` (the longest root wins, as nested roots allow); `fallback` when none does. */
export function notebookAt(notebooks: readonly FocusNotebook[], path: string, fallback: string): string {
  let found: FocusNotebook | undefined;
  for (const notebook of notebooks) if (path.startsWith(`${notebook.root.replace(/\/$/, '')}/`) && (!found || notebook.root.length > found.root.length)) found = notebook;
  return found?.id ?? fallback;
}

interface Options {
  /** The notebook's named Focus files, and its other compilations as listed. */
  compilations: NamedFocusFiles;
  /** The old Focus file, read for its named Focuses until it is converted. */
  legacy: FocusPageController;
  notebookId: string;
  notebooks: readonly FocusNotebook[];
}

/**
 * The named Focuses of a notebook the Notes page shows: its compilation files that are named Focuses, read and written
 * through the compilation controller (written after its pause of quiet), then the old file's named Focuses, read-only.
 * A named Focus's tabs name notes by path here, as the default Focus's do; a write gives them back as item tabs, its note
 * items following them.
 */
export function useNamedFocuses({ compilations, legacy, notebookId, notebooks }: Options) {
  const rows = compilations.page.rows;
  const notebookOf = (path: string) => notebookAt(notebooks, path, notebookId);
  const legacyReady = !legacy.loading && !legacy.error;
  // Notes this page moved, by their earlier path: a named Focus's tabs show them where they lie now until its file, which
  // the move rewrites, is read again.
  const [moves, setMoves] = useState<ReadonlyMap<string, string>>(() => new Map());
  const panesOf = (row: Custom): FocusLayout => {
    const layout = namedFocusPanes(row);
    if (!moves.size) return layout;
    const followed = structuredClone(layout);
    return relocateFocusLayout(followed, path => moves.get(path) ?? path) ? followed : layout;
  };
  const files = useMemo(() => rows.filter((row): row is Custom => row.notebookId === notebookId && isNamedFocus(row)), [rows, notebookId]);
  // A move is forgotten once no file names its earlier path.
  useEffect(() => {
    const named = new Set(files.flatMap(row => focusPanes(namedFocusPanes(row)).flatMap(pane => pane.tabs.map(tab => tab.path))));
    /* eslint-disable react/set-state-in-effect -- Moves are settled against the files after each read. */
    setMoves(current => [...current.keys()].every(path => named.has(path)) ? current : new Map([...current].filter(([path]) => named.has(path))));
    /* eslint-enable react/set-state-in-effect */
  }, [files]);
  const focuses = useMemo((): NamedFocusEntry[] => {
    const own = files.map(row => ({ id: row.id, notebookId, name: row.name, legacy: false, readOnly: toFocusRefusal(row) !== undefined, path: row.path, ...panesOf(row) }));
    const ids = new Set(own.map(focus => focus.id));
    const old = legacyReady ? notebookFocuses(legacy.page, notebookId).filter(focus => !ids.has(focus.id)).map(focus => ({ ...focus, legacy: true, readOnly: true })) : [];
    return [...own, ...old];
    // eslint-disable-next-line react-hooks/exhaustive-deps -- panesOf reads `moves`.
  }, [files, moves, notebookId, legacyReady, legacy.page]);
  // The rows this render's writes started from and what they left, so a second write before the next render builds on the first.
  const written = useRef<{ base: CompilationRow[]; rows: CompilationRow[]; }>(undefined);
  const latest = () => written.current?.base === rows ? written.current.rows : rows;
  const write = (next: CompilationRow[]) => {
    if (!compilations.change({ rows: next })) return false;
    written.current = { base: rows, rows: next };
    return true;
  };
  const fileOf = (id: string) => latest().find((row): row is Custom => row.id === id && row.notebookId === notebookId && isNamedFocus(row));

  /** Whether `id` names a named Focus file that may be written; an old named Focus, or one over the tab limit, never is. */
  const isFile = (id: string) => focuses.some(focus => focus.id === id && !focus.readOnly);
  /** Writes the named Focus `id` with `change` applied to its panes; false when it is no named Focus file or the write is refused. Throws what `change` throws. */
  const change = (id: string, edit: (layout: FocusLayout) => FocusLayout): boolean => {
    const row = fileOf(id);
    if (!row || toFocusRefusal(row)) return false;
    const next = withFocusPanes(row, edit(panesOf(row)), notebookOf);
    return write(latest().map(candidate => candidate === row ? next : candidate));
  };
  /** Writes `layout` as a new named Focus `label` at the notebook root; its id, or undefined when the write is refused. */
  const name = (layout: FocusLayout, label: string): string | undefined => {
    const { items, focus } = focusFromPanes(layout);
    const row: Custom = { id: crypto.randomUUID(), name: label, notebookId, path: '', view: 'focus', kind: 'custom', items: items.map(item => ({ id: item.id, kind: 'note' as const, notebookId: notebookOf((item as { path: string; }).path), path: (item as { path: string; }).path })), focus };
    return write([...latest(), row]) ? row.id : undefined;
  };
  /** Renames the named Focus file `id`; a note item no tab named yet becomes a tab, as it is shown, so the write keeps it. */
  const rename = (id: string, label: string): boolean => {
    const row = fileOf(id);
    if (!row || toFocusRefusal(row)) return false;
    const next = { ...withFocusPanes(row, namedFocusPanes(row), notebookOf), name: label };
    return write(latest().map(candidate => candidate === row ? next : candidate));
  };
  /** Deletes the named Focus file `id`; its notes stay. */
  const remove = (id: string): boolean => {
    const row = fileOf(id);
    return row ? write(latest().filter(candidate => candidate !== row)) : false;
  };
  /** Shows the notes `move` gives a new path at that path in the named Focuses' tabs, until their files are read again. */
  const relocate = (move: (path: string) => string) => {
    const moved = files.flatMap(row => focusPanes(panesOf(row)).flatMap(pane => pane.tabs.map(tab => [tab.path, move(tab.path)] as const))).filter(([from, to]) => from !== to);
    if (moved.length) setMoves(current => new Map([...[...current].map(([from, to]) => [from, move(to)] as const), ...moved]));
  };
  /** The path of the compilation `id` of this notebook when it is no named Focus: `?focus=<id>` shows it on the 合輯 page. */
  const compilationAt = (id: string) => compilations.listed.find(entry => entry.id === id && !entry.namedFocus)?.path;

  /** Writes the files waiting for their pause now; false only when the write of the named Focus `id` failed (the controller reports it and drops its row). */
  const saved = (id: string) => compilations.rowSaved(id);

  // While either is read, the Focus asked for may be among them: the default stands in, and the one shown last is kept.
  return { focuses, available: !compilations.loading && !legacy.loading, error: compilations.error, isFile, change, name, saved, rename, remove, relocate, compilationAt, notebookOf };
}
export type NamedFocuses = ReturnType<typeof useNamedFocuses>;
