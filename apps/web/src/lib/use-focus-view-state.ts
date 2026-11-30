import { noteRefKey } from '@mygitnotes/core/note-query';
import { useEffect, useState } from 'react';
import type { FocusLayout } from '@mygitnotes/core/focus-page';
import type { CompilationController } from './use-compilation.js';
import type { FocusPageController } from './use-focus-page.js';
import { type FocusNotebook, useNamedFocuses } from './named-focus-host.js';
import { activatePane, adoptedFocusViewKey, CURRENT_FOCUS, entryView, type FocusEntryView, type FocusViewState, showTab } from './focus-view.js';
import { focusViewStore } from './focus-view-storage.js';
import { useFocusWhereabouts } from './use-focus-whereabouts.js';

export interface FocusViewOptions {
  /** The old Focus file, whose named Focuses are listed read-only until it is converted. */
  page: FocusPageController;
  /** The notebook's compilations, among them its named Focuses, which are read and written through it. */
  compilations: CompilationController;
  /** The notebooks of the notebook's repository, whose notes its Focus opens too. */
  notebooks?: readonly FocusNotebook[];
  notebookId: string;
  /** The notebook's root, repository-relative: a tab follows its note only within it. Unknown, no tab follows yet. */
  notebookRoot?: string;
  /** The repository serving the notebook; its id scopes where this device keeps the view. */
  repository: string;
  /** The workspace's view-state scope before notebook keys, from which this notebook's earlier view is adopted; null when that view is not this notebook's. */
  scope: string | null;
  /** The `focus` URL parameter. */
  focusKey: string | null;
  /** With no `focus` in the URL, show the Focus displayed last, else the default; the URL is left as it is. */
  restoreLast?: boolean;
  writable: boolean;
  /** Saves the pending edits of the editors of `paths` before they unmount; false keeps the current view. */
  flushEditors: (paths?: readonly string[]) => Promise<boolean>;
}

const notePath = (key: string | null) => key?.startsWith('note:') ? key.slice('note:'.length) : undefined;
const notePaths = (keys: (string | null)[]) => keys.map(notePath).filter((path): path is string => Boolean(path));

const NO_NOTEBOOKS: readonly FocusNotebook[] = [];

export function useFocusViewState({ page, compilations, notebooks = NO_NOTEBOOKS, notebookId, notebookRoot, repository, scope, focusKey, restoreLast = false, writable, flushEditors }: FocusViewOptions) {
  const named = useNamedFocuses({ compilations, legacy: page, notebookId, notebooks });
  /** Saves the editors of the notes the tabs `keys` show, each under the notebook of the repository that holds it. */
  const flushTabs = (keys: (string | null)[]) => flushEditors(notePaths(keys).map(path => noteRefKey({ notebookId: named.notebookOf(path), path })));
  // Until the workspace says which repository serves the notebook the view has no home: it is not read or kept, or it would be filed under no repository at all.
  const key = repository ? adoptedFocusViewKey(repository, scope, notebookId) : '';
  // The store is state, not a memo, so a dropped cache cannot lose a view not yet kept; a new home swaps it during render.
  const [owned, setOwned] = useState(() => ({ key, repository, store: focusViewStore(key, repository) }));
  const store = owned.key === key && owned.repository === repository ? owned.store : focusViewStore(key, repository);
  if (store !== owned.store) setOwned({ key, repository, store });
  const { latestView, update } = store;
  // Rendered through React state, not useSyncExternalStore, so an update shares its caller's lane: a tab change after an
  // await or outside an event commits once with the Focus page change it goes with. The store still serves same-event reads.
  const [rendered, setRendered] = useState(() => ({ store, view: store.latestView() }));
  const view = rendered.store === store ? rendered.view : store.latestView();
  useEffect(() => {
    const sync = () => setRendered(current => current.store === store && current.view === store.latestView() ? current : { store, view: store.latestView() });
    sync();
    return store.subscribe(sync);
  }, [store]);

  const available = named.available;
  const { focuses } = named;
  const known = (target: string) => target === CURRENT_FOCUS || focuses.some(focus => focus.id === target);
  const storedLayout = (target: string, snapshot: FocusViewState): FocusLayout | undefined => target === CURRENT_FOCUS ? snapshot.current : focuses.find(focus => focus.id === target);
  /** The Focus asked for: the URL's, else the one displayed last, else the default. One that no longer exists gives way to the default. */
  const requested = focusKey ?? (restoreLast ? view.last ?? CURRENT_FOCUS : null);
  // While the compilations are read, a named Focus cannot be shown yet, so the Default stands in for it; `last` keeps the name.
  const shown = requested && known(requested) ? requested : requested ? CURRENT_FOCUS : null;
  // The displayed Focus's notes are read (without bodies) for tab titles and to hide notes that no longer exist.
  const storedLayoutShown = shown ? storedLayout(shown, view) : undefined;
  const { notes, moved, cleanLayout, followedView } = useFocusWhereabouts(notebookId, notebookRoot, storedLayoutShown, notebooks);
  /** Gone notes and compilations are hidden now and dropped on the next write. */
  const layoutOf = (target: string) => {
    const layout = storedLayout(target, latestView());
    return layout && cleanLayout(layout);
  };
  const entryOf = (target: string, layout = layoutOf(target)) => layout ? entryView(followedView(latestView()), target, layout) : undefined;
  // A named Focus file is written where its notebook may be written; an old named Focus never is.
  const namedWritable = writable && available;
  const editable = (target: string) => target === CURRENT_FOCUS || (namedWritable && named.isFile(target));

  const layout = storedLayoutShown ? cleanLayout(storedLayoutShown) : null;
  const entry = shown && layout ? entryView(followedView(view), shown, layout) : null;

  // Remember the displayed Focus so returning to this notebook shows it again.
  useEffect(() => {
    if (shown && (available || shown === requested) && latestView().last !== shown) update(current => ({ ...current, last: shown }));
  }, [shown, requested, available, latestView, update]);

  const setEntry = (target: string, change: (entry: FocusEntryView) => FocusEntryView, layout = layoutOf(target)) => {
    if (!layout) return;
    update(current => ({ ...current, entries: { ...current.entries, [target]: change(entryView(followedView(current), target, layout)) } }));
  };
  const show = async (pane: string, tabKey: string) => {
    if (!shown || !entry) return;
    const previous = entry.shown[pane];
    if (previous !== tabKey && !await flushTabs([previous])) return;
    setEntry(shown, current => showTab(current, pane, tabKey));
  };
  const activate = (pane: string) => {
    if (shown && entry && entry.activePane !== pane) setEntry(shown, current => activatePane(current, pane));
  };
  const setRatios = (split: string, sizes: Record<string, number>) => {
    if (shown) setEntry(shown, current => ({ ...current, ratios: { ...current.ratios, [split]: sizes } }));
  };
  const setHideToolbar = (pane: string, on: boolean) => {
    if (shown) setEntry(shown, current => ({ ...current, hideToolbar: { ...current.hideToolbar, [pane]: on } }));
  };
  const setDock = (dock: Partial<FocusViewState['dock']>) => update(current => ({ ...current, dock: { ...current.dock, ...dock } }));
  return { named, view, latestView, update, focuses, shown, layout, entry, namedWritable, editable, layoutOf, entryOf, setEntry, notes, moved, cleanLayout, flushTabs, show, activate, setRatios, setHideToolbar, setDock };
}
export type FocusViewSession = ReturnType<typeof useFocusViewState>;
