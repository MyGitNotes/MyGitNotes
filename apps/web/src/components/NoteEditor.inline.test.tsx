// @vitest-environment jsdom
import { type ChangeEvent, createElement, forwardRef, useImperativeHandle } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { PanelProvider } from '../lib/panel-context.js';
import { NoteEditor } from './NoteEditor.js';
import type { MarkdownEditorHandle } from './MarkdownEditor.js';

vi.mock('./MarkdownEditor.js', () => ({
  MarkdownEditor: forwardRef<MarkdownEditorHandle, { content: string; mode: string; readOnly: boolean; continuous?: boolean; showLineNumbers?: boolean; onChange: (content: string) => void; }>(({ content, mode, readOnly, continuous, showLineNumbers, onChange }, ref) => {
    useImperativeHandle(ref, () => ({ insert() {}, insertAnnotated() {}, revealRange() {}, goToLine() {}, getCurrentLine: () => 1, getSelection: () => null, ready: () => true, focus() {} }), []);
    return createElement('textarea', { 'aria-label': 'Note content', value: content, readOnly, 'data-continuous': continuous ? 'true' : undefined, 'data-line-numbers': String(showLineNumbers), 'data-mode': mode, onChange: (event: ChangeEvent<HTMLTextAreaElement>) => onChange(event.target.value) });
  }),
}));

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const note = { id: 'a', path: 'notes/a/a.md', notebookId: 'a', title: 'Alpha', tags: [], metadata: { title: 'Alpha' }, content: '# Alpha\n' };
const editor = (extra: object = {}) => createElement(PanelProvider, null, createElement(NoteEditor, { note, frame: 'inline', active: false, statuses: [], onSave: async () => note, onRestoreFile: async () => null, branch: 'main', draftScope: 'src:main', ...extra }));

it('shows neither save state nor action controls inside a section', () => {
  const { container } = render(editor());
  expect(container.querySelector('.note-editor')).toHaveAttribute('data-frame', 'inline');
  // Actions belong in the shared header, never inside the continuous editor.
  expect(screen.getByLabelText('Note content')).toHaveAttribute('data-continuous', 'true');
  expect(screen.getByLabelText('Note content')).toHaveAttribute('data-mode', 'live');
  for (const chrome of ['.note-toolbar', '.note-footer', '[data-mode-toggle]', '.note-document-panel', '.note-format-toolbar', 'button']) expect(container.querySelector(chrome)).toBeNull();
  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.queryByText(/uncommitted|saved/i)).toBeNull();

  fireEvent.change(screen.getByLabelText('Note content'), { target: { value: '# Alpha\nMore.' } });
  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.queryByText(/uncommitted|saved/i)).toBeNull();
});

it('portals the Focus actions for the bound section and saves that section when autosave is off', () => {
  const header = document.createElement('header');
  const save = vi.fn(async () => note);
  const open = vi.fn(async () => true);
  const { rerender } = render(editor({ actionsSlot: header, autoSave: false, onSave: save, zoomNavigation: { open } }));
  const actions = within(header);
  fireEvent.click(actions.getByRole('button', { name: 'Zoom note' }));
  expect(open).toHaveBeenCalledWith('live');
  expect(actions.getByRole('button', { name: 'Line Numbers' })).toBeTruthy();
  expect(actions.getByRole('button', { name: 'More actions' })).toBeTruthy();
  const toggle = actions.getByRole('button', { name: 'Formatting toolbar' });
  expect(toggle).toHaveAttribute('aria-pressed', 'false');
  expect(document.querySelector('.note-format-toolbar')).toBeNull();
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-pressed', 'true');
  fireEvent.change(screen.getByLabelText('Note content'), { target: { value: 'Edited' } });
  fireEvent.click(actions.getByRole('button', { name: 'Save to remote repository' }));
  expect(save).toHaveBeenCalledOnce();
  expect(actions.queryByRole('status')).toBeNull();
  rerender(editor({ actionsSlot: null }));
  expect(header).toBeEmptyDOMElement();
});

it("keeps the editor's own notices: a conflict still shows above the note, and the note cannot be edited meanwhile", () => {
  const { container } = render(editor({ conflictReason: 'editor.remoteConflict', onMarkConflict: vi.fn() }));
  // One calm notice: the draft is kept, so nothing is at risk that an alarm would warn of.
  expect(container.querySelectorAll('.editor-notice')).toHaveLength(1);
  expect(container.querySelector('.editor-notice')).toHaveTextContent('Remote changes conflict with your draft.');
  expect(container.querySelector('.editor-notice-error')).toBeNull();
  expect(screen.getByLabelText('Note content')).toHaveAttribute('readonly');
});
