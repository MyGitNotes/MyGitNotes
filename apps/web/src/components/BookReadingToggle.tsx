import { Tooltip } from './Tooltip.js';
import { BookOpen, ScrollText } from 'lucide-react';
import type { BookReadingMode } from '../lib/book-reading.js';
import { useTranslation } from '../lib/i18n/index.js';

const MODES = [{ value: 'continuous', icon: ScrollText }, { value: 'paged', icon: BookOpen }] as const;

/**
 * Continuous or paged reading, as icon buttons beside the note editor's own modes in the book's toolbar: the names are the
 * tooltips and the buttons' labels. The choice belongs to this device, not to the compilation.
 */
export function BookReadingToggle({ mode, onChange }: { mode: BookReadingMode; onChange: (mode: BookReadingMode) => void; }) {
  const { t } = useTranslation();
  return (
    <div className='note-mode-group compilation-book-modes' role='group' aria-label={t('book.readingMode')}>
      {MODES.map(({ value, icon: Icon }) => {
        const name = t(`book.mode.${value}`);
        return (
          <Tooltip key={value} label={name}>
            <button type='button' className='ui-icon-button toolbar-icon-button editor-mode-action' data-reading-mode={value} aria-pressed={mode === value} aria-label={name} onClick={() => onChange(value)}>
              <Icon aria-hidden='true' />
            </button>
          </Tooltip>
        );
      })}
    </div>
  );
}
