import { useEffect, useRef, useState } from 'react';

/** Past its first item, an idle period goes on working while the browser still has this much of it left. */
const IDLE_HEADROOM_MS = 4;
/** The most items one idle period takes, however much of it is left. */
const IDLE_BATCH = 4;
/** How long a busy page may hold back the next item, so a page that is never idle still gets through the queue, one item at a time. */
const IDLE_TIMEOUT_MS = 2000;
/** Where the browser has no idle callbacks, the pause between items. */
const FALLBACK_DELAY_MS = 50;

interface Deadline {
  timeRemaining: () => number;
}

/** Runs `run` when the browser is next idle, or within `IDLE_TIMEOUT_MS` while it is busy; returns the cancel. */
export function whenIdle(run: (deadline: Deadline) => void): () => void {
  if (typeof window.requestIdleCallback === 'function') {
    const handle = window.requestIdleCallback(run, { timeout: IDLE_TIMEOUT_MS });
    return () => window.cancelIdleCallback(handle);
  }
  const timer = window.setTimeout(() => run({ timeRemaining: () => 0 }), FALLBACK_DELAY_MS);
  return () => window.clearTimeout(timer);
}

/**
 * Does `work` for each of `ids` in order while the browser is idle, a few at a time, once what is in view has been shown, so what
 * the reader reaches next (a note's rendering) is made before they get there. An id is done once while the view lives; ids that
 * arrive later are done after. Unmounting stops the pass at once.
 */
export function useIdleWork(ids: readonly string[], work: (id: string) => void) {
  const [done] = useState(() => new Set<string>());
  const latest = useRef(work);
  useEffect(() => {
    latest.current = work;
  });
  const order = ids.join('\n');
  useEffect(() => {
    const queue = order ? order.split('\n').filter(id => !done.has(id)) : [];
    if (!queue.length) return;
    let cancel = whenIdle(function step(deadline: Deadline) {
      let count = 0;
      while (queue.length && count < IDLE_BATCH && (!count || deadline.timeRemaining() > IDLE_HEADROOM_MS)) {
        const id = queue.shift()!;
        latest.current(id);
        done.add(id);
        count++;
      }
      cancel = queue.length ? whenIdle(step) : () => {};
    });
    return () => cancel();
  }, [done, order]);
}
