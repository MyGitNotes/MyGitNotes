// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { registerNotePanelLinks } from '../lib/note-panel-links.js';
import { useFocusNoteNavigation } from './useFocusNoteNavigation.js';

const note = (notebookId: string) => ({ notebookId, path: 'notes/a.md', title: 'A' }) as never;
const setup = (shown: string | null, result: 'opened' | 'blocked' | 'readonly') => {
  const openNote = vi.fn(async () => result), setFocusNarrowView = vi.fn();
  const handleOpenNote = vi.fn(async () => true);
  const { result: hook } = renderHook(() => useFocusNoteNavigation({ noteFocus: { shown, openNote } as never, selectedNotebookId: 'life', sameRepository: notebookId => notebookId !== 'elsewhere', setFocusNarrowView, handleOpenNote: handleOpenNote as never, setAddingToFocus: vi.fn(), isTemplate: note => note.path.includes('/.templates/') }));
  return { openInFocus: hook.current.openInFocus, openFromBrowse: hook.current.openFromBrowse, openLink: hook.current.openLink, addToFocus: hook.current.addToFocus, openNote, setFocusNarrowView, handleOpenNote };
};

describe('openInFocus for a card clicked in a pane', () => {
  it('opens a note of this notebook beside the source pane when a Focus is shown', async () => {
    const { openInFocus, openNote, setFocusNarrowView } = setup('current', 'opened');
    expect(await openInFocus(note('life'), 'p1', 'beside')).toBe(true);
    expect(openNote).toHaveBeenCalledWith('notes/a.md', 'p1', 'beside');
    expect(setFocusNarrowView).toHaveBeenCalledWith('focus');
  });
  // Spec 2026-11-29-focus-compilation slice 23 (owner decision 5): the Focus opens notes of any notebook of its repository.
  it('opens a note of another notebook of the repository in a pane too, and offers to add it to a Focus', async () => {
    const shown = setup('current', 'opened');
    expect(await shown.openInFocus(note('other'), 'p1', 'beside')).toBe(true);
    expect(shown.openNote).toHaveBeenCalledWith('notes/a.md', 'p1', 'beside');
    expect(shown.addToFocus(note('other'))).toBeTypeOf('function');
    expect(shown.addToFocus(note('elsewhere'))).toBeUndefined();
  });
  it('falls back to zoom with no Focus shown, for a notebook of another repository, or when the Focus cannot open it', async () => {
    expect(await setup(null, 'opened').openInFocus(note('life'), 'p1', 'beside')).toBe(false);
    expect(await setup('current', 'opened').openInFocus(note('elsewhere'), 'p1', 'beside')).toBe(false);
    expect(await setup('current', 'readonly').openInFocus(note('life'), 'p1', 'beside')).toBe(false);
  });
});

describe('a template file', () => {
  const template = { notebookId: 'life', path: 'notes/.templates/reading.md', title: 'Reading' } as never;
  it('never opens in a Focus pane: from the list, a link in a pane, or Add to Focus, it opens in zoom', async () => {
    const shown = setup('current', 'opened');
    expect(await shown.openInFocus(template, 'p1', 'beside')).toBe(false);
    await shown.openFromBrowse(template);
    const pane = document.createElement('div');
    pane.dataset.focusPane = 'p1';
    const link = pane.appendChild(document.createElement('a'));
    await shown.openLink(template, undefined, link);
    expect(shown.openNote).not.toHaveBeenCalled();
    expect(shown.handleOpenNote).toHaveBeenCalledTimes(2);
    expect(shown.addToFocus(template)).toBeUndefined();
    expect(shown.addToFocus(note('life'))).toBeTypeOf('function');
  });
});

it('opens a link to a compilation, followed in a pane, where compilations open (the 合輯 page), not as a tab', async () => {
  const shown = setup('current', 'opened');
  const pane = document.createElement('div');
  pane.dataset.focusPane = 'p1';
  const link = pane.appendChild(document.createElement('a'));
  const compilation = { notebookId: 'life', path: 'notes/reading.compilation.yml', title: 'Reading' } as never;
  await shown.openLink(compilation, undefined, link);
  expect(shown.openNote).not.toHaveBeenCalled();
  expect(shown.handleOpenNote).toHaveBeenCalledWith(compilation, undefined);
});

// Spec slice 19: on the 合輯 page a link followed in a book section or in the note panel opens in the note panel.
it('opens a link followed inside the 合輯 page’s display in its note panel, not in zoom', async () => {
  const shown = setup('current', 'opened');
  const display = document.body.appendChild(document.createElement('div'));
  onTestFinished(() => display.remove());
  const open = vi.fn(() => true);
  onTestFinished(registerNotePanelLinks(display, open));
  const link = display.appendChild(document.createElement('a'));
  await shown.openLink(note('life'), undefined, link);
  expect(open).toHaveBeenCalledWith(note('life'));
  expect(shown.handleOpenNote).not.toHaveBeenCalled();
  expect(shown.openNote).not.toHaveBeenCalled();
});
