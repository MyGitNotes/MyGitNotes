import { createContext, type ReactNode, useCallback, useContext, useLayoutEffect, useState } from 'react';

/** When a Focus pane hides its compilation header, its tab bar takes the section actions instead. */
export const CompilationPaneActions = createContext<HTMLElement | null>(null);
export const useCompilationPaneActions = () => useContext(CompilationPaneActions);

/** The one toolbar an open compilation shows for its note slots: the Book's bar, or the top of a lane. */
export interface InlineToolbar {
  /** The host's element for the toolbar; null while it has not mounted. */
  target: HTMLElement | null;
  /** The Focus formatting row immediately below the compilation header. */
  formatTarget?: HTMLElement | null;
  /** The slot whose editor puts its toolbar there: the one that has or last had focus, else the one in view. */
  bound: string | null;
  /** What the host adds to the toolbar's mode group, beside the editor's modes: the Book's reading modes. */
  modes?: ReactNode;
  /** The toolbar that shows `modes` says so while it does, so the host does not show them a second time; returns the release. */
  claimModes: () => () => void;
}

/** The compilation's shared note toolbar; `undefined` outside a host that has one. */
export const InlineToolbarContext = createContext<InlineToolbar | undefined>(undefined);

export const useInlineToolbar = () => useContext(InlineToolbarContext);

/** For a host: whether a slot's toolbar shows `modes` now, and the claim it hands the slots. */
export function useModesClaim(): { claimed: boolean; claimModes: () => () => void; } {
  const [claims, setClaims] = useState(0);
  const claimModes = useCallback(() => {
    setClaims(count => count + 1);
    return () => setClaims(count => count - 1);
  }, []);
  return { claimed: claims > 0, claimModes };
}

/** For the toolbar that shows the host's modes: claims them while `showing`, before paint, so they never show twice. */
export function useClaimModes(toolbar: InlineToolbar | undefined, showing: boolean) {
  const claim = toolbar?.claimModes;
  const has = Boolean(toolbar?.modes);
  useLayoutEffect(() => showing && has && claim ? claim() : undefined, [showing, has, claim]);
}
