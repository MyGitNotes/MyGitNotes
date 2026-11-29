import React, { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { ChevronDown, FileText, GalleryHorizontalEnd, X } from 'lucide-react';
import { isCompilationPath } from '@mygitnotes/core/compilation';
import { tabDimmed } from '../../lib/focus-search.js';
import { useTranslation } from '../../lib/i18n/index.js';
import { Tooltip } from '../Tooltip.js';
import { hasNotebookMark, type MarkedNotebook, NotebookMark } from '../NotebookMark.js';
import type { FocusPaneContext, FocusPaneModel, PaneTab } from './focus-pane-model.js';
import type { FocusDropZones } from './use-focus-drop-zones.js';

interface TabBarProps extends Pick<FocusPaneContext, 'notebook' | 'searchMatches'> {
  pane: FocusPaneModel;
  zones: FocusDropZones;
  paneMenu: ReactNode;
  actionsRef?: (slot: HTMLDivElement | null) => void;
}
export function FocusTabBar({ pane, zones, paneMenu, actionsRef, notebook, searchMatches = null }: TabBarProps) {
  const { focus, tabs, displayed, editable, singleNote, panelId, numberOf } = pane;
  const { t } = useTranslation();
  const repeatedLabels = new Set(tabs.filter((tab, index) => tabs.findIndex(candidate => candidate.label === tab.label) !== index).map(tab => tab.label));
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

  // Every tab of the pane, listed in a menu when they no longer fit beside one another.
  const listItems = tabs.map((tab): TabListItem => ({ tab, current: tab.pane === displayed.pane && tab.key === displayed.key, cue: repeatedLabels.has(tab.label) ? t('focus.paneShort', { number: numberOf(tab.pane) }) : undefined, closeLabel: t('focus.closeTab', { name: tab.label }), drop: zones.marker(tab) }));
  const tabList = overflowing && <TabListMenu label={t('focus.allTabs')} editable={editable} notebook={notebook} items={listItems} onShow={tab => void focus.show(tab.pane, tab.key)} onClose={tab => void focus.close(tab.key, tab.pane).catch(() => {})} onDragStart={zones.startDrag} onDragOver={(event, tab) => zones.overTab(event, tab, 'y')} onDrop={(event, tab) => zones.dropOnTab(event, tab, 'y')} />;

  return (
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
          <div key={`${tab.pane}:${tab.key}`} role='presentation' className='focus-tab' data-pane={tab.pane} data-dimmed={tabDimmed(searchMatches, tab.tab) || undefined} data-shown={(tab.pane === displayed.pane && tab.key === displayed.key) || undefined} data-drop={zones.marker(tab)} draggable={editable} onDragStart={event => zones.startDrag(event, tab)} onDragEnd={zones.endDrag} onDragOver={event => zones.overTab(event, tab)} onDrop={event => zones.dropOnTab(event, tab)}>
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
      <div className='focus-pane-actions'>{actionsRef && <div ref={actionsRef} className='focus-pane-note-actions' />}{tabList}{!singleNote && paneMenu}</div>
    </div>
  );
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

/** A tab's icon: a compilation's own, else the mark of the Focus's notebook where it has one, else a page. */
function TabIcon({ path, notebook }: { path: string; notebook?: MarkedNotebook; }) {
  if (isCompilationPath(path)) return <GalleryHorizontalEnd aria-hidden='true' />;
  return notebook && hasNotebookMark(notebook) ? <NotebookMark notebook={notebook} size='tab' /> : <FileText aria-hidden='true' />;
}

/**
 * Every tab of the pane, for a bar too narrow to show them all: it opens on the shown tab, and a row shows its tab, closes it
 * (its button or Delete) and drags to reorder, as the bar's own tabs do.
 */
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
