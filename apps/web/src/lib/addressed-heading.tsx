import { createContext, type ReactNode, useContext, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { headingJumpOf } from './routes.js';

/** The heading an address asks for: the first view of its note that goes there answers it, and no later one moves the reader again. */
interface AddressedHeading {
  fragment: string;
  answered: () => boolean;
  answer: () => void;
}
interface Asked extends AddressedHeading {
  note: string | null;
  hash: string;
  jump?: number;
}

function heading(fragment: string): AddressedHeading {
  let done = false;
  return { fragment, answered: () => done, answer: () => void (done = true) };
}

function asked(note: string | null, hash: string, jump?: number): Asked {
  let fragment = '';
  try {
    fragment = decodeURIComponent(hash.slice(1));
  } catch { /* A fragment that does not decode names no heading. */ }
  return { note, hash, jump, ...heading(fragment) };
}

const AskedContext = createContext<Asked | null>(null);
/** Whether the views below are where the person is: a pane beside the active one stays as it is when it shows the same note. */
export const HeadingViewContext = createContext(true);

/** `note` is the repository path of the note the address names, null for none. A link followed again asks again (`headingJump`). */
export function AddressedHeadingProvider({ note, children }: { note: string | null; children: ReactNode; }) {
  const { hash, state } = useLocation(), jump = headingJumpOf(state);
  const [current, setCurrent] = useState(() => asked(note, hash, jump));
  if (current.note !== note || current.hash !== hash || (jump !== undefined && jump !== current.jump)) setCurrent(asked(note, hash, jump));
  return <AskedContext.Provider value={current}>{children}</AskedContext.Provider>;
}

/** The heading a view of the note at `path` is to go to; null for none. Where the address names no note, each view answers its fragment itself. */
export function useAddressedHeading(path: string): AddressedHeading | null {
  const current = useContext(AskedContext), here = useContext(HeadingViewContext);
  const own = useMemo(() => current && heading(current.fragment), [current]);
  if (!current?.fragment) return null;
  if (current.note === null) return own;
  return current.note === path && here ? current : null;
}
