import { type FocusEvent, type KeyboardEvent, type PointerEvent, useRef } from 'react';
import { type HoverCardAnchor, useHoverCard } from './use-hover-card.js';

export interface LinkHoverTarget extends HoverCardAnchor {
  /** Tells one opening of the card from the next, so a card for another link starts afresh. */
  id: number;
  /** Where the link sits when its card opens. */
  rect: DOMRect;
}

const LINK = '[data-workspace-link]';
/** The card is rendered under the surface, so its own links would reach the surface's handlers; they open no card. */
const CARD = '[data-link-preview]';
const linkOf = (node: EventTarget | null) => node instanceof Element && !node.closest(CARD) ? node.closest<HTMLElement>(LINK) : null;
let opened = 0;
const place = (link: HTMLElement): LinkHoverTarget => ({ id: ++opened, anchor: link, rect: link.getBoundingClientRect() });
const unmoved = (rect: DOMRect, now: DOMRect) => rect.left === now.left && rect.top === now.top && rect.width === now.width && rect.height === now.height;

/**
 * The preview card of the workspace links on a surface (`useHoverCard`). Links are drawn by the editors and the Markdown renderer rather
 * than by React, so the surface delegates their events: `surfaceProps` go on the surface, as React handlers, since an editor may be
 * portaled out of the surface's DOM while staying in its React tree. `accepts` says whether a link has a card (an internal one).
 */
export function useLinkHoverCard(accepts: (link: HTMLElement) => boolean) {
  const { target, card, anchor, cardProps, close } = useHoverCard<LinkHoverTarget>();
  /** The link the pointer is over, when it has a card. */
  const hovered = useRef<HTMLElement | null>(null);
  /** Coming back to the open card's link, as from the card itself, keeps that card unless the link has moved since. */
  const cardFor = (link: HTMLElement) => target?.anchor === link && unmoved(target.rect, link.getBoundingClientRect()) ? target : place(link);
  const leave = () => {
    if (!hovered.current) return;
    hovered.current = null;
    anchor.pointerLeave();
  };
  const surfaceProps = {
    onPointerOver: (event: PointerEvent<HTMLElement>) => {
      const link = linkOf(event.target);
      if (link === hovered.current) return;
      leave();
      if (!link || !accepts(link)) return;
      hovered.current = link;
      anchor.pointerEnter(link, event.pointerType, () => cardFor(link));
    },
    onPointerOut: (event: PointerEvent<HTMLElement>) => {
      const link = hovered.current;
      if (link && !(event.relatedTarget instanceof Node && link.contains(event.relatedTarget))) leave();
    },
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (!linkOf(event.target)) return;
      anchor.pointerDown();
      // Pressing the link follows it (or places the caret in it); its card has nothing more to offer.
      close();
    },
    onFocus: (event: FocusEvent<HTMLElement>) => {
      const link = linkOf(event.target);
      if (link && event.target === link && accepts(link)) anchor.focus(link, () => cardFor(link));
    },
    onBlur: (event: FocusEvent<HTMLElement>) => {
      if (linkOf(event.target) === event.target) anchor.blur(event.relatedTarget);
    },
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      const link = linkOf(event.target);
      if (link && event.target === link) anchor.keyDown(link, event);
    },
  };
  return { target, card, cardProps, close, surfaceProps };
}
