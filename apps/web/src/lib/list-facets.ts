import type { NotebookFacets } from '@mygitnotes/core/note-query';
import type { FilterControls } from './filter-controls.js';
import { mergeNotebookFacets, queryNotebookIds } from './note-facets.js';

/** The counts the status and tag filters show: of the list's scope and kind, with every tag in force listed even when no note has it. */
export interface ListFacets {
  /** Null while the facets are still being answered. */
  total: number | null;
  statuses: Record<string, number>;
  tags: Record<string, number>;
}

/** Adds counts by key. */
const summed = (...counts: Record<string, number>[]) => {
  const sum: Record<string, number> = {};
  for (const each of counts) for (const [key, count] of Object.entries(each)) sum[key] = (sum[key] ?? 0) + count;
  return sum;
};

/**
 * An outline list counts its own documents, the same as the list shows; a list of every kind counts notes, outlines and compilations.
 * Hidden notes and folders are counted for notes only: an outline or a compilation has neither count, so a list of every kind keeps the notes'.
 */
export const kindFacets = (facet: NotebookFacets, kind: FilterControls['value']['kind']): NotebookFacets => {
  if (kind === 'all') {
    const kinds = [facet, facet.outlines, facet.compilations];
    return { ...facet, total: kinds.reduce((total, each) => total + each.total, 0), statuses: summed(...kinds.map(each => each.statuses)), tags: summed(...kinds.map(each => each.tags)) };
  }
  const counts = kind === 'outline' ? facet.outlines : null;
  return counts ? { ...facet, total: counts.total, hidden: 0, statuses: counts.statuses, tags: counts.tags, directories: {} } : facet;
};

export function listFacets(filters: FilterControls, facets: Record<string, NotebookFacets> | undefined): ListFacets {
  const { value } = filters;
  const merged = mergeNotebookFacets(queryNotebookIds(filters.notebooks, value.notebookId, value.folders).flatMap(id => facets?.[id] ? [kindFacets(facets[id], value.kind)] : []));
  const tags: Record<string, number> = { ...merged.tags };
  for (const tag of value.tags) tags[tag] ??= 0;
  return { total: facets ? merged.total : null, statuses: merged.statuses, tags };
}
