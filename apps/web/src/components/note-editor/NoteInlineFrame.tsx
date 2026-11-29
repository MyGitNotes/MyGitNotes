import { type MutableRefObject, type RefObject, useState } from 'react';
import { createPortal } from 'react-dom';
import type { NoteItem } from '../../lib/types.js';
import type { LiveEditorCarry } from '../LiveMarkdownEditor.js';
import { noteLanguageTag } from '../../lib/note-language.js';
import { MarkdownEditor, type MarkdownEditorHandle, type MarkdownEditorMode } from '../MarkdownEditor.js';
import type { NoteEditorSessionState } from './useNoteEditorSession.js';
import { isSlideNote } from '../../lib/slides/note.js';
import { EditorModeGroup } from './EditorModeGroup.js';
import { useClaimModes, useInlineToolbar } from '../../lib/inline-toolbar.js';

interface NoteInlineFrameProps {
  note: NoteItem;
  session: NoteEditorSessionState;
  editorRef: RefObject<MarkdownEditorHandle>;
  onCaret?: (position: number) => void;
  carry: MutableRefObject<LiveEditorCarry | null>;
  /**
   * Where the host shows the editor's toolbar (a Book's bar, a card's top): the note's title, its mode, the formatting
   * tools and the save state go there, and the modes the host adds (a Book's reading modes) join the editor's own. Without it
   * the editor reads live with one quiet line of save state under it.
   */
  actionsSlot?: HTMLElement | null;
}

/** A card's or Book section's editor: the note as it reads, in a column with no page, and its save state. */
export function NoteInlineFrame({ note, session, editorRef, onCaret, carry, actionsSlot }: NoteInlineFrameProps) {
  const [mode, setMode] = useState<MarkdownEditorMode>('live');
  const [formatSlot, setFormatSlot] = useState<HTMLDivElement | null>(null);
  const isMarkdown = /\.(md|markdown|mdx)$/i.test(note.path);
  const toolbar = actionsSlot !== undefined;
  const host = useInlineToolbar();
  const hostModes = host?.modes;
  useClaimModes(host, Boolean(actionsSlot));
  const status = (
    <p role='status' className='note-inline-status' data-state={session.editorState}>
      <span className={`note-inline-dot ${session.editorState === 'saving' ? 'animate-pulse' : ''}`} aria-hidden='true' />
      {session.editorStatus}
    </p>
  );
  return (
    <>
      <div className='note-editor-body'>
        <MarkdownEditor ref={editorRef} compact continuous content={session.content} path={note.path} notebookId={note.notebookId} mode={toolbar ? mode : 'live'} readOnly={session.locked} onChange={session.setContent} onCaret={onCaret} toolbarSlot={toolbar ? formatSlot : undefined} ariaLabel='Note content' showLineNumbers={false} carry={carry} slides={isSlideNote(session.metadata)} noteLang={noteLanguageTag(session.metadata)} />
      </div>
      {toolbar
        ? actionsSlot && createPortal(
          <div className='note-inline-toolbar'>
            <span className='note-inline-title'>{session.title}</span>
            {(isMarkdown || hostModes) && <div className='note-inline-modes'>{isMarkdown && <EditorModeGroup mode={mode} modes={['live', 'raw']} onChange={setMode} />} {hostModes}</div>}
            <div ref={setFormatSlot} className='note-inline-format' />
            {status}
          </div>,
          actionsSlot,
        )
        : status}
    </>
  );
}
