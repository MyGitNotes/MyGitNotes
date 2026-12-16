import { useCallback, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';

/** How long the pointer rests on an anchor, or keyboard focus stays on it, before its card opens. */
export const HOVER_CARD_OPEN_MS = 450;
/** The grace period between leaving an anchor and entering its card, so the gap between them does not close it. */
export const HOVER_CARD_CLOSE_MS = 180;

/** What a hover card shows, and the element it belongs to (a list row, a link), which takes focus back when the card closes. */
export interface HoverCardAnchor {
  anchor: HTMLElement;
}

/** The handlers a hover card spreads on itself. */
export interface HoverCardProps {
  onPointerEnter: () => void;
  onPointerLeave: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
}

/**
 * Whether this device can hover: a phone or tablet held by touch reports no hover, and opens no card even when a stray mouse pointer
 * (one a lifted finger leaves behind) ends up over an anchor as the page scrolls or is pulled under it.
 */
export const deviceHovers = () => typeof window === 'undefined' || typeof window.matchMedia !== 'function' || window.matchMedia('(hover: hover)').matches;

const focusable = (card: HTMLElement) => Array.from(card.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], [role="combobox"]:not(:disabled), [tabindex]:not([tabindex="-1"])'));

/**
 * One hover card shared by many anchors (a list's rows, a page's links). An anchor opens it after the pointer rests on it, or after
 * keyboard focus rests on it (Tab or the arrow keys, not a click); it moves to another anchor at once while it is open, stays while the
 * pointer is on it or one of its menus is open, and closes on Escape, on leaving, or when focus leaves both the anchor and the card. Only
 * a mouse opens it, and only on a device that hovers: on a touch screen no touch, drag, pull, swipe, long press or focus coming back
 * from a menu brings it up.
 *
 * `anchor` takes the anchor's events, as React props (`useNoteHoverCard`) or delegated from a surface (`useLinkHoverCard`); `make`
 * builds the card's target when it shows, so it is measured where the anchor is then.
 */
export function useHoverCard<T extends HoverCardAnchor>() {
  const [target, setTarget] = useState<T | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const targetRef = useRef<T | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const overCard = useRef(false);
  const overAnchor = useRef(false);
  const menuOpen = useRef(false);
  /** A pointer press or a dismissal is landing focus on an anchor, not fresh keyboard navigation. */
  const suppressFocus = useRef(false);

  const set = useCallback((next: T | null) => {
    targetRef.current = next;
    setTarget(next);
  }, []);
  const clearTimer = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = undefined;
  };
  const close = useCallback((returnFocus = false) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = undefined;
    const closing = targetRef.current;
    overCard.current = false;
    overAnchor.current = false;
    menuOpen.current = false;
    set(null);
    if (returnFocus && closing?.anchor.isConnected) {
      suppressFocus.current = true;
      closing.anchor.focus();
      suppressFocus.current = false;
    }
  }, [set]);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const open = (anchor: HTMLElement, make: () => T, delay: number) => {
    clearTimer();
    const show = () => {
      timer.current = undefined;
      if (anchor.isConnected) set(make());
    };
    // A card that is open follows the pointer from anchor to anchor without waiting again; one for another anchor does not outlast focus moving on.
    if (targetRef.current && !delay) show();
    else {
      if (targetRef.current && targetRef.current.anchor !== anchor) set(null);
      timer.current = setTimeout(show, delay);
    }
  };
  const scheduleClose = () => {
    clearTimer();
    timer.current = setTimeout(() => {
      timer.current = undefined;
      if (!overCard.current && !overAnchor.current && !menuOpen.current && !card.current?.contains(document.activeElement)) close();
    }, HOVER_CARD_CLOSE_MS);
  };

  // Escape closes the card wherever focus is, unless a menu inside the card is open (the menu takes that Escape).
  useEffect(() => {
    if (!target) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || menuOpen.current) return;
      const inside = card.current?.contains(document.activeElement) || target.anchor.contains(document.activeElement);
      close(Boolean(inside));
    };
    // In the capture phase: the status select stops its keys from bubbling out of its row.
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [target, close]);

  /** The events of an anchor, whichever way they reach it. */
  const anchor = {
    pointerEnter: (element: HTMLElement, pointerType: string, make: () => T) => {
      if (pointerType !== 'mouse' || !deviceHovers()) return;
      overAnchor.current = true;
      open(element, make, targetRef.current ? 0 : HOVER_CARD_OPEN_MS);
    },
    pointerLeave: () => {
      overAnchor.current = false;
      if (targetRef.current) scheduleClose();
      else clearTimer();
    },
    pointerDown: () => {
      suppressFocus.current = true;
      setTimeout(() => {
        suppressFocus.current = false;
      }, 0);
    },
    /** Focus landed on the anchor itself. Only focus that came from the keyboard opens the card; a click focuses its anchor too. */
    focus: (element: HTMLElement, make: () => T) => {
      if (suppressFocus.current || !deviceHovers()) return;
      open(element, make, HOVER_CARD_OPEN_MS);
    },
    /** Focus left the anchor itself for `next`. */
    blur: (next: EventTarget | null) => {
      if (next instanceof Node && card.current?.contains(next)) return;
      if (!overCard.current && !overAnchor.current) {
        if (targetRef.current) scheduleClose();
        else clearTimer();
      }
    },
    /** From the anchor, the right arrow moves into its open card. */
    keyDown: (element: HTMLElement, event: Pick<KeyboardEvent, 'key' | 'preventDefault'>) => {
      if (event.key !== 'ArrowRight' || targetRef.current?.anchor !== element || !card.current) return;
      const first = focusable(card.current)[0];
      if (!first) return;
      event.preventDefault();
      first.focus();
    },
  };

  /** Event handlers for the card itself. */
  const cardProps: HoverCardProps = {
    onPointerEnter: () => {
      overCard.current = true;
      clearTimer();
    },
    onPointerLeave: () => {
      overCard.current = false;
      scheduleClose();
    },
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (event.key !== 'Tab' || !card.current) return;
      const controls = focusable(card.current);
      const at = controls.indexOf(document.activeElement as HTMLElement);
      // Tabbing past either end of the card gives focus back to its anchor; the arrow keys move on from there.
      if (event.shiftKey ? at <= 0 : at === controls.length - 1) {
        event.preventDefault();
        close(true);
      }
    },
  };

  /** A menu in the card (the status menu) is open: the card stays until it closes. */
  const holdOpen = (held: boolean) => {
    menuOpen.current = held;
    if (!held && !overCard.current && !overAnchor.current) scheduleClose();
  };

  /** Explicit details buttons bypass hover delay and put the keyboard directly in the card. */
  const show = (next: T) => {
    clearTimer();
    set(next);
    requestAnimationFrame(() => {
      if (targetRef.current === next && card.current) focusable(card.current)[0]?.focus();
    });
  };
  return { target, card, anchor, cardProps, close, holdOpen, show };
}
