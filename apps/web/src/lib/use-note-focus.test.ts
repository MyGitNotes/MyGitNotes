// @vitest-environment jsdom
import { createElement, type ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { namedFocusRow, NO_COMPILATIONS, staticCompilations } from './testing/no-compilations.js';
import type { NamedFocusFiles } from './use-named-focus-files.js';
import { emptyFocusPage, FOCUS_MAX_TABS, FocusError, type FocusLayout, focusPanes, type FocusTab } from '@mygitnotes/core/focus-page';
import { useNoteFocus } from './use-note-focus.js';
import { CURRENT_FOCUS } from './focus-view.js';
import { focusDocumentClient, type FocusPageController, useFocusPage } from './use-focus-page.js';
import type { WorkspaceDocumentClient } from './use-workspace-document.js';
import { DEMO_TTL_MS, expireDemoData, readDemoRecord, registerDemoRepositories } from './demo-storage.js';
import { draftScope } from './workspace-repositories.js';
vi.mock('./i18n/index.js', () => {
  const t = (key: string) => key;
  return { useTranslation: () => ({ t }) };
});

const SCOPE = 'use-note-focus-test', REPOSITORY = 'github:owner/kb@main', NOTEBOOK = 'kb~life';
const storageKey = `github-notes:focus-view:${REPOSITORY}:${NOTEBOOK}`;

function fakeController(): FocusPageController {
  return {
    client: focusDocumentClient as WorkspaceDocumentClient<unknown>,
    repository: 'local:/workspace',
    file: '.github-notes-focus.yaml',
    device: false,
    page: emptyFocusPage(),
    latest() {
      return this.page;
    },
    change: () => true,
    save: async () => {},
    reload: async () => {},
    refresh: async () => {},
    loading: false,
    saving: false,
    dirty: false,
    error: '',
    writable: true,
    setError: () => {},
    diff: '',
  };
}
/** The tabs of the `index`-th pane in pane order. */
const tabsAt = (layout: FocusLayout | null | undefined, index: number) => layout ? focusPanes(layout)[index]?.tabs : undefined;
const tab = (id: string): FocusTab => ({ kind: 'note', path: `notes/${id}.compilation.yml` });

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode; }) => createElement(QueryClientProvider, { client }, children);

beforeEach(() => {
  localStorage.clear();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => localStorage.clear());

describe('useNoteFocus place', () => {
  it('rejects with the FocusError instead of only resolving false when the Focus is already full', async () => {
    const layout: FocusLayout = { root: { kind: 'pane', id: 'p1', tabs: Array.from({ length: FOCUS_MAX_TABS }, (_, index) => tab(`compilation-${index}`)) } };
    localStorage.setItem(storageKey, JSON.stringify({ current: layout, entries: {}, last: null, dock: { left: 320, bottom: 280, collapsed: false } }));

    const { result } = renderHook(() => useNoteFocus({ compilations: NO_COMPILATIONS, page: fakeController(), notebookId: NOTEBOOK, repository: REPOSITORY, scope: SCOPE, focusKey: CURRENT_FOCUS, writable: true, flushEditors: async () => true }), { wrapper });
    await waitFor(() => expect(tabsAt(result.current.layout, 0)?.length).toBe(FOCUS_MAX_TABS));

    const attempt = result.current.place(CURRENT_FOCUS, tab('compilation-new'), 'p1');
    await expect(attempt).rejects.toBeInstanceOf(FocusError);
    await expect(attempt.catch(caught => caught)).resolves.toMatchObject({ code: 'tab-limit' });
    // The rejection is the caller's only signal; the layout is unchanged.
    expect(tabsAt(result.current.layout, 0)?.length).toBe(FOCUS_MAX_TABS);
  });

  it('still resolves true when the Focus has room', async () => {
    const { result } = renderHook(() => useNoteFocus({ compilations: NO_COMPILATIONS, page: fakeController(), notebookId: NOTEBOOK, repository: REPOSITORY, scope: SCOPE, focusKey: CURRENT_FOCUS, writable: true, flushEditors: async () => true }), { wrapper });
    await waitFor(() => expect(result.current.layout).not.toBeNull());

    await expect(result.current.place(CURRENT_FOCUS, tab('compilation-a'), 'p1')).resolves.toBe(true);
    await waitFor(() => expect(tabsAt(result.current.layout, 0)).toHaveLength(1));
  });
});

describe('useNoteFocus mutationError', () => {
  const fullLayout = (count: number): FocusLayout => ({ root: { kind: 'pane', id: 'p1', tabs: Array.from({ length: count }, (_, index) => tab(`compilation-${index}`)) } });

  it('records a failed change, and clears it on dismiss and when another Focus is shown', async () => {
    localStorage.setItem(storageKey, JSON.stringify({ current: fullLayout(FOCUS_MAX_TABS), entries: {}, last: null }));
    const { result, rerender } = renderHook(({ focusKey }: { focusKey: string | null; }) => useNoteFocus({ compilations: NO_COMPILATIONS, page: fakeController(), notebookId: NOTEBOOK, repository: REPOSITORY, scope: SCOPE, focusKey, writable: true, flushEditors: async () => true }), { wrapper, initialProps: { focusKey: CURRENT_FOCUS as string | null } });
    await waitFor(() => expect(result.current.layout).not.toBeNull());

    const fail = () => result.current.place(CURRENT_FOCUS, tab(`compilation-${FOCUS_MAX_TABS}`), 'p1').catch(() => {});
    await act(fail);
    expect(result.current.mutationError).toMatchObject({ code: 'tab-limit' });
    act(() => result.current.dismissMutationError());
    expect(result.current.mutationError).toBeNull();

    await act(fail);
    expect(result.current.mutationError).not.toBeNull();
    rerender({ focusKey: null });
    await waitFor(() => expect(result.current.mutationError).toBeNull());
  });

  it('reports a note that no longer fits only as full, without a leftover error', async () => {
    localStorage.setItem(storageKey, JSON.stringify({ current: fullLayout(FOCUS_MAX_TABS - 1), entries: {}, last: null }));
    let raced = false;
    const { result } = renderHook(() =>
      useNoteFocus({
        compilations: NO_COMPILATIONS,
        page: fakeController(),
        notebookId: NOTEBOOK,
        repository: REPOSITORY,
        scope: SCOPE,
        focusKey: CURRENT_FOCUS,
        writable: true,
        // While the editors flush, another tab takes the last free slot.
        flushEditors: async () => {
          if (!raced) {
            raced = true;
            await result.current.place(CURRENT_FOCUS, tab(`compilation-${FOCUS_MAX_TABS - 1}`), 'p1');
          }
          return true;
        },
      }), { wrapper });
    await waitFor(() => expect(result.current.layout).not.toBeNull());

    let opened: string | undefined;
    await act(async () => {
      opened = await result.current.openNote('notes/a.md');
    });
    expect(opened).toBe('full');
    expect(result.current.mutationError).toBeNull();
  });
});

describe('useNoteFocus openNote', () => {
  // Stored as this device kept it before layouts were trees.
  const twoColumns = { division: 'columns-2', panes: [{ tabs: [tab('compilation-a')] }, { tabs: [tab('compilation-b')] }] };
  const render = () => {
    localStorage.setItem(storageKey, JSON.stringify({ current: twoColumns, entries: {}, last: null }));
    const { result } = renderHook(() => useNoteFocus({ compilations: NO_COMPILATIONS, page: fakeController(), notebookId: NOTEBOOK, repository: REPOSITORY, scope: SCOPE, focusKey: CURRENT_FOCUS, writable: true, flushEditors: async () => true }), { wrapper });
    return result;
  };

  it('opens a note from inside a pane as a tab of that pane when placed here', async () => {
    const result = render();
    await waitFor(() => expect(result.current.layout && focusPanes(result.current.layout)).toHaveLength(2));

    await act(async () => {
      await result.current.openNote('notes/a.md', 'p2', 'here');
    });
    expect(tabsAt(result.current.layout, 1)).toContainEqual({ kind: 'note', path: 'notes/a.md' });
    expect(tabsAt(result.current.layout, 0)).toHaveLength(1);
    expect(result.current.entry?.shown.p2).toBe('note:notes/a.md');
  });

  it('still opens beside the source pane by default', async () => {
    const result = render();
    await waitFor(() => expect(result.current.layout && focusPanes(result.current.layout)).toHaveLength(2));

    await act(async () => {
      await result.current.openNote('notes/a.md', 'p2');
    });
    expect(tabsAt(result.current.layout, 0)).toContainEqual({ kind: 'note', path: 'notes/a.md' });
    expect(tabsAt(result.current.layout, 1)).toHaveLength(1);
  });
});

describe('useNoteFocus close', () => {
  it('returns the pane to the tab shown before the closed one, not to its neighbour', async () => {
    const { result } = renderHook(() => useNoteFocus({ compilations: NO_COMPILATIONS, page: fakeController(), notebookId: NOTEBOOK, repository: REPOSITORY, scope: SCOPE, focusKey: CURRENT_FOCUS, writable: true, flushEditors: async () => true }), { wrapper });
    await waitFor(() => expect(result.current.layout).not.toBeNull());
    for (const id of ['a', 'b', 'c']) await act(() => result.current.place(CURRENT_FOCUS, tab(id), 'p1'));
    await act(() => result.current.show('p1', 'note:notes/a.compilation.yml'));
    await act(() => result.current.close('note:notes/a.compilation.yml', 'p1'));
    await waitFor(() => expect(result.current.entry?.shown.p1).toBe('note:notes/c.compilation.yml'));
    await act(() => result.current.close('note:notes/c.compilation.yml', 'p1'));
    await waitFor(() => expect(result.current.entry?.shown.p1).toBe('note:notes/b.compilation.yml'));
  });
});

describe('useNoteFocus split and collapse', () => {
  const twoPanes: FocusLayout = { root: { kind: 'split', id: 'columns-2', orientation: 'horizontal', children: [{ kind: 'pane', id: 'p1', tabs: [tab('a'), tab('b')] }, { kind: 'pane', id: 'p2', tabs: [tab('c')] }] } };
  const render = (flushEditors: (paths?: readonly string[]) => Promise<boolean> = async () => true, layout: FocusLayout = twoPanes) => {
    localStorage.setItem(storageKey, JSON.stringify({ current: layout, entries: {}, last: null }));
    return renderHook(() => useNoteFocus({ compilations: NO_COMPILATIONS, page: fakeController(), notebookId: NOTEBOOK, repository: REPOSITORY, scope: SCOPE, focusKey: CURRENT_FOCUS, writable: true, flushEditors }), { wrapper });
  };
  const keyOf = (id: string) => `note:notes/${id}.compilation.yml`;

  it('opens a dropped note in a new pane, shows it there and makes the pane active', async () => {
    const { result } = render();
    await waitFor(() => expect(result.current.layout).not.toBeNull());
    await act(() => result.current.split(CURRENT_FOCUS, 'p2', 'bottom', tab('d')));
    expect(focusPanes(result.current.layout!).map(pane => pane.id)).toEqual(['p1', 'p2', 'p3']);
    expect(tabsAt(result.current.layout, 2)).toEqual([tab('d')]);
    expect(result.current.entry?.activePane).toBe('p3');
    expect(result.current.entry?.shown.p3).toBe(keyOf('d'));
    expect(result.current.entry?.ratios.s1).toEqual({ p2: 50, p3: 50 });
  });

  it('moves a tab to a new pane and removes the source pane it empties, giving its space to the neighbour', async () => {
    const { result } = render();
    await waitFor(() => expect(result.current.layout).not.toBeNull());
    await act(() => result.current.split(CURRENT_FOCUS, 'p1', 'top', tab('c'), 'p2'));
    const panes = focusPanes(result.current.layout!);
    expect(panes.map(pane => pane.tabs)).toEqual([[tab('c')], [tab('a'), tab('b')]]);
    expect(result.current.layout?.root).toMatchObject({ kind: 'split', orientation: 'vertical' });
    expect(result.current.entry?.activePane).toBe(panes[0].id);
    expect(Object.keys(result.current.entry?.ratios ?? {})).not.toContain('columns-2');
  });

  it("does not hand a pane its predecessor's id state when a move empties the source and the new pane reuses its id", async () => {
    const { result } = render();
    await waitFor(() => expect(result.current.layout).not.toBeNull());
    act(() => result.current.setHideToolbar('p2', true));
    await act(() => result.current.split(CURRENT_FOCUS, 'p1', 'right', tab('c'), 'p2'));
    const panes = focusPanes(result.current.layout!), entry = result.current.entry!;
    expect(panes.map(pane => pane.tabs)).toEqual([[tab('a'), tab('b')], [tab('c')]]);
    expect(Object.values(entry.hideToolbar).some(Boolean)).toBe(false);
    expect(entry.history[panes[1].id]).toEqual([keyOf('c')]);
    const [split] = Object.values(entry.ratios);
    expect(Object.keys(entry.ratios)).not.toContain('columns-2');
    expect(split).toEqual({ [panes[0].id]: 50, [panes[1].id]: 50 });
  });

  it('copies instead of moving when asked, leaving the source pane alone', async () => {
    const { result } = render();
    await waitFor(() => expect(result.current.layout).not.toBeNull());
    await act(() => result.current.split(CURRENT_FOCUS, 'p1', 'right', tab('c'), 'p2', true));
    expect(focusPanes(result.current.layout!)).toHaveLength(3);
    expect(tabsAt(result.current.layout, 2)).toEqual([tab('c')]);
  });

  it('saves every shown editor before it splits, and changes nothing when a save is refused', async () => {
    const flushed: (readonly string[] | undefined)[] = [];
    let accept = true;
    const { result } = render(async paths => {
      flushed.push(paths);
      return accept;
    });
    await waitFor(() => expect(result.current.layout).not.toBeNull());
    accept = false;
    await act(async () => expect(await result.current.split(CURRENT_FOCUS, 'p1', 'right', tab('d'))).toBe(false));
    expect(flushed.at(-1)).toHaveLength(2);
    expect(focusPanes(result.current.layout!)).toHaveLength(2);
    accept = true;
    await act(() => result.current.split(CURRENT_FOCUS, 'p1', 'right', tab('d')));
    expect(focusPanes(result.current.layout!)).toHaveLength(3);
  });

  it('refuses a split over the pane limit with a FocusError', async () => {
    const wide: FocusLayout = { root: { kind: 'split', id: 'row', orientation: 'horizontal', children: Array.from({ length: 8 }, (_, index) => ({ kind: 'pane' as const, id: `p${index + 1}`, tabs: [tab(`n${index}`)] })) } };
    const { result } = render(undefined, wide);
    await waitFor(() => expect(result.current.layout).not.toBeNull());
    await act(async () => {
      await expect(result.current.split(CURRENT_FOCUS, 'p1', 'right', tab('x'))).rejects.toMatchObject({ code: 'pane-limit' });
    });
    expect(result.current.mutationError).toMatchObject({ code: 'pane-limit' });
  });

  it('removes a pane when its last tab closes and activates the most recent remaining pane', async () => {
    const { result } = render();
    await waitFor(() => expect(result.current.layout).not.toBeNull());
    act(() => result.current.activate('p2'));
    await act(() => result.current.close(keyOf('c'), 'p2'));
    await waitFor(() => expect(focusPanes(result.current.layout!)).toHaveLength(1));
    expect(result.current.layout?.root).toMatchObject({ kind: 'pane', id: 'p1' });
    expect(result.current.entry?.activePane).toBe('p1');
  });

  it('removes the source pane when its last tab moves to another pane', async () => {
    const { result } = render();
    await waitFor(() => expect(result.current.layout).not.toBeNull());
    await act(() => result.current.moveTab(CURRENT_FOCUS, keyOf('c'), 'p2', 'p1'));
    expect(focusPanes(result.current.layout!).map(pane => pane.id)).toEqual(['p1']);
    expect(tabsAt(result.current.layout, 0)).toEqual([tab('a'), tab('b'), tab('c')]);
    // The target goes on showing its own note; the drag only moved the tab.
    expect(result.current.entry?.shown.p1).toBe(keyOf('a'));
    expect(result.current.entry?.activePane).toBe('p1');
  });

  it.each([false, true])('activates a duplicate in place and removes only its source copy (empties source: %s)', async empties => {
    const flush = vi.fn(async (_paths?: readonly string[]) => true);
    const { result } = render(flush, { root: { kind: 'split', id: 'columns-2', orientation: 'horizontal', children: [{ kind: 'pane', id: 'p1', tabs: [tab('a'), tab('b'), tab('c')] }, { kind: 'pane', id: 'p2', tabs: empties ? [tab('b')] : [tab('b'), tab('d')] }] } });
    await waitFor(() => expect(result.current.layout).not.toBeNull());
    act(() => result.current.activate('p2'));
    const before = result.current.layout;
    flush.mockResolvedValueOnce(false);
    await act(async () => expect(await result.current.moveTab(CURRENT_FOCUS, keyOf('b'), 'p2', 'p1', 0)).toBe(false));
    expect(result.current.layout).toEqual(before);
    expect(flush.mock.lastCall?.[0]?.some(key => key.endsWith('notes/a.compilation.yml'))).toBe(true);
    await act(() => result.current.moveTab(CURRENT_FOCUS, keyOf('b'), 'p2', 'p1', 0));
    expect(focusPanes(result.current.layout!).map(pane => pane.tabs)).toEqual(empties ? [[tab('a'), tab('b'), tab('c')]] : [[tab('a'), tab('b'), tab('c')], [tab('d')]]);
    expect(result.current.entry?.shown.p1).toBe(keyOf('b'));
    expect(result.current.entry?.activePane).toBe('p1');
  });

  it('moves a tab between panes without switching either pane or the active pane, the source showing its previous tab', async () => {
    const { result } = render(undefined, { root: { kind: 'split', id: 'columns-2', orientation: 'horizontal', children: [{ kind: 'pane', id: 'p1', tabs: [tab('a'), tab('b')] }, { kind: 'pane', id: 'p2', tabs: [tab('c'), tab('d')] }] } });
    await waitFor(() => expect(result.current.layout).not.toBeNull());
    await act(() => result.current.show('p2', keyOf('c')));
    await act(() => result.current.show('p2', keyOf('d')));
    act(() => result.current.activate('p1'));
    await act(() => result.current.moveTab(CURRENT_FOCUS, keyOf('d'), 'p2', 'p1', 0));
    expect(tabsAt(result.current.layout, 0)).toEqual([tab('d'), tab('a'), tab('b')]);
    expect(result.current.entry?.shown).toEqual({ p1: keyOf('a'), p2: keyOf('c') });
    expect(result.current.entry?.activePane).toBe('p1');
  });

  it('reorders or copies a tab-bar drag in place, showing it only in a pane that showed nothing', async () => {
    const { result } = render(undefined, { root: { kind: 'split', id: 'columns-2', orientation: 'horizontal', children: [{ kind: 'pane', id: 'p1', tabs: [tab('a'), tab('b')] }, { kind: 'pane', id: 'p2', tabs: [] }] } });
    await waitFor(() => expect(result.current.layout).not.toBeNull());
    await act(() => result.current.place(CURRENT_FOCUS, tab('b'), 'p1', 0, true));
    expect(tabsAt(result.current.layout, 0)).toEqual([tab('b'), tab('a')]);
    expect(result.current.entry?.shown.p1).toBe(keyOf('a'));
    await act(() => result.current.place(CURRENT_FOCUS, tab('a'), 'p2', undefined, true));
    expect(result.current.entry?.shown.p2).toBe(keyOf('a'));
    expect(result.current.entry?.activePane).toBe('p1');
    // A note dropped from the browse region still opens and shows there.
    await act(() => result.current.place(CURRENT_FOCUS, tab('c'), 'p1'));
    expect(result.current.entry?.shown.p1).toBe(keyOf('c'));
  });
});

describe('useNoteFocus Split right, Merge all panes and Close pane', () => {
  const layout: FocusLayout = { root: { kind: 'split', id: 'columns-3', orientation: 'horizontal', children: [{ kind: 'pane', id: 'p1', tabs: [tab('a'), tab('b')] }, { kind: 'pane', id: 'p2', tabs: [] }, { kind: 'pane', id: 'p3', tabs: [tab('b'), tab('c')] }] } };
  const render = () => {
    localStorage.setItem(storageKey, JSON.stringify({ current: layout, entries: {}, last: null }));
    return renderHook(() => useNoteFocus({ compilations: NO_COMPILATIONS, page: fakeController(), notebookId: NOTEBOOK, repository: REPOSITORY, scope: SCOPE, focusKey: CURRENT_FOCUS, writable: true, flushEditors: async () => true }), { wrapper });
  };

  it('opens the note a pane shows again in a new pane beside it, and makes that pane active', async () => {
    const { result } = render();
    await waitFor(() => expect(result.current.layout).not.toBeNull());
    await act(async () => expect(await result.current.splitShown('p1', 'horizontal')).toBe(true));
    expect(focusPanes(result.current.layout!).map(pane => pane.tabs.map(candidate => candidate.path))).toEqual([['notes/a.compilation.yml', 'notes/b.compilation.yml'], ['notes/a.compilation.yml'], [], ['notes/b.compilation.yml', 'notes/c.compilation.yml']]);
    expect(result.current.entry?.activePane).toBe('p4');
    await act(async () => expect(await result.current.splitShown('p4', 'vertical')).toBe(true));
    expect(result.current.layout?.root).toMatchObject({ kind: 'split', orientation: 'horizontal' });
  });

  it('does nothing for a pane that shows nothing', async () => {
    const { result } = render();
    await waitFor(() => expect(result.current.layout).not.toBeNull());
    await act(async () => expect(await result.current.splitShown('p2', 'horizontal')).toBe(false));
    expect(focusPanes(result.current.layout!)).toHaveLength(3);
  });

  it('removes an empty pane and refuses one that still holds tabs', async () => {
    const { result } = render();
    await waitFor(() => expect(result.current.layout).not.toBeNull());
    await act(async () => expect(await result.current.closeEmptyPane('p1')).toBe(false));
    await act(async () => expect(await result.current.closeEmptyPane('p2')).toBe(true));
    expect(focusPanes(result.current.layout!).map(pane => pane.id)).toEqual(['p1', 'p3']);
  });

  it("merges every pane into the first and keeps the active pane's tab on screen", async () => {
    const { result } = render();
    await waitFor(() => expect(result.current.layout).not.toBeNull());
    await act(async () => result.current.activate('p3'));
    await act(async () => expect(await result.current.mergeAll()).toBe(true));
    expect(result.current.layout?.root).toMatchObject({ kind: 'pane', id: 'p1' });
    expect(tabsAt(result.current.layout, 0)).toEqual([tab('a'), tab('b'), tab('c')]);
    expect(result.current.entry?.activePane).toBe('p1');
    expect(result.current.entry?.shown.p1).toBe('note:notes/b.compilation.yml');
    await act(async () => expect(await result.current.mergeAll()).toBe(false));
  });
});

describe('useNoteFocus openNote beside the only pane', () => {
  const render = (splitBeside: boolean) => {
    localStorage.setItem(storageKey, JSON.stringify({ current: { root: { kind: 'pane', id: 'p1', tabs: [tab('compilation-a')] } }, entries: {}, last: null }));
    return renderHook(() => useNoteFocus({ compilations: NO_COMPILATIONS, page: fakeController(), notebookId: NOTEBOOK, repository: REPOSITORY, scope: SCOPE, focusKey: CURRENT_FOCUS, writable: true, splitBeside, flushEditors: async () => true }), { wrapper }).result;
  };

  it('splits the pane to the right on desktop and shows the note in the new pane', async () => {
    const result = render(true);
    await waitFor(() => expect(result.current.layout).not.toBeNull());
    let opened: string | undefined;
    await act(async () => {
      opened = await result.current.openNote('notes/a.md', 'p1');
    });
    expect(opened).toBe('opened');
    expect(result.current.layout?.root).toMatchObject({ kind: 'split', orientation: 'horizontal' });
    expect(tabsAt(result.current.layout, 0)).toEqual([tab('compilation-a')]);
    expect(tabsAt(result.current.layout, 1)).toEqual([{ kind: 'note', path: 'notes/a.md' }]);
    expect(result.current.entry?.activePane).toBe('p2');
    expect(result.current.entry?.shown.p2).toBe('note:notes/a.md');
  });

  it('keeps adding a tab to the pane where the whole tree is not on screen, and for placement here', async () => {
    const narrow = render(false);
    await waitFor(() => expect(narrow.current.layout).not.toBeNull());
    await act(async () => {
      await narrow.current.openNote('notes/a.md', 'p1');
    });
    expect(focusPanes(narrow.current.layout!)).toHaveLength(1);
    expect(tabsAt(narrow.current.layout, 0)).toHaveLength(2);
    localStorage.clear();
    const wide = render(true);
    await waitFor(() => expect(wide.current.layout).not.toBeNull());
    await act(async () => {
      await wide.current.openNote('notes/b.md', 'p1', 'here');
    });
    expect(focusPanes(wide.current.layout!)).toHaveLength(1);
  });

  it('opens beside the most recent other pane once there are two', async () => {
    const result = render(true);
    await waitFor(() => expect(result.current.layout).not.toBeNull());
    await act(async () => {
      await result.current.openNote('notes/a.md', 'p1');
    });
    await act(async () => {
      await result.current.openNote('notes/b.md', 'p2');
    });
    expect(focusPanes(result.current.layout!)).toHaveLength(2);
    expect(tabsAt(result.current.layout, 0)).toContainEqual({ kind: 'note', path: 'notes/b.md' });
  });
});

describe('useNoteFocus default and clear', () => {
  const opts = (focusKey: string | null, restoreLast = true) => ({ compilations: NO_COMPILATIONS, page: fakeController(), notebookId: NOTEBOOK, repository: REPOSITORY, scope: SCOPE, focusKey, restoreLast, writable: true, flushEditors: async () => true });

  it('shows the default Focus when the URL names none and nothing was shown before', async () => {
    const { result } = renderHook(() => useNoteFocus(opts(null)), { wrapper });
    await waitFor(() => expect(result.current.shown).toBe(CURRENT_FOCUS));
  });

  it('shows the default Focus when the URL names a Focus that does not exist', async () => {
    const { result } = renderHook(() => useNoteFocus(opts('gone')), { wrapper });
    await waitFor(() => expect(result.current.shown).toBe(CURRENT_FOCUS));
  });

  it('clears every pane down to one empty pane, flushing editors first', async () => {
    const layout: FocusLayout = { root: { kind: 'split', id: 's1', orientation: 'horizontal', children: [{ kind: 'pane', id: 'p1', tabs: [tab('a')] }, { kind: 'pane', id: 'p2', tabs: [tab('b')] }] } };
    localStorage.setItem(storageKey, JSON.stringify({ current: layout, entries: {}, last: null, dock: { left: 320, top: 280, collapsed: false } }));
    const flushed: unknown[] = [];
    const { result } = renderHook(() => useNoteFocus({ ...opts(CURRENT_FOCUS), flushEditors: async paths => (flushed.push(paths), true) }), { wrapper });
    await waitFor(() => expect(focusPanes(result.current.layout!)).toHaveLength(2));
    await act(async () => expect(await result.current.clear()).toBe(true));
    expect(flushed).toHaveLength(1);
    expect(focusPanes(result.current.layout!)).toHaveLength(1);
    expect(tabsAt(result.current.layout, 0)).toEqual([]);
  });

  it('changes nothing when a save is refused', async () => {
    const layout: FocusLayout = { root: { kind: 'pane', id: 'p1', tabs: [tab('a')] } };
    localStorage.setItem(storageKey, JSON.stringify({ current: layout, entries: {}, last: null, dock: { left: 320, top: 280, collapsed: false } }));
    const { result } = renderHook(() => useNoteFocus({ ...opts(CURRENT_FOCUS), flushEditors: async () => false }), { wrapper });
    await waitFor(() => expect(tabsAt(result.current.layout, 0)).toHaveLength(1));
    await act(async () => expect(await result.current.clear()).toBe(false));
    expect(tabsAt(result.current.layout, 0)).toHaveLength(1);
  });
});

describe('useNoteFocus while the named Focuses are read', () => {
  const named = namedFocusRow('f1', NOTEBOOK, 'notes/reading.compilation.yml', [], { root: { kind: 'pane', id: 'p1', tabs: [] } });
  const storeLast = (last: string) => localStorage.setItem(storageKey, JSON.stringify({ current: { root: { kind: 'pane', id: 'p1', tabs: [] } }, entries: {}, last }));
  const lastStored = () => JSON.parse(localStorage.getItem(storageKey) ?? '{}').last;
  const render = (compilations: NamedFocusFiles, focusKey: string | null = null) => renderHook((props: { compilations: NamedFocusFiles; }) => useNoteFocus({ compilations: props.compilations, page: fakeController(), notebookId: NOTEBOOK, repository: REPOSITORY, scope: SCOPE, focusKey, restoreLast: true, writable: true, flushEditors: async () => true }), { wrapper, initialProps: { compilations } });

  it('shows the Default Focus, not the plain list, while the compilations load, and keeps the last Focus', async () => {
    storeLast('f1');
    const { result, rerender } = render(staticCompilations([], { loading: true }));
    expect(result.current.shown).toBe(CURRENT_FOCUS);
    expect(result.current.layout).not.toBeNull();
    expect(lastStored()).toBe('f1');
    rerender({ compilations: staticCompilations([named]) });
    await waitFor(() => expect(result.current.shown).toBe('f1'));
    expect(lastStored()).toBe('f1');
  });

  it('shows the Default Focus when the URL names a Focus while the compilations load, and the Focus once they are read', async () => {
    const { result, rerender } = render(staticCompilations([], { loading: true }), 'f1');
    expect(result.current.shown).toBe(CURRENT_FOCUS);
    rerender({ compilations: staticCompilations([named]) });
    await waitFor(() => expect(result.current.shown).toBe('f1'));
  });
});

describe('useNoteFocus relocatePaths', () => {
  it('points the tabs of the (current) Focus at the path a renamed note now has', async () => {
    const layout: FocusLayout = { root: { kind: 'pane', id: 'p1', tabs: [{ kind: 'note', path: 'notes/old.md' }, { kind: 'note', path: 'notes/other.md' }] } };
    localStorage.setItem(storageKey, JSON.stringify({ current: layout, entries: {}, last: null, dock: { left: 320, bottom: 280, collapsed: false } }));
    const { result } = renderHook(() => useNoteFocus({ compilations: NO_COMPILATIONS, page: fakeController(), notebookId: NOTEBOOK, repository: REPOSITORY, scope: SCOPE, focusKey: CURRENT_FOCUS, writable: true, flushEditors: async () => true }), { wrapper });
    await waitFor(() => expect(tabsAt(result.current.layout, 0)?.length).toBe(2));

    act(() => result.current.relocatePaths('another~notebook', path => path === 'notes/old.md' ? 'notes/new.md' : path));
    expect(tabsAt(result.current.view.current, 0)?.map(entry => entry.path)).toEqual(['notes/old.md', 'notes/other.md']);
    act(() => result.current.relocatePaths(NOTEBOOK, path => path === 'notes/old.md' ? 'notes/new.md' : path));
    expect(tabsAt(result.current.view.current, 0)?.map(entry => entry.path)).toEqual(['notes/new.md', 'notes/other.md']);
    expect(JSON.parse(localStorage.getItem(storageKey)!).current.root.tabs.map((entry: { path: string; }) => entry.path)).toEqual(['notes/new.md', 'notes/other.md']);
  });

  it("moves the tabs of this device's named Focuses with the files online, and leaves a committed Focus to the server", async () => {
    const named = { version: 2 as const, focuses: [{ id: 'f1', notebookId: NOTEBOOK, name: 'Reading', root: { kind: 'pane' as const, id: 'p1', tabs: [{ kind: 'note' as const, path: 'notes/old.md' }] } }] };
    const move = (path: string) => path === 'notes/old.md' ? 'notes/new.md' : path;
    for (const device of [true, false]) {
      const changes: unknown[] = [];
      const page: FocusPageController = { ...fakeController(), device, page: named, change: next => Boolean(changes.push(next)) };
      const { result, unmount } = renderHook(() => useNoteFocus({ compilations: NO_COMPILATIONS, page, notebookId: NOTEBOOK, repository: REPOSITORY, scope: SCOPE, focusKey: CURRENT_FOCUS, writable: true, flushEditors: async () => true }), { wrapper });
      await waitFor(() => expect(result.current.layout).not.toBeNull());
      act(() => result.current.relocatePaths(NOTEBOOK, move));
      expect(changes).toEqual(device ? [{ ...named, focuses: [{ ...named.focuses[0], root: { ...named.focuses[0].root, tabs: [{ kind: 'note', path: 'notes/new.md' }] } }] }] : []);
      // The page given stays as it was: the move works on a copy.
      expect(named.focuses[0].root.tabs[0].path).toBe('notes/old.md');
      unmount();
    }
  });

  it("moves this device's named Focuses once their layout has loaded, when the move was heard while it loaded", async () => {
    const named = { version: 2 as const, focuses: [{ id: 'f1', notebookId: NOTEBOOK, name: 'Reading', root: { kind: 'pane' as const, id: 'p1', tabs: [{ kind: 'note' as const, path: 'notes/old.md' }] } }] };
    const changes: unknown[] = [];
    const loaded = (writable: boolean): FocusPageController => ({ ...fakeController(), device: true, writable, loading: !writable, page: named, change: next => Boolean(changes.push(next)) });
    const { result, rerender } = renderHook(({ page }) => useNoteFocus({ compilations: NO_COMPILATIONS, page, notebookId: NOTEBOOK, repository: REPOSITORY, scope: SCOPE, focusKey: CURRENT_FOCUS, writable: true, flushEditors: async () => true }), { wrapper, initialProps: { page: loaded(false) } });
    await waitFor(() => expect(result.current.layout).not.toBeNull());
    act(() => result.current.relocatePaths(NOTEBOOK, path => path === 'notes/old.md' ? 'notes/mid.md' : path));
    act(() => result.current.relocatePaths(NOTEBOOK, path => path === 'notes/mid.md' ? 'notes/new.md' : path));
    expect(changes).toEqual([]);
    rerender({ page: loaded(true) });
    expect(changes).toEqual([{ ...named, focuses: [{ ...named.focuses[0], root: { ...named.focuses[0].root, tabs: [{ kind: 'note', path: 'notes/new.md' }] } }] }]);
    // Nothing is left to apply again.
    rerender({ page: loaded(false) });
    rerender({ page: loaded(true) });
    expect(changes).toHaveLength(1);
  });

  it('follows two moves heard in one render on the layout last written, and keeps a move whose write failed queued', async () => {
    const named = { version: 2 as const, focuses: [{ id: 'f1', notebookId: NOTEBOOK, name: 'Reading', root: { kind: 'pane' as const, id: 'p1', tabs: [{ kind: 'note' as const, path: 'notes/old.md' }] } }] };
    const at = (path: string) => ({ ...named, focuses: [{ ...named.focuses[0], root: { ...named.focuses[0].root, tabs: [{ kind: 'note' as const, path }] } }] });
    let written: typeof named = named, refuse = false;
    const changes: unknown[] = [];
    // The page this render shows stays `named`; `latest` is what the controller last wrote.
    const page: FocusPageController = {
      ...fakeController(),
      device: true,
      page: named,
      latest: () => written,
      change: next => {
        if (refuse) return false;
        changes.push(next);
        written = next as typeof named;
        return true;
      },
    };
    const { result } = renderHook(() => useNoteFocus({ compilations: NO_COMPILATIONS, page, notebookId: NOTEBOOK, repository: REPOSITORY, scope: SCOPE, focusKey: CURRENT_FOCUS, writable: true, flushEditors: async () => true }), { wrapper });
    await waitFor(() => expect(result.current.layout).not.toBeNull());
    act(() => {
      result.current.relocatePaths(NOTEBOOK, path => path === 'notes/old.md' ? 'notes/mid.md' : path);
      result.current.relocatePaths(NOTEBOOK, path => path === 'notes/mid.md' ? 'notes/new.md' : path);
    });
    expect(changes).toEqual([at('notes/mid.md'), at('notes/new.md')]);
    refuse = true;
    act(() => result.current.relocatePaths(NOTEBOOK, path => path === 'notes/new.md' ? 'notes/last.md' : path));
    refuse = false;
    act(() => result.current.relocatePaths(NOTEBOOK, path => path));
    expect(changes.at(-1)).toEqual(at('notes/last.md'));
  });

  it('keeps the moved note the shown tab of its pane, in the (current) Focus and a named one, instead of showing another tab', async () => {
    const layout: FocusLayout = { root: { kind: 'pane', id: 'p1', tabs: [{ kind: 'note', path: 'notes/ideas.md' }, { kind: 'note', path: 'notes/big.md' }] } };
    const entry = { activePane: 'p1', shown: { p1: 'note:notes/big.md' }, recent: ['p1'], history: { p1: ['note:notes/big.md', 'note:notes/ideas.md'] }, ratios: {}, hideToolbar: { p1: false } };
    localStorage.setItem(storageKey, JSON.stringify({ current: layout, entries: { [CURRENT_FOCUS]: entry, named: entry }, last: null, dock: { left: 320, bottom: 280, collapsed: false } }));
    const { result } = renderHook(() => useNoteFocus({ compilations: NO_COMPILATIONS, page: fakeController(), notebookId: NOTEBOOK, repository: REPOSITORY, scope: SCOPE, focusKey: CURRENT_FOCUS, writable: true, flushEditors: async () => true }), { wrapper });
    await waitFor(() => expect(tabsAt(result.current.layout, 0)?.length).toBe(2));
    expect(result.current.entry?.shown.p1).toBe('note:notes/big.md');

    act(() => result.current.relocatePaths(NOTEBOOK, path => path === 'notes/big.md' ? 'notes/archive/big.md' : path));
    expect(tabsAt(result.current.view.current, 0)?.map(entry => entry.path)).toEqual(['notes/ideas.md', 'notes/archive/big.md']);
    expect(result.current.entry?.shown.p1).toBe('note:notes/archive/big.md');
    expect(result.current.entry?.history.p1).toEqual(['note:notes/archive/big.md', 'note:notes/ideas.md']);
    // A named Focus the server relocated in the workspace keeps its shown tab too.
    expect(JSON.parse(localStorage.getItem(storageKey)!).entries.named).toMatchObject({ shown: { p1: 'note:notes/archive/big.md' }, history: { p1: ['note:notes/archive/big.md', 'note:notes/ideas.md'] } });
  });
});

describe('useNoteFocus in a demo repository', () => {
  const demo = { id: 'edition:demo:scenarios@main', branch: 'main', alias: 'demo', demo: true as const, revision: 'h', notebooks: ['demo~trpg-en'] };

  it('starts the 24-hour clock with the first view change, so the view is cleared with the rest', async () => {
    registerDemoRepositories([demo]);
    const { result } = renderHook(() => useNoteFocus({ compilations: NO_COMPILATIONS, page: fakeController(), notebookId: 'demo~trpg-en', repository: demo.id, scope: SCOPE, focusKey: CURRENT_FOCUS, writable: true, flushEditors: async () => true }), { wrapper });
    await waitFor(() => expect(result.current.layout).not.toBeNull());
    await act(async () => {
      await result.current.place(CURRENT_FOCUS, tab('a'), 'p1');
    });
    const record = readDemoRecord(draftScope(demo));
    expect(record).toBeDefined();
    const keys = Object.keys(localStorage).filter(key => key.startsWith('github-notes:focus-view:'));
    expect(keys).toHaveLength(1);
    expect(expireDemoData(record!.firstWrite + DEMO_TTL_MS)).toEqual([draftScope(demo)]);
    expect(Object.keys(localStorage).filter(key => key.startsWith('github-notes:focus-view:'))).toEqual([]);
  });

  const focusKeys = () => Object.keys(localStorage).filter(key => key.startsWith('github-notes:focus-view:'));
  const open = (repository: string, extra: { restoreLast?: boolean; } = {}) => renderHook(() => useNoteFocus({ compilations: NO_COMPILATIONS, page: fakeController(), notebookId: 'demo~trpg-en', repository, scope: SCOPE, focusKey: null, restoreLast: true, writable: true, flushEditors: async () => true, ...extra }), { wrapper });

  it('does not start the clock by showing a notebook, and still sweeps the view state it kept', async () => {
    registerDemoRepositories([demo]);
    const { result } = open(demo.id);
    await waitFor(() => expect(result.current.layout).not.toBeNull());
    // The Focus last shown was kept, but nothing the visitor changed: no clock, so the banner has no countdown.
    expect(focusKeys()).toHaveLength(1);
    expect(readDemoRecord(draftScope(demo))).toBeUndefined();
    const kept = Object.keys(localStorage).find(key => key.startsWith('gh_notes_demo_view:'));
    expect(kept).toBeDefined();
    const { firstWrite } = JSON.parse(localStorage.getItem(kept!)!) as { firstWrite: number; };
    expect(expireDemoData(firstWrite + DEMO_TTL_MS - 1)).toEqual([]);
    expect(focusKeys()).toHaveLength(1);
    expect(expireDemoData(firstWrite + DEMO_TTL_MS)).toEqual([draftScope(demo)]);
    expect(focusKeys()).toEqual([]);
    expect(localStorage.getItem(kept!)).toBeNull();
  });

  it('starts the clock at the visitor’s first layout change, which then rules the view state', async () => {
    registerDemoRepositories([demo]);
    const { result } = open(demo.id);
    await waitFor(() => expect(result.current.layout).not.toBeNull());
    await act(async () => {
      await result.current.place(CURRENT_FOCUS, tab('a'), 'p1');
    });
    expect(readDemoRecord(draftScope(demo))).toBeDefined();
    expect(Object.keys(localStorage).filter(key => key.startsWith('gh_notes_demo_view:'))).toEqual([]);
  });

  it('keeps no view of a notebook whose repository is not yet known', async () => {
    const { result } = open('');
    await waitFor(() => expect(result.current.layout).not.toBeNull());
    await act(async () => {
      await result.current.place(CURRENT_FOCUS, tab('a'), 'p1');
    });
    expect(focusKeys()).toEqual([]);
    expect(Object.keys(localStorage).filter(key => key.includes('focus-view'))).toEqual([]);
  });
});

describe("useNoteFocus on this device's layout", () => {
  const owner = { id: REPOSITORY, alias: 'kb' };
  const focus = (id: string, name: string, notebookId: string, tabs: FocusTab[] = []) => ({ id, notebookId, name, root: { kind: 'pane' as const, id: 'p1', tabs } });
  afterEach(() => vi.unstubAllGlobals());
  const serve = () => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ page: { version: 2, focuses: [focus('f1', 'Reading', NOTEBOOK)] }, revision: 'r1', writable: true, path: '.github-notes-focus.yaml' }))));

  it('keeps an old named Focus of the device layout read-only: nothing is placed in it', async () => {
    serve();
    const { result } = renderHook(() => {
      const page = useFocusPage(owner, () => {}, true);
      return { page, focus: useNoteFocus({ compilations: NO_COMPILATIONS, page, notebookId: NOTEBOOK, repository: REPOSITORY, scope: SCOPE, focusKey: 'f1', writable: true, flushEditors: async () => true }) };
    }, { wrapper });
    await waitFor(() => expect(result.current.focus.shown).toBe('f1'));
    expect(result.current.focus.editable).toBe(false);
    await act(async () => expect(await result.current.focus.place('f1', tab('a'), 'p1')).toBe(false));
  });

  // Review R-C008: the file is created after a pause; when that write fails, (current) holds its tabs again.
  it('gives (current) its tabs back when the named Focus file cannot be written', async () => {
    const { result } = renderHook(() => useNoteFocus({ compilations: staticCompilations([], { change: () => true, save: async () => false, rowSaved: async () => false }), page: fakeController(), notebookId: NOTEBOOK, repository: REPOSITORY, scope: SCOPE, focusKey: CURRENT_FOCUS, writable: true, flushEditors: async () => true }), { wrapper });
    await waitFor(() => expect(result.current.layout).not.toBeNull());
    await act(async () => {
      await result.current.place(CURRENT_FOCUS, tab('a'), 'p1');
    });
    let id: string | undefined;
    act(() => {
      id = result.current.name('Reading');
    });
    expect(id).toBeDefined();
    await waitFor(() => expect(tabsAt(result.current.view.current, 0)).toEqual([tab('a')]));
    expect(result.current.view.last).toBe(CURRENT_FOCUS);
  });

  // Review R-C013: another file's failed write in the same batch leaves the named Focus as named.
  it('keeps (current) empty when only another write of the batch failed', async () => {
    const { result } = renderHook(() => useNoteFocus({ compilations: staticCompilations([], { change: () => true, save: async () => false, rowSaved: async () => true }), page: fakeController(), notebookId: NOTEBOOK, repository: REPOSITORY, scope: SCOPE, focusKey: CURRENT_FOCUS, writable: true, flushEditors: async () => true }), { wrapper });
    await waitFor(() => expect(result.current.layout).not.toBeNull());
    await act(async () => {
      await result.current.place(CURRENT_FOCUS, tab('a'), 'p1');
    });
    await act(async () => {
      result.current.name('Reading');
      await Promise.resolve();
    });
    expect(tabsAt(result.current.view.current, 0)).toEqual([]);
  });

  it('names nothing and keeps (current) when the write is refused', async () => {
    const { result } = renderHook(() => useNoteFocus({ compilations: staticCompilations([], { change: () => false }), page: fakeController(), notebookId: NOTEBOOK, repository: REPOSITORY, scope: SCOPE, focusKey: CURRENT_FOCUS, writable: true, flushEditors: async () => true }), { wrapper });
    await waitFor(() => expect(result.current.layout).not.toBeNull());
    await act(async () => {
      await result.current.place(CURRENT_FOCUS, tab('a'), 'p1');
    });
    let id: string | undefined = 'unset';
    act(() => {
      id = result.current.name('Reading');
    });
    expect(id).toBeUndefined();
    expect(tabsAt(result.current.view.current, 0)).toEqual([tab('a')]);
    expect(result.current.view.last).toBe(CURRENT_FOCUS);
    await act(async () => expect(await result.current.remove('f1')).toBe(false));
  });
});
