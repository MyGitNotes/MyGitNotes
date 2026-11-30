// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { FocusLayout } from '@mygitnotes/core/focus-page';
import { useShortcutSurface } from './useShortcutSurface.js';
import { browseColumnCommands } from './useBrowseColumns.js';
import { keymapEntry } from '../lib/keyboard/keymap.js';

const layout: FocusLayout = { root: { kind: 'pane', id: 'p1', tabs: [{ kind: 'note', path: 'notes/a.compilation.yml' }] } };
const noteFocus = { shown: 'current', editable: true, layout, entry: { activePane: 'p1', shown: { p1: 'note:notes/a.compilation.yml' }, recent: ['p1'], history: {}, ratios: {}, hideToolbar: {} }, view: { last: null }, focuses: [] };
const focusDisplay = { panes: [{ pane: 'p1', panes: ['p1'], key: 'note:notes/a.compilation.yml' }] };

const splitRight = (focusCapacity: 'all' | 1 | 2) => {
  const { result } = renderHook(() => useShortcutSurface({ noteFocus, focusDisplay, t: (key: string) => key, showFocus: async () => {}, openFocusDialog: () => {}, zoomFocusNote: () => {}, focusCapacity } as never));
  return result.current.focusCommands.find(command => command.id === 'focus-split-right')!.availability!();
};

describe('Split commands in the palette', () => {
  it('are available on desktop and unavailable below it', () => {
    expect(splitRight('all')).toEqual({ enabled: true });
    expect(splitRight(1)).toMatchObject({ enabled: false });
    expect(splitRight(2)).toMatchObject({ enabled: false });
  });
});

describe('Close Focus in the palette', () => {
  const closeFocus = (shown: string) => {
    const { result } = renderHook(() => useShortcutSurface({ noteFocus: { ...noteFocus, shown }, focusDisplay, t: (key: string) => key, showFocus: async () => {}, openFocusDialog: () => {}, zoomFocusNote: () => {}, focusCapacity: 'all' } as never));
    return result.current.focusCommands.find(command => command.id === 'focus-close')!.availability!();
  };

  it('closes a named Focus but never the Default', () => {
    expect(closeFocus('saved-id')).toEqual({ enabled: true });
    expect(closeFocus('current')).toMatchObject({ enabled: false });
  });
});

describe('Folding the columns from the palette and the keyboard', () => {
  it('leaves the Focus commands without a browse toggle: the columns have their own commands', () => {
    const { result } = renderHook(() => useShortcutSurface({ noteFocus, focusDisplay, t: (key: string) => key, showFocus: async () => {}, openFocusDialog: () => {}, zoomFocusNote: () => {}, focusCapacity: 'all' } as never));
    expect(result.current.focusCommands.map(command => command.id)).not.toContain('focus-toggle-browse');
  });

  it('folds the notebooks column with Mod+\\ and the list with Mod+Shift+\\', () => {
    const columns = { layout: { notebooks: 'open' as const, list: true }, measure: () => {}, toggleNotebooks: vi.fn(), toggleList: vi.fn() };
    const t = ((key: string) => key) as never;
    const commands = browseColumnCommands(columns, t);
    expect(browseColumnCommands(columns, t, 'kanban').map(command => command.id)).toEqual(['browse.toggleNotebooks']);
    expect(commands.map(command => [command.id, command.title])).toEqual([['browse.toggleNotebooks', 'command.browse.toggleNotebooks'], ['browse.toggleList', 'command.browse.toggleList']]);
    void commands[0].run({} as never);
    expect(columns.toggleNotebooks).toHaveBeenCalledOnce();
    void commands[1].run({} as never);
    expect(columns.toggleList).toHaveBeenCalledOnce();
    expect(keymapEntry('browse.toggleNotebooks').bindings.map(binding => binding.keys)).toEqual(['Mod+\\']);
    expect(keymapEntry('browse.toggleList').bindings.map(binding => binding.keys)).toEqual(['Mod+Shift+\\']);
  });
});

describe('the Focus menu in the palette (slice 24)', () => {
  const desk = { id: 'desk', notebookId: 'nb', name: 'Desk', legacy: false, readOnly: false, root: { kind: 'pane', id: 'p1', tabs: [] } };
  const old = { id: 'old', notebookId: 'nb', name: 'Old', legacy: true, readOnly: true, root: { kind: 'pane', id: 'p1', tabs: [] } };
  const commands = (shown: string, extra: Record<string, unknown> = {}) => {
    const showFocus = vi.fn(async () => {}), openFocusDialog = vi.fn();
    const focus = { ...noteFocus, shown, focuses: [desk, old], canName: true, editableFocus: (id: string) => id === 'desk', ...extra };
    const { result } = renderHook(() => useShortcutSurface({ noteFocus: focus, focusDisplay, t: (key: string, values?: Record<string, string>) => values?.name ? `${key}:${values.name}` : key, showFocus, openFocusDialog, zoomFocusNote: () => {}, focusCapacity: 'all' } as never));
    const find = (id: string) => result.current.focusCommands.find(command => command.id === id);
    return { find, showFocus, openFocusDialog, ids: result.current.focusCommands.map(command => command.id) };
  };

  it('lists the menu’s Focuses to switch to: the default, the named ones and the old ones', async () => {
    const { ids, find, showFocus } = commands('desk');
    expect(ids).toEqual(expect.arrayContaining(['focus-show:current', 'focus-show:desk', 'focus-show:old']));
    expect(find('focus-show:old')!.title).toBe('focus.switchTo:Old');
    expect(find('focus-show:desk')!.availability!()).toMatchObject({ enabled: false });
    await find('focus-show:old')!.run({} as never);
    expect(showFocus).toHaveBeenCalledWith('old');
  });

  it('names the default Focus, and renames or deletes a named Focus file, through the menu’s dialogs', () => {
    const shownDefault = commands('current');
    expect(shownDefault.find('focus-name')!.availability!()).toEqual({ enabled: true });
    void shownDefault.find('focus-name')!.run({} as never);
    expect(shownDefault.openFocusDialog).toHaveBeenCalledWith({ kind: 'name' });
    expect(shownDefault.find('focus-rename')!.availability!()).toMatchObject({ enabled: false });
    const shownDesk = commands('desk');
    void shownDesk.find('focus-delete')!.run({} as never);
    expect(shownDesk.openFocusDialog).toHaveBeenCalledWith({ kind: 'delete', id: 'desk', name: 'Desk' });
    expect(commands('old').find('focus-rename')!.availability!()).toMatchObject({ enabled: false });
    expect(commands('current', { canName: false }).find('focus-name')!.availability!()).toMatchObject({ enabled: false });
  });

  it('turns the Focus shown into a compilation through the menu’s dialog, where the menu offers it (slice 25)', () => {
    const shownDesk = commands('desk');
    expect(shownDesk.find('focus-to-compilation')!.availability!()).toEqual({ enabled: true });
    void shownDesk.find('focus-to-compilation')!.run({} as never);
    expect(shownDesk.openFocusDialog).toHaveBeenCalledWith({ kind: 'convert' });
    expect(commands('current').find('focus-to-compilation')!.availability!()).toEqual({ enabled: true });
    expect(commands('old').find('focus-to-compilation')!.availability!()).toMatchObject({ enabled: false });
    expect(commands('current', { canName: false }).find('focus-to-compilation')!.availability!()).toMatchObject({ enabled: false });
  });

  it('asks before clearing a named Focus and clears the default one at once', () => {
    const clear = vi.fn(async () => true);
    const named = commands('desk', { clear });
    void named.find('focus-clear')!.run({} as never);
    expect(named.openFocusDialog).toHaveBeenCalledWith({ kind: 'clear' });
    expect(clear).not.toHaveBeenCalled();
    const current = commands('current', { clear });
    void current.find('focus-clear')!.run({} as never);
    expect(clear).toHaveBeenCalledOnce();
  });
});
