import { type FocusEvent, type KeyboardEvent, type PointerEvent, useEffect } from 'react';
import type { NoteListItem } from '@mygitnotes/core/note-query';
import { type HoverCardAnchor, useHoverCard } from './use-hover-card.js';

export { HOVER_CARD_CLOSE_MS, HOVER_CARD_OPEN_MS } from './use-hover-card.js';

export interface HoverCardTarget extends HoverCardAnchor {
  note: NoteListItem;
  pointer?: boolean;
  /** Where the row sits, which places the card at the row's height. */
  rowRect: DOMRect;
  /** The note list column the row lives in, if any: the card opens beside it rather than over the list. */
  dockRect?: DOMRect;
}

const place = (note: NoteListItem, row: HTMLElement): HoverCardTarget => ({ note, anchor: row, rowRect: row.getBoundingClientRect(), dockRect: row.closest('.browse-column-list')?.getBoundingClientRect() });

/** The note list's hover card (`useHoverCard`): each row of the list is an anchor, with its handlers as React props. */
export function useNoteHoverCard(openPath?: string) {
  const { target, card, anchor, cardProps, close, holdOpen, show } = useHoverCard<HoverCardTarget>();

  // Selection can change while a pointer timer is pending. Never mount a stale preview (or read its excerpt).
  const suppressed = target?.pointer && target.note.path === openPath;
  useEffect(() => {
    if (suppressed) close();
  }, [suppressed, close]);

  /** Event handlers for the row of `note`. */
  const rowProps = (note: NoteListItem) => ({
    onPointerEnter: (event: PointerEvent<HTMLElement>) => {
      const row = event.currentTarget;
      if (note.path !== openPath) anchor.pointerEnter(row, event.pointerType, () => ({ ...place(note, row), pointer: true }));
    },
    onPointerLeave: anchor.pointerLeave,
    onPointerDown: anchor.pointerDown,
    onFocus: (event: FocusEvent<HTMLElement>) => {
      const row = event.currentTarget;
      if (event.target === row) anchor.focus(row, () => place(note, row));
    },
    onBlur: (event: FocusEvent<HTMLElement>) => {
      if (event.target === event.currentTarget) anchor.blur(event.relatedTarget);
    },
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (event.target === event.currentTarget) anchor.keyDown(event.currentTarget, event);
    },
  });

  return { target: suppressed ? null : target, card, rowProps, cardProps, close, holdOpen, show: (note: NoteListItem, row: HTMLElement) => show(place(note, row)) };
}
