// @vitest-environment jsdom
import { createElement, forwardRef, type ReactNode, useLayoutEffect } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { followMovedNote } from '../app/follow-moved-note.js';
import { KeyboardRoot } from '../lib/keyboard/KeyboardDispatcher.js';
import { keyEnvironment } from '../lib/keyboard/platform.js';
import { NoteEditingProvider } from '../lib/note-editing.js';
import { WorkspaceGitSyncProvider } from '../lib/workspace-git-sync.js';
import { assistantDock } from '../lib/assistant-dock.js';
import { PanelProvider, usePanelContext } from '../lib/panel-context.js';
import { PiAgentContext, type PiAgentValue } from '../lib/pi-agent/session.js';
import { EditorModal } from './EditorModal.js';
import type { NoteEditorProps } from './NoteEditor.js';

// Like the real editor, a zoom frame's editor holds the workspace rail hidden while it is mounted.
vi.mock('./NoteEditor.js', () => ({
  NoteEditor: forwardRef<unknown, NoteEditorProps>(({ onMove, frame }, _ref) => {
    const { setHasOpenNote } = usePanelContext();
    useLayoutEffect(() => {
      if (frame !== 'zoom') return;
      setHasOpenNote(true);
      return () => setHasOpenNote(false);
    }, [frame, setHasOpenNote]);
    return createElement('div', { 'data-testid': 'editor' }, onMove && createElement('button', { type: 'button', onClick: onMove }, 'Move note'), createElement('textarea', { 'aria-label': 'Typing' }));
  }),
}));

afterEach(() => {
  cleanup();
  localStorage.clear();
  assistantDock.reload();
});

const Rail = () => createElement('output', { 'aria-label': 'rail' }, usePanelContext().hasOpenNote ? 'hidden' : 'shown');

it('hides the workspace rail while zoom waits for the note, as zoom itself does', () => {
  const modal = (loading: boolean, isOpen = true) => createElement(PanelProvider, null, createElement(Rail), createElement(EditorModal, { note: null, loading, isOpen }));
  const { rerender } = render(modal(true));
  expect(screen.getByText('Loading note…')).toBeTruthy();
  expect(screen.getByLabelText('rail').textContent).toBe('hidden');
  rerender(modal(false, false));
  expect(screen.getByLabelText('rail').textContent).toBe('shown');
});

it('offers the Move action in zoom, where a new note is filed from its root', () => {
  const note = { id: 'a', path: 'notes/a.md', notebookId: 'a', title: 'Alpha', tags: [], metadata: {}, content: '# Alpha' };
  const move = vi.fn();
  const moveNote = vi.fn(() => move);
  /* eslint-disable react/no-children-prop -- The provider's props type names its children. */
  render(createElement(PanelProvider, null, createElement(NoteEditingProvider, { register: () => () => {}, flushEditors: async () => true, saveEditors: async () => 'saved' as const, refreshNotes: async () => {}, closeZoom: () => {}, addToFocus: () => undefined, moveNote, editorProps: () => ({ statuses: [], onSave: async () => note, onRestoreFile: async () => null, branch: 'main', draftScope: 'src:main' }), children: createElement(EditorModal, { note, loading: false, isOpen: true }) })));
  /* eslint-enable react/no-children-prop */
  fireEvent.click(screen.getByRole('button', { name: 'Move note' }));
  expect(moveNote).toHaveBeenCalledWith(note);
  expect(move).toHaveBeenCalledOnce();
});

const alpha = { id: 'a', path: 'notes/a.md', notebookId: 'a', title: 'Alpha', tags: [], metadata: {}, content: '# Alpha' };
const reading = { ...alpha, id: 'c', path: 'notes/reading.compilation.yml', title: 'Reading' };
/* eslint-disable react/no-children-prop -- The provider's props type names its children. */
const modal = (props: { note: typeof alpha | null; loading?: boolean; error?: string; }, wrap = (child: ReactNode) => child) => createElement(PanelProvider, null, createElement(Rail), wrap(createElement(NoteEditingProvider, { register: () => () => {}, flushEditors: async () => true, saveEditors: async () => 'saved' as const, refreshNotes: async () => {}, closeZoom: () => {}, addToFocus: () => undefined, editorProps: () => ({ statuses: [], onSave: async () => alpha, onRestoreFile: async () => null, branch: 'main', draftScope: 'src:main' }), children: createElement(EditorModal, { loading: false, isOpen: true, ...props }) })));
/* eslint-enable react/no-children-prop */

// A compilation shows on the 合輯 page or as a Focus tab; its note route is replaced by the 合輯 page, so zoom draws nothing for it.
it('never opens a compilation in zoom', () => {
  render(modal({ note: reading }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByTestId('editor')).toBeNull();
  expect(screen.getByLabelText('rail').textContent).toBe('shown');
});

it('says a refused move or rename inside zoom, where the person sees it, not behind the overlay', () => {
  const { rerender } = render(modal({ note: alpha, error: 'A note already exists at notes/ideas.md.' }));
  const dialog = screen.getByRole('dialog', { name: 'Note editor' });
  expect(within(dialog).getByRole('alert')).toHaveTextContent('A note already exists at notes/ideas.md.');
  rerender(modal({ note: alpha }));
  expect(screen.queryByRole('alert')).toBeNull();
});

it('refuses Mod+Shift+S in a zoomed note with a visible notice inside the dialog', () => {
  const flushEditors = vi.fn(async () => true);
  const refresh = vi.fn(async () => {});
  const wrap = (children: ReactNode) => <WorkspaceGitSyncProvider enabled targets={[]} onSynced={refresh} flushEditors={flushEditors}>{children}</WorkspaceGitSyncProvider>;
  const view = (note: typeof alpha | null) => <KeyboardRoot>{modal({ note }, wrap)}</KeyboardRoot>;
  const { rerender } = render(view(alpha));
  const dialog = screen.getByRole('dialog', { name: 'Note editor' });
  const typing = within(dialog).getByRole('textbox');
  typing.focus();
  fireEvent.keyDown(typing, { key: 'S', shiftKey: true, ...(keyEnvironment.platform === 'mac' ? { metaKey: true } : { ctrlKey: true }) });
  expect(within(dialog).getByRole('alert')).toHaveTextContent('Close the full-screen view before committing and syncing.');
  expect(flushEditors).not.toHaveBeenCalled();
  expect(refresh).not.toHaveBeenCalled();
  expect(typing).toHaveFocus();
  rerender(view(null));
  rerender(view(alpha));
  expect(screen.queryByRole('alert')).toBeNull();
});

// Another person moved or renamed the zoomed note (§20.4): the address follows it there, and the person goes on typing.
it('keeps the zoomed note\u2019s editor, and the focus in it, when the note is followed to where it moved', () => {
  const { rerender } = render(modal({ note: alpha }));
  const typing = screen.getByRole('textbox', { name: 'Typing' });
  act(() => typing.focus());
  followMovedNote({ note: alpha, to: 'notes/archive/alpha.md', notebook: { id: 'a', root: 'notes' }, routedPath: alpha.path, search: '', relocatePaths: () => {}, navigate: () => {}, refresh: () => {} });
  rerender(modal({ note: { ...alpha, path: 'notes/archive/alpha.md' } }));
  expect(screen.getByRole('textbox', { name: 'Typing' })).toBe(typing);
  expect(document.activeElement).toBe(typing);
  // Another note opened in zoom is another editor.
  rerender(modal({ note: { ...alpha, id: 'b', path: 'notes/b.md' } }));
  expect(screen.getByRole('textbox', { name: 'Typing' })).not.toBe(typing);
});

describe('beside the assistant dock', () => {
  const zoomed = (available: boolean) => createElement(PiAgentContext.Provider, { value: { available } as PiAgentValue }, modal({ note: alpha }));

  it('is a modal dialog that ends at the dock edge while the dock is closed', () => {
    render(zoomed(true));
    const dialog = screen.getByRole('dialog', { name: 'Note editor' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog.parentElement).toHaveClass('note-overlay', 'dock-edge');
  });

  it('stops claiming the page is inert while the dock is open, so the dock stays reachable', () => {
    assistantDock.open();
    render(zoomed(true));
    expect(screen.getByRole('dialog', { name: 'Note editor' })).not.toHaveAttribute('aria-modal');
    act(() => assistantDock.close());
    expect(screen.getByRole('dialog', { name: 'Note editor' })).toHaveAttribute('aria-modal', 'true');
  });

  it('keeps aria-modal where the dock is not offered, even if it was left open', () => {
    assistantDock.open();
    render(zoomed(false));
    expect(screen.getByRole('dialog', { name: 'Note editor' })).toHaveAttribute('aria-modal', 'true');
  });

  it('does the same for the loading overlay', () => {
    assistantDock.open();
    render(createElement(PiAgentContext.Provider, { value: { available: true } as PiAgentValue }, modal({ note: null, loading: true })));
    const loading = screen.getByRole('dialog', { name: 'Loading note…' });
    expect(loading).not.toHaveAttribute('aria-modal');
    expect(loading).toHaveClass('dock-edge');
  });
});
