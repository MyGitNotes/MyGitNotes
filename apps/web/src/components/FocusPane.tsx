import React, { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { Tooltip } from './Tooltip.js';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Columns2, ListPlus, Maximize2, PanelsTopLeft, PanelTopClose, Rows2, X } from 'lucide-react';
import type { DisplayedPane } from '../lib/focus-view.js';
import { dropRefusal } from '../lib/focus-drop.js';
import { useTranslation } from '../lib/i18n/index.js';
import { BatchAddDialog } from './BatchAddDialog.js';
import { paneDimmed } from '../lib/focus-search.js';
import { usePhone } from '../lib/use-phone.js';
import { FocusTabBar } from './focus/FocusTabBar.js';
import { FocusPaneBody } from './focus/FocusPaneBody.js';
import { type FocusPaneContext, focusPaneModel } from './focus/focus-pane-model.js';
import { useFocusDropZones } from './focus/use-focus-drop-zones.js';
export type { FocusPaneContext } from './focus/focus-pane-model.js';

/** Below this width a pane whose note row is hidden cannot hold the editor's actions beside its tabs, so the buttons take a row of their own. */
const TIGHT_PANE_WIDTH = 400;

/** One pane on screen: its tab list and the displayed tab. On narrow screens it stands for several stored panes. */
export const FocusPane: React.FC<FocusPaneContext & { displayed: DisplayedPane; /** Whether the whole tree is on screen (desktop), the only case a drop on a pane's edge splits it. */ edgeDrops?: boolean; }> = ({ displayed, edgeDrops = false, ...context }) => {
  const { focus, notebookRoot, folders, renderCompilation, onZoomNote, documentPanel, searchMatches = null, notebook } = context;
  const { t } = useTranslation();
  const pane = focusPaneModel(focus, displayed);
  const { layout, active, editable, tabsOf, numberOf, shown, singleNote, hideToolbar } = pane;
  const zones = useFocusDropZones(pane, notebookRoot, edgeDrops);
  const { slot, edge } = zones;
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

  const [batchAddOpen, setBatchAddOpen] = useState(false);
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
      {...zones.sectionEvents}
    >
      <FocusTabBar pane={pane} zones={zones} notebook={notebook} searchMatches={searchMatches} paneMenu={paneMenu} actionsRef={barActions ? setActionsSlot : undefined} />
      <FocusPaneBody pane={pane} zones={zones} phone={phone} actionsSlot={barActions ? actionsSlot : undefined} loneControls={loneControls} documentPanel={documentPanel} renderCompilation={renderCompilation} />
      {batchAddOpen && focus.shown && <BatchAddDialog focus={focus} target={focus.shown} pane={displayed.pane} notebookId={focus.notebookId} notebookRoot={notebookRoot} folders={folders} onClose={() => setBatchAddOpen(false)} />}
    </section>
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
