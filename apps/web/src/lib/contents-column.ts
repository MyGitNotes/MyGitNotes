import { createContext, type RefObject, useContext } from 'react';
import type { CardComposerControls } from './card-composer.js';

/**
 * The 合輯 page's sidebar, as the open compilation's display sees it: the elements its list goes into, and how the sidebar stands. Absent
 * wherever a compilation keeps its list itself (a Focus pane, a phone), so the display draws its own list there.
 */
export interface ContentsColumnValue {
  /** Where the display puts its list (rows and controls): the sidebar's contents stage, there while it does not show too; null until it is drawn. */
  target: HTMLElement | null;
  /** While the sidebar is collapsed, where the list shows as a dot per row at the display's left edge. */
  dots: HTMLElement | null;
  /** The card composer over the contents while one is open, which the page asks before it leaves the compilation. */
  composer: RefObject<CardComposerControls>;
  /** The search typed over the contents, which narrows the rows for this visit. */
  query: string;
  /** Below desktop width the sidebar is a drawer over the display, opened from the header's 目錄 button. */
  drawer: boolean;
  /** Whether the drawer is open. */
  open: boolean;
  /** Opens the drawer. */
  show: () => void;
  /** Closes the drawer once a row was chosen, for the display to go to it. */
  close: () => void;
}

export const ContentsColumnContext = createContext<ContentsColumnValue | null>(null);

/** The 合輯 page's sidebar beside this compilation, if any. */
export const useContentsColumn = () => useContext(ContentsColumnContext);
