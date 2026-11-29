import { useEffect, useState } from 'react';

/** How far past the visible part of its scroller an element counts as near: one scroller's size on every side. */
export const NEAR_MARGIN = '100% 100% 100% 100%';

/** The nearest ancestor of `element` that scrolls, or null for the page. */
export function scrollerOf(element: Element): HTMLElement | null {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    const style = getComputedStyle(parent);
    if (/(auto|scroll)/.test(`${style.overflowY} ${style.overflowX}`)) return parent;
  }
  return null;
}

type Listener = (near: boolean) => void;
interface Shared {
  observer: IntersectionObserver;
  listeners: Map<Element, Listener>;
}

/** One observer per scroller, shared by every element in it. */
const observers = new Map<HTMLElement | null, Shared>();

function observe(element: Element, listener: Listener): () => void {
  const root = scrollerOf(element);
  let shared = observers.get(root);
  if (!shared) {
    const listeners = new Map<Element, Listener>();
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) listeners.get(entry.target)?.(entry.isIntersecting);
    }, { root, rootMargin: NEAR_MARGIN });
    shared = { observer, listeners };
    observers.set(root, shared);
  }
  const { observer, listeners } = shared;
  listeners.set(element, listener);
  observer.observe(element);
  return () => {
    observer.unobserve(element);
    listeners.delete(element);
    if (!listeners.size) {
      observer.disconnect();
      if (observers.get(root) === shared) observers.delete(root);
    }
  };
}

/**
 * Tells `listener` whenever `element` comes within a scroller's size of the part of its scroller in view, or leaves it, for
 * code outside React; where the browser cannot say, it is near at once. Returns the stop.
 */
export function observeNear(element: Element, listener: Listener): () => void {
  if (typeof IntersectionObserver === 'undefined') {
    listener(true);
    return () => {};
  }
  return observe(element, listener);
}

/**
 * Whether `element` is within a scroller's size of the part of its scroller in view, so what it holds can be built before
 * the reader reaches it. False until the browser has said; true where the browser cannot say.
 */
export function useNearViewport(element: Element | null): boolean {
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!element) return;
    if (typeof IntersectionObserver === 'undefined') {
      /* eslint-disable-next-line react/set-state-in-effect -- Without an observer there is no later moment that could say. */
      setNear(true);
      return;
    }
    return observe(element, setNear);
  }, [element]);
  return near;
}

/** How far inside the scroller's edges a slot must reach to count as the one in view. */
export const IN_VIEW_INSET_PX = 40;

/**
 * The first note slot (`data-inline-slot`) that `scroller` shows, in document order: the one the compilation's shared toolbar
 * serves while no slot has had focus. Measured again, once a frame at most, as the scroller scrolls or resizes and as what it
 * holds changes. Without layout (a test DOM) the first slot.
 */
export function useSlotInView(scroller: HTMLElement | null): string | null {
  const [slot, setSlot] = useState<string | null>(null);
  useEffect(() => {
    if (!scroller) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const slots = [...scroller.querySelectorAll<HTMLElement>('[data-inline-slot]')];
      const box = scroller.getBoundingClientRect();
      const inset = Math.min(IN_VIEW_INSET_PX, box.height / 4, box.width / 4);
      const shown = box.width || box.height
        ? slots.find(element => {
          const at = element.getBoundingClientRect();
          return at.bottom > box.top + inset && at.top < box.bottom - inset && at.right > box.left + inset && at.left < box.right - inset;
        })
        : slots[0];
      setSlot(shown?.dataset.inlineSlot ?? null);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    measure();
    scroller.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    const observer = new MutationObserver(schedule);
    observer.observe(scroller, { childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      scroller.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [scroller]);
  return slot;
}
