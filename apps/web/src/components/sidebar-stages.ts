import { type FocusEvent, useLayoutEffect, useRef, useState } from 'react';

/** Whether `element` no longer takes focus where it is: removed from the page, or inside a part that is hidden. */
const lost = (element: Element | null) => !element || !element.isConnected || Boolean(element.closest('[hidden], [inert]'));

interface SidebarState {
  /** Whether the sidebar has its second stage. */
  available: boolean;
  stage: string;
  collapsed: boolean;
}

/** Only a change of stage in an open sidebar slides: a note opening, a view changing or the sidebar coming back shows its stage at once. */
export function useStageSlide({ available, stage, collapsed }: SidebarState): boolean {
  const [shown, setShown] = useState({ available, stage, collapsed });
  const [slide, setSlide] = useState(false);
  if (shown.available !== available || shown.stage !== stage || shown.collapsed !== collapsed) {
    setShown({ available, stage, collapsed });
    setSlide(shown.available && available && !shown.collapsed && !collapsed && shown.stage !== stage);
  }
  return slide;
}

/**
 * Keeps the keyboard on a page whose sidebar hides or replaces controls: when `state` changes and the focused control went with it, the first
 * of `counterparts` that can take the focus does. The handlers and the ref go on the page's root.
 */
export function useFocusCounterpart<Root extends HTMLElement = HTMLDivElement>(state: readonly unknown[], counterparts: (page: HTMLElement) => (HTMLElement | null)[]) {
  const root = useRef<Root | null>(null);
  const focused = useRef<Element | null>(null);
  const key = state.join('\n');
  useLayoutEffect(() => {
    const was = focused.current;
    const page = root.current;
    if (!was || !lost(was) || !page) return;
    focused.current = null;
    // The person moved on to something else meanwhile.
    if (document.activeElement && document.activeElement !== was && document.activeElement !== document.body) return;
    counterparts(page).find(element => !lost(element))?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- The candidates are read when the state changes, not when their function does.
  }, [key]);
  return {
    ref: root,
    onFocus: (event: FocusEvent) => {
      focused.current = event.target;
    },
    onBlur: (event: FocusEvent) => {
      if (!event.relatedTarget || !root.current?.contains(event.relatedTarget as Node)) focused.current = event.relatedTarget ? null : focused.current;
    },
  };
}

/** The header's button that hides the sidebar and brings it back. */
export const sidebarToggle = () => document.querySelector<HTMLElement>('[data-sidebar-toggle]');
