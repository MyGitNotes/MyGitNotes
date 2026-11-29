import { Tooltip } from './Tooltip.js';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Copy, FolderInput, LayoutGrid, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import { useTranslation } from '../lib/i18n/index.js';

export interface CompilationActionsMenuProps {
  /** The compilation's name, which the trigger's label names. */
  name: string;
  disabled: boolean;
  /** Whether the file can be changed: edit, copy, move and delete need it. */
  writable: boolean;
  onAddToFocus?: () => void;
  onEdit: () => void;
  onCopy: () => void;
  onMove?: () => void;
  onDelete: () => void;
}

/** The compilation's ⋯: what acts on the compilation itself rather than on its list or the note in view. */
export function CompilationActionsMenu({ name, disabled, writable, onAddToFocus, onEdit, onCopy, onMove, onDelete }: CompilationActionsMenuProps) {
  const { t } = useTranslation();
  if (!writable && !onAddToFocus) return null;
  return (
    // Secondary actions share one menu so the header stays on one line in a narrow Focus pane.
    <DropdownMenu.Root>
      <Tooltip label={t('compilation.more')}>
        <DropdownMenu.Trigger className='ui-icon-button' aria-label={`${t('compilation.more')}: ${name}`}>
          <MoreHorizontal size={16} aria-hidden='true' />
        </DropdownMenu.Trigger>
      </Tooltip>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className='focus-menu' align='end' sideOffset={4} collisionPadding={8} onEscapeKeyDown={event => event.stopPropagation()}>
          {onAddToFocus && (
            <DropdownMenu.Item onSelect={onAddToFocus}>
              <LayoutGrid size={14} aria-hidden='true' />
              <span>{t('focus.addTo')}</span>
            </DropdownMenu.Item>
          )}
          {writable && (
            <>
              <DropdownMenu.Item disabled={disabled} onSelect={onEdit}>
                <Pencil size={14} aria-hidden='true' />
                <span>{t('screen.editRow')}</span>
              </DropdownMenu.Item>
              <DropdownMenu.Item disabled={disabled} onSelect={onCopy}>
                <Copy size={14} aria-hidden='true' />
                <span>{t('compilation.copy')}</span>
              </DropdownMenu.Item>
              {onMove && (
                <DropdownMenu.Item disabled={disabled} onSelect={onMove}>
                  <FolderInput size={14} aria-hidden='true' />
                  <span>{t('compilation.move')}</span>
                </DropdownMenu.Item>
              )}
              <DropdownMenu.Item disabled={disabled} onSelect={onDelete}>
                <Trash2 size={14} aria-hidden='true' />
                <span>{t('compilation.delete')}</span>
              </DropdownMenu.Item>
            </>
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
