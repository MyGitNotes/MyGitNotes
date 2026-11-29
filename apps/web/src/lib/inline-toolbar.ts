import { createContext, useContext } from 'react';

/**
 * Where the note slot that edits puts its editor's toolbar: the Book's bar. `undefined` outside a host that offers one (a lane
 * card), which places the toolbar at its own top; `null` while the host's element has not mounted.
 */
export const InlineToolbarTarget = createContext<HTMLElement | null | undefined>(undefined);

export const useInlineToolbarTarget = () => useContext(InlineToolbarTarget);
