import { useState } from 'react';
import { PanelsTopLeft } from 'lucide-react';
import { CURRENT_FOCUS } from '../../lib/focus-view.js';
import { focusMenu, type FocusMenuEntry, type OldFocusOffer, requestFocusClear } from '../../lib/focus-menu.js';
import { useTranslation } from '../../lib/i18n/index.js';
import type { NoteFocus } from '../../lib/use-note-focus.js';
import { LoadingStatus } from '../LoadingStatus.js';
import { PhoneSheet } from '../PhoneSheet.js';
import { Tooltip } from '../Tooltip.js';
import type { FocusMenuDialog } from './FocusMenuDialogs.js';

/**
 * A phone's Focus menu: the list screen's Focus button, which opens the header's Focus menu as a sheet: the same
 * Focuses (the default, the named ones, the old file's under their heading) and the same actions, the dialogs being the
 * page's `FocusMenuDialogs`.
 */
export function PhoneFocusMenu({ focus, onShow, onDialog, oldFocuses }: { focus: NoteFocus; onShow: (key: string) => void; onDialog: (dialog: FocusMenuDialog) => void; oldFocuses?: OldFocusOffer; }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const menu = focusMenu(focus, query);
  const close = () => {
    setOpen(false);
    setQuery('');
  };
  /** Closes the sheet, then runs what the person picked. */
  const pick = (action: () => void) => () => {
    close();
    action();
  };
  const rename = menu.actions.rename;
  const radio = (key: string, label: string, entry?: FocusMenuEntry) => (
    <button key={key} type='button' role='radio' aria-checked={focus.shown === key} className='phone-sheet-item' onClick={pick(() => onShow(key))}>
      <span>{label}</span>
      {entry && <small className='phone-focus-count'>{t('focus.tabCount', { count: entry.tabs })}</small>}
    </button>
  );
  return (
    <>
      <Tooltip label={t('focus.switch')}>
        <button type='button' className='ui-icon-button' aria-label={t('focus.switch')} aria-haspopup='dialog' aria-expanded={open} onClick={() => setOpen(true)}>
          <PanelsTopLeft aria-hidden='true' />
        </button>
      </Tooltip>
      {open && (
        <PhoneSheet title={t('focus.switch')} onClose={close} className='phone-focus-sheet'>
          {menu.searchable && <input type='search' className='ui-control' aria-label={t('focus.search')} placeholder={t('focus.search')} value={query} onChange={event => setQuery(event.target.value)} />}
          <div className='phone-sheet-section phone-sheet-list' role='radiogroup' aria-label={t('focus.switch')}>{radio(CURRENT_FOCUS, t('focus.current'))} {menu.named.map(entry => radio(entry.id, entry.name, entry))} {menu.legacy.length > 0 && <h3 className='phone-focus-heading'>{t('focus.legacyHeading')}</h3>} {menu.legacy.map(entry => radio(entry.id, entry.name, entry))} {menu.searchable && !menu.named.length && !menu.legacy.length && <p>{t('focus.noMatch')}</p>}</div>
          {focus.loading && <LoadingStatus>{t('focus.loading')}</LoadingStatus>}
          {focus.error && <p role='alert'>{focus.error}</p>}
          <div className='phone-sheet-section phone-sheet-list'>{menu.actions.name && <button type='button' className='phone-sheet-item' onClick={pick(() => onDialog({ kind: 'name' }))}>{t('focus.name')}</button>} {rename && <button type='button' className='phone-sheet-item' onClick={pick(() => onDialog({ kind: 'rename', ...rename }))}>{t('focus.rename')}</button>} {rename && <button type='button' className='phone-sheet-item' onClick={pick(() => onDialog({ kind: 'delete', ...rename }))}>{t('focus.delete')}</button>} {menu.actions.convert && <button type='button' className='phone-sheet-item' onClick={pick(() => onDialog({ kind: 'convert' }))}>{t('convert.toCompilation')}</button>} {menu.actions.close && <button type='button' className='phone-sheet-item' onClick={pick(() => onShow(CURRENT_FOCUS))}>{t('focus.close')}</button>} {menu.actions.clear && <button type='button' className='phone-sheet-item' onClick={pick(() => requestFocusClear(focus, () => onDialog({ kind: 'clear' })))}>{t('focus.clear')}</button>} {oldFocuses && <button type='button' className='phone-sheet-item' onClick={pick(oldFocuses.onConvert)}>{t('focus.convertOld', { count: oldFocuses.count })}</button>}</div>
        </PhoneSheet>
      )}
    </>
  );
}
