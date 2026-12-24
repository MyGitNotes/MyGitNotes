// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BROWSE_COLUMNS_STORAGE_KEY } from '../lib/browse-columns.js';
import { browseColumnCommands, useBrowseColumns } from './useBrowseColumns.js';

beforeEach(() => window.localStorage.clear());
afterEach(() => window.localStorage.clear());

const sidebar = (available = true) => renderHook((current: boolean) => useBrowseColumns({ available: current }), { initialProps: available });
const stored = () => JSON.parse(window.localStorage.getItem(BROWSE_COLUMNS_STORAGE_KEY) ?? 'null') as unknown;

describe('the stage', () => {
  it('opens at the note list by default, open', () => {
    const { result } = sidebar();
    expect(result.current).toMatchObject({ collapsed: false, stage: 'notes', available: true, peeking: false });
  });

  it('shows the folders where the list is the main content, without overwriting what is remembered', () => {
    const { result, rerender } = sidebar();
    rerender(false);
    expect(result.current).toMatchObject({ stage: 'folders', available: false });
    expect(stored()).toBeNull();
    rerender(true);
    expect(result.current.stage).toBe('notes');
  });

  it('keeps the folders for the next note once the person went back to them', () => {
    const { result, rerender } = sidebar();
    act(() => result.current.showStage('folders'));
    // The note closes, then another opens.
    rerender(false);
    rerender(true);
    expect(result.current.stage).toBe('folders');
  });

  it('is remembered across reloads', () => {
    const first = sidebar();
    act(() => first.result.current.showStage('folders'));
    first.unmount();
    expect(sidebar().result.current.stage).toBe('folders');
  });

  it('cannot be chosen where the list is the main content', () => {
    const { result, rerender } = sidebar();
    act(() => result.current.showStage('folders'));
    rerender(false);
    act(() => result.current.showStage('notes'));
    act(() => result.current.switchStage());
    expect(result.current.stage).toBe('folders');
    expect(stored()).toEqual({ stage: 'folders', collapsed: false });
  });

  it('switches both ways', () => {
    const { result } = sidebar();
    act(() => result.current.switchStage());
    expect(result.current.stage).toBe('folders');
    act(() => result.current.switchStage());
    expect(result.current.stage).toBe('notes');
    expect(stored()).toEqual({ stage: 'notes', collapsed: false });
  });

  it('turns to the note list once something is searched for, and only then', () => {
    const { result } = sidebar();
    act(() => result.current.showStage('folders'));
    act(() => result.current.queryEntered('   '));
    expect(result.current.stage).toBe('folders');
    act(() => result.current.queryEntered('casper'));
    expect(result.current.stage).toBe('notes');
    expect(stored()).toEqual({ stage: 'notes', collapsed: false });
  });
});

describe('collapsing', () => {
  it('hides the sidebar, remembered across reloads', () => {
    const first = sidebar();
    act(() => first.result.current.toggleSidebar());
    expect(first.result.current.collapsed).toBe(true);
    first.unmount();
    const second = sidebar(false);
    expect(second.result.current.collapsed).toBe(true);
    act(() => second.result.current.toggleSidebar());
    expect(second.result.current.collapsed).toBe(false);
  });

  it('opens at the remembered stage when the stage is switched while collapsed', () => {
    const { result } = sidebar();
    act(() => result.current.showStage('folders'));
    act(() => result.current.toggleSidebar());
    act(() => result.current.switchStage());
    expect(result.current).toMatchObject({ collapsed: false, stage: 'folders' });
  });

  it('does not collapse by itself in a narrow window', () => {
    window.innerWidth = 800;
    const { result } = sidebar();
    expect(result.current.collapsed).toBe(false);
    window.innerWidth = 1024;
  });
});

describe('a note dragged over the back button', () => {
  it.each(['dragend', 'drop', 'touchend', 'touchcancel'])('shows the folders until %s, without remembering it', type => {
    const { result } = sidebar();
    act(() => result.current.peekFolders());
    expect(result.current).toMatchObject({ stage: 'folders', peeking: true });
    expect(stored()).toBeNull();
    act(() => {
      document.body.dispatchEvent(new Event(type, { bubbles: true }));
    });
    expect(result.current).toMatchObject({ stage: 'notes', peeking: false });
  });

  // A dropped note's row can leave the page before its dragend reaches the document; the pointer then moves with no button down.
  it('returns once the pointer moves with no button held, and not while one is', () => {
    const { result } = sidebar();
    act(() => result.current.peekFolders());
    const move = (buttons: number) =>
      act(() => {
        document.body.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, buttons }));
      });
    move(1);
    expect(result.current.peeking).toBe(true);
    move(0);
    expect(result.current.peeking).toBe(false);
  });

  it('gives way to a stage the person chooses', () => {
    const { result } = sidebar();
    act(() => result.current.peekFolders());
    act(() => result.current.showStage('folders'));
    act(() => {
      document.body.dispatchEvent(new Event('dragend', { bubbles: true }));
    });
    expect(result.current).toMatchObject({ stage: 'folders', peeking: false });
    expect(stored()).toEqual({ stage: 'folders', collapsed: false });
  });
});

describe('the commands', () => {
  const t = ((key: string) => key) as never;

  it('offers the stage switch only where the note list can be a stage', () => {
    const { result, rerender } = sidebar();
    expect(browseColumnCommands(result.current, t).map(command => [command.id, command.title])).toEqual([['browse.switchStage', 'command.browse.switchStage'], ['browse.toggleSidebar', 'command.browse.toggleSidebar']]);
    rerender(false);
    expect(browseColumnCommands(result.current, t).map(command => command.id)).toEqual(['browse.toggleSidebar']);
  });
});
