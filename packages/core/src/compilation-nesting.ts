import { isCompilationPath } from './compilation-format.js';
import type { CompilationView } from './compilation.js';

/**
 * Compilations inside compilations, one level deep. A compilation item is a `note` item whose path is a compilation
 * file; no item kind of its own, so a Core that knows no nesting reads it as a note. The open compilation expands its
 * compilation items; theirs never expand, so a hand-written file that nests deeper or forms a cycle stops there.
 */

/** Whether an item names a compilation: a note item whose path ends in `.compilation.yml`. */
export const isCompilationItem = (item: { kind: string; path?: string; }): boolean => item.kind === 'note' && typeof item.path === 'string' && isCompilationPath(item.path);

/** How a compilation item of a compilation shown at `level` shows: expanded inside the open compilation (level 0), a reference naming it below. */
export const nestedItemShows = (level: number): 'expanded' | 'reference' => level === 0 ? 'expanded' : 'reference';

/** The display a nested compilation shows in: its default display, but never Focus, which is top-level only; a Focus compilation reads as a book. */
export const nestedDisplay = (view: CompilationView): Exclude<CompilationView, 'focus' | 'graph'> => view === 'focus' ? 'book' : view === 'graph' ? 'board' : view;

/** Why a compilation cannot become an item: it is the compilation itself, or it holds compilations, which would nest two levels. */
export type NestingRefusal = 'self' | 'nested';

/**
 * Whether a compilation's listing metadata (`compilationFields`) says it holds compilations: compilation items of a
 * custom one, or a dynamic filter whose type takes compilations.
 */
export function holdsCompilations(metadata: Readonly<Record<string, unknown>>): boolean {
  return (typeof metadata.compilations === 'number' && metadata.compilations > 0) || metadata.sourceType === 'compilation' || metadata.sourceType === 'all';
}

/**
 * Why `candidate` may not be added to the compilation `target`, or undefined when it may: a note that is not a
 * compilation always may. `metadata` is the candidate's listing metadata, where its id and its compilation count are.
 */
export function nestingRefusal(target: { path: string; id: string; }, candidate: { path: string; }, metadata: Readonly<Record<string, unknown>>): NestingRefusal | undefined {
  if (!isCompilationPath(candidate.path)) return undefined;
  if (candidate.path === target.path || metadata.id === target.id) return 'self';
  if (holdsCompilations(metadata)) return 'nested';
  return undefined;
}
