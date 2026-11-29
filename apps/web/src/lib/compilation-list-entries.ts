import type { CompilationItem } from '@mygitnotes/core/compilation';
import type { NoteListItem } from '@mygitnotes/core/note-query';
import { type CompilationAsset, compilationItemTitle } from '../components/CompilationCard.js';
import type { BookEntry } from './book-chapters.js';

/**
 * A lane's items as the rows of its list, the book contents' rows: a chapter heading at the top level with the items under it one level
 * down, each row anchored at its item's id.
 */
export function listEntries(items: readonly CompilationItem[], notes: NoteListItem[], assets: CompilationAsset[]): BookEntry[] {
  let chaptered = false;
  return items.map(item => {
    if (item.kind === 'heading') {
      chaptered = true;
      return { anchor: item.id, title: item.title, level: 0, heading: true };
    }
    const note = item.kind === 'note' ? notes.find(candidate => candidate.path === item.path && candidate.notebookId === item.notebookId) : undefined;
    return { anchor: item.id, title: compilationItemTitle(item, notes, assets), level: chaptered ? 1 : 0, ...(item.kind === 'note' ? { note: true, ...(note?.status ? { status: note.status } : {}) } : {}) };
  });
}

/** A board's cards as the rows of its list: each section a heading with its cards one level down, then the cards in no section. */
export function boardListEntries(sections: readonly { key: string; title: string; }[], cards: readonly { key: string; section?: string; title: string; note?: boolean; status?: string; }[]): BookEntry[] {
  const row = (card: (typeof cards)[number], level: 0 | 1): BookEntry => ({ anchor: `card:${card.key}`, title: card.title, level, ...(card.note ? { note: true, ...(card.status ? { status: card.status } : {}) } : {}) });
  return [...sections.flatMap(section => [{ anchor: `section:${section.key}`, title: section.title, level: 0 as const, heading: true }, ...cards.filter(card => card.section === section.key).map(card => row(card, 1))]), ...cards.filter(card => !card.section || !sections.some(section => section.key === card.section)).map(card => row(card, 0))];
}
