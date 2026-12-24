import { useEffect, useRef } from 'react';
import type { NoteSearchHandle } from '../components/note-list-search.js';
import type { WorkspaceTab } from '../lib/routes.js';
import type { BrowseColumns } from './useBrowseColumns.js';
import type { useFocusPanes } from './useFocusPanes.js';
import type { useWorkspaceNavigation } from './useWorkspaceNavigation.js';

interface Params {
  /** Whether the Notes page shows its sidebar, which holds the search. */
  notesColumns: boolean;
  columns: BrowseColumns;
  activeTab: WorkspaceTab;
  /** Whether a phone shows its note screen, which hides the list's search. */
  phoneNoteScreen: boolean;
  setActiveTab: ReturnType<typeof useWorkspaceNavigation>['setActiveTab'];
  setFocusNarrowView: ReturnType<typeof useFocusPanes>['setFocusNarrowView'];
}

/** The notes search field, and the command that puts the cursor in it from wherever the person is. */
export function useNoteSearchFocus({ notesColumns, columns, activeTab, phoneNoteScreen, setActiveTab, setFocusNarrowView }: Params) {
  const noteSearch = useRef<NoteSearchHandle>(null);
  // Searching from another page opens Notes, then focuses the search once it has rendered.
  const noteSearchPending = useRef(false);
  const focusNoteSearch = () => {
    // The search sits at the top of the sidebar: a collapsed one opens first, then the field takes the cursor once it is back.
    if (notesColumns && columns.collapsed) {
      noteSearchPending.current = true;
      return columns.toggleSidebar();
    }
    if (noteSearch.current) return noteSearch.current.focus();
    if (activeTab === 'notes' && !phoneNoteScreen) return;
    noteSearchPending.current = true;
    // On a phone's note screen the page is already Notes, so the list screen is asked for here; the effect focuses the search once it is back.
    if (activeTab === 'notes') return setFocusNarrowView('browse');
    void setActiveTab('notes');
  };
  useEffect(() => {
    if (!noteSearchPending.current || activeTab !== 'notes') return;
    // A search asked for on another page can arrive at a collapsed sidebar, whose field cannot take the cursor yet.
    if (notesColumns && columns.collapsed) return columns.toggleSidebar();
    // A phone's search is on the list screen, which a note screen has to give way to first.
    if (!noteSearch.current) {
      setFocusNarrowView('browse');
      return;
    }
    noteSearchPending.current = false;
    noteSearch.current.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- The toggle is a new function on every render; only the sidebar's state asks for another try.
  }, [activeTab, phoneNoteScreen, notesColumns, columns.collapsed, setFocusNarrowView]);
  return { noteSearch, focusNoteSearch };
}
