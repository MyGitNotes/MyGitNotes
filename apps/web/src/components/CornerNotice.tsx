import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { useTranslation } from '../lib/i18n/index.js';
import { Button } from './Button.js';

/**
 * The status in the top right corner after a card or filing action (放進合輯, 快速卡片, a capture in a read-only
 * workspace): the message, 打開 when `onOpen` is given, and a close button.
 */
export function CornerNotice({ children, onOpen, onDismiss }: { children: ReactNode; onOpen?: () => void; onDismiss: () => void; }) {
  const { t } = useTranslation();
  return (
    <div className='fixed top-20 right-6 z-50'>
      <div role='status' className='ui-glass text-fg px-4 py-3 rounded-xl shadow-xl border border-line/80 flex items-center gap-3 text-xs'>
        <span>{children}</span>
        {onOpen && <Button size='small' onClick={onOpen}>{t('filing.open')}</Button>}
        <button type='button' aria-label={t('common.close')} onClick={onDismiss} className='text-muted hover:text-fg p-1 rounded hover:bg-fg/10 transition'>
          <X className='w-3.5 h-3.5' />
        </button>
      </div>
    </div>
  );
}
