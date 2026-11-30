import { Tooltip } from './Tooltip.js';
import React, { useState } from 'react';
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
import { focusMenu, type FocusMenuEntry, type OldFocusOffer, requestFocusClear } from '../lib/focus-menu.js';
import type { FocusLayout } from '@mygitnotes/core/focus-page';

/** The Notes page's Focus switcher and Layout menu (in the header, or in the toolbar left while the header is folded away), with naming, renaming, closing a named Focus, clearing and deleting (the dialogs are `FocusMenuDialogs`). */
export const FocusControls: React.FC<{
  focus: NoteFocus;
  /** Shows a Focus (`current` or an id). */
  onShow: (key: string) => void;
  /** Opens a dialog of the Focus menu. */
  onDialog: (dialog: FocusMenuDialog) => void;
  onReload: () => void;
  /** Phones show the browse region or the Focus, one at a time. */
  browseToggle?: { showing: boolean; onToggle: () => void; };
  /** Whether the whole split tree is on screen (desktop), the only case a pane can be split. */
  splittable: boolean;
  /** 轉換舊的具名 Focus（N）: offered while the repository's old Focus file holds named Focuses and this person may convert them. */
  oldFocuses?: OldFocusOffer;
}> = ({ focus, onShow, onDialog, onReload, browseToggle, splittable, oldFocuses }) => {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const menu = focusMenu(focus, query);
  const rename = menu.actions.rename;
  const layoutOf = (id: string) => focus.focuses.find(item => item.id === id)!;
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
        <DropdownMenu.Root onOpenChange={open => !open && setQuery('')}>
          <Tooltip label={t('focus.switch')}>
            <SelectButtonTrigger aria-label={t('focus.switch')}>
              <ChevronDown aria-hidden='true' />
            </SelectButtonTrigger>
          </Tooltip>
          <DropdownMenu.Portal>
            <DropdownMenu.Content className='focus-menu' align='end' sideOffset={4} collisionPadding={8} aria-label={t('focus.switch')} onEscapeKeyDown={event => event.stopPropagation()}>
              {menu.searchable && (
                <input
                  type='search'
                  className='ui-control focus-menu-search'
                  aria-label={t('focus.search')}
                  placeholder={t('focus.search')}
                  value={query}
                  onChange={event => setQuery(event.target.value)}
                  // The menu's typeahead and arrow keys would take the letters typed; Escape and Tab still leave the field.
                  onKeyDown={event => {
                    if (event.key !== 'Escape' && event.key !== 'Tab') event.stopPropagation();
                  }}
                />
              )}
              <DropdownMenu.RadioGroup value={focus.shown ?? ''} onValueChange={onShow}>
                <DropdownMenu.RadioItem value={CURRENT_FOCUS}>{t('focus.current')}</DropdownMenu.RadioItem>
                {menu.named.map(item => <FocusRadio key={item.id} item={item} layout={layoutOf(item.id)} />)}
                {menu.legacy.length > 0 && <DropdownMenu.Label className='focus-menu-heading'>{t('focus.legacyHeading')}</DropdownMenu.Label>}
                {menu.legacy.map(item => <FocusRadio key={item.id} item={item} layout={layoutOf(item.id)} />)}
              </DropdownMenu.RadioGroup>
              {menu.searchable && !menu.named.length && !menu.legacy.length && <p>{t('focus.noMatch')}</p>}
              {focus.loading && <LoadingStatus>{t('focus.loading')}</LoadingStatus>}
              {focus.error && (
                <>
                  <p role='alert'>{focus.error}</p>
                  <DropdownMenu.Item onSelect={onReload}>{t('focus.reload')}</DropdownMenu.Item>
                </>
              )}
              {(focus.shown || oldFocuses) && <DropdownMenu.Separator />}
              {menu.actions.name && <DropdownMenu.Item onSelect={() => onDialog({ kind: 'name' })}>{t('focus.name')}</DropdownMenu.Item>}
              {rename && (
                <>
                  <DropdownMenu.Item onSelect={() => onDialog({ kind: 'rename', ...rename })}>{t('focus.rename')}</DropdownMenu.Item>
                  <DropdownMenu.Item className='focus-menu-danger' onSelect={() => onDialog({ kind: 'delete', ...rename })}>{t('focus.delete')}</DropdownMenu.Item>
                </>
              )}
              {menu.actions.convert && <DropdownMenu.Item onSelect={() => onDialog({ kind: 'convert' })}>{t('convert.toCompilation')}</DropdownMenu.Item>}
              {menu.actions.close && <DropdownMenu.Item onSelect={() => onShow(CURRENT_FOCUS)}>{t('focus.close')}</DropdownMenu.Item>}
              {menu.actions.clear && <DropdownMenu.Item onSelect={() => requestFocusClear(focus, () => onDialog({ kind: 'clear' }))}>{t('focus.clear')}</DropdownMenu.Item>}
              {oldFocuses && <DropdownMenu.Item onSelect={oldFocuses.onConvert}>{t('focus.convertOld', { count: oldFocuses.count })}</DropdownMenu.Item>}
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

/** A named Focus in the menu: its layout, its name and how many tabs it holds. */
const FocusRadio: React.FC<{ item: FocusMenuEntry; layout: FocusLayout; }> = ({ item, layout }) => {
  const { t } = useTranslation();
  return (
    <DropdownMenu.RadioItem value={item.id}>
      <LayoutIcon layout={layout} />
      <span>{item.name}</span>
      <small className='focus-menu-count'>{t('focus.tabCount', { count: item.tabs })}</small>
    </DropdownMenu.RadioItem>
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
