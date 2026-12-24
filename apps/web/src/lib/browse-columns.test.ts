import { describe, expect, it } from 'vitest';
import { boardPlacement, BROWSE_COLUMNS_STORAGE_KEY, notesStageAvailable, paneCount, readBrowseColumns, saveBrowseColumns } from './browse-columns.js';

const memory = () => {
  const items = new Map<string, string>();
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value), items };
};
const DEFAULT = { stage: 'notes', collapsed: false };

describe('the remembered sidebar', () => {
  it('is open at the note list when nothing is stored', () => {
    expect(readBrowseColumns(memory())).toEqual(DEFAULT);
  });

  it.each([['damaged text', '{oops'], ['an array', '[true]'], ['a bare value', '7'], ['the old columns shape', '{"notebooksCollapsed":true,"listCollapsed":true}'], ['unknown values', '{"stage":"tags","collapsed":"yes"}']])('reads %s as the default', (_, value) => {
    const storage = memory();
    storage.setItem(BROWSE_COLUMNS_STORAGE_KEY, value);
    expect(readBrowseColumns(storage)).toEqual(DEFAULT);
  });

  it('keeps the stage and whether the sidebar is collapsed for the next visit', () => {
    const storage = memory();
    saveBrowseColumns({ stage: 'folders', collapsed: true }, storage);
    expect(readBrowseColumns(storage)).toEqual({ stage: 'folders', collapsed: true });
  });
});

describe('where the note list can be a stage of the sidebar', () => {
  it('only where it is not the main content: beside a note, or the board folded', () => {
    expect(notesStageAvailable({ presentation: 'list', focusOpen: true, boardFolded: false })).toBe(true);
    expect(notesStageAvailable({ presentation: 'kanban', focusOpen: true, boardFolded: true })).toBe(true);
    // The table, the full board and the board beside the Focus already show the notes.
    expect(notesStageAvailable({ presentation: 'list', focusOpen: false, boardFolded: false })).toBe(false);
    expect(notesStageAvailable({ presentation: 'kanban', focusOpen: false, boardFolded: false })).toBe(false);
    expect(notesStageAvailable({ presentation: 'kanban', focusOpen: true, boardFolded: false })).toBe(false);
  });
});

describe('where the board stands', () => {
  it('counts every pane of the Focus, side by side or one under another', () => {
    const pane = (id: string) => ({ kind: 'pane' as const, id, panes: [id] });
    expect(paneCount(undefined)).toBe(0);
    expect(paneCount(pane('a'))).toBe(1);
    expect(paneCount({ kind: 'split', id: 's', orientation: 'vertical', children: [pane('a'), { kind: 'split', id: 't', orientation: 'horizontal', children: [pane('c'), pane('d')] }] })).toBe(3);
  });

  it('stands alone without a note in the Focus, beside a one-pane Focus, and folds with more panes or by choice', () => {
    expect(boardPlacement({ focusOpen: false, panes: 2, folded: true })).toBe('full');
    expect(boardPlacement({ focusOpen: true, panes: 1, folded: false })).toBe('side');
    expect(boardPlacement({ focusOpen: true, panes: 1, folded: true })).toBe('folded');
    expect(boardPlacement({ focusOpen: true, panes: 2, folded: false })).toBe('folded');
  });
});
