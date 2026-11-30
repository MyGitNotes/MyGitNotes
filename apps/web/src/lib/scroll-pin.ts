/** How long the sections must keep their height before a pin lets go, and the longest a pin holds. */
const SETTLE_MS = 1000;
const LIMIT_MS = 5000;
/** A smooth scroll that never says it ended (no `scrollend`) counts as ended after this long. */
const SMOOTH_MS = 1500;
/** What the person does to scroll or act themselves, which ends a pin at once. */
const RELEASING = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

/**
 * Scrolls `target` to the top of `scroller` and keeps it there while the sections settle: a section laid out for the first time, or one
 * that reads its height again, changes where everything after it starts. The first scroll glides (`smooth`) undisturbed, since sending it
 * again would start its easing over and slow it down; once it has ended, the target is put back at the top at once whenever it is not
 * there: after a glide that stopped short or went past it, after each size change, and after the browser moved the scroll position
 * itself. The pin lets go once the person scrolls or acts
 * (wheel, touch, a press, a key), once the sections have kept their height for a second after the glide, after five seconds at most,
 * when the target is gone, or when the returned function is called.
 */
export function pinScroll(scroller: HTMLElement, target: () => HTMLElement | null, { behavior }: { behavior: ScrollBehavior; }): () => void {
  let gliding = behavior === 'smooth';
  let settle: ReturnType<typeof setTimeout> | undefined;
  let released = false;
  const wait = () => {
    clearTimeout(settle);
    if (!gliding) settle = setTimeout(release, SETTLE_MS);
  };
  // The first scroll is always sent; a later one only for a target off the top.
  const place = (first: boolean) => {
    const element = target();
    if (!element) return release();
    const offset = element.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    if (!first && Math.abs(offset) < 1) return;
    scroller.scrollTo({ top: scroller.scrollTop + offset, behavior: first ? behavior : 'auto' });
  };
  const check = () => {
    if (released || gliding) return;
    place(false);
    if (!released) wait();
  };
  const glided = () => {
    if (!gliding) return;
    gliding = false;
    clearTimeout(glide);
    check();
  };
  const resized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(check);
  // Sections a part adds later are watched too.
  const added = typeof MutationObserver === 'undefined' ? null : new MutationObserver(records => {
    for (const record of records) for (const node of record.addedNodes) if (node instanceof Element) resized?.observe(node);
  });
  const limit = setTimeout(release, LIMIT_MS);
  const glide = gliding ? setTimeout(glided, SMOOTH_MS) : undefined;
  function release() {
    if (released) return;
    released = true;
    clearTimeout(settle);
    clearTimeout(limit);
    clearTimeout(glide);
    resized?.disconnect();
    added?.disconnect();
    scroller.removeEventListener('scrollend', glided);
    scroller.removeEventListener('scroll', check);
    for (const type of RELEASING) scroller.removeEventListener(type, release, true);
  }
  for (const type of RELEASING) scroller.addEventListener(type, release, { capture: true, passive: true });
  scroller.addEventListener('scrollend', glided);
  // The browser moves the scroll position itself to keep what is in view in place as content above it changes (scroll anchoring); the
  // person's own scrolling starts with one of the releasing events.
  scroller.addEventListener('scroll', check, { passive: true });
  place(true);
  if (released) return release;
  for (const child of scroller.children) resized?.observe(child);
  added?.observe(scroller, { childList: true });
  wait();
  return release;
}
