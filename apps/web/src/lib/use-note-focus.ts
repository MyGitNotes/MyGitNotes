import { emptyFocusLayout, FOCUS_MAX_FOCUSES, nameFocus, removeFocus, renameFocus } from '@mygitnotes/core/focus-page';
import { CURRENT_FOCUS } from './focus-view.js';
import { useFocusTreeMutations } from './use-focus-tree-mutations.js';
import { useFocusRelocation } from './use-focus-whereabouts.js';
import { type FocusViewOptions, useFocusViewState } from './use-focus-view-state.js';

export type { OpenPlacement, OpenResult } from './use-focus-tree-mutations.js';
interface NoteFocusOptions extends FocusViewOptions {
  /** Whether the whole split tree is on screen (desktop): a note opened beside the only pane then splits it to the right instead of landing behind it as a tab. */
  splitBeside?: boolean;
}

/** Named Focus (Git-synced through the Focus workspace document) and this browser's (current) Focus and view state for one notebook. */
export function useNoteFocus(options: NoteFocusOptions) {
  const { page, notebookId, splitBeside = false } = options;
  const session = useFocusViewState(options);
  const { view, latestView, update, focuses, shown, layout, entry, notes, namedWritable, editable, layoutOf, entryOf, cleanLayout, flushTabs, show, activate, setRatios, setHideToolbar, setDock } = session;
  const tree = useFocusTreeMutations(page, session, splitBeside);
  const relocatePaths = useFocusRelocation(page, notebookId, session.moved, latestView, update);

  const canName = namedWritable && page.page.focuses.length < FOCUS_MAX_FOCUSES;
  /** Names (current): it becomes a named Focus with the same view, and (current) starts empty; undefined when the name could not be stored. Throws FocusError. */
  const name = (label: string): string | undefined => {
    const { page: next, focus } = nameFocus(page.page, cleanLayout(latestView().current), notebookId, label);
    // A refused write names nothing: (current) keeps its layout.
    if (!page.change(next, page.page)) return;
    update(current => {
      const { [CURRENT_FOCUS]: moved, ...entries } = current.entries;
      return { ...current, current: emptyFocusLayout(), entries: moved ? { ...entries, [focus.id]: moved } : entries, last: focus.id };
    });
    return focus.id;
  };
  /** Throws FocusError for a duplicate name. */
  const rename = (id: string, label: string) => page.change(renameFocus(page.page, id, label), page.page);
  const remove = async (id: string) => {
    if (id === shown && entry && !await flushTabs(Object.values(entry.shown))) return false;
    const from = page.page;
    if (!page.change(removeFocus(from, id), from)) return false;
    update(current => {
      const { [id]: _removed, ...entries } = current.entries;
      return { ...current, entries, last: current.last === id ? CURRENT_FOCUS : current.last };
    });
    return true;
  };

  return { notebookId, focuses, error: page.error, loading: page.loading, view, shown, layout, entry, notes, ...tree, editable: shown ? editable(shown) : false, canName, layoutOf, entryOf, editableFocus: editable, show, activate, setRatios, setHideToolbar, setDock, relocatePaths, name, rename, remove };
}
export type NoteFocus = ReturnType<typeof useNoteFocus>;
