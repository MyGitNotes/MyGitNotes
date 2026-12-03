import { createContext, type RefObject, useContext } from 'react';
import { type NoteRef, noteRefKey } from '@mygitnotes/core/note-query';
import type { NoteItem } from './types.js';
import { type BodyEditor, type EditorWriteState, useEditorWrite } from './editor-write.js';
import { outlineLinkInsertion } from './outline-insertion.js';
import { useTranslation } from './i18n/index.js';

export interface OutlineInsertionRequest {
  id: number;
  destination: NoteRef;
  source: NoteRef & { title: string; };
}

export interface OutlineActions {
  add: (source: NoteItem) => void;
  canAdd: (notebookId: string) => boolean;
  pending: OutlineInsertionRequest | null;
  /** Synchronously claims the request, checking its live repository and route identity. */
  consume: (id: number) => boolean;
  cancel: () => void;
  error: (message: string) => void;
  /** 當成書本讀: shows an outline note as a book on the 合輯 page, once the editors are saved. */
  readAsBook?: (outline: NoteRef) => void;
}

const Context = createContext<OutlineActions | null>(null);
export const OutlineActionsProvider = Context.Provider;
export const useOutlineActions = () => useContext(Context);

/**
 * Only the mounted, initialized owner can edit the current body, including recovered drafts: the direct editor, or the
 * collab editor once a live note is checked out and synced (`state`, as 加連結 reads it). Answers whether the request
 * waits for a recovered draft's choice.
 */
export function useOutlineInsertion(note: NoteItem, state: EditorWriteState, editor: RefObject<BodyEditor | null>, recoveredDraft: boolean) {
  const actions = useOutlineActions();
  const { t } = useTranslation();
  const pending = actions?.pending;
  const matches = Boolean(pending && noteRefKey(pending.destination) === noteRefKey(note));
  useEditorWrite(Boolean(actions && matches), state, editor, (content, body) => {
    if (!actions || !pending) return;
    const change = outlineLinkInsertion(content, note.path, pending.source, note.notebookId);
    if (!actions.consume(pending.id)) return;
    if (!change) return actions.error(t('outline.unsafeEnd'));
    body.insert(change.text, change.at);
  }, () => {
    if (actions && pending && actions.consume(pending.id)) actions.error(t('outline.readOnly'));
  });
  return matches && recoveredDraft;
}
