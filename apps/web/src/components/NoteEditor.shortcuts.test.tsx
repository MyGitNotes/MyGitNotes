// @vitest-environment jsdom
import { type ChangeEvent, createElement, forwardRef, useImperativeHandle } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { PanelProvider } from '../lib/panel-context.js';
import { UNSEATED } from '../lib/document-panel/rail.js';
import { NoteEditor } from './NoteEditor.js';
import type { MarkdownEditorHandle } from './MarkdownEditor.js';

vi.mock('./MarkdownEditor.js', () => ({
  MarkdownEditor: forwardRef<MarkdownEditorHandle, { content: string; mode: string; readOnly: boolean; compact?: boolean; onChange: (content: string) => void; }>(({ content, mode, readOnly, compact, onChange }, ref) => {
    useImperativeHandle(ref, () => ({
      insert: (text, at) => {
        const position = at ?? content.length;
        onChange(content.slice(0, position) + text + content.slice(position));
      },
      insertAnnotated() {},
      revealRange() {},
      goToLine() {},
      getCurrentLine: () => 1,
      getSelection: () => null,
      ready: () => true,
      focus() {},
    }), [content, onChange]);
    return createElement('textarea', { 'aria-label': 'Note content', value: content, readOnly, 'data-compact': compact ? 'true' : undefined, 'data-mode': mode, onChange: (event: ChangeEvent<HTMLTextAreaElement>) => onChange(event.target.value) });
  }),
}));

afterEach(cleanup);

const note = { id: 'a', path: 'notes/a/a.md', notebookId: 'a', title: 'Alpha', tags: [], metadata: { title: 'Alpha' }, content: '# Alpha\n' };

it('takes Ctrl+F from the browser to open find in note in zoom and in a Focus pane, since the browser cannot find text the editor has not drawn', () => {
  for (const frame of ['pane', 'zoom', 'inline'] as const) {
    // A Focus pane shows its note's panel in the rail it is given, so the pane reports the section it opens.
    const onChange = vi.fn();
    // An inline editor that does not own the rail stands for every other section.
    const placement = frame === 'zoom' ? { frame } : { frame, documentPanel: frame === 'pane' ? { owns: true, target: null, mode: null, onChange } : UNSEATED };
    render(createElement(PanelProvider, null, createElement(NoteEditor, { note, ...placement, active: true, statuses: [], onSave: async () => note, onRestoreFile: async () => null, branch: 'main', draftScope: 'src:main' })));
    const event = new KeyboardEvent('keydown', { key: 'f', code: 'KeyF', ctrlKey: true, bubbles: true, cancelable: true });
    act(() => {
      document.dispatchEvent(event);
    });
    if (frame === 'zoom') expect(document.querySelector('aside.note-document-panel')?.getAttribute('data-panel')).toBe('find');
    if (frame === 'pane') expect(onChange).toHaveBeenCalledWith('find');
    expect(event.defaultPrevented).toBe(frame !== 'inline');
    cleanup();
  }
});

// Review F005: what keys an editor takes follows whether it owns the rail, not its frame. A book section owning it, never the
// active editor, opens find and the note commands as a Focus pane does, for keys pressed in it.
it('opens find in the rail and the note commands for a book section that owns the rail, though it is not the active editor', () => {
  const onChange = vi.fn();
  render(createElement(PanelProvider, null, createElement(NoteEditor, { note, frame: 'inline', active: false, documentPanel: { owns: true, target: null, mode: null, onChange }, statuses: [], onSave: async () => note, onRestoreFile: async () => null, branch: 'main', draftScope: 'src:main' })));
  const field = screen.getByLabelText('Note content');
  const find = new KeyboardEvent('keydown', { key: 'f', code: 'KeyF', ctrlKey: true, bubbles: true, cancelable: true });
  act(() => void field.dispatchEvent(find));
  expect(onChange).toHaveBeenCalledWith('find');
  expect(find.defaultPrevented).toBe(true);
  const leader = new KeyboardEvent('keydown', { key: 'E', code: 'KeyE', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true });
  act(() => void field.dispatchEvent(leader));
  expect(screen.getByRole('dialog', { name: 'Note commands' })).toBeInTheDocument();
});

it('opens the note commands leader on Ctrl+Shift+E in zoom and in a Focus pane, not in an inline editor', () => {
  for (const frame of ['pane', 'zoom', 'inline'] as const) {
    const placement = frame === 'zoom' ? { frame } : { frame, documentPanel: frame === 'pane' ? { owns: true, target: null, mode: null, onChange: () => {} } : UNSEATED };
    render(createElement(PanelProvider, null, createElement(NoteEditor, { note, ...placement, active: true, statuses: [], onSave: async () => note, onRestoreFile: async () => null, branch: 'main', draftScope: 'src:main' })));
    const event = new KeyboardEvent('keydown', { key: 'E', code: 'KeyE', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true });
    act(() => {
      document.dispatchEvent(event);
    });
    expect(Boolean(screen.queryByRole('dialog', { name: 'Note commands' }))).toBe(frame !== 'inline');
    expect(event.defaultPrevented).toBe(frame !== 'inline');
    cleanup();
  }
});
