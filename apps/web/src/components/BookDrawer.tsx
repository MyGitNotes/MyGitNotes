import { Tooltip } from './Tooltip.js';
import { type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type Ref, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useDndContext } from '@dnd-kit/core';
import { List, X } from 'lucide-react';
import { useContentsColumn } from '../lib/contents-column.js';
import { useTranslation } from '../lib/i18n/index.js';
import { BookContents, type BookContentsProps } from './BookContents.js';
import { Button } from './Button.js';
import { CardComposerSlot } from './CardComposer.js';

const FOCUSABLE = 'button:not(:disabled),a[href],[tabindex]:not([tabindex="-1"])';

/** A book's list is its 目錄 (contents); a lane's or a board's is its 清單. */
export type ListKind = 'contents' | 'list';

export interface BookDrawerProps extends Omit<BookContentsProps, 'onJump'> {
  /** The element the drawer opens over: the compilation itself, so it covers the compilation and not the page. */
  container: HTMLElement;
  /** Choosing an entry closes the drawer for the jump, which then moves focus itself. */
  onJump: (anchor: string) => void;
  /** Closes the drawer and returns focus to the button that opened it. */
  onClose: () => void;
  kind?: ListKind;
  /** The compilation's name and item count, which the drawer's header shows as the list column's does. */
  title?: string;
  count?: number;
  /** The list's controls, under the header. */
  controls?: ReactNode;
}

/**
 * The button that opens a compilation's list where the list column does not show it: 目錄 for a book, 清單 for a lane or a board. On the
 * 合輯 page the list is in its contents column: none while the column stands beside the display, and below desktop width the button
 * opens the column's drawer instead of the display's own.
 */
export function ListButton({ kind, expanded, popup = true, compact = false, className = '', buttonRef, onClick }: { kind: ListKind; expanded: boolean; /** False where the button puts the list back in the list column rather than opening a drawer. */ popup?: boolean; /** An icon button, as the title row's buttons are; a phone's book bar keeps the word. */ compact?: boolean; className?: string; buttonRef?: Ref<HTMLButtonElement>; onClick: () => void; }) {
  const { t } = useTranslation();
  const column = useContentsColumn();
  if (column && !column.drawer) return null;
  const open = column ? column.show : onClick;
  const label = t(kind === 'contents' ? 'book.showContents' : 'compilation.showList');
  return (
    <Tooltip label={label}>
      <Button ref={buttonRef} type='button' size={compact ? 'icon' : 'default'} className={`compilation-list-button ${className}`} aria-label={label} aria-haspopup={popup ? 'dialog' : undefined} aria-expanded={column ? column.open : expanded} onClick={open}>
        <List size={compact ? 16 : 14} aria-hidden='true' />
        {!compact && <span>{t(kind === 'contents' ? 'book.contents' : 'compilation.list')}</span>}
      </Button>
    </Tooltip>
  );
}

/**
 * The list over a compilation that has no room for it beside it: a dialog headed with the compilation's name, its count and a close button,
 * then the list's controls, then the list. Escape, that button or a click outside closes it.
 */
export function BookDrawer({ container, onClose, kind = 'contents', title, count, controls, ...contents }: BookDrawerProps) {
  const { t } = useTranslation();
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  const { active } = useDndContext();
  const dragging = useRef(false);
  /* eslint-disable react/refs -- Keep the current callback and drag state for the imperative Escape listener. */
  close.current = onClose;
  dragging.current = Boolean(active);
  /* eslint-enable react/refs */
  useEffect(() => {
    panel.current?.querySelector<HTMLElement>('.compilation-book-drawer-close')?.focus();
    // Capture phase, so the drawer takes this Escape before the compilation behind it can.
    const onKeyDown = (event: KeyboardEvent) => {
      // The card composer takes its own Escape: it asks before typed text would be lost.
      if (event.key !== 'Escape' || event.isComposing || dragging.current || (event.target instanceof Element && event.target.closest('[data-card-composer]'))) return;
      event.preventDefault();
      event.stopPropagation();
      close.current();
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, []);
  // Tab stays inside the drawer while it is open.
  const trap = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Tab') return;
    const focusable = [...(panel.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])];
    if (!focusable.length) return;
    const first = focusable[0], last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };
  const closeLabel = t(kind === 'contents' ? 'book.closeContents' : 'compilation.closeList');
  return createPortal(
    <div className='compilation-book-drawer' onKeyDown={trap}>
      <div className='compilation-book-drawer-backdrop' data-testid='book-drawer-backdrop' onClick={onClose} />
      <div ref={panel} role='dialog' aria-modal='true' aria-label={t(kind === 'contents' ? 'book.contents' : 'compilation.list')} className='compilation-book-drawer-panel'>
        <div className='compilation-book-drawer-header'>
          {title !== undefined && (
            <h2 className='compilation-book-drawer-title'>
              <span>{title}</span>
              {count !== undefined && <small>{t('compilation.itemCount', { count })}</small>}
            </h2>
          )}
          <Tooltip label={closeLabel}>
            <Button type='button' size='icon' className='compilation-book-drawer-close' aria-label={closeLabel} onClick={onClose}>
              <X size={16} aria-hidden='true' />
            </Button>
          </Tooltip>
        </div>
        <CardComposerSlot />
        {controls}
        <BookContents {...contents} />
      </div>
    </div>,
    container,
  );
}
