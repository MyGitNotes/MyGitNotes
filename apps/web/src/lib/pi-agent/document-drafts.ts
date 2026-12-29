import { useCallback, useSyncExternalStore } from 'react';
import { type DocumentComment, type DocumentFeedback, isDocumentComment } from './document-feedback.js';

/** The comment being typed: on a passage just picked, or, with an `id`, one added earlier that is being changed. */
export interface WritingComment {
  id?: string;
  quote: string;
  start?: number;
  text: string;
}

/** What a message on its way carries: the comments by id, and the overall note. */
export interface SendingFeedback {
  id: string;
  comments: readonly string[];
  overall: string;
}

/** What the person has written about a document and not sent. */
export interface DocumentDraft {
  comments: readonly DocumentComment[];
  overall: string;
  writing?: WritingComment;
  /** The message that carries `comments` and `overall`, from the click until Pi is known to have it. */
  sending?: SendingFeedback;
}

const PREFIX = 'mygitnotes.piAgent.document:';
const EMPTY: DocumentDraft = { comments: [], overall: '' };
const drafts = new Map<string, DocumentDraft>();
const listeners = new Set<() => void>();
const notify = () => {
  for (const listener of listeners) listener();
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

function saved(document: string): DocumentDraft {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(PREFIX + document) ?? 'null');
    if (!isRecord(value) || !Array.isArray(value.comments)) return EMPTY;
    const { writing, sending } = value;
    return { comments: value.comments.filter(isDocumentComment), overall: typeof value.overall === 'string' ? value.overall : '', ...isRecord(writing) && typeof writing.text === 'string' && typeof writing.quote === 'string' ? { writing: writing as unknown as WritingComment } : {}, ...isRecord(sending) && typeof sending.id === 'string' && Array.isArray(sending.comments) && typeof sending.overall === 'string' ? { sending: sending as unknown as SendingFeedback } : {} };
  } catch {
    return EMPTY;
  }
}

function read(document: string): DocumentDraft {
  const known = drafts.get(document);
  if (known) return known;
  const draft = saved(document);
  drafts.set(document, draft);
  return draft;
}

function update(document: string, change: (draft: DocumentDraft) => DocumentDraft) {
  const before = read(document), after = change(before);
  if (after === before) return;
  drafts.set(document, after);
  try {
    if (after.comments.length || after.overall || after.writing) localStorage.setItem(PREFIX + document, JSON.stringify(after));
    else localStorage.removeItem(PREFIX + document);
  } catch { /* The draft still lasts until the page closes. */ }
  notify();
}

/** Ends the wait for a message: what it carried leaves the draft when it `went`, and is open to change again when it did not. */
function settle(document: string, message: SendingFeedback, went: boolean) {
  update(document, ({ sending, ...draft }) => {
    const waiting = sending && sending.id !== message.id ? { sending } : {};
    return went ? { ...draft, ...waiting, comments: draft.comments.filter(comment => !message.comments.includes(comment.id)), overall: draft.overall.trim() === message.overall ? '' : draft.overall } : { ...draft, ...waiting };
  });
}

/** Unsent comments on Pi's documents, kept in this browser by document, so closing one, opening a note or a reload loses none. */
export const documentDrafts = {
  get: read,
  /** The draft as another tab of the app last left it. */
  latest(document: string): DocumentDraft {
    drafts.delete(document);
    return read(document);
  },
  update,
  settle,
  /** Puts back what a message carried, as when it was taken out of Pi's queue unsent. */
  restore({ document, comments, overall }: DocumentFeedback) {
    update(document, draft => {
      const known = new Set(draft.comments.map(comment => comment.id));
      return { ...draft, comments: [...comments.filter(comment => !known.has(comment.id)), ...draft.comments], overall: [overall, draft.overall].filter(Boolean).join('\n') };
    });
  },
  subscribe(listener: () => void) {
    // Another tab of the app changed a draft.
    const changed = (event: StorageEvent) => {
      if (event.key !== null && !event.key.startsWith(PREFIX)) return;
      if (event.key === null) drafts.clear();
      else drafts.delete(event.key.slice(PREFIX.length));
      listener();
    };
    listeners.add(listener);
    window.addEventListener('storage', changed);
    return () => {
      listeners.delete(listener);
      window.removeEventListener('storage', changed);
    };
  },
  /** Forgets the copies in memory, as a reload does. */
  reload() {
    drafts.clear();
    notify();
  },
};

export function useDocumentDraft(document: string): DocumentDraft {
  const snapshot = useCallback(() => read(document), [document]);
  return useSyncExternalStore(documentDrafts.subscribe, snapshot, snapshot);
}
