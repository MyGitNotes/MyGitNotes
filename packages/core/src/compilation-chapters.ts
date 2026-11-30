import { isHeadingItem } from './compilation-format.js';

/** The items that name content: every item but the chapter headings. */
export function contentItems<T extends { kind: string; }>(items: readonly T[]): Exclude<T, { kind: 'heading'; }>[] {
  return items.filter((item): item is Exclude<T, { kind: 'heading'; }> => item.kind !== 'heading');
}
/** One chapter of a compilation: a heading and the items up to the next one, or a single item before the first heading. */
export interface CompilationChapter<T extends { kind: string; }> {
  heading?: Extract<T, { kind: 'heading'; }>;
  items: Exclude<T, { kind: 'heading'; }>[];
}
/**
 * The chapter structure of a flat item list: each heading collects the items after it up to the next heading,
 * and an item before the first heading is a chapter of its own. A list without headings gives one chapter per item.
 */
export function compilationChapters<T extends { kind: string; }>(items: readonly T[]): CompilationChapter<T>[] {
  const chapters: CompilationChapter<T>[] = [];
  let current: CompilationChapter<T> | undefined;
  for (const item of items) {
    if (isHeadingItem(item)) chapters.push(current = { heading: item, items: [] });
    else if (current) current.items.push(item as Exclude<T, { kind: 'heading'; }>);
    else chapters.push({ items: [item as Exclude<T, { kind: 'heading'; }>] });
  }
  return chapters;
}

/** Inserts an item as the last item of the chapter a heading starts (before the next heading), or at the end when no heading is named or found. */
export function addToChapter<T extends { id: string; kind: string; }>(items: readonly T[], item: T, headingId?: string): T[] {
  const start = headingId === undefined ? -1 : items.findIndex(candidate => candidate.id === headingId && candidate.kind === 'heading');
  if (start < 0) return [...items, item];
  const next = items.findIndex((candidate, index) => index > start && candidate.kind === 'heading');
  const at = next < 0 ? items.length : next;
  return [...items.slice(0, at), item, ...items.slice(at)];
}
