// @vitest-environment jsdom
import { createElement, createRef, forwardRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { type InlineToolbar, InlineToolbarContext } from '../../lib/inline-toolbar.js';
import type { MarkdownEditorHandle } from '../MarkdownEditor.js';
import { NoteInlineFrame } from './NoteInlineFrame.js';
import type { NoteEditorSessionState } from './useNoteEditorSession.js';

/** The Markdown editor puts its formatting tools in the slot it is given, as the real one does. */
vi.mock('../MarkdownEditor.js', () => ({ MarkdownEditor: forwardRef<MarkdownEditorHandle, { toolbarSlot?: HTMLElement | null; mode: string; }>(({ toolbarSlot, mode }, _ref) => createElement('div', { 'data-testid': 'markdown', 'data-mode': mode }, toolbarSlot && createPortal(createElement('div', { 'role': 'toolbar', 'aria-label': 'Formatting toolbar' }, createElement('button', { type: 'button' }, 'Bold')), toolbarSlot))) }));

afterEach(cleanup);

const note = { id: 'a', path: 'notes/a.md', notebookId: 'nb', title: 'Alpha', tags: [], metadata: {}, content: 'body' };
const session = { content: 'body', title: 'Alpha', metadata: {}, locked: false, editorState: 'saved', editorStatus: 'Saved', setContent: () => {} } as unknown as NoteEditorSessionState;

/** A host that keeps one toolbar, offers its reading modes to it, and puts this editor's toolbar there while `bound`. */
function Host({ bound, claimModes }: { bound: boolean; claimModes: InlineToolbar['claimModes']; }) {
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const toolbar: InlineToolbar = { target, bound: bound ? 'a' : null, modes: createElement('div', { 'role': 'group', 'aria-label': 'Reading mode' }), claimModes };
  return createElement('div', null, createElement('div', { 'aria-label': 'book bar', 'ref': setTarget }), createElement(InlineToolbarContext.Provider, { value: toolbar }, createElement(NoteInlineFrame, { note, session, editorRef: createRef<MarkdownEditorHandle>(), carry: { current: null }, actionsSlot: bound ? target : null })));
}

it("puts the bound editor's title, modes, formatting and save state in the host's toolbar, the host's reading modes beside its own modes", () => {
  const release = vi.fn();
  const claimModes = vi.fn(() => release);
  const { rerender } = render(createElement(Host, { bound: true, claimModes }));
  const bar = screen.getByLabelText('book bar');
  expect(within(bar).getByText('Alpha')).toBeInTheDocument();
  const modes = bar.querySelector('.note-inline-modes')!;
  expect(within(modes as HTMLElement).getByRole('group', { name: 'Editor mode' })).toBeInTheDocument();
  expect(within(modes as HTMLElement).getByRole('group', { name: 'Reading mode' })).toBeInTheDocument();
  expect(within(bar).getByRole('toolbar', { name: 'Formatting toolbar' })).toBeInTheDocument();
  expect(within(bar).getByRole('status')).toHaveTextContent('Saved');
  expect(claimModes).toHaveBeenCalledTimes(1);
  // Unbound, the editor shows nothing there, and gives the reading modes back to the host.
  act(() => rerender(createElement(Host, { bound: false, claimModes })));
  expect(bar).toBeEmptyDOMElement();
  expect(release).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.queryByRole('toolbar', { name: 'Formatting toolbar' })).toBeNull();
});
