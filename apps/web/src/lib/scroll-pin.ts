/** How long the sections must keep their height before a pin lets go, and the longest a pin holds. */
const SETTLE_MS = 1000;
const LIMIT_MS = 5000;
/** What the person does to scroll or act themselves, which ends a pin at once. */
const RELEASING = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

/**
 * Scrolls `target` to the top of `scroller` and keeps it there while the sections settle: a section laid out for the first time, or one
 * that reads its height again, changes where everything after it starts, so each size change scrolls to the target again. The pin lets
 * go once the person scrolls or acts (wheel, touch, a press, a key), once the sections have kept their height for a second, after five
 * seconds at most, when the target is gone, or when the returned function is called.
 */
export function pinScroll(scroller: HTMLElement, target: () => HTMLElement | null, { behavior }: { behavior: ScrollBehavior; }): () => void {
  let requested: number | null = null;
  let settle: ReturnType<typeof setTimeout> | undefined;
  let released = false;
  const place = () => {
    const element = target();
    if (!element) return release();
    const top = scroller.scrollTop + element.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    if (requested !== null && Math.abs(top - requested) < 1) return;
    requested = top;
    scroller.scrollTo({ top, behavior });
  };
  const resized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
    if (released) return;
    place();
    if (released) return;
    clearTimeout(settle);
    settle = setTimeout(release, SETTLE_MS);
  });
  // Sections a part adds later are watched too.
  const added = typeof MutationObserver === 'undefined' ? null : new MutationObserver(records => {
    for (const record of records) for (const node of record.addedNodes) if (node instanceof Element) resized?.observe(node);
  });
  const limit = setTimeout(release, LIMIT_MS);
  function release() {
    if (released) return;
    released = true;
    clearTimeout(settle);
    clearTimeout(limit);
    resized?.disconnect();
    added?.disconnect();
    for (const type of RELEASING) scroller.removeEventListener(type, release, true);
  }
  for (const type of RELEASING) scroller.addEventListener(type, release, { capture: true, passive: true });
  place();
  if (released) return release;
  for (const child of scroller.children) resized?.observe(child);
  added?.observe(scroller, { childList: true });
  settle = setTimeout(release, SETTLE_MS);
  return release;
}
