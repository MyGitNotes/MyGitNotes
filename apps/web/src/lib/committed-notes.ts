import type { CommittedNote } from './working-notes.js';

/**
 * Tells every open editor of this page what a commit stored, the moment it lands: whichever editor or dialog sent it, the
 * next edit of the note is one of the stored note. `scope` is the draft store's (`draftScope`).
 */
type Listener = (scope: string, notes: CommittedNote[]) => void;
const listeners = new Set<Listener>();

export function subscribeCommittedNotes(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function announceCommittedNotes(scope: string, notes: CommittedNote[]) {
  for (const listener of listeners) listener(scope, notes);
}
