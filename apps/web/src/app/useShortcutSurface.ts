import { useState } from 'react';
import type { ShortcutSurfaceMode } from '../components/KeyboardShortcuts.js';
import type { Availability, CommandSpec } from '../lib/commands/registry.js';
import { findFocusPane, focusPanes, focusTabKey } from '@mygitnotes/core/focus-page';
import { CURRENT_FOCUS } from '../lib/focus-view.js';
import { dropRefusal } from '../lib/focus-drop.js';
import type { I18nContextValue } from '../lib/i18n/index.js';
import type { useFocusPanes } from './useFocusPanes.js';
import type { useFocusNoteNavigation } from './useFocusNoteNavigation.js';
import type { FocusMenuDialog } from '../components/focus/FocusMenuDialogs.js';
import { focusMenu, requestFocusClear } from '../lib/focus-menu.js';

interface Params {
  /** Shows a Focus (`current` or an id). */
  showFocus: ReturnType<typeof useFocusPanes>['showFocus'];
  noteFocus: ReturnType<typeof useFocusPanes>['noteFocus'];
  focusDisplay: ReturnType<typeof useFocusPanes>['focusDisplay'];
  t: I18nContextValue['t'];
  /** Opens a dialog of the Focus menu: naming, renaming, deleting, confirming clearing a named Focus, or 轉成合輯. */
  openFocusDialog: (dialog: FocusMenuDialog) => void;
  focusCapacity: ReturnType<typeof useFocusPanes>['focusCapacity'];
  zoomFocusNote: ReturnType<typeof useFocusNoteNavigation>['zoomFocusNote'];
}

const available = (enabled: boolean, reason: string): Availability => enabled ? { enabled: true } : { enabled: false, reason };

export function useShortcutSurface({ noteFocus, focusDisplay, t, showFocus, openFocusDialog, zoomFocusNote, focusCapacity }: Params) {
  const [shortcutMode, setShortcutMode] = useState<ShortcutSurfaceMode | null>(null);

  // Palette commands for the displayed Focus; they act on the active pane.
  const activeFocusPane = noteFocus.entry ? focusDisplay?.panes.find(pane => pane.panes.includes(noteFocus.entry!.activePane)) : undefined;
  const cycleFocusPane = (delta: number) => {
    if (!focusDisplay || !activeFocusPane) return;
    const panes = focusDisplay.panes, target = panes[(panes.indexOf(activeFocusPane) + delta + panes.length) % panes.length];
    noteFocus.activate(target.pane);
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-focus-pane="${target.pane}"] [role="tab"][aria-selected="true"]`)?.focus());
  };
  const cycleFocusTab = (delta: number) => {
    if (!noteFocus.layout || !activeFocusPane) return;
    const tabs = activeFocusPane.panes.flatMap(pane => (findFocusPane(noteFocus.layout!, pane)?.tabs ?? []).map(tab => ({ pane, key: focusTabKey(tab) })));
    const index = tabs.findIndex(tab => tab.key === activeFocusPane.key);
    const target = tabs[(index + delta + tabs.length) % tabs.length];
    if (target) void noteFocus.show(target.pane, target.key);
  };
  const zoomablePath = activeFocusPane?.key?.startsWith('note:') ? activeFocusPane.key.slice('note:'.length) : null;
  const activePaneId = noteFocus.entry?.activePane;
  /** An empty pane of a Focus with other panes: the one Close pane can remove. */
  const emptyActivePane = Boolean(noteFocus.layout && activePaneId && focusPanes(noteFocus.layout).length > 1 && findFocusPane(noteFocus.layout, activePaneId)?.tabs.length === 0);
  /** Split right and Split down act on the active pane and need the whole tree on screen, a note in the pane and room under the limits. */
  const splitCommands = (): CommandSpec[] =>
    (['right', 'bottom'] as const).map(edge => ({
      id: edge === 'right' ? 'focus-split-right' : 'focus-split-down',
      group: 'focus',
      title: t(edge === 'right' ? 'focus.splitRight' : 'focus.splitDown'),
      description: t(edge === 'right' ? 'shortcuts.describe.focusSplitRight' : 'shortcuts.describe.focusSplitDown'),
      availability: (): Availability => {
        if (!noteFocus.editable || !noteFocus.layout || !activePaneId || !noteFocus.entry?.shown[activePaneId]) return available(false, t('shortcuts.requiresEditableFocusTab'));
        if (focusCapacity !== 'all' || focusDisplay?.panes.length !== focusPanes(noteFocus.layout).length) return available(false, t('shortcuts.requiresFullFocus'));
        const refusal = dropRefusal(noteFocus.layout, activePaneId, edge);
        return available(!refusal, t(refusal === 'depth-limit' ? 'focus.depthLimit' : refusal === 'tab-limit' ? 'focus.limit' : 'focus.paneLimit'));
      },
      run: () => {
        if (activePaneId) void noteFocus.splitShown(activePaneId, edge === 'right' ? 'horizontal' : 'vertical').catch(() => {});
      },
    }));
  // The Focus menu's entries and actions, as the header's menu and a phone's sheet offer them.
  const menu = focusMenu(noteFocus);
  const rename = menu.actions.rename;
  const showCommand = (id: string, name: string): CommandSpec => ({ id: `focus-show:${id}`, group: 'focus', title: t('focus.switchTo', { name }), description: t('shortcuts.describe.focusShow'), keywords: [t('focus.switch')], availability: () => available(noteFocus.shown !== id, t('shortcuts.focusAlreadyShown')), run: () => void showFocus(id) });
  const menuCommands: CommandSpec[] = [showCommand(CURRENT_FOCUS, t('focus.current')), ...[...menu.named, ...menu.legacy].map(entry => showCommand(entry.id, entry.name)), { id: 'focus-name', group: 'focus', title: t('focus.name'), description: t('shortcuts.describe.focusName'), availability: () => available(menu.actions.name, t('shortcuts.requiresNameableFocus')), run: () => openFocusDialog({ kind: 'name' }) }, {
    id: 'focus-rename',
    group: 'focus',
    title: t('focus.renameCommand'),
    description: t('shortcuts.describe.focusRename'),
    availability: () => available(Boolean(rename), t('shortcuts.requiresWritableNamedFocus')),
    run: () => {
      if (rename) openFocusDialog({ kind: 'rename', ...rename });
    },
  }, {
    id: 'focus-delete',
    group: 'focus',
    title: t('focus.deleteCommand'),
    description: t('shortcuts.describe.focusDelete'),
    availability: () => available(Boolean(rename), t('shortcuts.requiresWritableNamedFocus')),
    run: () => {
      if (rename) openFocusDialog({ kind: 'delete', ...rename });
    },
  }, { id: 'focus-to-compilation', group: 'focus', title: t('convert.toCompilationCommand'), description: t('shortcuts.describe.focusToCompilation'), availability: () => available(menu.actions.convert, t('shortcuts.requiresConvertibleFocus')), run: () => openFocusDialog({ kind: 'convert' }) }];
  const focusCommands: CommandSpec[] = [
    ...menuCommands,
    { id: 'focus-close', group: 'focus', title: t('focus.close'), description: t('shortcuts.describe.focusClose'), availability: () => available(Boolean(noteFocus.shown && noteFocus.shown !== CURRENT_FOCUS), t('shortcuts.requiresNamedFocus')), run: () => void showFocus(CURRENT_FOCUS) },
    { id: 'focus-clear', group: 'focus', title: t('focus.clear'), description: t('shortcuts.describe.focusClear'), availability: () => available(Boolean(noteFocus.editable && noteFocus.layout), t('shortcuts.requiresEditableFocus')), run: () => requestFocusClear(noteFocus, () => openFocusDialog({ kind: 'clear' })) },
    { id: 'focus-next-pane', group: 'focus', title: t('focus.nextPane'), description: t('shortcuts.describe.focusNextPane'), availability: () => available((focusDisplay?.panes.length ?? 0) >= 2, t('shortcuts.requiresTwoFocusPanes')), run: () => cycleFocusPane(1) },
    { id: 'focus-previous-pane', group: 'focus', title: t('focus.previousPane'), description: t('shortcuts.describe.focusPreviousPane'), availability: () => available((focusDisplay?.panes.length ?? 0) >= 2, t('shortcuts.requiresTwoFocusPanes')), run: () => cycleFocusPane(-1) },
    { id: 'focus-next-tab', group: 'focus', title: t('focus.nextTab'), description: t('shortcuts.describe.focusNextTab'), availability: () => available(Boolean(activeFocusPane), t('shortcuts.requiresFocusTab')), run: () => cycleFocusTab(1) },
    { id: 'focus-previous-tab', group: 'focus', title: t('focus.previousTab'), description: t('shortcuts.describe.focusPreviousTab'), availability: () => available(Boolean(activeFocusPane), t('shortcuts.requiresFocusTab')), run: () => cycleFocusTab(-1) },
    {
      id: 'focus-close-tab',
      group: 'focus',
      title: t('focus.closeCurrentTab'),
      description: t('shortcuts.describe.focusCloseTab'),
      availability: () => available(Boolean(noteFocus.editable && activeFocusPane?.key), t('shortcuts.requiresEditableFocusTab')),
      run: () => {
        if (activeFocusPane?.key) void noteFocus.close(activeFocusPane.key, activeFocusPane.pane).catch(() => {});
      },
    },
    {
      id: 'focus-zoom-tab',
      group: 'focus',
      title: t('focus.zoomCurrentTab'),
      description: t('shortcuts.describe.focusZoomTab'),
      availability: () => available(Boolean(zoomablePath), t('shortcuts.requiresFocusNote')),
      run: () => {
        if (zoomablePath) zoomFocusNote(zoomablePath);
      },
    },
    ...splitCommands(),
    { id: 'focus-merge-panes', group: 'focus', title: t('focus.mergePanes'), description: t('shortcuts.describe.focusMergePanes'), availability: () => available(Boolean(noteFocus.editable && noteFocus.layout && noteFocus.layout.root.kind === 'split'), t('shortcuts.requiresSplitFocus')), run: () => void noteFocus.mergeAll().catch(() => {}) },
    {
      id: 'focus-close-pane',
      group: 'focus',
      title: t('focus.closePane'),
      description: t('shortcuts.describe.focusClosePane'),
      availability: () => available(Boolean(noteFocus.editable && emptyActivePane), t('shortcuts.requiresEmptyPane')),
      run: () => {
        if (noteFocus.entry) void noteFocus.closeEmptyPane(noteFocus.entry.activePane).catch(() => {});
      },
    },
  ];

  return { focusCommands, shortcutMode, setShortcutMode };
}
