import { compilationTiles } from './board/listing.js';
import { overlayDraftLookup } from './draft-overlay.js';
import { lookupNotes } from './notes-api.js';
import { COMPILATION_DISPLAYS, type CompilationDisplay, compilationsRoute, safeRelative } from './routes.js';
import type { NoteQueryScope } from './use-note-queries.js';

interface LastCompilation {
  path: string;
  display: CompilationDisplay | null;
}

const key = (workspace: string, notebook: string) => `github-notes:last-compilation:${JSON.stringify([workspace, notebook])}`;
const isDisplay = (value: unknown): value is CompilationDisplay => COMPILATION_DISPLAYS.some(display => display === value);

export function readLastCompilation(workspace: string, notebook: string): LastCompilation | null {
  try {
    const saved = JSON.parse(localStorage.getItem(key(workspace, notebook)) ?? 'null');
    if (typeof saved?.path !== 'string' || !saved.path || !safeRelative(saved.path) || !(saved.display === null || isDisplay(saved.display))) return null;
    return { path: saved.path, display: saved.display };
  } catch {
    return null;
  }
}

export function rememberLastCompilation(workspace: string, notebook: string, last: LastCompilation): void {
  try {
    localStorage.setItem(key(workspace, notebook), JSON.stringify(last));
  } catch {
    // A browser that refuses storage still opens compilations.
  }
}

export function forgetLastCompilation(workspace: string, notebook: string): void {
  try {
    localStorage.removeItem(key(workspace, notebook));
  } catch {
    // Storage is optional.
  }
}

/** A navigation action, never a redirect on arrival. Check only the remembered row against the same catalog and working drafts as the listing. */
export async function lastCompilationRoute(scope: NoteQueryScope, notebookId: string): Promise<string> {
  const overview = compilationsRoute(notebookId);
  const last = scope.sourceId && readLastCompilation(scope.sourceId, notebookId);
  if (!last) return overview;
  const refs = [{ notebookId, path: last.path }];
  try {
    const { notes } = await lookupNotes(refs, { revisions: scope.revisions });
    const entries = overlayDraftLookup(refs, notes, scope.drafts);
    if (entries.some(entry => entry.kind === 'outline') || compilationTiles(entries).length) return compilationsRoute(notebookId, last.path, { display: last.display });
    forgetLastCompilation(scope.sourceId, notebookId);
  } catch {
    // A failed catalog read is not evidence of a deleted file. Let the overview handle the listing and its error.
  }
  return overview;
}
