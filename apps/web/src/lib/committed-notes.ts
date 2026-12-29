import type { CommittedNote } from './working-notes.js';

/**
 * Tells every open editor of a note what a commit stored, the moment it lands: whichever editor, dialog or browser tab sent
 * it, the next edit of the note is one of the stored note. `scope` is the draft store's (`draftScope`), which tabs share; `otherTab` says that
 * another tab sent it, whose last keystrokes this one may not show yet.
 */
type Listener = (scope: string, notes: CommittedNote[], otherTab: boolean) => void;
interface Announcement {
  scope: string;
  notes: CommittedNote[];
}
const listeners = new Set<Listener>();
/** Open only while an editor listens. */
let channel: BroadcastChannel | undefined;
const open = () => typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel('mygitnotes:committed-notes');
const tell = ({ scope, notes }: Announcement, otherTab: boolean) => {
  for (const listener of listeners) listener(scope, notes, otherTab);
};

export function subscribeCommittedNotes(listener: Listener): () => void {
  listeners.add(listener);
  if (!channel && (channel = open())) channel.onmessage = (event: MessageEvent<Announcement>) => tell(event.data, true);
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    channel?.close();
    channel = undefined;
  };
}

export function announceCommittedNotes(scope: string, notes: CommittedNote[]) {
  tell({ scope, notes }, false);
  // The channel listened on does not hear its own message; without an editor here, one opened for this message.
  const sender = channel ?? open();
  sender?.postMessage({ scope, notes } satisfies Announcement);
  if (sender !== channel) sender?.close();
}
