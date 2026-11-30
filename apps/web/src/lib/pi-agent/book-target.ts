import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { IN_VIEW_INSET_PX } from '../near-viewport.js';
import { type AgentTarget, usePublishAgentTarget } from './session.js';

/**
 * Which section of a book the agent panel names: the slot of the note being read, and the compilation the book shows.
 * `slot` is null while the book has no section to name, or while the book is not the one in focus (an inactive pane).
 */
export interface BookAgentTarget {
  slot: string | null;
  /** Whether that section is named because it edits or has (or last had) focus, so its caret is the person's to send. */
  caret: boolean;
  /** The compilation's repository-relative path, in the notebook its sections are named in. */
  compilation: string;
}

export const BookAgentContext = createContext<BookAgentTarget | null>(null);

/** What a book's named section tells its editor: the compilation, and whether its caret goes with it. */
export interface BookSectionAgent {
  compilation: string;
  caret: boolean;
}

/**
 * A book section's part in naming the note to the agent: the compilation its editor names itself with while it is the
 * section being read, and, while that section has no editor to do so (a phone's section that reads), its note without a caret.
 */
export function useBookSectionAgent(slot: string, notebookId: string, path: string, editorShown: boolean): BookSectionAgent | undefined {
  const book = useContext(BookAgentContext);
  const named = book?.slot === slot ? book.compilation : undefined;
  const caret = book?.slot === slot && book.caret;
  const section = useMemo(() => named === undefined ? undefined : { compilation: named, caret }, [named, caret]);
  const target = useMemo<AgentTarget | null>(() => named === undefined ? null : { notebookId, path, compilation: named, rank: 'section' }, [named, notebookId, path]);
  usePublishAgentTarget(target, !editorShown);
  return section;
}

/**
 * Whether the section `slot` has any part inside `scroller`'s view, by the test `useSlotInView` uses; false while it is not
 * mounted (a paged book's other page). A scroller with no size (not laid out) counts every mounted section as shown.
 */
export function useSlotShown(scroller: HTMLElement | null, slot: string | null): boolean {
  // Kept with the slot it measured, so a slot not measured yet reads as not shown.
  const [state, setState] = useState<{ slot: string; shown: boolean; } | null>(null);
  useEffect(() => {
    if (!scroller || slot === null) return;
    const setShown = (shown: boolean) => setState(current => current?.slot === slot && current.shown === shown ? current : { slot, shown });
    let frame = 0;
    const measure = () => {
      frame = 0;
      const element = [...scroller.querySelectorAll<HTMLElement>('[data-inline-slot]')].find(candidate => candidate.dataset.inlineSlot === slot);
      const box = scroller.getBoundingClientRect();
      if (!element) return setShown(false);
      if (!box.width && !box.height) return setShown(true);
      const inset = Math.min(IN_VIEW_INSET_PX, box.height / 4, box.width / 4);
      const at = element.getBoundingClientRect();
      setShown(at.bottom > box.top + inset && at.top < box.bottom - inset && at.right > box.left + inset && at.left < box.right - inset);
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
  }, [scroller, slot]);
  return Boolean(scroller && slot !== null && state?.slot === slot && state.shown);
}
