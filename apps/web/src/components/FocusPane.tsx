import { CompilationPaneActions } from '../lib/inline-toolbar.js';
import { Tooltip } from './Tooltip.js';
import React, { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { ArrowLeft, ChevronDown, Columns2, FileText, GalleryHorizontalEnd, ListPlus, Maximize2, PanelsTopLeft, PanelTopClose, Rows2, X } from 'lucide-react';
import { findFocusPane, findFocusTabInPane, type FocusEdge, focusPaneIndex, focusPanes, type FocusTab, focusTabKey } from '@mygitnotes/core/focus-page';
import { COMPILATION_SUFFIX, isCompilationPath } from '@mygitnotes/core/compilation';
import type { NoteFocus } from '../lib/use-note-focus.js';
import type { DisplayedPane } from '../lib/focus-view.js';
import type { FolderItem } from '../lib/types.js';
import { NOTE_DRAG_TYPE } from '../lib/note-drag.js';
import { dropRefusal, dropZone } from '../lib/focus-drop.js';
import { useTranslation } from '../lib/i18n/index.js';
import type { NoteEditorProps } from './NoteEditor.js';
import { HostedNoteEditor } from './NoteEditorHost.js';
import { BatchAddDialog } from './BatchAddDialog.js';
import { Button } from './Button.js';
import { hasNotebookMark, type MarkedNotebook, NotebookMark } from './NotebookMark.js';
import { paneDimmed, tabDimmed } from '../lib/focus-search.js';
import { usePublishAgentTarget } from '../lib/pi-agent/session.js';
import { usePhone } from '../lib/use-phone.js';
import { usePhoneNotes } from '../lib/phone-notes.js';

/** Below this width a pane whose note row is hidden cannot hold the editor's actions beside its tabs, so the buttons take a row of their own. */
const TIGHT_PANE_WIDTH = 400;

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

export interface FocusPaneContext {
  focus: NoteFocus;
  /** Notes dropped from outside must live under this root. */
  notebookRoot: string;
  /** The notebook's configured folders, for the batch-add picker. */
  folders: readonly FolderItem[];
  /** The view of the compilation at `path`, shown in place of a note editor; `controls`: the pane menu and close button of a lone compilation, for the end of its header. */
  renderCompilation: (path: string, pane: string, controls?: ReactNode, active?: boolean) => ReactNode;
  onZoomNote: (path: string) => void;
  /** The rail container and section the active pane's editor renders its document panel into. */
  documentPanel?: NoteEditorProps['documentPanel'];
  /** The paths matching the toolbar search while it dims the Focus; null when it is inactive. */
  searchMatches?: ReadonlySet<string> | null;
  /** The Focus's notebook, whose mark a note's tab shows where it has one. */
  notebook?: MarkedNotebook;
}

interface PaneTab {
  tab: FocusTab;
  key: string;
  pane: string;
  index: number;
  label: string;
}
/** Where a drop lands: before `index` of stored `pane`, or at its end without one. */
interface DropSlot {
  pane: string;
  index?: number;
}

/** One pane on screen: its tab list and the displayed tab. On narrow screens it stands for several stored panes. */
export const FocusPane: React.FC<FocusPaneContext & { displayed: DisplayedPane; /** Whether the whole tree is on screen (desktop), the only case a drop on a pane's edge splits it. */ edgeDrops?: boolean; }> = ({ displayed, edgeDrops = false, ...context }) => {
  const { focus, notebookRoot, folders, renderCompilation, onZoomNote, documentPanel, searchMatches = null, notebook } = context;
  const { t } = useTranslation();
  const layout = focus.layout!, entry = focus.entry!;
  const active = displayed.panes.includes(entry.activePane);
  const editable = focus.editable;
  const tabsOf = (pane: string) => findFocusPane(layout, pane)?.tabs ?? [];
  /** "Pane N" in pane order, as the user counts them. */
  const numberOf = (pane: string) => focusPaneIndex(layout, pane) + 1;
  const tabs: PaneTab[] = displayed.panes.flatMap(pane => tabsOf(pane).map((tab, index) => ({ tab, key: focusTabKey(tab), pane, index, label: focus.notes.get(tab.path)?.title || tab.path.split('/').pop()!.replace(/\.md$|\.compilation\.yml$/, '') })));
  const repeatedLabels = new Set(tabs.filter((tab, index) => tabs.findIndex(candidate => candidate.label === tab.label) !== index).map(tab => tab.label));
  const shown = tabs.find(tab => tab.pane === displayed.pane && tab.key === displayed.key);
  const editorKey = useShownEditorKey(tabsOf(displayed.pane).map(tab => tab.path), shown?.tab.path);
  const panelId = `focus-pane-${displayed.pane}`;
  const singleNote = layout.root.kind === 'pane' && layout.root.tabs.length === 1;
  // Without the tab bar there is nowhere to move the editor actions. Leave the saved preference alone.
  const hideToolbar = !singleNote && entry.hideToolbar[displayed.pane];
  // The tab bar holds the tabs; the shown note's editor keeps its actions in its own note row, and puts them in this slot of the bar only while that row is hidden. A phone's bar has no room, so there they stay with the note.
  const phone = usePhone();
  const barActions = !phone && hideToolbar;
  const [actionsSlot, setActionsSlot] = useState<HTMLDivElement | null>(null);
  // The pane's own width, not the window's: side-by-side panes are narrow on a wide screen. A width not measured yet (0) counts as wide.
  const section = useRef<HTMLElement>(null);
  const [paneWidth, setPaneWidth] = useState(0);
  useLayoutEffect(() => {
    const element = section.current;
    if (!element) return;
    const measure = () => setPaneWidth(element.getBoundingClientRect().width);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const tight = barActions && paneWidth > 0 && paneWidth < TIGHT_PANE_WIDTH;

  /** The split buttons, shown only where the tree is fully on screen and the shown tab can be split. */
  const splits = edgeDrops && editable && displayed.key
    ? (['right', 'bottom'] as const).map(side => {
      const refusal = dropRefusal(layout, displayed.pane, side);
      return { side, refusal, label: t(side === 'right' ? 'focus.splitRight' : 'focus.splitDown'), reason: refusal ? t(refusal === 'pane-limit' ? 'focus.paneLimit' : refusal === 'depth-limit' ? 'focus.depthLimit' : 'focus.limit') : undefined, run: () => void focus.splitShown(displayed.pane, side === 'right' ? 'horizontal' : 'vertical').catch(() => {}) };
    })
    : [];

  const list = useRef<HTMLDivElement>(null);
  const [overflowing, setOverflowing] = useState(false);
  const tabOrder = tabs.map(tab => `${tab.pane}:${tab.key}`).join('\n');
  // Any change in the size of the list or of a tab (a resize, a tab added or closed, fonts loading) measures the overflow again and brings the shown tab back into view.
  useLayoutEffect(() => {
    const element = list.current;
    if (!element) return;
    const update = () => {
      setOverflowing(element.scrollWidth > element.clientWidth + 1);
      const shownTab = element.querySelector<HTMLElement>('.focus-tab[data-shown]');
      if (shownTab) revealTab(element, shownTab);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    for (const child of element.children) observer.observe(child);
    return () => observer.disconnect();
  }, [tabOrder, displayed.pane, displayed.key]);
  // The wheel scrolls an overflowing tab list sideways; a trackpad's sideways swipe already does.
  useEffect(() => {
    const element = list.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX) || element.scrollWidth <= element.clientWidth) return;
      event.preventDefault();
      element.scrollLeft += event.deltaY;
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, []);

  const [slot, setSlot] = useState<DropSlot>();
  /** The edge a drag hovers (the new pane takes that half) and the limit that would refuse it, which the preview names instead. */
  const [edge, setEdge] = useState<{ edge: FocusEdge; refusal?: string; }>();
  const [batchAddOpen, setBatchAddOpen] = useState(false);
  const accepts = (event: React.DragEvent) => editable && [TAB_DRAG_TYPE, NOTE_DRAG_TYPE, 'text/plain'].some(type => event.dataTransfer.types.includes(type));
  const hover = (event: React.DragEvent, next: DropSlot) => {
    if (!accepts(event)) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = event.shiftKey ? 'copy' : 'move';
    setEdge(undefined);
    setSlot(current => current?.pane === next.pane && current.index === next.index ? current : next);
  };
  /** The edge zone the pointer is in, or undefined for the centre: edges split only where the tree is fully shown, never for a pane's own only tab. */
  const edgeAt = (event: React.DragEvent): FocusEdge | undefined => {
    if (!edgeDrops || (draggedTab?.pane === displayed.pane && tabsOf(displayed.pane).length === 1)) return undefined;
    const zone = dropZone(event.currentTarget.getBoundingClientRect(), event.clientX, event.clientY);
    return zone === 'center' ? undefined : zone;
  };
  const refusalAt = (zone: FocusEdge, shift: boolean) => dropRefusal(layout, displayed.pane, zone, draggedTab, shift);
  const bodyOver = (event: React.DragEvent) => {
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
  const bodyDrop = (event: React.DragEvent) => {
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
  const slotAt = (event: React.DragEvent, tab: PaneTab, axis: 'x' | 'y' = 'x'): DropSlot => {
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
  const drop = (event: React.DragEvent, target: DropSlot) => {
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
  // A lone note keeps its note row, which now holds this menu, so it cannot hide that row.
  const paneMenu = <PaneMenu label={t('focus.paneActions')} items={[...splits.map(split => ({ key: split.side, label: split.label, icon: split.side === 'right' ? <Columns2 aria-hidden='true' /> : <Rows2 aria-hidden='true' />, disabled: Boolean(split.refusal), hint: split.reason, onSelect: split.run })), ...(editable ? [{ key: 'batch-add', label: t('focus.batchAdd'), icon: <ListPlus aria-hidden='true' />, onSelect: () => setBatchAddOpen(true) }] : []), ...(shown ? [{ key: 'zoom', label: t('focus.zoomNote'), icon: <Maximize2 aria-hidden='true' />, onSelect: () => onZoomNote(shown.tab.path) }] : []), ...(singleNote ? [] : [{ key: 'hide-toolbar', label: t('focus.hideToolbar'), icon: <PanelTopClose aria-hidden='true' />, checked: hideToolbar, onSelect: () => focus.setHideToolbar(displayed.pane, !hideToolbar) }])]} />;
  // A lone note has no tab bar: its note row (or a compilation's header) carries the pane menu and the way to close it. A phone closes through its back button.
  const loneControls = singleNote && !phone && shown
    ? (
      <div className='focus-pane-lone-controls'>
        {paneMenu}
        {editable && (
          <Tooltip label={t('focus.closeTab', { name: shown.label })}>
            <button
              type='button'
              className='ui-icon-button toolbar-icon-button'
              aria-label={t('focus.closeTab', { name: shown.label })}
              onClick={() => void focus.close(shown.key, displayed.pane).catch(() => {})}
            >
              <X aria-hidden='true' />
            </button>
          </Tooltip>
        )}
      </div>
    )
    : undefined;
  // Pressing a tab does not make its pane active: the press may start a drag, which moves the tab without switching notes; a click shows the tab, which activates the pane.
  const tabPress = useRef(false);

  return (
    <section
      ref={section}
      className='focus-pane'
      data-focus-pane={displayed.pane}
      data-active={active || undefined}
      data-dimmed={paneDimmed(searchMatches, displayed.panes.flatMap(tabsOf)) || undefined}
      data-dropping={slot ? true : undefined}
      data-drop-zone={edge && !edge.refusal ? edge.edge : undefined}
      data-hide-toolbar={hideToolbar || undefined}
      data-phone={phone || undefined}
      data-tight={tight || undefined}
      aria-label={t('focus.paneNumber', { number: numberOf(displayed.pane) })}
      onPointerDownCapture={event => {
        tabPress.current = Boolean((event.target as Element).closest('.focus-tab'));
        if (!tabPress.current) focus.activate(displayed.pane);
      }}
      onKeyDownCapture={() => {
        tabPress.current = false;
      }}
      onFocusCapture={event => {
        if (!(tabPress.current && (event.target as Element).closest('.focus-tab'))) focus.activate(displayed.pane);
      }}
      onDragOver={event => hover(event, { pane: displayed.pane })}
      onDragLeave={event => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setSlot(undefined);
          setEdge(undefined);
        }
      }}
      onDrop={event => drop(event, { pane: displayed.pane })}
    >
      <div className='focus-pane-bar' hidden={singleNote}>
        <div
          ref={list}
          className='focus-tabs'
          role='tablist'
          aria-label={t('focus.paneTabs', { number: numberOf(displayed.pane) })}
          onKeyDown={event => {
            const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
            const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
            const target = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: buttons.length - 1 }[event.key];
            if (index < 0 || target === undefined) return;
            event.preventDefault();
            buttons[(target + buttons.length) % buttons.length].focus();
          }}
        >
          {tabs.map(tab => (
            <div
              key={`${tab.pane}:${tab.key}`}
              role='presentation'
              className='focus-tab'
              data-pane={tab.pane}
              data-dimmed={tabDimmed(searchMatches, tab.tab) || undefined}
              data-shown={(tab.pane === displayed.pane && tab.key === displayed.key) || undefined}
              data-drop={marker(tab)}
              draggable={editable}
              onDragStart={event => {
                event.dataTransfer.setData(TAB_DRAG_TYPE, JSON.stringify({ tab: tab.tab, pane: tab.pane }));
                event.dataTransfer.effectAllowed = 'copyMove';
                draggedTab = { pane: tab.pane, key: tab.key };
              }}
              onDragEnd={() => {
                draggedTab = undefined;
              }}
              onDragOver={event => hover(event, slotAt(event, tab))}
              onDrop={event => drop(event, slotAt(event, tab))}
            >
              <Tooltip label={tab.label}>
                <button
                  type='button'
                  role='tab'
                  aria-selected={tab.pane === displayed.pane && tab.key === displayed.key}
                  aria-controls={panelId}
                  aria-label={repeatedLabels.has(tab.label) ? `${tab.label}, ${t('focus.paneNumber', { number: numberOf(tab.pane) })}` : undefined}
                  data-pane-cue={repeatedLabels.has(tab.label) ? t('focus.paneShort', { number: numberOf(tab.pane) }) : undefined}
                  tabIndex={(tab.pane === displayed.pane && tab.key === displayed.key) || (!displayed.key && tab === tabs[0]) ? 0 : -1}
                  onClick={() => void focus.show(tab.pane, tab.key)}
                  onKeyDown={event => {
                    if (editable && event.key === 'Delete') {
                      event.preventDefault();
                      void focus.close(tab.key, tab.pane).catch(() => {});
                    }
                  }}
                >
                  <TabIcon path={tab.tab.path} notebook={notebook} />
                  <span>{tab.label}</span>
                </button>
              </Tooltip>
              {editable && (
                <Tooltip label={t('focus.closeTab', { name: tab.label })}>
                  <button type='button' className='focus-tab-close' tabIndex={-1} aria-label={t('focus.closeTab', { name: tab.label })} onClick={() => void focus.close(tab.key, tab.pane).catch(() => {})}>
                    <X aria-hidden='true' />
                  </button>
                </Tooltip>
              )}
            </div>
          ))}
        </div>
        <div className='focus-pane-actions'>
          {barActions && <div ref={setActionsSlot} className='focus-pane-note-actions' />}
          {overflowing && (
            <TabListMenu
              label={t('focus.allTabs')}
              editable={editable}
              notebook={notebook}
              items={tabs.map(tab => ({ tab, current: tab.pane === displayed.pane && tab.key === displayed.key, cue: repeatedLabels.has(tab.label) ? t('focus.paneShort', { number: numberOf(tab.pane) }) : undefined, closeLabel: t('focus.closeTab', { name: tab.label }), drop: marker(tab) }))}
              onShow={tab => void focus.show(tab.pane, tab.key)}
              onClose={tab => void focus.close(tab.key, tab.pane).catch(() => {})}
              onDragStart={(event, tab) => {
                event.dataTransfer.setData(TAB_DRAG_TYPE, JSON.stringify({ tab: tab.tab, pane: tab.pane }));
                event.dataTransfer.effectAllowed = 'copyMove';
                draggedTab = { pane: tab.pane, key: tab.key };
              }}
              onDragOver={(event, tab) => hover(event, slotAt(event, tab, 'y'))}
              onDrop={(event, tab) => drop(event, slotAt(event, tab, 'y'))}
            />
          )}
          {!singleNote && paneMenu}
        </div>
      </div>
      {phone && (!shown || isCompilationPath(shown.tab.path)) && <PhoneBackBar title={shown?.label ?? ''} />}
      <div id={panelId} className='focus-pane-body' role={singleNote ? 'region' : 'tabpanel'} aria-label={shown?.label} onDragOver={bodyOver} onDrop={bodyDrop}>
        {shown
          ? isCompilationPath(shown.tab.path)
            ? (
              <React.Fragment key={shown.tab.path}>
                <CompilationAgentTarget notebookId={focus.notebookId} path={shown.tab.path} active={active} />
                <CompilationPaneActions.Provider value={barActions ? actionsSlot : null}>{renderCompilation(shown.tab.path, displayed.pane, loneControls, active)}</CompilationPaneActions.Provider>
              </React.Fragment>
            )
            : <PaneNoteEditor key={editorKey} notebookId={focus.notebookId} path={shown.tab.path} active={active} documentPanel={active ? documentPanel : undefined} actionsSlot={barActions ? actionsSlot : undefined} paneControls={loneControls} />
          : (
            <div className='focus-pane-empty'>
              <p>{editable ? t('focus.emptyPane') : t('focus.emptyPaneReadonly')}</p>
              {editable && focusPanes(layout).length > 1 && displayed.panes.length === 1 && tabsOf(displayed.pane).length === 0 && <Button type='button' size='small' onClick={() => void focus.closeEmptyPane(displayed.pane).catch(() => {})}>{t('focus.closePane')}</Button>}
            </div>
          )}
        {edge && <div className='focus-drop-preview' aria-hidden='true' data-zone={edge.refusal ? undefined : edge.edge}>{edge.refusal && <span>{t(edge.refusal === 'pane-limit' ? 'focus.paneLimit' : edge.refusal === 'depth-limit' ? 'focus.depthLimit' : 'focus.limit')}</span>}</div>}
      </div>
      {batchAddOpen && focus.shown && <BatchAddDialog focus={focus} target={focus.shown} pane={displayed.pane} notebookId={focus.notebookId} notebookRoot={notebookRoot} folders={folders} onClose={() => setBatchAddOpen(false)} />}
    </section>
  );
};

/** A phone's pane has no tab bar, and a note brings its own title bar; a compilation or an empty pane gets just the way back to the list. */
const PhoneBackBar: React.FC<{ title: string; }> = ({ title }) => {
  const { t } = useTranslation();
  const { back } = usePhoneNotes();
  return (
    <div className='phone-note-bar'>
      <Tooltip label={t('phone.back')}>
        <button type='button' className='ui-icon-button' aria-label={t('phone.back')} onClick={back}>
          <ArrowLeft aria-hidden='true' />
        </button>
      </Tooltip>
      <Tooltip label={title}>
        <div className='phone-note-title'>{title}</div>
      </Tooltip>
    </div>
  );
};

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

/** Brings `tab` fully into the tab list's view, scrolling the list only: scrollIntoView would scroll the page around it too. */
function revealTab(list: HTMLElement, tab: HTMLElement) {
  const view = list.getBoundingClientRect(), box = tab.getBoundingClientRect();
  if (box.left < view.left) list.scrollLeft -= view.left - box.left;
  else if (box.right > view.right) list.scrollLeft += Math.min(box.right - view.right, box.left - view.left);
}

interface TabListItem {
  tab: PaneTab;
  current: boolean;
  /** "P2" beside a title another pane's tab shares. */
  cue?: string;
  closeLabel: string;
  /** The insertion line of a drag over the list, as in the bar. */
  drop?: 'before' | 'after';
}

/**
 * Every tab of the pane, for a bar too narrow to show them all: it opens on the shown tab, and a row shows its tab, closes it
 * (its button or Delete) and drags to reorder, as the bar's own tabs do.
 */
/** A tab's icon: a compilation's own, else the mark of the Focus's notebook where it has one, else a page. */
function TabIcon({ path, notebook }: { path: string; notebook?: MarkedNotebook; }) {
  if (isCompilationPath(path)) return <GalleryHorizontalEnd aria-hidden='true' />;
  return notebook && hasNotebookMark(notebook) ? <NotebookMark notebook={notebook} size='tab' /> : <FileText aria-hidden='true' />;
}

const TabListMenu: React.FC<{ label: string; editable: boolean; notebook?: MarkedNotebook; items: TabListItem[]; onShow: (tab: PaneTab) => void; onClose: (tab: PaneTab) => void; onDragStart: (event: React.DragEvent, tab: PaneTab) => void; onDragOver: (event: React.DragEvent, tab: PaneTab) => void; onDrop: (event: React.DragEvent, tab: PaneTab) => void; }> = ({ label, editable, notebook, items, onShow, onClose, onDragStart, onDragOver, onDrop }) => {
  const content = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  // The menu focuses its first row as it opens; the shown tab's row takes the focus over, so the list opens scrolled to it.
  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => content.current?.querySelector<HTMLElement>('[data-current]')?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open]);
  return (
    <DropdownMenu.Root open={open} onOpenChange={setOpen}>
      <Tooltip label={label}>
        <DropdownMenu.Trigger className='ui-icon-button focus-tab-list-trigger' aria-label={label}>
          <ChevronDown aria-hidden='true' />
        </DropdownMenu.Trigger>
      </Tooltip>
      <DropdownMenu.Portal>
        <DropdownMenu.Content ref={content} className='focus-menu focus-tab-list' align='end' sideOffset={4} collisionPadding={8} aria-label={label} onEscapeKeyDown={event => event.stopPropagation()}>
          {items.map(({ tab, current, cue, closeLabel, drop }) => (
            <Tooltip key={`${tab.pane}:${tab.key}`} label={tab.label}>
              <DropdownMenu.Item
                data-current={current || undefined}
                data-drop={drop}
                draggable={editable}
                onSelect={() => onShow(tab)}
                onKeyDown={event => {
                  if (editable && event.key === 'Delete') {
                    event.preventDefault();
                    onClose(tab);
                  }
                }}
                onDragStart={event => onDragStart(event, tab)}
                onDragOver={event => onDragOver(event, tab)}
                onDrop={event => onDrop(event, tab)}
              >
                <TabIcon path={tab.tab.path} notebook={notebook} />
                <span>{tab.label}</span>
                {cue && <small className='focus-tab-list-cue'>{cue}</small>}
                {editable && (
                  // A click here closes the tab and keeps the list open; it must not reach the row, which would show the tab and close the list.
                  <Tooltip label={closeLabel}>
                    <button
                      type='button'
                      className='focus-tab-list-close'
                      tabIndex={-1}
                      aria-label={closeLabel}
                      onClick={event => {
                        event.preventDefault();
                        event.stopPropagation();
                        onClose(tab);
                      }}
                    >
                      <X aria-hidden='true' />
                    </button>
                  </Tooltip>
                )}
              </DropdownMenu.Item>
            </Tooltip>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
};

/** The pane's own actions as one menu, so the bar keeps its width for tabs: each item carries the button's name, and a limit's reason shows beside a disabled split. */
const PaneMenu: React.FC<{ label: string; items: { key: string; label: string; icon: ReactNode; onSelect: () => void; disabled?: boolean; hint?: string; checked?: boolean; }[]; }> = ({ label, items }) => (
  <DropdownMenu.Root>
    <Tooltip label={label}>
      <DropdownMenu.Trigger className='ui-icon-button focus-pane-menu' aria-label={label}>
        <PanelsTopLeft aria-hidden='true' />
      </DropdownMenu.Trigger>
    </Tooltip>
    <DropdownMenu.Portal>
      <DropdownMenu.Content className='focus-menu' align='end' sideOffset={4} collisionPadding={8} aria-label={label} onEscapeKeyDown={event => event.stopPropagation()}>
        {items.map(item =>
          item.checked === undefined
            ? (
              <Tooltip key={item.key} label={item.hint}>
                <DropdownMenu.Item data-item={item.key} disabled={item.disabled} onSelect={item.onSelect}>
                  {item.icon}
                  <span>{item.hint ? `${item.label}. ${item.hint}` : item.label}</span>
                </DropdownMenu.Item>
              </Tooltip>
            )
            : (
              <DropdownMenu.CheckboxItem key={item.key} data-item={item.key} checked={item.checked} onSelect={item.onSelect}>
                {item.icon}
                <span>{item.label}</span>
              </DropdownMenu.CheckboxItem>
            )
        )}
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>
);

/**
 * What keys the editor of the note a pane shows. A tab that follows its note in place, at the same place among the pane's
 * tabs, under a path the pane had no tab of, and leaving none at the old one (the page heard that another person moved or
 * renamed it, §20.4), keeps the editor: the person's caret, selection and focus stay. Any other tab shown is another editor.
 */
function useShownEditorKey(tabs: readonly string[], shown: string | undefined): string | undefined {
  const [state, setState] = useState({ tabs, shown, key: shown });
  if (state.shown === shown && state.tabs.join('\n') === tabs.join('\n')) return state.key;
  const followed = state.shown !== undefined && shown !== undefined && state.shown !== shown && !tabs.includes(state.shown) && !state.tabs.includes(shown) && state.tabs.indexOf(state.shown) === tabs.indexOf(shown);
  const next = { tabs, shown, key: followed ? state.key : shown };
  setState(next);
  return next.key;
}

/** A note tab's editor: the pane is one host of the note, sharing its single editor with zoom and inline compilation editors. */
/** A compilation has no editor to name itself to the agent panel, so its pane names the file, without a caret. */
function CompilationAgentTarget({ notebookId, path, active }: { notebookId: string; path: string; active: boolean; }) {
  const target = useMemo(() => ({ notebookId, path }), [notebookId, path]);
  usePublishAgentTarget(target, active);
  return null;
}

const PaneNoteEditor: React.FC<{ notebookId: string; path: string; active: boolean; documentPanel?: NoteEditorProps['documentPanel']; actionsSlot?: HTMLElement | null; paneControls?: ReactNode; }> = ({ notebookId, path, active, documentPanel, actionsSlot, paneControls }) => <HostedNoteEditor notebookId={notebookId} path={path} frame='pane' active={active} documentPanel={documentPanel} actionsSlot={actionsSlot} paneControls={paneControls} />;
