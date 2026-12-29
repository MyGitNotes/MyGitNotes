import type { Answer } from 'pi-better-show';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { documentDrafts } from './document-drafts.js';
import { type DocumentFeedback, sendable } from './document-feedback.js';
import { usePiAgent } from './session.js';
import type { TranscriptState } from './transcript.js';

/** The shapes the bridge answers `document_list`, `document_read` and `document_asset` with (apps/local-server/src/pi-documents.ts). */
export type DocumentKind = 'markdown' | 'html' | 'react' | 'image' | 'text';

export interface AgentDocument {
  /** Opaque: only the bridge knows the file it stands for. */
  id: string;
  title: string;
  display: string;
  kind: DocumentKind;
  /** `gone`: the file is no longer there. `moved`: its path leads to another file than the one shown. */
  state: 'ok' | 'gone' | 'moved';
  /** Each time Pi showed it, oldest first; `call` and `index` name the tool call and the document's place in it. */
  shows: { call?: string; index: number; at: number; reason: string; }[];
}

export interface DocumentContent {
  id: string;
  title: string;
  display: string;
  kind: DocumentKind;
  /** Changes with the file. */
  rev: string;
  unchanged?: true;
  text?: string;
  data?: string;
  mime?: string;
  script?: string;
}

/** Why a document is not shown: the bridge's own reasons, or `offline` when the page lost it. */
export type DocumentProblem = 'offline' | 'unavailable' | 'unknown' | 'gone' | 'moved' | 'too-large' | 'binary' | 'refused';
const PROBLEMS: readonly string[] = ['offline', 'unavailable', 'unknown', 'gone', 'moved', 'too-large', 'binary', 'refused'] satisfies DocumentProblem[];
export const documentProblem = (error: unknown): DocumentProblem => {
  const message = error instanceof Error ? error.message : '';
  return PROBLEMS.includes(message) ? message as DocumentProblem : 'refused';
};

export interface AgentDocumentsValue {
  /** Pi can show documents and the bridge can read them. */
  available: boolean;
  /** Every document shown in this workspace, the latest first. */
  documents: readonly AgentDocument[];
  /** Whether the list has arrived. */
  listed: boolean;
  /** The document on screen. */
  opened: string | null;
  open: (id: string) => void;
  close: () => void;
  /** Whether the person opened the document since the call that showed it last. */
  seen: (document: AgentDocument) => boolean;
  /** Changes when a document on screen may have changed and is worth reading again. */
  revision: number;
  read: (id: string, rev?: string) => Promise<DocumentContent>;
  asset: (id: string, path: string) => Promise<{ mime: string; data: string; }>;
  /** Sends the draft's comments and overall note in one message; answers why it did not go, or nothing. */
  sendFeedback: (document: Pick<AgentDocument, 'id' | 'title' | 'display'>) => Promise<string | undefined>;
  /** Sends an answer to one of the document's blocks or forms; `key` names what is answered. */
  sendAnswer: (document: Pick<AgentDocument, 'id' | 'display'>, key: string, answer: Answer, text: string) => 'offline' | 'too-large' | undefined;
}

const nothing = () => Promise.reject(new Error('unavailable'));
const NONE: AgentDocumentsValue = { available: false, documents: [], listed: false, opened: null, open: () => {}, close: () => {}, seen: () => true, revision: 0, read: nothing, asset: nothing, sendFeedback: async () => 'offline', sendAnswer: () => 'offline' };
export const AgentDocumentsContext = createContext<AgentDocumentsValue>(NONE);
export const useAgentDocuments = (): AgentDocumentsValue => useContext(AgentDocumentsContext);

/** Names what an answer is for in the conversation's marker (see `BlockAnswer.id`): `key` ends in the block's number. */
export const documentAnswerId = (document: string, key: string): string => `${document}.${key}`;

/** Every message about a document the conversation holds, sent or still queued, oldest first. */
export function feedbackIn(transcript: TranscriptState): DocumentFeedback[] {
  return [...transcript.entries, ...transcript.queued].flatMap(entry => 'feedback' in entry && entry.feedback ? [entry.feedback] : []);
}

const SEEN_KEY = 'mygitnotes.piAgent.documentsSeen';
const MAX_SEEN = 200;
function savedSeen(): Record<string, string> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(SEEN_KEY) ?? 'null');
    return typeof value === 'object' && value !== null ? value as Record<string, string> : {};
  } catch {
    return {};
  }
}
const latestShow = (document: AgentDocument) => {
  const show = document.shows.at(-1);
  return show ? `${show.call ?? ''}:${show.at}` : '';
};
const sameShow = (seen: string | undefined, document: AgentDocument) => {
  const show = document.shows.at(-1);
  // A call keeps its id once it is read from the session file, where its time differs a little from the live one.
  return seen !== undefined && show !== undefined && (show.call ? seen.startsWith(`${show.call}:`) : seen === latestShow(document));
};

/** A lock held while a message is on its way; the browser frees it when the tab that holds it is done or gone. */
const sendingLock = (message: string) => `mygitnotes.piAgent.sending:${message}`;

/** The documents Pi showed in the session's workspace, the one on screen, and what goes back to Pi about them. */
export function AgentDocumentsProvider({ children }: { children: ReactNode; }) {
  const agent = usePiAgent();
  const { session, connected, historyLoaded, transcript, askDocuments, documentsRevision, sendFeedback: post, answerBlock } = agent;
  const available = session?.documents === true && session.status !== 'exited';
  const [documents, setDocuments] = useState<readonly AgentDocument[]>([]);
  const [listedFor, setListedFor] = useState<string>();
  const [opened, setOpened] = useState<string | null>(null);
  const [seen, setSeen] = useState(savedSeen);
  const sessionId = session?.id;

  // Another session may run in another folder, whose documents are others.
  const [owner, setOwner] = useState(sessionId);
  if (owner !== sessionId) {
    setOwner(sessionId);
    setDocuments([]);
    setListedFor(undefined);
    setOpened(null);
  }

  useEffect(() => {
    if (!available || !connected || sessionId === undefined) return;
    let current = true;
    askDocuments('document_list').then(result => {
      if (!current) return;
      setDocuments((result as { documents: AgentDocument[]; }).documents);
      setListedFor(sessionId);
    }, () => {/* The list shown stays; the next change asks again. */});
    return () => {
      current = false;
    };
  }, [available, connected, sessionId, documentsRevision, askDocuments]);

  /** Messages on their way from this page, whose answer is still to come. */
  const inFlight = useRef(new Set<string>());
  const sent = useMemo(() => feedbackIn(transcript), [transcript]);
  const conversation = useRef<readonly DocumentFeedback[]>();
  useEffect(() => {
    conversation.current = connected && historyLoaded ? sent : undefined;
    return () => {
      conversation.current = undefined;
    };
  }, [connected, historyLoaded, sent]);
  /** Messages whose tab this page waits for. */
  const awaited = useRef(new Set<string>());
  // A draft whose message was on its way as its page closed: the conversation says whether it went.
  useEffect(() => {
    if (!connected || !historyLoaded) return;
    const went = (message: string) => conversation.current?.some(feedback => feedback.id === message);
    for (const { id } of documents) {
      const waiting = documentDrafts.get(id).sending;
      if (!waiting || inFlight.current.has(waiting.id)) continue;
      const settle = () => {
        const known = went(waiting.id);
        // Without the conversation there is no telling yet; it is looked at again once it is back.
        if (known !== undefined) documentDrafts.settle(id, waiting, known);
      };
      if (went(waiting.id) || !navigator.locks) settle();
      else if (!awaited.current.has(waiting.id)) {
        // Another tab may still be sending it, and unlocking the comments here would let them go twice.
        awaited.current.add(waiting.id);
        void navigator.locks.request(sendingLock(waiting.id), () => {
          awaited.current.delete(waiting.id);
          if (documentDrafts.latest(id).sending?.id === waiting.id) settle();
        });
      }
    }
  }, [connected, historyLoaded, documents, sent]);

  const open = useCallback((id: string) => {
    setOpened(id);
    const document = documents.find(entry => entry.id === id);
    if (!document) return;
    setSeen(current => {
      const { [id]: _, ...others } = current;
      const next = Object.fromEntries([...Object.entries(others), [id, latestShow(document)]].slice(-MAX_SEEN));
      try {
        localStorage.setItem(SEEN_KEY, JSON.stringify(next));
      } catch { /* The cards only read as unopened after a reload. */ }
      return next;
    });
  }, [documents]);
  const close = useCallback(() => setOpened(null), []);
  const read = useCallback((id: string, rev?: string) => askDocuments('document_read', { document: id, ...rev === undefined ? {} : { rev } }) as Promise<DocumentContent>, [askDocuments]);
  const asset = useCallback((id: string, path: string) => askDocuments('document_asset', { document: id, path }) as Promise<{ mime: string; data: string; }>, [askDocuments]);

  const sendFeedback = useCallback(async ({ id, title, display }: Pick<AgentDocument, 'id' | 'title' | 'display'>) => {
    const { comments, overall, sending } = documentDrafts.get(id);
    if (sending || !comments.length && !overall.trim()) return undefined;
    const message = { id: crypto.randomUUID(), comments: comments.map(comment => comment.id), overall: overall.trim() };
    inFlight.current.add(message.id);
    let done!: () => void;
    const answered = new Promise<void>(resolve => (done = resolve));
    // Asked for before the draft says it is sending, so no other tab holds it first.
    void navigator.locks?.request(sendingLock(message.id), () => answered);
    documentDrafts.update(id, draft => ({ ...draft, sending: message }));
    const reason = await post(sendable({ id: message.id, document: id, title, display, comments: [...comments], overall: message.overall }));
    inFlight.current.delete(message.id);
    documentDrafts.settle(id, message, reason === undefined);
    done();
    return reason;
  }, [post]);

  const sendAnswer = useCallback(({ id, display }: Pick<AgentDocument, 'id' | 'display'>, key: string, answer: Answer, text: string) => answerBlock({ id: documentAnswerId(id, key), fields: answer.fields.map(([name, value]) => [name, value]) }, `In the document ${display}:\n\n${text}`), [answerBlock]);

  const value = useMemo<AgentDocumentsValue>(() => ({ available, documents: available ? documents : [], listed: available && listedFor === sessionId, opened, open, close, seen: document => sameShow(seen[document.id], document), revision: documentsRevision, read, asset, sendFeedback, sendAnswer }), [available, documents, listedFor, sessionId, opened, open, close, seen, documentsRevision, read, asset, sendFeedback, sendAnswer]);
  return <AgentDocumentsContext.Provider value={value}>{children}</AgentDocumentsContext.Provider>;
}
