import { announceCommittedNotes } from './committed-notes.js';
import { mergeNote, sameIgnoringTimestamps } from './merge-note.js';
import type { NoteItem } from './types.js';
import { type CommittedNote, committedNote, readWorkingNotes, type WorkingNote, type WorkingNotes } from './working-notes.js';
import { draftScope, draftStore, type WorkspaceRepository } from './workspace-repositories.js';

/** A note's text: its body and its frontmatter. */
export interface NoteText {
  content: string;
  metadata: Record<string, unknown>;
}

/** The text the editor holds, saved as its draft, and the commit it is an edit of (for a new note, the head it was made on). */
export interface OutgoingNote extends NoteText {
  revision: string;
}

/** What an edition committed: `revision` holds the text. `sent` names the text and the commit it was sent on when they are not the ones just handed over, as when an earlier request is sent again. */
export interface EditionCommit {
  revision: string;
  sent?: OutgoingNote;
}

/** Commits a note through a route of the edition's own. Answers null when nothing was committed, and rejects as the route refuses. */
export type SendNote = (note: OutgoingNote) => Promise<EditionCommit | null>;

/** A commit an editor makes through an edition: the note and its committed base as the editor shows them, used where no draft is stored. */
export interface CommitThrough {
  note: NoteItem;
  base: NoteItem;
  send: SendNote;
}

/** A press sent nothing: another tab changed the note, and its text was not on this screen. The editor shows it now, so the person can look and press again. */
export class NewerTextError extends Error {
  constructor() {
    super('Another tab changed this note.');
  }
}

interface Host {
  repository: WorkspaceRepository;
  clearCommittedDrafts: (repository: WorkspaceRepository, sent: WorkingNotes, committed: Record<string, CommittedNote>) => void;
  setRepositoryRevision: (id: string, revision: string) => void;
}

/** The committed text of `entry`; null for one that cannot be read back here, which takes its base from the next read. */
function storedText(entry: WorkingNote, revision: string): NoteItem | null {
  try {
    return committedNote(entry, revision);
  } catch {
    return null;
  }
}

/** Whether `note`, an edit of `base`, has all that `read` changed there: only then may it be sent as an edit of `read`. */
function holds(note: NoteItem, base: NoteItem, read: NoteItem): boolean {
  const both = mergeNote(base, note, read);
  return !both.conflict && both.draft.content === note.content && sameIgnoringTimestamps(both.draft.metadata, note.metadata);
}

/**
 * Has the edition commit the note's stored draft, or the note as shown without one, and takes the commit in as the app takes its own: the draft goes, what
 * was typed meanwhile becomes an edit of the committed text, and every open editor goes on from there. A commit that stands on another one than the edit
 * is left to the next read, which merges it. Answers whether anything was committed. Only the text shown goes out: a stored draft that differs from it, or
 * says the note is deleted, is another tab's, and throws a {@link NewerTextError}.
 */
export async function commitThroughEdition({ repository, clearCommittedDrafts, setRepositoryRevision }: Host, { note: shown, base: shownBase, send }: CommitThrough): Promise<boolean> {
  const { path } = shown, draft = readWorkingNotes(draftStore(repository))[path];
  if (draft && (draft.deleted || draft.note.content !== shown.content || !sameIgnoringTimestamps(draft.note.metadata, shown.metadata))) throw new NewerTextError();
  // The stored draft may name an older base than the editor has read, such as the commit before a move, with a text that holds what came since. One stored
  // by an agent or another tab may lack that, and sent on what the editor has read it would undo it unasked.
  const note = draft?.note ?? shown, base = !draft ? shownBase : draft.base && holds(note, draft.base, shownBase) ? shownBase : draft.base;
  // A new note stands on the head it was made on: named the present one, a note somebody made at its path since would be taken for its base.
  const revision = base?.revision ?? note.revision ?? repository.revision;
  const answer = await send({ content: note.content, metadata: note.metadata, revision });
  if (!answer) return false;
  const sent = answer.sent ? { ...note, content: answer.sent.content, metadata: answer.sent.metadata } : note;
  const stored = !base || !answer.sent || answer.sent.revision === revision ? storedText({ note: sent, base }, answer.revision) : null;
  if (stored) {
    const landed: CommittedNote = { sent, base, stored, onto: revision };
    clearCommittedDrafts(repository, { [path]: { note: sent, base } }, { [path]: landed });
    announceCommittedNotes(draftScope(repository), [landed]);
  }
  setRepositoryRevision(repository.id, answer.revision);
  return true;
}
