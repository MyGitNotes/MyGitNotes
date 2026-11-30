import { X } from 'lucide-react';
import { useTranslation } from '../lib/i18n/index.js';
import { Button } from './Button.js';

/** What the notice shows: the prompt with 轉換 and 稍後, the conversion running, its result, or why it failed. */
export type FocusConversionState = { kind: 'ask'; count: number; } | { kind: 'running'; } | { kind: 'done'; count: number; } | { kind: 'failed'; count: number; error: string; };

/**
 * The Notes page's notice about the old Focus file: 「這個儲存庫有 N 個舊的具名 Focus……要一鍵轉換嗎？」 with 轉換 and 稍後,
 * then what the conversion did. A failure offers 轉換 again.
 */
export function FocusConversionNotice({ state, onConvert, onLater, onDismiss }: { state: FocusConversionState; onConvert: () => void; onLater: () => void; onDismiss: () => void; }) {
  const { t } = useTranslation();
  return (
    <div className='fixed top-20 right-6 z-50 max-w-md'>
      <div role='status' className='ui-glass text-fg px-4 py-3 rounded-xl shadow-xl border border-line/80 flex items-center gap-3 text-xs'>
        {state.kind === 'running' ? <span>{t('focus.convertOldRunning')}</span> : state.kind === 'done' ? <span>{t('focus.convertOldDone', { count: state.count })}</span> : (
          <>
            <span>{t('focus.convertOldPrompt', { count: state.count })}</span>
            {state.kind === 'failed' && <span role='alert'>{state.error}</span>}
            <Button size='small' variant='primary' onClick={onConvert}>{t('focus.convertOldConfirm')}</Button>
            {state.kind === 'ask' && <Button size='small' onClick={onLater}>{t('focus.convertOldLater')}</Button>}
          </>
        )}
        {state.kind !== 'ask' && state.kind !== 'running' && (
          <button type='button' aria-label={t('common.close')} onClick={onDismiss} className='text-muted hover:text-fg p-1 rounded hover:bg-fg/10 transition'>
            <X className='w-3.5 h-3.5' />
          </button>
        )}
      </div>
    </div>
  );
}
