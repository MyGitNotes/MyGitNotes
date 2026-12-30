import { createContext } from 'react';

/** The repository path of the note the address names, whose heading a fragment in it points to; null where the address names no note. */
export const AddressedNoteContext = createContext<string | null>(null);
