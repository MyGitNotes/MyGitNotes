import { useEffect, useState } from 'react';
import { readBrowseColumns, saveBrowseColumns, type SidebarStage, type StoredBrowseColumns } from '../lib/browse-columns.js';
import type { CommandSpec } from '../lib/commands/registry.js';
import type { I18nContextValue } from '../lib/i18n/index.js';

export interface BrowseColumns {
  /** The whole sidebar is hidden. */
  collapsed: boolean;
  /** Whether the note list can be a stage of the sidebar now (`notesStageAvailable`). */
  available: boolean;
  /** The stage the sidebar shows: the folders wherever the note list is the main content. */
  stage: SidebarStage;
  /** The folders show only for the note being dragged onto one of them. */
  peeking: boolean;
  /** ⌘\ and the header's button left of the logo. */
  toggleSidebar: () => void;
  /** Shows a stage and remembers it; does nothing where the note list is the main content. */
  showStage: (stage: SidebarStage) => void;
  /** ⌘⇧\: the other stage, or a collapsed sidebar back at the remembered one. */
  switchStage: () => void;
  /** Something was typed in the search: its results are in the note list. */
  queryEntered: (query: string) => void;
  /** Shows the folders under a note held over the back button, until the drag ends; not remembered. */
  peekFolders: () => void;
}

/**
 * The Notes page's sidebar: collapsed or open, and at which stage, both kept for this browser. Being shown the folders because the list is the
 * main content, or for a drag, does not change what is remembered.
 */
export function useBrowseColumns({ available }: { available: boolean; }): BrowseColumns {
  const [stored, setStored] = useState(readBrowseColumns);
  const [peeking, setPeeking] = useState(false);
  if (peeking && !available) setPeeking(false);
  useEffect(() => {
    if (!peeking) return;
    const end = () => setPeeking(false);
    // A moved note's row can leave the page before its `dragend` reaches the document; the pointer then moves with no button held.
    const move = (event: PointerEvent) => {
      if (event.buttons === 0) end();
    };
    const ends = ['dragend', 'drop', 'touchend', 'touchcancel'] as const;
    for (const type of ends) document.addEventListener(type, end);
    document.addEventListener('pointermove', move);
    return () => {
      for (const type of ends) document.removeEventListener(type, end);
      document.removeEventListener('pointermove', move);
    };
  }, [peeking]);
  const apply = (next: StoredBrowseColumns) => {
    setStored(next);
    saveBrowseColumns(next);
  };
  const stage: SidebarStage = available && !peeking ? stored.stage : 'folders';
  const showStage = (next: SidebarStage) => {
    if (!available) return;
    setPeeking(false);
    apply({ ...stored, stage: next });
  };
  return {
    collapsed: stored.collapsed,
    available,
    stage,
    peeking,
    toggleSidebar: () => apply({ ...stored, collapsed: !stored.collapsed }),
    showStage,
    switchStage: () => {
      if (!available) return;
      if (stored.collapsed) return apply({ ...stored, collapsed: false });
      showStage(stage === 'notes' ? 'folders' : 'notes');
    },
    queryEntered: query => {
      if (query.trim()) showStage('notes');
    },
    peekFolders: () => {
      if (available) setPeeking(true);
    },
  };
}

/** A page's sidebar as its commands need it. */
type SidebarControls = Pick<BrowseColumns, 'available' | 'toggleSidebar' | 'switchStage'>;

/** ⌘⇧\ and ⌘\: the palette's and the keyboard's way to switch the sidebar's stage, where there are two, and to collapse it. */
export function browseColumnCommands(columns: SidebarControls, t: I18nContextValue['t'], stages: 'browse' | 'compilations' = 'browse'): CommandSpec[] {
  const sidebar: CommandSpec = { id: 'browse.toggleSidebar', group: 'panes', title: t('command.browse.toggleSidebar'), description: t('command.browse.toggleSidebar.describe'), run: columns.toggleSidebar };
  return columns.available ? [{ id: 'browse.switchStage', group: 'panes', title: t(`command.${stages}.switchStage`), description: t(`command.${stages}.switchStage.describe`), run: columns.switchStage }, sidebar] : [sidebar];
}
