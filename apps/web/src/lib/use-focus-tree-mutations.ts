import { useState } from 'react';
import { closePane, closeTab, emptyFocusLayout, findFocusPane, findFocusTabInPane, FOCUS_MAX_TABS, type FocusEdge, FocusError, type FocusLayout, focusPanes, type FocusTab, focusTabCount, focusTabKey, mergePanes, moveTab as moveFocusTab, moveTabToSplit, placeTab, placeTabs, splitPane, updateFocus } from '@mygitnotes/core/focus-page';
import type { FocusPageController } from './use-focus-page.js';
import { activatePane, browseTarget, collapseRatios, CURRENT_FOCUS, fillPane, retainPanes, shownAfterClose, showTab, sideTarget, splitRatios } from './focus-view.js';
import type { FocusViewSession } from './use-focus-view-state.js';

/** Why a note did not open in the displayed Focus; the caller opens zoom instead. */
export type OpenResult = 'opened' | 'full' | 'readonly' | 'blocked';
/** Where a note opened from inside a pane goes: a tab of that pane, or the pane beside it. */
export type OpenPlacement = 'here' | 'beside';

export function useFocusTreeMutations(page: FocusPageController, { shown, layout, entry, layoutOf, entryOf, editable, flushTabs, setEntry, update, cleanLayout }: FocusViewSession, splitBeside: boolean) {
  const [mutationError, setMutationError] = useState<FocusError | null>(null);
  // An error belongs to the Focus it was raised on.
  const [errorFocus, setErrorFocus] = useState(shown);
  if (errorFocus !== shown) {
    setErrorFocus(shown);
    setMutationError(null);
  }
  /** Applies a structural change; false when the target cannot be written to. Throws (and records) FocusError when the change itself is invalid. */
  const mutate = (target: string, change: (layout: FocusLayout) => FocusLayout): boolean => {
    if (!editable(target)) return false;
    try {
      if (target === CURRENT_FOCUS) update(current => ({ ...current, current: change(cleanLayout(current.current)) }), true);
      else if (!page.change(updateFocus(page.page, target, focus => ({ ...focus, ...change(cleanLayout(focus)) })), page.page)) return false;
      setMutationError(null);
      return true;
    } catch (caught) {
      if (caught instanceof FocusError) setMutationError(caught);
      throw caught;
    }
  };

  /** Opens a note from the browse region (into the active pane) or from inside pane `source`: into `source` itself for `here`, else the most recently used other pane; a copy already open in another pane is untouched there. */
  const openNote = async (path: string, source?: string, placement: OpenPlacement = 'beside'): Promise<OpenResult> => {
    if (!shown || !layout || !entry) return 'readonly';
    const tab: FocusTab = { kind: 'note', path }, tabKey = focusTabKey(tab);
    const only = focusPanes(layout);
    if (source !== undefined && placement === 'beside' && splitBeside && only.length === 1) {
      // The only pane has no pane beside it, so the note opens in a new pane to its right (D9).
      if (!editable(shown)) return 'readonly';
      if (focusTabCount(layout) >= FOCUS_MAX_TABS) return 'full';
      try {
        return await split(shown, only[0].id, 'right', tab) ? 'opened' : 'blocked';
      } catch {
        // The layout changed since it was read, so it counts as full, as a refused placement does.
        setMutationError(null);
        return 'full';
      }
    }
    const pane = source === undefined ? browseTarget(entry) : placement === 'here' ? source : sideTarget(entry, source, focusPanes(layout).map(current => current.id)) ?? source;
    const found = findFocusTabInPane(layout, pane, tabKey) !== -1;
    if (!found && !editable(shown)) return 'readonly';
    if (!found && focusTabCount(layout) >= FOCUS_MAX_TABS) return 'full';
    if (!await flushTabs([entry.shown[pane]])) return 'blocked';
    // The tab count is already checked above; a FocusError here means the layout changed since, so it counts as full too.
    if (!found) {
      try {
        if (!mutate(shown, current => placeTab(current, tab, pane))) return 'full';
      } catch {
        setMutationError(null);
        return 'full';
      }
    }
    setEntry(shown, current => showTab(current, pane, tabKey), layout);
    return 'opened';
  };
  /**
   * Places `tab` in `pane` of any Focus (a drop, the Add to Focus picker, or batch add) and shows it there; a copy of `tab` already open in another pane is untouched there.
   * A tab dragged from a tab bar (`fromTabBar`) only takes its place: the pane goes on showing what it showed, unless it showed nothing. Throws FocusError.
   */
  const place = async (target: string, tab: FocusTab, pane: string, index?: number, fromTabBar = false): Promise<boolean> => {
    const current = layoutOf(target), before = entryOf(target, current);
    if (!current || !before || !editable(target)) return false;
    const tabKey = focusTabKey(tab);
    if (target === shown && !fromTabBar && !await flushTabs([before.shown[pane]])) return false;
    if (!mutate(target, layout => placeTab(layout, tab, pane, index))) return false;
    setEntry(target, entry => fromTabBar ? fillPane(entry, pane, tabKey) : showTab(entry, pane, tabKey), current);
    return true;
  };
  /**
   * Moves the tab `key` from `fromPane` to `toPane` (or reorders it within the same pane), for a tab-bar drag without the copy modifier. Each pane goes on showing
   * what it showed unless the shown tab left, or the target already holds a copy: moving back to that copy activates it in place. Throws FocusError.
   */
  const moveTab = async (target: string, key: string, fromPane: string, toPane: string, index?: number): Promise<boolean> => {
    const current = layoutOf(target), before = entryOf(target, current);
    if (!current || !before || !editable(target)) return false;
    const existing = fromPane === toPane ? -1 : findFocusTabInPane(current, toPane, key);
    const leavesSource = fromPane !== toPane && before.shown[fromPane] === key;
    // An emptied source pane is removed, which re-lays out the Focus, so every displayed editor is saved first.
    const emptiesSource = fromPane !== toPane && findFocusPane(current, fromPane)?.tabs.length === 1;
    const toFlush = emptiesSource ? Object.values(before.shown) : [leavesSource ? key : null, existing !== -1 && before.shown[toPane] !== key ? before.shown[toPane] : null];
    if (target === shown && !await flushTabs(toFlush)) return false;
    const sourceNext = leavesSource ? shownAfterClose(current, fromPane, key, before.history[fromPane]) : null;
    let after = current;
    if (!mutate(target, layout => after = moveFocusTab(layout, fromPane, toPane, key, existing === -1 ? index : existing))) return false;
    setEntry(target, entry => {
      const withSource = leavesSource ? { ...entry, shown: { ...entry.shown, [fromPane]: sourceNext } } : entry;
      const moved = existing === -1 ? fillPane(withSource, toPane, key) : showTab(withSource, toPane, key);
      return emptiesSource ? retainPanes({ ...moved, ratios: collapseRatios(moved.ratios, current, fromPane) }, after) : moved;
    }, current);
    return true;
  };
  /** Opens `tab` in a new pane on the `edge` side of `pane` (a drop on a pane's edge). With a `sourcePane` and no `copy` the tab moves there from that pane, whose pane is removed if it is left empty. Throws FocusError, among them `pane-limit` and `depth-limit`. */
  const split = async (target: string, pane: string, edge: FocusEdge, tab: FocusTab, sourcePane?: string, copy = false): Promise<boolean> => {
    const current = layoutOf(target), before = entryOf(target, current);
    if (!current || !before || !editable(target)) return false;
    // Wrapping a pane or removing one re-parents panes, which remounts their editors.
    if (target === shown && !await flushTabs(Object.values(before.shown))) return false;
    const tabKey = focusTabKey(tab), from = copy ? undefined : sourcePane;
    let after = current, created = pane;
    if (
      !mutate(target, layout => {
        const result = from !== undefined ? moveTabToSplit(layout, from, tabKey, pane, edge) : splitPane(layout, pane, edge, tab);
        created = result.pane;
        return after = result.layout;
      })
    ) return false;
    if (after === current) return true;
    setEntry(target, entry => {
      const emptied = from !== undefined && from !== pane && findFocusPane(current, from)?.tabs.length === 1;
      const mid = emptied ? closePane(current, from) : current;
      const sourceNext = from !== undefined && !emptied && entry.shown[from] === tabKey ? shownAfterClose(current, from, tabKey, entry.history[from]) : undefined;
      const withSource = from !== undefined && sourceNext !== undefined ? { ...entry, shown: { ...entry.shown, [from]: sourceNext } } : entry;
      // An emptied source's id may be the new pane's: its leftover state is dropped before the new pane takes the id.
      const settled = emptied ? retainPanes({ ...withSource, ratios: collapseRatios(entry.ratios, current, from) }, mid) : withSource;
      return showTab(retainPanes({ ...settled, ratios: splitRatios(settled.ratios, mid, after, pane, created) }, after), created, tabKey);
    }, current);
    return true;
  };
  /** Closes `tabKey` in `pane` only; a copy in another pane is untouched. Throws FocusError if the shown Focus was removed since it was read. */
  const close = async (tabKey: string, pane: string) => {
    if (!shown || !layout || !entry) return;
    if (findFocusTabInPane(layout, pane, tabKey) === -1) return;
    const visible = entry.shown[pane] === tabKey;
    // A pane left empty is removed, which re-lays out the Focus, so every displayed editor is saved first.
    const removesPane = focusPanes(layout).length > 1 && findFocusPane(layout, pane)?.tabs.length === 1;
    if ((visible || removesPane) && !await flushTabs(removesPane ? Object.values(entry.shown) : [tabKey])) return;
    const next = shownAfterClose(layout, pane, tabKey, entry.history[pane]);
    let after = layout;
    if (!mutate(shown, current => after = closeTab(current, pane, tabKey))) return;
    if (removesPane) setEntry(shown, current => retainPanes({ ...current, ratios: collapseRatios(current.ratios, layout, pane) }, after), layout);
    else if (visible) setEntry(shown, current => ({ ...current, shown: { ...current.shown, [pane]: next } }), layout);
  };
  /** Adds every tab in `tabs` to `pane` of `target`, skipping any already there; reports how many were added vs. skipped. False when the target cannot be written to. Throws FocusError. */
  const addBatch = (target: string, tabs: FocusTab[], pane: string): { added: number; skipped: number; } | false => {
    if (!editable(target)) return false;
    let outcome = { added: 0, skipped: 0 };
    if (
      !mutate(target, layout => {
        const result = placeTabs(layout, tabs, pane);
        outcome = { added: result.added, skipped: result.skipped };
        return result.layout;
      })
    ) return false;
    return outcome;
  };
  /** Split right / Split down: opens the note `pane` shows again in a new pane on that side (the same note may sit in several panes). False when the pane shows nothing. Throws FocusError. */
  const splitShown = async (pane: string, orientation: 'horizontal' | 'vertical'): Promise<boolean> => {
    if (!shown || !layout || !entry) return false;
    const tab = findFocusPane(layout, pane)?.tabs.find(candidate => focusTabKey(candidate) === entry.shown[pane]);
    return tab ? split(shown, pane, orientation === 'horizontal' ? 'right' : 'bottom', tab) : false;
  };
  /** Removes an empty pane (D4). False for a pane that still holds tabs. Throws FocusError if the shown Focus was removed since it was read. */
  const closeEmptyPane = async (pane: string): Promise<boolean> => {
    if (!shown || !layout || !entry || findFocusPane(layout, pane)?.tabs.length !== 0) return false;
    if (focusPanes(layout).length > 1 && !await flushTabs(Object.values(entry.shown))) return false;
    let after = layout;
    if (!mutate(shown, current => after = closePane(current, pane))) return false;
    setEntry(shown, current => retainPanes({ ...current, ratios: collapseRatios(current.ratios, layout, pane) }, after), layout);
    return true;
  };
  /** Folds every pane into the first one, in pane order; the active pane's shown tab stays on screen and the merged pane becomes active. Throws FocusError if the shown Focus was removed since it was read. */
  const mergeAll = async (): Promise<boolean> => {
    if (!shown || !layout || !entry || layout.root.kind === 'pane') return false;
    // Every pane is laid out again, so every displayed editor remounts.
    if (!await flushTabs(Object.values(entry.shown))) return false;
    let after = layout;
    if (!mutate(shown, current => after = mergePanes(current))) return false;
    const first = after.root.kind === 'pane' ? after.root.id : '', kept = entry.shown[entry.activePane];
    setEntry(shown, current => {
      const merged = retainPanes({ ...current, ratios: {} }, after);
      return kept ? showTab(merged, first, kept) : activatePane(merged, first);
    }, layout);
    return true;
  };
  /** Empties every pane of the shown Focus, leaving one empty pane. Throws FocusError if the shown Focus was removed since it was read. */
  const clear = async (): Promise<boolean> => {
    if (!shown || !entry) return false;
    if (!await flushTabs(Object.values(entry.shown))) return false;
    if (!mutate(shown, () => emptyFocusLayout())) return false;
    update(current => {
      const { [shown]: _cleared, ...entries } = current.entries;
      return { ...current, entries };
    });
    return true;
  };
  return { mutationError, dismissMutationError: () => setMutationError(null), openNote, place, moveTab, split, close, addBatch, splitShown, closeEmptyPane, mergeAll, clear };
}
