import { useMemo } from 'react';
import { useNoteViewPreferences } from '../../lib/editor-preferences.js';
import { usePhone } from '../../lib/use-phone.js';
import { domRailAdapter } from './dom-adapter.js';
import { OverviewRail } from './OverviewRail.js';

/** The book's entries: the headings of its chapters and note sections (`BookChapter`, `BookSection`, `BookFolder`). */
const BOOK_ENTRIES = '[data-book-anchor]';

/**
 * The overview rail of a book's body, the note editor's own, in place of the body's scrollbar: chapter and note heading marks, the
 * notes' minimap, a thumb that drags. It shows where the note editor's does, on a desktop while the view setting has it on, in
 * continuous and paged reading alike. A sibling of the body, so the body's changes never include the rail's own.
 */
export function BookOverviewRail({ body }: { body: HTMLElement | null; }) {
  const { overviewRail } = useNoteViewPreferences();
  const phone = usePhone();
  const adapter = useMemo(() => body ? domRailAdapter(body, { entries: BOOK_ENTRIES }) : null, [body]);
  return overviewRail && !phone && adapter ? <OverviewRail adapter={adapter} /> : null;
}
