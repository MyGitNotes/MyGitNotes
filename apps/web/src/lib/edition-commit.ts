import { announceCommittedNotes } from './committed-notes.js';
import type { NoteItem } from './types.js';
import { type CommittedNote, committedNote, readWorkingNotes, type WorkingNote, type WorkingNotes } from './working-notes.js';
import { draftScope, draftStore, type WorkspaceRepository } from './workspace-repositories.js';

/** A note's text: its body and its frontmatter. */
export interface NoteText {
  content: string;
  metadata: Record<string, unknown>;
}

/** The text the editor holds, saved as its draft, and the commit it is an edit of (for a new note, the repository's head). */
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

/**
 * Has the edition commit the note's stored draft, or the note as shown without one, and takes the commit in as the app takes its own: the draft goes, what
 * was typed meanwhile becomes an edit of the committed text, and every open editor goes on from there. A commit that stands on another one than the edit
 * is left to the next read, which merges it. Answers whether anything was committed.
 */
export async function commitThroughEdition({ repository, clearCommittedDrafts, setRepositoryRevision }: Host, { note: shown, base: shownBase, send }: CommitThrough): Promise<boolean> {
  const { path } = shown, draft = readWorkingNotes(draftStore(repository))[path];
  // The stored draft may name an older base than the editor has read, such as the commit before a move; its text already holds what came since.
  const note = draft?.note ?? shown, base = draft?.base === null ? null : shownBase;
  const revision = base?.revision ?? repository.revision;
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
