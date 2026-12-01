import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { ArrowLeft, ChevronDown, PanelLeft, PanelLeftClose, X } from 'lucide-react';
import { type KeyboardEvent, useEffect, useRef } from 'react';
import type { CompilationTile } from '../../lib/board/listing.js';
import { useTranslation } from '../../lib/i18n/index.js';
import { Button } from '../Button.js';
import { DisplayIcon } from '../NestedCompilation.js';
import { Tooltip } from '../Tooltip.js';

export interface CompilationColumnProps {
  /** The open compilation's repository path and title (its file name until its tile is read). */
  path: string;
  title: string;
  /** The notebook's compilations, for the title's menu; null while they are read. */
  tiles: readonly CompilationTile[] | null;
  folded: boolean;
  /** Below desktop width: a drawer over the display, shown while `open`. */
  drawer: boolean;
  open: boolean;
  query: string;
  onQuery: (query: string) => void;
  onFold: (folded: boolean) => void;
  /** Closes the drawer. */
  onClose: () => void;
  /** ← 合輯: back to the list. */
  onList: () => void;
  /** Opens another compilation of the notebook. */
  onSwitch: (path: string) => void;
  /** The element the display puts its list into. */
  targetRef: (element: HTMLDivElement | null) => void;
}

/**
 * The 合輯 page's contents column: ← 合輯, the open compilation's title as a menu of the notebook's other compilations, a search
 * that narrows the rows for this visit, then whatever the display puts in it (its filter, list controls and rows). It folds to the left
 * edge, keeping a dot per row; below desktop width it is a drawer over the display.
 */
export function CompilationColumn({ path, title, tiles, folded, drawer, open, query, onQuery, onFold, onClose, onList, onSwitch, targetRef }: CompilationColumnProps) {
  const { t } = useTranslation();
  const panel = useRef<HTMLElement>(null);
  // An opened drawer takes the keyboard to its search; Escape closes it.
  useEffect(() => {
    if (drawer && open) panel.current?.querySelector<HTMLElement>('input')?.focus();
  }, [drawer, open]);
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!drawer || event.key !== 'Escape' || event.nativeEvent.isComposing) return;
    event.stopPropagation();
    onClose();
  };
  const label = t('compilations.contents');
  if (folded && !drawer) {
    return (
      <aside className='compilations-contents' data-folded='' aria-label={label}>
        <div className='browse-column-restore'>
          <Tooltip label={t('compilations.unfoldContents')}>
            <button type='button' className='ui-icon-button browse-column-toggle' aria-label={t('compilations.unfoldContents')} aria-expanded='false' onClick={() => onFold(false)}>
              <PanelLeft size={16} aria-hidden='true' />
            </button>
          </Tooltip>
          <div ref={targetRef} className='compilations-contents-dots' />
        </div>
      </aside>
    );
  }
  const column = (
    <aside ref={panel} className='compilations-contents' role={drawer ? 'dialog' : undefined} aria-modal={drawer || undefined} aria-label={label} onKeyDown={onKeyDown}>
      <div className='compilations-contents-head'>
        <Tooltip label={t('compilations.back')}>
          <Button type='button' size='small' className='compilations-contents-back' onClick={onList}>
            <ArrowLeft size={14} aria-hidden='true' />
            <span>{t('compilations.toList')}</span>
          </Button>
        </Tooltip>
        <DropdownMenu.Root>
          <DropdownMenu.Trigger className='ui-button compilations-contents-title' aria-label={t('compilations.switch', { title })}>
            <span>{title}</span>
            <ChevronDown size={14} aria-hidden='true' />
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content className='focus-menu compilations-contents-menu' align='start' sideOffset={4} collisionPadding={8} onEscapeKeyDown={event => event.stopPropagation()}>
              {(tiles ?? []).map(tile => (
                <DropdownMenu.Item
                  key={tile.path}
                  className={tile.path === path ? 'is-active' : undefined}
                  onSelect={() => tile.path !== path && onSwitch(tile.path)}
                >
                  <DisplayIcon display={tile.display} />
                  <span>{tile.title}</span>
                </DropdownMenu.Item>
              ))}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
        {drawer
          ? (
            <Tooltip label={t('book.closeContents')}>
              <Button type='button' size='icon' aria-label={t('book.closeContents')} onClick={onClose}>
                <X size={16} aria-hidden='true' />
              </Button>
            </Tooltip>
          )
          : (
            <Tooltip label={t('compilations.foldContents')}>
              <button type='button' className='ui-icon-button browse-column-toggle' aria-label={t('compilations.foldContents')} aria-expanded='true' onClick={() => onFold(true)}>
                <PanelLeftClose size={16} aria-hidden='true' />
              </button>
            </Tooltip>
          )}
      </div>
      <input className='ui-control compilations-contents-search' type='search' aria-label={t('compilations.searchContents')} placeholder={t('compilations.searchContents')} value={query} onChange={event => onQuery(event.target.value)} />
      <div ref={targetRef} className='compilations-contents-body' />
    </aside>
  );
  if (!drawer) return column;
  // The drawer stays mounted while closed, so the display's list keeps its place in it.
  return (
    <div className='compilations-contents-drawer' hidden={!open}>
      <div className='compilation-book-drawer-backdrop' onClick={onClose} />
      {column}
    </div>
  );
}
