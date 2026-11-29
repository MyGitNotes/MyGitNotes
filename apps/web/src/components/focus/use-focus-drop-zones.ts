import { type DragEvent, useState } from 'react';
import { findFocusTabInPane, type FocusEdge, type FocusTab, focusTabKey } from '@mygitnotes/core/focus-page';
import { COMPILATION_SUFFIX } from '@mygitnotes/core/compilation';
import { NOTE_DRAG_TYPE } from '../../lib/note-drag.js';
import { dropRefusal, dropZone } from '../../lib/focus-drop.js';
import type { FocusPaneModel, PaneTab } from './focus-pane-model.js';

/** Drag payload for a tab moved inside the displayed Focus: its FocusTab and the pane it was dragged from, as JSON. */
const TAB_DRAG_TYPE = 'application/x-mygitnotes-focus-tab';
/** The tab being dragged inside this window: a drag's data cannot be read until it drops, but the drop zones depend on which tab it is. */
let draggedTab: { pane: string; key: string; } | undefined;
// The source tab can unmount before its own dragend fires, so the end of any drag in the window clears it too (after the pane handlers of that event have read it).
const forgetDraggedTab = () => {
  draggedTab = undefined;
};
if (typeof document !== 'undefined') {
  for (const type of ['dragend', 'drop']) document.addEventListener(type, () => void setTimeout(forgetDraggedTab), true);
}

/** Where a drop lands: before `index` of stored `pane`, or at its end without one. */
interface DropSlot {
  pane: string;
  index?: number;
}

function startDrag(event: DragEvent, tab: PaneTab) {
  event.dataTransfer.setData(TAB_DRAG_TYPE, JSON.stringify({ tab: tab.tab, pane: tab.pane }));
  event.dataTransfer.effectAllowed = 'copyMove';
  draggedTab = { pane: tab.pane, key: tab.key };
}

/** A dropped tab: its FocusTab, and (for a tab-bar drag) the pane it came from — undefined for a browse-row drag, which always copies. */
interface DroppedTab {
  tab: FocusTab;
  pane?: string;
}

function droppedTab(data: DataTransfer, notebookRoot: string): DroppedTab | undefined {
  const moved = data.getData(TAB_DRAG_TYPE);
  if (moved) {
    try {
      const { tab, pane } = JSON.parse(moved) as { tab: FocusTab; pane: string; };
      if (typeof pane === 'string' && tab.kind === 'note' && typeof tab.path === 'string') return { tab, pane };
    } catch { /* falls through to undefined */ }
    return undefined;
  }
  const path = (data.getData(NOTE_DRAG_TYPE) || data.getData('text/plain')).trim();
  return path.startsWith(`${notebookRoot}/`) && (path.endsWith('.md') || path.endsWith(COMPILATION_SUFFIX)) ? { tab: { kind: 'note', path } } : undefined;
}

export function useFocusDropZones({ focus, layout, displayed, editable, tabsOf }: FocusPaneModel, notebookRoot: string, edgeDrops: boolean) {
  const [slot, setSlot] = useState<DropSlot>();
  /** The edge a drag hovers (the new pane takes that half) and the limit that would refuse it, which the preview names instead. */
  const [edge, setEdge] = useState<{ edge: FocusEdge; refusal?: string; }>();
  const accepts = (event: DragEvent) => editable && [TAB_DRAG_TYPE, NOTE_DRAG_TYPE, 'text/plain'].some(type => event.dataTransfer.types.includes(type));
  const hover = (event: DragEvent, next: DropSlot) => {
    if (!accepts(event)) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = event.shiftKey ? 'copy' : 'move';
    setEdge(undefined);
    setSlot(current => current?.pane === next.pane && current.index === next.index ? current : next);
  };
  /** The edge zone the pointer is in, or undefined for the centre: edges split only where the tree is fully shown, never for a pane's own only tab. */
  const edgeAt = (event: DragEvent): FocusEdge | undefined => {
    if (!edgeDrops || (draggedTab?.pane === displayed.pane && tabsOf(displayed.pane).length === 1)) return undefined;
    const zone = dropZone(event.currentTarget.getBoundingClientRect(), event.clientX, event.clientY);
    return zone === 'center' ? undefined : zone;
  };
  const refusalAt = (zone: FocusEdge, shift: boolean) => dropRefusal(layout, displayed.pane, zone, draggedTab, shift);
  const bodyOver = (event: DragEvent) => {
    if (!accepts(event)) return;
    const zone = edgeAt(event);
    const refusal = zone && refusalAt(zone, event.shiftKey);
    if (!zone || refusal) {
      // At a limit the edge band behaves as the centre and the preview says why it does not split.
      hover(event, { pane: displayed.pane });
      if (zone) setEdge({ edge: zone, refusal });
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = event.shiftKey ? 'copy' : 'move';
    setSlot(undefined);
    setEdge(current => current?.edge === zone && !current.refusal ? current : { edge: zone });
  };
  const bodyDrop = (event: DragEvent) => {
    const zone = edgeAt(event);
    const refused = !zone || !accepts(event) || refusalAt(zone, event.shiftKey);
    forgetDraggedTab();
    if (!zone || refused) {
      drop(event, { pane: displayed.pane });
      return;
    }
    setEdge(undefined);
    event.preventDefault();
    event.stopPropagation();
    const dropped = droppedTab(event.dataTransfer, notebookRoot);
    if (dropped && focus.shown) void focus.split(focus.shown, displayed.pane, zone, dropped.tab, dropped.pane, event.shiftKey).catch(() => {});
  };
  /** Over a tab, the half under the pointer picks the gap before or after it: the left or right half in the bar, the upper or lower half in the tab list. */
  const slotAt = (event: DragEvent, tab: PaneTab, axis: 'x' | 'y' = 'x'): DropSlot => {
    const box = event.currentTarget.getBoundingClientRect();
    const after = axis === 'x' ? event.clientX > box.left + box.width / 2 : event.clientY > box.top + box.height / 2;
    return { pane: tab.pane, index: after ? tab.index + 1 : tab.index };
  };
  /** The insertion line sits before the tab at the slot, or after the last tab of its pane. */
  const marker = (tab: PaneTab) => {
    if (!slot || tab.pane !== slot.pane) return undefined;
    if (tab.index === slot.index) return 'before';
    const count = tabsOf(tab.pane).length;
    return tab.index === count - 1 && (slot.index === undefined || slot.index >= count) ? 'after' : undefined;
  };
  /** A tab-bar drag moves by default; Shift copies instead. A browse-row drag (no source pane) always copies and shows the note. Same-pane drops always reorder. A move onto an existing copy shows that copy. */
  const drop = (event: DragEvent, target: DropSlot) => {
    forgetDraggedTab();
    setSlot(undefined);
    setEdge(undefined);
    if (!accepts(event)) return;
    event.preventDefault();
    event.stopPropagation();
    const dropped = droppedTab(event.dataTransfer, notebookRoot);
    if (!dropped || !focus.shown) return;
    const { tab, pane: sourcePane } = dropped;
    const key = focusTabKey(tab);
    const existingIndex = findFocusTabInPane(layout, target.pane, key);
    const index = target.index !== undefined && existingIndex !== -1 && existingIndex < target.index ? target.index - 1 : target.index;
    if (sourcePane !== undefined && sourcePane !== target.pane && !event.shiftKey) {
      void focus.moveTab(focus.shown, key, sourcePane, target.pane, index).catch(() => {});
      return;
    }
    void focus.place(focus.shown, tab, target.pane, index, sourcePane !== undefined).catch(() => {});
  };
  const sectionEvents = {
    onDragOver: (event: DragEvent) => hover(event, { pane: displayed.pane }),
    onDragLeave: (event: DragEvent) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
        setSlot(undefined);
        setEdge(undefined);
      }
    },
    onDrop: (event: DragEvent) => drop(event, { pane: displayed.pane }),
  };
  return { slot, edge, sectionEvents, bodyEvents: { onDragOver: bodyOver, onDrop: bodyDrop }, marker, startDrag, endDrag: forgetDraggedTab, overTab: (event: DragEvent, tab: PaneTab, axis?: 'x' | 'y') => hover(event, slotAt(event, tab, axis)), dropOnTab: (event: DragEvent, tab: PaneTab, axis?: 'x' | 'y') => drop(event, slotAt(event, tab, axis)) };
}
export type FocusDropZones = ReturnType<typeof useFocusDropZones>;
