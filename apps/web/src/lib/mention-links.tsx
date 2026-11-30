import { createContext, type ReactNode, type RefObject, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { type NoteRef, noteRefKey } from '@mygitnotes/core/note-query';
import { noteMarkdownLink } from '@mygitnotes/core/workspace-links';
import type { MarkdownEditorHandle } from '../components/MarkdownEditor.js';
import { linkMention } from './backlinks.js';
import { useTranslation } from './i18n/index.js';

/** 加連結: link the first unlinked mention of `target`'s title in the note `mention`, once that note's editor shows it. */
export interface MentionLinkRequest {
  id: number;
  mention: NoteRef;
  target: NoteRef & { title: string; };
}

interface MentionLinks {
  /** Opens `mention` where a link followed at `source` would, then links its mention of `target` in its editor. */
  request: (mention: NoteRef, target: MentionLinkRequest['target'], source?: HTMLElement) => void;
  pending: MentionLinkRequest | null;
  /** Synchronously claims the request: the first editor of the note to show it edits it. */
  consume: (id: number) => boolean;
  error: (message: string) => void;
}

/** How long a request waits for its note's editor; a note that did not open by then is not edited later. */
export const MENTION_LINK_WAIT_MS = 20_000;

const Context = createContext<MentionLinks | null>(null);
export const useMentionLinks = () => useContext(Context);

/** Holds the one pending 加連結 of the workspace; `open` opens a note as a followed link would and says whether it did. */
export function MentionLinksScope({ open, onError, children }: { open: (note: NoteRef, source?: HTMLElement) => Promise<boolean>; onError: (message: string) => void; children: ReactNode; }) {
  const { t } = useTranslation();
  const [pending, setPending] = useState<MentionLinkRequest | null>(null);
  const current = useRef<MentionLinkRequest | null>(null);
  const serial = useRef(0);
  const latest = useRef({ open, onError, t });
  useEffect(() => {
    latest.current = { open, onError, t };
  });
  const drop = useCallback((id: number) => {
    if (current.current?.id !== id) return false;
    current.current = null;
    setPending(null);
    return true;
  }, []);
  const request = useCallback((mention: NoteRef, target: MentionLinkRequest['target'], source?: HTMLElement) => {
    const next = { id: ++serial.current, mention, target };
    current.current = next;
    setPending(next);
    void latest.current.open(mention, source).then(opened => {
      if (!opened) drop(next.id);
    }, () => drop(next.id));
    setTimeout(() => {
      if (drop(next.id)) latest.current.onError(latest.current.t('mentions.notShown'));
    }, MENTION_LINK_WAIT_MS);
  }, [drop]);
  const error = useCallback((message: string) => latest.current.onError(message), []);
  const value = useMemo(() => ({ request, pending, consume: drop, error }), [request, pending, drop, error]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

/** What the editor of a note can do for a pending 加連結 now. */
export type MentionEditorState =
  /** Not yet: the note is being checked out to the live editor, its live text is syncing, or a recovered draft waits for a choice. */
  | { kind: 'wait'; }
  /** It cannot write the note: a reader, a note checked in to a live editor or framed there, or a live text that does not parse. */
  | { kind: 'readOnly'; }
  /** `content` is the body the editor shows, which it edits at offsets of that body. */
  | { kind: 'write'; content: string; };

/** How long an editor must stay unable to write before a request is refused: an arrival's checkout starts only after the first render. */
export const MENTION_REFUSAL_SETTLE_MS = 300;

/**
 * The mounted editor of `note` links its first unlinked mention of a pending request's title, as 加入大綱 inserts into the
 * outline it opens (`useOutlineInsertion`): an edit in the editor, the direct one or the live one, so the change is the
 * note's own draft or live text and undoes there. `state` and `editor` are read as they are at each frame.
 */
export function useMentionLinking(note: NoteRef, state: MentionEditorState, editor: RefObject<Pick<MarkdownEditorHandle, 'ready' | 'insert'> | null>) {
  const links = useMentionLinks();
  const { t } = useTranslation();
  const pending = links?.pending;
  const matches = Boolean(pending && noteRefKey(pending.mention) === noteRefKey(note));
  const latest = useRef({ links, state, editor, t, path: note.path });
  useEffect(() => {
    latest.current = { links, state, editor, t, path: note.path };
  });
  useEffect(() => {
    if (!pending || !matches) return;
    let frame = 0;
    let refusedSince: number | null = null;
    const link = () => {
      const { links, state, t, path } = latest.current;
      const editor = latest.current.editor.current;
      if (!links) return;
      if (state.kind === 'readOnly') {
        refusedSince ??= performance.now();
        if (performance.now() - refusedSince >= MENTION_REFUSAL_SETTLE_MS) {
          if (links.consume(pending.id)) links.error(t('mentions.readOnly'));
          return;
        }
      } else refusedSince = null;
      // Live Markdown is lazy-loaded; wait for its actual imperative editor, not a placeholder.
      if (state.kind !== 'write' || !editor?.ready()) {
        frame = requestAnimationFrame(link);
        return;
      }
      const change = linkMention(state.content, pending.target.title, text => noteMarkdownLink(path, pending.target.path, text));
      if (!links.consume(pending.id)) return;
      if (!change) {
        links.error(t('mentions.gone', { title: pending.target.title }));
        return;
      }
      editor.insert(change.text, change.from, change.to);
    };
    frame = requestAnimationFrame(link);
    return () => cancelAnimationFrame(frame);
  }, [pending, matches]);
}
