import { useState } from 'react';
import { X } from 'lucide-react';
import type { CompilationDisplay } from '@mygitnotes/core/compilation';
import type { ConvertContents, ToCompilationAnswer, ToFocusUnavailable } from '../lib/focus-convert.js';
import { type I18nContextValue, useTranslation } from '../lib/i18n/index.js';
import type { ToFocusRequest } from '../app/useCompilationConversion.js';
import { Button } from './Button.js';
import { COMPILATION_SWITCH_VIEWS, displayLabel } from './CompilationHeader.js';
import { WorkspaceDialog } from './WorkspaceDialog.js';

/** Why 轉成 Focus is unavailable, in words. */
export function toFocusReason(t: I18nContextValue['t'], unavailable: ToFocusUnavailable): string {
  return t(unavailable === 'dynamic' ? 'convert.toFocusDynamic' : unavailable === 'tab-limit' ? 'convert.toFocusTabLimit' : 'convert.toFocusReadOnly');
}

/**
 * 轉成合輯…: for a named Focus (`named`, its name) the display it is shown in on the 合輯 page; for the default Focus also
 * the new compilation's name and what it holds, its open notes or the Notes filters in force (`filter`, offered where
 * they name one notebook). Never Focus among the displays.
 */
export function ToCompilationDialog({ named, filter, onSubmit, onClose }: { named?: string; filter: boolean; onSubmit: (answer: ToCompilationAnswer) => Promise<void>; onClose: () => void; }) {
  const { t } = useTranslation();
  const [display, setDisplay] = useState<CompilationDisplay>('book');
  const [name, setName] = useState(() => t('compilation.untitled'));
  const [contents, setContents] = useState<ConvertContents>('open');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <WorkspaceDialog title={t('convert.toCompilationTitle')} onClose={onClose}>
      <form
        className='screen-form'
        onSubmit={event => {
          event.preventDefault();
          setBusy(true);
          setError('');
          void onSubmit(named === undefined ? { display, name: name.trim(), contents } : { display }).then(onClose, (caught: unknown) => {
            setBusy(false);
            setError(caught instanceof Error ? caught.message : String(caught));
          });
        }}
      >
        {named !== undefined ? <p>{t('convert.toCompilationNamedHint', { name: named })}</p> : (
          <>
            <label>
              {t('focus.nameLabel')}
              <input className='ui-control' value={name} maxLength={100} required autoFocus disabled={busy} onChange={event => setName(event.target.value)} />
            </label>
            <fieldset disabled={busy}>
              <legend>{t('convert.contents')}</legend>
              <label>
                <input type='radio' name='convert-contents' value='open' checked={contents === 'open'} onChange={() => setContents('open')} />
                {t('convert.contentsOpen')}
              </label>
              <label>
                <input type='radio' name='convert-contents' value='filter' checked={contents === 'filter'} disabled={!filter} onChange={() => setContents('filter')} />
                {t('convert.contentsFilter')}
              </label>
              {!filter && <p className='screen-dialog-hint'>{t('convert.filterAllNotebooks')}</p>}
            </fieldset>
          </>
        )}
        <label>
          {t('screen.display')}
          <select className='ui-control' value={display} disabled={busy} onChange={event => setDisplay(event.target.value as CompilationDisplay)}>{COMPILATION_SWITCH_VIEWS.map(view => <option key={view} value={view}>{displayLabel(view, t)}</option>)}</select>
        </label>
        {error && <p role='alert' className='screen-form-error'>{error}</p>}
        <div className='workspace-dialog-actions'>
          <Button type='button' onClick={onClose}>{t('common.cancel')}</Button>
          <Button type='submit' variant='primary' disabled={busy || (named === undefined && !name.trim())}>{t('convert.confirm')}</Button>
        </div>
      </form>
    </WorkspaceDialog>
  );
}

/** 轉成 Focus: what moves where, and 轉換 or 取消; a compilation that cannot be converted shows why instead. */
export function ToFocusDialog({ request, onConfirm, onClose }: { request: ToFocusRequest; onConfirm: () => Promise<void>; onClose: () => void; }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <WorkspaceDialog title={t('convert.toFocusTitle')} onClose={onClose}>
      <p>{request.unavailable ? toFocusReason(t, request.unavailable) : t('convert.toFocusHint', { name: request.name, count: request.notes })}</p>
      {error && <p role='alert' className='screen-form-error'>{error}</p>}
      <div className='workspace-dialog-actions'>
        <Button type='button' onClick={onClose}>{t('common.cancel')}</Button>
        <Button
          type='button'
          variant='primary'
          disabled={busy || Boolean(request.unavailable)}
          onClick={() => {
            setBusy(true);
            setError('');
            void onConfirm().catch((caught: unknown) => {
              setBusy(false);
              setError(caught instanceof Error ? caught.message : String(caught));
            });
          }}
        >
          {t('convert.confirm')}
        </Button>
      </div>
    </WorkspaceDialog>
  );
}

/** 「已轉成合輯」 or 「已轉成 Focus」 with 復原, or why 復原 was refused. */
export function ConversionNotice({ kind, name, error, onUndo, onDismiss }: { kind: 'compilation' | 'focus'; name: string; error?: string; onUndo: () => void; onDismiss: () => void; }) {
  const { t } = useTranslation();
  return (
    <div className='fixed top-20 right-6 z-50'>
      <div role='status' className='ui-glass text-fg px-4 py-3 rounded-xl shadow-xl border border-line/80 flex items-center gap-3 text-xs'>
        <span>{t(kind === 'compilation' ? 'convert.toCompilationDone' : 'convert.toFocusDone', { name })}</span>
        {error ? <span role='alert'>{error}</span> : <Button size='small' onClick={onUndo}>{t('common.undo')}</Button>}
        <button type='button' aria-label={t('common.close')} onClick={onDismiss} className='text-muted hover:text-fg p-1 rounded hover:bg-fg/10 transition'>
          <X className='w-3.5 h-3.5' />
        </button>
      </div>
    </div>
  );
}
