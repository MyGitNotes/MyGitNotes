import { Tooltip } from './Tooltip.js';
import React from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { ChevronDown, Columns2, ListTree, PanelsTopLeft, Rows2, X } from 'lucide-react';
import { CURRENT_FOCUS } from '../lib/focus-view.js';
import type { NoteFocus } from '../lib/use-note-focus.js';
import { focusErrorMessage } from '../lib/focus-error-message.js';
import { useTranslation } from '../lib/i18n/index.js';
import { LoadingStatus } from './LoadingStatus.js';
import { LayoutIcon } from './FocusLayoutIcon.js';
import { dropRefusal } from '../lib/focus-drop.js';
import { SelectButtonGroup, SelectButtonPrimary, SelectButtonTrigger } from './SelectButton.js';
import type { FocusMenuDialog } from './focus/FocusMenuDialogs.js';

/** The Notes page's Focus switcher and Layout menu (in the header, or in the toolbar left while the header is folded away), with naming, renaming, closing a named Focus, clearing and deleting (the dialogs are `FocusMenuDialogs`). */
export const FocusControls: React.FC<{
  focus: NoteFocus;
  /** Shows a Focus (`current` or an id). */
  onShow: (key: string) => void;
  /** Clears the shown Focus, asking first when it is a named one. */
  onRequestClear: () => void;
  /** Opens a dialog of the Focus menu. */
  onDialog: (dialog: FocusMenuDialog) => void;
  onReload: () => void;
  /** Phones show the browse region or the Focus, one at a time. */
  browseToggle?: { showing: boolean; onToggle: () => void; };
  /** Whether the whole split tree is on screen (desktop), the only case a pane can be split. */
  splittable: boolean;
}> = ({ focus, onShow, onRequestClear, onDialog, onReload, browseToggle, splittable }) => {
  const { t } = useTranslation();
  const named = focus.shown && focus.shown !== CURRENT_FOCUS ? focus.focuses.find(item => item.id === focus.shown) : undefined;
  const label = named ? named.name : t('focus.current');

  return (
    <>
      {
        /* A split button: the main part shows the Default Focus (closing a named one), the chevron lists every Focus. A narrow header shows only its
          icon, so the shown Focus is named in its label and tooltip too. */
      }
      <SelectButtonGroup className='focus-switcher' active>
        <Tooltip label={named ? `${label} · ${t('focus.close')}` : label}>
          <SelectButtonPrimary aria-label={label} onClick={() => onShow(CURRENT_FOCUS)}>
            <PanelsTopLeft aria-hidden='true' />
            <span className='focus-switcher-label'>{label}</span>
          </SelectButtonPrimary>
        </Tooltip>
        <DropdownMenu.Root>
          <Tooltip label={t('focus.switch')}>
            <SelectButtonTrigger aria-label={t('focus.switch')}>
              <ChevronDown aria-hidden='true' />
            </SelectButtonTrigger>
          </Tooltip>
          <DropdownMenu.Portal>
            <DropdownMenu.Content className='focus-menu' align='end' sideOffset={4} collisionPadding={8} aria-label={t('focus.switch')} onEscapeKeyDown={event => event.stopPropagation()}>
              <DropdownMenu.RadioGroup value={focus.shown ?? ''} onValueChange={onShow}>
                <DropdownMenu.RadioItem value={CURRENT_FOCUS}>{t('focus.current')}</DropdownMenu.RadioItem>
                {focus.focuses.map(item => (
                  <DropdownMenu.RadioItem key={item.id} value={item.id}>
                    <LayoutIcon layout={item} />
                    <span>{item.name}</span>
                  </DropdownMenu.RadioItem>
                ))}
              </DropdownMenu.RadioGroup>
              {focus.loading && <LoadingStatus>{t('focus.loading')}</LoadingStatus>}
              {focus.error && (
                <>
                  <p role='alert'>{focus.error}</p>
                  <DropdownMenu.Item onSelect={onReload}>{t('focus.reload')}</DropdownMenu.Item>
                </>
              )}
              {focus.shown && <DropdownMenu.Separator />}
              {focus.shown === CURRENT_FOCUS && focus.canName && <DropdownMenu.Item onSelect={() => onDialog({ kind: 'name' })}>{t('focus.name')}</DropdownMenu.Item>}
              {named && focus.editableFocus(named.id) && (
                <>
                  <DropdownMenu.Item onSelect={() => onDialog({ kind: 'rename', id: named.id, name: named.name })}>{t('focus.rename')}</DropdownMenu.Item>
                  <DropdownMenu.Item className='focus-menu-danger' onSelect={() => onDialog({ kind: 'delete', id: named.id, name: named.name })}>{t('focus.delete')}</DropdownMenu.Item>
                </>
              )}
              {named && <DropdownMenu.Item onSelect={() => onShow(CURRENT_FOCUS)}>{t('focus.close')}</DropdownMenu.Item>}
              {focus.shown && focus.editable && <DropdownMenu.Item onSelect={onRequestClear}>{t('focus.clear')}</DropdownMenu.Item>}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </SelectButtonGroup>
      {focus.mutationError && (
        <Tooltip label={focusErrorMessage(t, focus.mutationError)}>
          <p role='alert' className='focus-mutation-error'>
            <span>{focusErrorMessage(t, focus.mutationError)}</span>
            <Tooltip label={t('focus.dismissError')}>
              <button type='button' className='ui-icon-button' aria-label={t('focus.dismissError')} onClick={focus.dismissMutationError}>
                <X aria-hidden='true' />
              </button>
            </Tooltip>
          </p>
        </Tooltip>
      )}
      {focus.layout && focus.entry && <LayoutMenu focus={focus} splittable={splittable} />}
      {focus.layout && browseToggle && (
        <Tooltip label={t(browseToggle.showing ? 'focus.showFocus' : 'focus.showBrowse')}>
          <button type='button' className='ui-icon-button' aria-pressed={browseToggle.showing} onClick={browseToggle.onToggle} aria-label={t(browseToggle.showing ? 'focus.showFocus' : 'focus.showBrowse')}>{browseToggle.showing ? <PanelsTopLeft aria-hidden='true' /> : <ListTree aria-hidden='true' />}</button>
        </Tooltip>
      )}
    </>
  );
};

/** Splits the active pane or folds every pane into one. A split is offered where the whole tree is on screen, the active pane shows a note and no limit would refuse it. */
const LayoutMenu: React.FC<{ focus: NoteFocus; splittable: boolean; }> = ({ focus, splittable }) => {
  const { t } = useTranslation();
  const layout = focus.layout!, pane = focus.entry!.activePane;
  const shows = Boolean(focus.entry!.shown[pane]);
  const fail = () => {};
  const splitItem = (edge: 'right' | 'bottom', orientation: 'horizontal' | 'vertical', label: string, icon: React.ReactNode) => {
    const refusal = splittable && shows ? dropRefusal(layout, pane, edge) : undefined;
    const reason = refusal ? t(refusal === 'pane-limit' ? 'focus.paneLimit' : refusal === 'depth-limit' ? 'focus.depthLimit' : 'focus.limit') : undefined;
    return (
      <Tooltip label={reason}>
        <DropdownMenu.Item disabled={!focus.editable || !splittable || !shows || Boolean(refusal)} onSelect={() => void focus.splitShown(pane, orientation).catch(fail)}>
          {icon}
          <span>{label}</span>
        </DropdownMenu.Item>
      </Tooltip>
    );
  };
  return (
    <DropdownMenu.Root>
      <Tooltip label={t('focus.layout')}>
        <DropdownMenu.Trigger className='ui-icon-button focus-layout-trigger' disabled={!focus.editable} aria-label={t('focus.layout')}>
          <LayoutIcon layout={layout} />
        </DropdownMenu.Trigger>
      </Tooltip>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className='focus-menu' align='end' sideOffset={4} collisionPadding={8} aria-label={t('focus.layout')} onEscapeKeyDown={event => event.stopPropagation()}>
          {splitItem('right', 'horizontal', t('focus.splitRight'), <Columns2 aria-hidden='true' />)}
          {splitItem('bottom', 'vertical', t('focus.splitDown'), <Rows2 aria-hidden='true' />)}
          <DropdownMenu.Item disabled={layout.root.kind === 'pane'} onSelect={() => void focus.mergeAll().catch(fail)}>
            <LayoutIcon layout={{ root: { kind: 'pane', id: 'merged', tabs: [] } }} />
            <span>{t('focus.mergePanes')}</span>
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
};
