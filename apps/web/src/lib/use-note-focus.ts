import { emptyFocusLayout, type FocusLayout } from '@mygitnotes/core/focus-page';
import { CURRENT_FOCUS, type FocusViewState } from './focus-view.js';
import { useFocusTreeMutations } from './use-focus-tree-mutations.js';
import { useFocusRelocation } from './use-focus-whereabouts.js';
import { type FocusViewOptions, useFocusViewState } from './use-focus-view-state.js';

export type { OpenPlacement, OpenResult } from './use-focus-tree-mutations.js';
/** The default Focus's tree and its view on this device as 轉成合輯 took them, its view moved to `id`; what 復原 restores. */
export interface DefaultFocusSnapshot {
  layout: FocusLayout;
  entry?: FocusViewState['entries'][string];
  id: string;
}
interface NoteFocusOptions extends FocusViewOptions {
  /** Whether the whole split tree is on screen (desktop): a note opened beside the only pane then splits it to the right instead of landing behind it as a tab. */
  splitBeside?: boolean;
}

/**
 * The Focuses of one notebook: this browser's (current) one, its named Focuses (compilation files, written through the
 * compilation controller), the old Focus file's named Focuses read-only until it is converted, and the view state of each.
 */
export function useNoteFocus(options: NoteFocusOptions) {
  const { page, notebookId, splitBeside = false } = options;
  const session = useFocusViewState(options);
  const { named, view, latestView, update, focuses, shown, layout, entry, notes, namedWritable, editable, layoutOf, entryOf, cleanLayout, flushTabs, show, activate, setRatios, setHideToolbar, setDock } = session;
  const tree = useFocusTreeMutations(session, splitBeside);
  const relocateDefault = useFocusRelocation(page, notebookId, session.moved, latestView, update);
  /** Points the tabs of every Focus at the path `move` gives a note of `movedNotebookId` (a rename or move made here): the named Focuses' until their files, which the move rewrites, are read again. */
  const relocatePaths = (movedNotebookId: string, move: (path: string) => string) => {
    if (movedNotebookId === notebookId || options.notebooks?.some(notebook => notebook.id === movedNotebookId)) named.relocate(move);
    relocateDefault(movedNotebookId, move);
  };

  const canName = namedWritable;
  /** (current) starts empty, its view moved to `id`, the compilation it became; `last` names the Focus shown next. What it was, for `restoreDefault`. */
  const moveDefault = (id: string, last: string): DefaultFocusSnapshot => {
    const before = latestView();
    const own = before.entries[CURRENT_FOCUS];
    const snapshot = { layout: before.current, ...(own ? { entry: own } : {}), id };
    update(current => {
      const { [CURRENT_FOCUS]: moved, ...entries } = current.entries;
      return { ...current, current: emptyFocusLayout(), entries: moved ? { ...entries, [id]: moved } : entries, last };
    });
    return snapshot;
  };
  /** Names (current): it becomes a named Focus file at the notebook root with the same view, and (current) starts empty; undefined when the file could not be written. */
  const name = (label: string): string | undefined => {
    if (!namedWritable) return;
    const id = named.name(cleanLayout(latestView().current), label);
    // A refused write names nothing: (current) keeps its layout.
    if (!id) return;
    const snapshot = moveDefault(id, id);
    // The file is created after a pause; a failed create gives (current) its tabs back.
    void named.saved(id).then(ok => ok || restoreDefault(snapshot));
    return id;
  };
  /** (current)'s tabs, as 轉成合輯 writes them. */
  const defaultLayout = () => cleanLayout(latestView().current);
  /** 轉成合輯 of (current): it starts empty, its view moved to the compilation `id` it became, and is the Focus shown next. */
  const releaseDefault = (id: string) => moveDefault(id, CURRENT_FOCUS);
  /** 復原 of 轉成合輯: (current) holds its tabs and view again, and is shown. */
  const restoreDefault = (snapshot: DefaultFocusSnapshot) => {
    update(current => {
      const { [snapshot.id]: _moved, ...entries } = current.entries;
      return { ...current, current: snapshot.layout, entries: snapshot.entry ? { ...entries, [CURRENT_FOCUS]: snapshot.entry } : entries, last: CURRENT_FOCUS };
    });
  };
  /** The Focus `id` is no longer a named Focus: the default Focus is shown next in its place; its view stays for when it is one again. */
  const forget = (id: string) => {
    if (latestView().last === id) update(current => ({ ...current, last: CURRENT_FOCUS }));
  };
  /** Renames a named Focus file's title; false where it cannot be written. */
  const rename = (id: string, label: string) => editable(id) && named.rename(id, label);
  /** Deletes a named Focus file, never a note. */
  const remove = async (id: string) => {
    if (!editable(id) || id === CURRENT_FOCUS) return false;
    if (id === shown && entry && !await flushTabs(Object.values(entry.shown))) return false;
    if (!named.remove(id)) return false;
    update(current => {
      const { [id]: _removed, ...entries } = current.entries;
      return { ...current, entries, last: current.last === id ? CURRENT_FOCUS : current.last };
    });
    return true;
  };

  return { notebookId, focuses, error: named.error || page.error, loading: !named.available, compilationAt: named.compilationAt, notebookOf: named.notebookOf, view, shown, layout, entry, notes, ...tree, editable: shown ? editable(shown) : false, canName, layoutOf, entryOf, editableFocus: editable, show, activate, setRatios, setHideToolbar, setDock, relocatePaths, name, rename, remove, defaultLayout, releaseDefault, restoreDefault, forget };
}
export type NoteFocus = ReturnType<typeof useNoteFocus>;
