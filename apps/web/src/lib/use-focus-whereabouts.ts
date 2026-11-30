import { type FocusLayout, focusPanes, type FocusTab, pruneFocus, relocateFocusLayout, relocateFocusPaths } from '@mygitnotes/core/focus-page';
import { noteRefKey } from '@mygitnotes/core/note-query';
import { useEffect, useMemo, useRef } from 'react';
import { type FocusViewState, relocateEntryKeys } from './focus-view.js';
import type { FocusPageController } from './use-focus-page.js';
import { useNoteLookup } from './use-note-queries.js';
import { movedPaths, useNoteWhereabouts, whereaboutsIn } from './note-whereabouts.js';
import { type FocusNotebook, notebookAt } from './named-focus-host.js';

/**
 * Where the notes of the Focus shown lie. Its tabs name notes by repository path, of any notebook of its repository
 * (`notebooks`): each is read in the notebook that holds it, and follows a move only within that notebook.
 */
export function useFocusWhereabouts(notebookId: string, notebookRoot: string | undefined, storedLayoutShown: FocusLayout | undefined, notebooks: readonly FocusNotebook[] = []) {
  const storedPaths = storedLayoutShown ? focusPanes(storedLayoutShown).flatMap(pane => pane.tabs.map(tab => tab.path)) : [];
  const storedRefs = storedPaths.map(path => ({ notebookId: notebookAt(notebooks, path, notebookId), path }));
  /** The root of the notebook a ref names: the Focus's own notebook's as given, another's from `notebooks`. */
  const rootOf = (id: string) => id === notebookId ? notebookRoot : notebooks.find(notebook => notebook.id === id)?.root;
  const lookup = useNoteLookup(storedRefs, false);
  const notes = useMemo(() => new Map(lookup.notes.map(note => [note.path, note])), [lookup.notes]);
  const settled = !lookup.loading && !lookup.error;
  // A tab whose path the lists no longer show is not taken for a deleted note: the server says where the note is (another
  // person moved or renamed a live note, so the lists show it at its target), and the tab follows it there.
  const whereabouts = useNoteWhereabouts(storedRefs, lookup);
  const moved = new Map([...new Set(storedRefs.map(ref => ref.notebookId))].flatMap(id => [...movedPaths(whereabouts, storedRefs.filter(ref => ref.notebookId === id), rootOf(id))]));
  /**
   * A tab is kept until the server says its note or lane is gone, or moved out of the notebook; while the question is on
   * its way, and when it could not be asked (offline), it stays.
   */
  const present = (tab: FocusTab) => {
    if (!settled || !storedPaths.includes(tab.path) || notes.has(tab.path)) return true;
    const owner = notebookAt(notebooks, tab.path, notebookId), root = rootOf(owner);
    const answer = whereabouts.get(noteRefKey({ notebookId: owner, path: tab.path }));
    return (root !== undefined ? whereaboutsIn(answer, root) : answer)?.kind !== 'gone';
  };
  /** A named Focus shows a moved note's tab where it lies now, and its next write keeps it there; this browser's (current) one is relocated at once, below. */
  const followed = (layout: FocusLayout) => {
    if (!moved.size) return layout;
    const relocated = structuredClone(layout);
    return relocateFocusLayout(relocated, path => moved.get(path) ?? path) ? relocated : layout;
  };
  /** The tab each pane shows, followed as its tab is: from the render the server says where the note lies, the pane shows it there, never another tab meanwhile. */
  const followedView = (state: FocusViewState) => moved.size ? relocateEntryKeys(state, path => moved.get(path) ?? path) : state;
  const cleanLayout = (layout: FocusLayout) => pruneFocus(followed(layout), present);
  return { notes, moved, cleanLayout, followedView };
}

export function useFocusRelocation(page: FocusPageController, notebookId: string, moved: ReadonlyMap<string, string>, latestView: () => FocusViewState, update: (change: (view: FocusViewState) => FocusViewState, arranges?: boolean) => void) {
  // The moves this device's named Focuses have yet to follow, in order: a move heard while the layout loads waits for it.
  const deviceMoves = useRef<{ notebookId: string; move: (path: string) => string; }[]>([]);
  const relocateDevice = () => {
    if (!page.device || !page.writable || deviceMoves.current.length === 0) return;
    // On the layout last written, not this render's page: a second move in one render follows the first. A move stays
    // queued until a write that holds it succeeds.
    const from = page.latest(), next = structuredClone(from);
    let moved = false;
    for (const { notebookId: movedNotebookId, move } of deviceMoves.current) moved = relocateFocusPaths(next, movedNotebookId, move) || moved;
    if (!moved || page.change(next, from)) deviceMoves.current = [];
  };
  const pendingDevice = useRef(relocateDevice);
  useEffect(() => {
    pendingDevice.current = relocateDevice;
  });
  useEffect(() => {
    pendingDevice.current();
  }, [page.device, page.writable]);
  /**
   * Points the tabs of this browser's (current) Focus at the path `move` gives them, as a file move does for the named
   * Focus it rewrites in the workspace, and the tab each pane of any Focus shows with them, so a moved note stays shown.
   */
  const relocatePaths = (movedNotebookId: string, move: (path: string) => string) => {
    // Online, the named Focuses are this device's layout, which no server rewrites: they follow the files here, once
    // the layout can be written if it is still loading.
    if (page.device) {
      deviceMoves.current.push({ notebookId: movedNotebookId, move });
      relocateDevice();
    }
    if (movedNotebookId !== notebookId) return;
    const view = latestView();
    const layout = structuredClone(view.current);
    const moved = relocateFocusLayout(layout, move);
    const keyed = relocateEntryKeys(view, move);
    if (moved || keyed !== view) update(() => moved ? { ...keyed, current: layout } : keyed, moved);
  };
  // The tabs of a note the server says lies elsewhere now follow it there: this browser's (current) Focus, and the tab
  // each pane of any Focus shows. Another window of this browser reads the relocated view and follows too.
  const movedKey = [...moved].map(pair => pair.join('\t')).join('\n');
  const relocate = useRef(relocatePaths);
  useEffect(() => {
    relocate.current = relocatePaths;
  });
  useEffect(() => {
    if (!movedKey) return;
    const map = new Map(movedKey.split('\n').map(line => line.split('\t') as [string, string]));
    relocate.current(notebookId, path => map.get(path) ?? path);
  }, [movedKey, notebookId]);
  return relocatePaths;
}
