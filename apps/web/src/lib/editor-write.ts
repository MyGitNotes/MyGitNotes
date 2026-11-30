import { type RefObject, useEffect, useRef } from 'react';
import type { MarkdownEditorHandle } from '../components/MarkdownEditor.js';

/** What the editor of a note can do for an edit another place asked for (加連結, 加入大綱) now. */
export type EditorWriteState =
  /** Not yet: the note is being checked out to the live editor, its live text is syncing, or a recovered draft waits for a choice. */
  | { kind: 'wait'; }
  /** It cannot write the note: a reader, a note checked in to a live editor or framed there, or a live text that does not parse. */
  | { kind: 'readOnly'; }
  /** `content` is the body the editor shows, which it edits at offsets of that body. */
  | { kind: 'write'; content: string; };

/** The editor such an edit goes through: the direct editor, or the collab editor at offsets of the body. */
export type BodyEditor = Pick<MarkdownEditorHandle, 'ready' | 'insert'>;

/** How long an editor must stay unable to write before an edit is refused: an arrival's checkout starts only after the first render. */
export const WRITE_REFUSAL_SETTLE_MS = 300;

/**
 * While `active`, waits frame by frame until the note's editor can take an edit, then calls `write` once with the body it
 * shows and the editor, or `refuse` once it has stayed unable to write for {@link WRITE_REFUSAL_SETTLE_MS}. `state`,
 * `editor` and the callbacks are read as they are at each frame.
 */
export function useEditorWrite(active: boolean, state: EditorWriteState, editor: RefObject<BodyEditor | null>, write: (content: string, editor: BodyEditor) => void, refuse: () => void) {
  const latest = useRef({ state, editor, write, refuse });
  useEffect(() => {
    latest.current = { state, editor, write, refuse };
  });
  useEffect(() => {
    if (!active) return;
    let frame = 0;
    let refusedSince: number | null = null;
    const step = () => {
      const { state, write, refuse } = latest.current;
      const editor = latest.current.editor.current;
      if (state.kind === 'readOnly') {
        refusedSince ??= performance.now();
        if (performance.now() - refusedSince >= WRITE_REFUSAL_SETTLE_MS) return refuse();
      } else refusedSince = null;
      // Live Markdown is lazy-loaded; wait for its actual imperative editor, not a placeholder.
      if (state.kind !== 'write' || !editor?.ready()) {
        frame = requestAnimationFrame(step);
        return;
      }
      write(state.content, editor);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [active]);
}
