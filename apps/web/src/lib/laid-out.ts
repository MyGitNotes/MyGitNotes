import { useEffect } from 'react';

/**
 * Set on a Book section's reading body once the browser has laid it out. From then on the body skips its layout and painting while it
 * is far from view (`content-visibility: auto` in `workspace.css`) and keeps the height it was laid out at, so a long book scrolls as a
 * short one does, and its scroll position and overview rail stay where they were. Before its first layout it has no height to keep.
 */
export const LAID_OUT_ATTRIBUTE = 'data-laid-out';

/** Marks `element` with `LAID_OUT_ATTRIBUTE` once the browser has given it a size; where the browser cannot say, never. */
export function useLaidOut(element: HTMLElement | null, on = true) {
  useEffect(() => {
    if (!on || !element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      observer.disconnect();
      element.setAttribute(LAID_OUT_ATTRIBUTE, '');
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [element, on]);
}
