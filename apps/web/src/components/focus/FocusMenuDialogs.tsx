import React, { useState } from 'react';
import { FocusError } from '@mygitnotes/core/focus-page';
import { CURRENT_FOCUS } from '../../lib/focus-view.js';
import type { NoteFocus } from '../../lib/use-note-focus.js';
import { useTranslation } from '../../lib/i18n/index.js';
import { Button } from '../Button.js';
import { WorkspaceDialog } from '../WorkspaceDialog.js';
import { ToCompilationDialog } from '../ConvertDialogs.js';
import type { ToCompilationAnswer } from '../../lib/focus-convert.js';

/** A dialog of the Focus menu: naming the default Focus, renaming or deleting a named one, confirming clearing a named one, or 轉成合輯 of the one shown. */
export type FocusMenuDialog = { kind: 'name'; } | { kind: 'rename'; id: string; name: string; } | { kind: 'delete'; id: string; name: string; } | { kind: 'clear'; } | { kind: 'convert'; };

/**
 * The Focus menu's dialogs, mounted once on the Notes page so the header's menu, a phone's Focus sheet and the palette
 * open the same ones.
 */
export const FocusMenuDialogs: React.FC<{
  focus: NoteFocus;
  dialog: FocusMenuDialog | null;
  onDialogChange: (dialog: FocusMenuDialog | null) => void;
  /** Shows a Focus (`current` or an id). */
  onShow: (key: string) => void;
  /** 轉成合輯 of the Focus shown, and whether the Notes filters in force can be its contents. */
  convert?: { filter: boolean; onSubmit: (answer: ToCompilationAnswer) => Promise<void>; };
}> = ({ focus, dialog, onDialogChange, onShow, convert }) => {
  const { t } = useTranslation();
  const close = () => onDialogChange(null);
  const named = focus.shown && focus.shown !== CURRENT_FOCUS ? focus.focuses.find(item => item.id === focus.shown) : undefined;
  const taken = focus.focuses.map(item => item.name);
  if (!dialog) return null;
  if (dialog.kind === 'name') {
    return (
      <FocusNameDialog
        title={t('focus.nameTitle')}
        initial=''
        taken={taken}
        onClose={close}
        onSubmit={name => {
          const id = focus.name(name);
          if (id) onShow(id);
        }}
      />
    );
  }
  if (dialog.kind === 'convert') return convert ? <ToCompilationDialog named={named?.name} filter={convert.filter} onSubmit={convert.onSubmit} onClose={close} /> : null;
  if (dialog.kind === 'rename') return <FocusNameDialog title={t('focus.renameTitle')} initial={dialog.name} taken={taken.filter(name => name !== dialog.name)} onClose={close} onSubmit={name => focus.rename(dialog.id, name)} />;
  if (dialog.kind === 'clear') {
    return (
      <WorkspaceDialog title={t('focus.clearTitle')} onClose={close}>
        <p>{t('focus.clearHint', { name: named?.name ?? t('focus.current') })}</p>
        <div className='workspace-dialog-actions'>
          <Button type='button' onClick={close}>{t('common.cancel')}</Button>
          <Button
            type='button'
            variant='danger'
            onClick={async () => {
              if (await focus.clear().catch(() => false)) close();
            }}
          >
            {t('focus.clearConfirm')}
          </Button>
        </div>
      </WorkspaceDialog>
    );
  }
  return (
    <WorkspaceDialog title={t('focus.deleteTitle')} onClose={close}>
      <p>{t('focus.deleteHint', { name: dialog.name })}</p>
      <div className='workspace-dialog-actions'>
        <Button type='button' onClick={close}>{t('common.cancel')}</Button>
        <Button
          type='button'
          variant='danger'
          onClick={async () => {
            if (!await focus.remove(dialog.id)) return;
            close();
            if (focus.shown === dialog.id) onShow(CURRENT_FOCUS);
          }}
        >
          {t('common.delete')}
        </Button>
      </div>
    </WorkspaceDialog>
  );
};

/** Names or renames a Focus; a name already used in this notebook is flagged before submitting. */
const FocusNameDialog: React.FC<{ title: string; initial: string; taken: string[]; onSubmit: (name: string) => void; onClose: () => void; }> = ({ title, initial, taken, onSubmit, onClose }) => {
  const { t } = useTranslation();
  const [name, setName] = useState(initial);
  const [error, setError] = useState('');
  const trimmed = name.trim();
  const duplicate = taken.includes(trimmed);
  return (
    <WorkspaceDialog title={title} onClose={onClose}>
      <form
        className='screen-form'
        onSubmit={event => {
          event.preventDefault();
          if (!trimmed || duplicate) return;
          try {
            onSubmit(trimmed);
            onClose();
          } catch (caught) {
            setError(caught instanceof FocusError && caught.code === 'duplicate-name' ? t('focus.duplicateName') : (caught as Error).message);
          }
        }}
      >
        <label>
          {t('focus.nameLabel')}
          <input
            className='ui-control'
            value={name}
            maxLength={100}
            required
            autoFocus
            aria-invalid={duplicate || undefined}
            aria-describedby={duplicate || error ? 'focus-name-error' : undefined}
            onChange={event => {
              setName(event.target.value);
              setError('');
            }}
          />
        </label>
        {(duplicate || error) && <p id='focus-name-error' role='alert' className='focus-name-error'>{duplicate ? t('focus.duplicateName') : error}</p>}
        <div className='workspace-dialog-actions'>
          <Button type='button' onClick={onClose}>{t('common.cancel')}</Button>
          <Button type='submit' variant='primary' disabled={!trimmed || duplicate}>{t('common.save')}</Button>
        </div>
      </form>
    </WorkspaceDialog>
  );
};
