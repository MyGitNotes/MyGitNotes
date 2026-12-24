import type { DisplayNode } from '@mygitnotes/core/focus-page';

/**
 * The Notes page's one sidebar has two stages: the notebooks and their folders, or the note list. What the person last switched to and
 * whether they collapsed the sidebar are kept for this browser.
 */
export const BROWSE_COLUMNS_STORAGE_KEY = 'mygitnotes:browse-columns';

export type SidebarStage = 'folders' | 'notes';

export interface StoredBrowseColumns {
  stage: SidebarStage;
  collapsed: boolean;
}

const DEFAULT: StoredBrowseColumns = { stage: 'notes', collapsed: false };

/** The stored state; a missing or damaged value, or one of the old columns' shape, reads as open at the note list. */
export function readBrowseColumns(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): StoredBrowseColumns {
  try {
    const value: unknown = JSON.parse(storage?.getItem(BROWSE_COLUMNS_STORAGE_KEY) ?? 'null');
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return DEFAULT;
    const record = value as Record<string, unknown>;
    return { stage: record.stage === 'folders' ? 'folders' : DEFAULT.stage, collapsed: record.collapsed === true };
  } catch {
    return DEFAULT;
  }
}

export function saveBrowseColumns(state: StoredBrowseColumns, storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage): void {
  try {
    storage?.setItem(BROWSE_COLUMNS_STORAGE_KEY, JSON.stringify(state));
  } catch { /* A full or blocked storage only costs the remembered state. */ }
}

/** The list beside the Focus, or the board (beside a Focus, or folded into the note list; see `BrowseColumns`). */
export type BrowsePresentation = 'list' | 'kanban';

/**
 * Whether the note list can be the sidebar's second stage: only where it is not the main content, so beside a note, or with the board
 * folded. The table, the full board and the board beside the Focus show the notes in the main area, and the sidebar shows the folders.
 */
export function notesStageAvailable({ presentation, focusOpen, boardFolded }: { presentation: BrowsePresentation; focusOpen: boolean; boardFolded: boolean; }): boolean {
  return focusOpen && (presentation === 'list' || boardFolded);
}

/** How many panes the displayed Focus holds, side by side or one under another. */
export function paneCount(node: DisplayNode | undefined): number {
  if (!node) return 0;
  return node.kind === 'pane' ? 1 : node.children.reduce((sum, child) => sum + paneCount(child), 0);
}

/**
 * Where the board stands on the Notes page: alone (`full`) while the Focus shows no note; beside a Focus of one pane (`side`), the board at
 * full height on the left; or folded into the note list as a status list (`folded`), when the Focus has more panes or the person folded it.
 */
export type BoardPlacement = 'full' | 'side' | 'folded';

export function boardPlacement({ focusOpen, panes, folded }: { focusOpen: boolean; panes: number; folded: boolean; }): BoardPlacement {
  if (!focusOpen) return 'full';
  return folded || panes > 1 ? 'folded' : 'side';
}
