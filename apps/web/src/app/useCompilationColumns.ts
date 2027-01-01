import { useCallback, useMemo, useRef, useState } from 'react';
import type { CommandSpec } from '../lib/commands/registry.js';
import { type CompilationStage, readCompilationColumns, saveCompilationColumns, type StoredCompilationColumns } from '../lib/compilation-columns.js';
import type { I18nContextValue } from '../lib/i18n/index.js';
import { useViewportMatch } from '../lib/use-phone.js';
import { browseColumnCommands } from './useBrowseColumns.js';

/** At this width and below the sidebar is a drawer over the display, as the header takes its two rows. */
const DRAWER = '(max-width: 1160px)';

export interface CompilationColumns {
  /** The sidebar is a drawer over the display instead of standing beside it. */
  drawer: boolean;
  /** Whether the drawer is open. */
  drawerOpen: boolean;
  /** The whole sidebar is hidden; never as a drawer, which opens and closes instead. */
  collapsed: boolean;
  /** Whether a compilation is open, so the sidebar has its contents as a second stage. */
  available: boolean;
  /** The stage the sidebar shows: the compilations while none is open. */
  stage: CompilationStage;
  /** ⌘\ and the header's button left of the logo: collapses the sidebar or brings it back; opens or closes the drawer. */
  toggleSidebar: () => void;
  /** Shows a stage and remembers it, also ahead of the compilation being opened. */
  showStage: (stage: CompilationStage) => void;
  /** ⌘⇧\: the other stage, or a hidden sidebar back at the remembered one. */
  switchStage: () => void;
  openDrawer: () => void;
  closeDrawer: () => void;
  /** The notebook whose compilations the person folded under its row; another notebook opens unfolded. */
  foldedNotebook: string | null;
  toggleNotebook: (notebookId: string) => void;
  /** How far the notebooks are scrolled: another notebook is another page, and its list stays where it was. */
  listScroll: { readonly current: number; };
  keepListScroll: (top: number) => void;
}

/**
 * The 合輯 page's sidebar: collapsed or open, and at which stage, both kept for this browser. Having no compilation open, or a window too
 * narrow for the sidebar, does not change what is remembered.
 */
export function useCompilationColumns({ path }: { path: string | null; }): CompilationColumns {
  const drawer = useViewportMatch(DRAWER);
  const [stored, setStored] = useState(() => readCompilationColumns());
  // What a callback changes is the state now, not the one it was made with: a compilation opens only once its editors are saved.
  const latest = useRef(stored);
  const [foldedNotebook, setFoldedNotebook] = useState<string | null>(null);
  const listScroll = useRef(0);
  const keepListScroll = useCallback((top: number) => {
    listScroll.current = top;
  }, []);
  const toggleNotebook = useCallback((id: string) => setFoldedNotebook(folded => folded === id ? null : id), []);
  // The drawer belongs to the compilation it was opened on: another starts with it closed, and so does the same one after leaving the page.
  const [drawerPath, setDrawerPath] = useState<string | null>(null);
  if (drawerPath !== null && (!drawer || drawerPath !== path)) setDrawerPath(null);
  const available = path !== null;
  const drawerOpen = drawer && available && drawerPath === path;
  const openDrawer = useCallback(() => setDrawerPath(path), [path]);
  const closeDrawer = useCallback(() => setDrawerPath(null), []);
  const apply = useCallback((change: Partial<StoredCompilationColumns>) => {
    latest.current = { ...latest.current, ...change };
    setStored(latest.current);
    saveCompilationColumns(latest.current);
  }, []);
  const { collapsed: hidden, stage: remembered } = stored;
  return useMemo(() => {
    const stage = available ? remembered : 'list';
    const collapsed = hidden && !drawer;
    return {
      drawer,
      drawerOpen,
      collapsed,
      available,
      stage,
      toggleSidebar: () => {
        if (!drawer) apply({ collapsed: !hidden });
        else if (drawerOpen) closeDrawer();
        else openDrawer();
      },
      showStage: next => apply({ stage: next }),
      switchStage: () => {
        if (!available) return;
        if (drawer && !drawerOpen) openDrawer();
        else if (collapsed) apply({ collapsed: false });
        else apply({ stage: stage === 'contents' ? 'list' : 'contents' });
      },
      openDrawer,
      closeDrawer,
      foldedNotebook,
      toggleNotebook,
      listScroll,
      keepListScroll,
    };
  }, [drawer, drawerOpen, available, hidden, remembered, apply, openDrawer, closeDrawer, foldedNotebook, toggleNotebook, keepListScroll]);
}

/** The sidebar's commands; as a drawer it holds nothing to open while no compilation is. */
export const compilationColumnCommands = (columns: CompilationColumns, t: I18nContextValue['t']): CommandSpec[] => columns.drawer && !columns.available ? [] : browseColumnCommands(columns, t, 'compilations');
