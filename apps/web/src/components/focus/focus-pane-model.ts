import type { ReactNode } from 'react';
import { findFocusPane, focusPaneIndex, type FocusTab, focusTabKey } from '@mygitnotes/core/focus-page';
import type { NoteFocus } from '../../lib/use-note-focus.js';
import type { DisplayedPane } from '../../lib/focus-view.js';
import type { FolderItem } from '../../lib/types.js';
import type { NoteEditorProps } from '../NoteEditor.js';
import type { MarkedNotebook } from '../NotebookMark.js';

export interface FocusPaneContext {
  focus: NoteFocus;
  /** Notes dropped from outside must live under this root. */
  notebookRoot: string;
  /** The notebook's configured folders, for the batch-add picker. */
  folders: readonly FolderItem[];
  /** The view of the compilation at `path`, shown in place of a note editor; `controls`: the pane menu and close button of a lone compilation, for the end of its header. */
  /** A compilation tab: the compilation at `path`, read in `notebookId` (the notebook holding it), in `pane`. */
  renderCompilation: (path: string, notebookId: string, pane: string, controls?: ReactNode, active?: boolean) => ReactNode;
  onZoomNote: (path: string) => void;
  /** The Focus's seat at the rail's document tools (`useDocumentPanelOwner`), which the active pane's editor sits in; the others are unseated. */
  documentPanel?: NoteEditorProps['documentPanel'];
  /** The paths matching the toolbar search while it dims the Focus; null when it is inactive. */
  searchMatches?: ReadonlySet<string> | null;
  /** The Focus's notebook, whose mark a note's tab shows where it has one. */
  notebook?: MarkedNotebook;
}

export interface PaneTab {
  tab: FocusTab;
  key: string;
  pane: string;
  index: number;
  label: string;
}

/** Resolves a displayed pane (which may combine several stored panes) for the tab bar and editor. */
export function focusPaneModel(focus: NoteFocus, displayed: DisplayedPane) {
  const layout = focus.layout!, entry = focus.entry!;
  const active = displayed.panes.includes(entry.activePane);
  const editable = focus.editable;
  const tabsOf = (pane: string) => findFocusPane(layout, pane)?.tabs ?? [];
  /** "Pane N" in pane order, as the user counts them. */
  const numberOf = (pane: string) => focusPaneIndex(layout, pane) + 1;
  const tabs: PaneTab[] = displayed.panes.flatMap(pane => tabsOf(pane).map((tab, index) => ({ tab, key: focusTabKey(tab), pane, index, label: focus.notes.get(tab.path)?.title || tab.path.split('/').pop()!.replace(/\.md$|\.compilation\.yml$/, '') })));
  const shown = tabs.find(tab => tab.pane === displayed.pane && tab.key === displayed.key);
  const panelId = `focus-pane-${displayed.pane}`;
  const singleNote = layout.root.kind === 'pane' && layout.root.tabs.length === 1;
  // Without the tab bar there is nowhere to move the editor actions. Leave the saved preference alone.
  const hideToolbar = !singleNote && entry.hideToolbar[displayed.pane];
  return { focus, displayed, layout, active, editable, tabsOf, numberOf, tabs, shown, panelId, singleNote, hideToolbar };
}
export type FocusPaneModel = ReturnType<typeof focusPaneModel>;
