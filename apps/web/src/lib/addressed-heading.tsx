import { createContext, type ReactNode, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { headingJumpOf } from './routes.js';

/** The heading of its note a view is to go to. */
export interface AddressedHeading {
  fragment: string;
  /** Whether this view went there for this address, or need not: another view did while this one was beside the active pane. */
  answered: () => boolean;
  answer: () => void;
}
interface Asked {
  note: string | null;
  hash: string;
  jump?: number;
  fragment: string;
  /** Whether any view went there. */
  met: () => boolean;
  meet: () => void;
}

function ask(note: string | null, hash: string, jump?: number): Asked {
  let fragment = '', met = false;
  try {
    fragment = decodeURIComponent(hash.slice(1));
  } catch { /* A fragment that does not decode names no heading. */ }
  return { note, hash, jump, fragment, met: () => met, meet: () => void (met = true) };
}

const AskedContext = createContext<Asked | null>(null);
/** Whether the views below are where the person is: a pane beside the active one stays as it is when it shows the same note. */
export const HeadingViewContext = createContext(true);

/** `note` is the repository path of the note the address names, null for none. A link followed again asks again (`headingJump`). */
export function AddressedHeadingProvider({ note, children }: { note: string | null; children: ReactNode; }) {
  const { hash, state } = useLocation(), jump = headingJumpOf(state);
  const [asked, setAsked] = useState(() => ask(note, hash, jump));
  if (asked.note !== note || asked.hash !== hash || (jump !== undefined && jump !== asked.jump)) setAsked(ask(note, hash, jump));
  return <AskedContext.Provider value={asked}>{children}</AskedContext.Provider>;
}

/**
 * The heading a view of the note at `path` is to go to; null for none. Each view goes there once for one address, a view that
 * takes the place of another too (the live editor of a note checked out, the editor after its preview).
 */
export function useAddressedHeading(path: string): AddressedHeading | null {
  const asked = useContext(AskedContext), here = useContext(HeadingViewContext);
  const mine = useRef(''), beside = useRef<Asked | null>(null);
  const named = asked?.fragment && (asked.note === null || asked.note === path) ? asked : null;
  const shown = here || asked?.note === null;
  useEffect(() => {
    if (named && !shown) beside.current = named;
  }, [named, shown]);
  return useMemo(() => {
    if (!named || !shown) return null;
    const key = `${path}${named.hash} ${named.jump ?? ''}`;
    return {
      fragment: named.fragment,
      answered: () => mine.current === key || beside.current === named && named.met(),
      answer: () => {
        mine.current = key;
        named.meet();
      },
    };
  }, [named, shown, path]);
}
