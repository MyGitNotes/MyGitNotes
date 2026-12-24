// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { COMPILATION_COLUMNS_STORAGE_KEY } from '../lib/compilation-columns.js';
import { compilationColumnCommands, useCompilationColumns } from './useCompilationColumns.js';

const sidebar = (path: string | null = 'a') => renderHook((next: string | null) => useCompilationColumns({ path: next }), { initialProps: path });
const stored = () => JSON.parse(localStorage.getItem(COMPILATION_COLUMNS_STORAGE_KEY) ?? 'null');
const narrow = () => vi.stubGlobal('matchMedia', (media: string) => ({ matches: media.includes('1160px'), media, addEventListener: () => {}, removeEventListener: () => {} }));
const t = ((key: string) => key) as never;

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('beside the display', () => {
  it('opens at the contents, and at the list alone while no compilation is open', () => {
    const { result, rerender } = sidebar();
    expect(result.current).toMatchObject({ available: true, stage: 'contents', collapsed: false, drawer: false });
    rerender(null);
    expect(result.current).toMatchObject({ available: false, stage: 'list' });
    act(() => result.current.switchStage());
    expect(stored()).toBeNull();
  });

  it('shows the contents of a compilation chosen while the list was remembered', () => {
    const { result, rerender } = sidebar(null);
    act(() => result.current.showStage('list'));
    act(() => result.current.showStage('contents'));
    rerender('a');
    expect(result.current.stage).toBe('contents');
  });

  it('keeps a change made after its callback was taken: a compilation opens only once its editors are saved', () => {
    const { result } = sidebar();
    const { showStage } = result.current;
    act(() => result.current.toggleSidebar());
    act(() => showStage('list'));
    expect(stored()).toEqual({ stage: 'list', collapsed: true });
  });

  it('offers the stage switch only with a compilation open', () => {
    const { result, rerender } = sidebar();
    expect(compilationColumnCommands(result.current, t).map(command => [command.id, command.title])).toEqual([['browse.switchStage', 'command.compilations.switchStage'], ['browse.toggleSidebar', 'command.browse.toggleSidebar']]);
    rerender(null);
    expect(compilationColumnCommands(result.current, t).map(command => command.id)).toEqual(['browse.toggleSidebar']);
  });
});

describe('as a drawer', () => {
  it('opens and closes instead of collapsing, on the compilation it was opened on', () => {
    narrow();
    localStorage.setItem(COMPILATION_COLUMNS_STORAGE_KEY, '{"stage":"list","collapsed":true}');
    const { result, rerender } = sidebar();
    expect(result.current).toMatchObject({ drawer: true, drawerOpen: false, collapsed: false, stage: 'list' });
    act(() => result.current.switchStage());
    expect(result.current).toMatchObject({ drawerOpen: true, stage: 'list' });
    act(() => result.current.switchStage());
    expect(result.current).toMatchObject({ drawerOpen: true, stage: 'contents' });
    rerender('b');
    expect(result.current.drawerOpen).toBe(false);
    act(() => result.current.toggleSidebar());
    expect(result.current.drawerOpen).toBe(true);
    act(() => result.current.toggleSidebar());
    expect(result.current.drawerOpen).toBe(false);
    expect(stored()).toEqual({ stage: 'contents', collapsed: true });
  });

  it('stays closed after leaving the page and coming back to the same compilation', () => {
    narrow();
    const { result, rerender } = sidebar();
    act(() => result.current.openDrawer());
    expect(result.current.drawerOpen).toBe(true);
    rerender(null);
    rerender('a');
    expect(result.current.drawerOpen).toBe(false);
  });

  it('has no command while no compilation is open: there is no drawer', () => {
    narrow();
    expect(compilationColumnCommands(sidebar(null).result.current, t)).toEqual([]);
  });
});
