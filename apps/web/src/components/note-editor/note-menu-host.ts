import { createContext, useContext, useSyncExternalStore } from 'react';
import type { NoteActionsMenuProps } from './NoteActionsMenu.js';

/** What the note in the toolbar offers in its ⋯, for the compilation's ⋯ to list. */
export type HostedNoteMenu = Omit<NoteActionsMenuProps, 'className'>;

/**
 * Where a book's shared toolbar puts the ⋯ of the note it serves: into the compilation's own ⋯, so the title row has one. The note's editor
 * publishes what it offers at each render; the menu alone listens, so an editor's typing does not render the book again.
 */
export interface NoteMenuHost {
  publish: (owner: string, menu: HostedNoteMenu) => void;
  withdraw: (owner: string) => void;
  subscribe: (listener: () => void) => () => void;
  current: () => HostedNoteMenu | null;
}

export function createNoteMenuHost(): NoteMenuHost {
  let held: { owner: string; menu: HostedNoteMenu; } | null = null;
  const listeners = new Set<() => void>();
  const set = (next: typeof held) => {
    held = next;
    for (const listener of listeners) listener();
  };
  return {
    publish: (owner, menu) => set({ owner, menu }),
    // The next section's editor may have published before this one leaves.
    withdraw: owner => {
      if (held?.owner === owner) set(null);
    },
    subscribe: listener => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    current: () => held?.menu ?? null,
  };
}

/** The ⋯ of the compilation around, when it takes the note's; null where the note keeps its own. */
export const NoteMenuHostContext = createContext<NoteMenuHost | null>(null);

const never = () => () => {};
const none = () => null;

/** What the note in the toolbar offers now; null while no section is bound, or where notes keep their own ⋯. */
export function useHostedNoteMenu(): HostedNoteMenu | null {
  const host = useContext(NoteMenuHostContext);
  return useSyncExternalStore(host?.subscribe ?? never, host?.current ?? none, none);
}
