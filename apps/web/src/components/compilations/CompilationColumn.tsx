import { ListTree, PanelLeft, PanelLeftClose, X } from 'lucide-react';
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { isOutlinePath } from '@mygitnotes/core/outline';
import type { CompilationTile } from '../../lib/board/listing.js';
import { useTranslation } from '../../lib/i18n/index.js';
import { NavTree, NavTreeRow } from '../NavTree.js';
import { DisplayIcon } from '../NestedCompilation.js';
import { Tooltip } from '../Tooltip.js';

interface CompilationColumnProps {
  path: string | null;
  tiles: CompilationTile[] | null;
  outlines: CompilationTile[] | null;
  controls: ReactNode;
  folded: boolean;
  drawer: boolean;
  open: boolean;
  query: string;
  onQuery: (query: string) => void;
  onFold: (folded: boolean) => void;
  onClose: () => void;
  onSwitch: (path: string) => void;
  targetRef: (element: HTMLDivElement | null) => void;
}

type Row = Pick<CompilationTile, 'path' | 'title' | 'display' | 'description' | 'outline'>;

/** The desktop column and tablet drawer share one tree. Only the current row hosts the display's contents. */
export function CompilationColumn({ path, tiles, outlines, controls, folded, drawer, open, query, onQuery, onFold, onClose, onSwitch, targetRef }: CompilationColumnProps) {
  const { t } = useTranslation();
  const panel = useRef<HTMLElement>(null);
  const current = useRef<HTMLDivElement>(null);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => {
    if (drawer && open) panel.current?.querySelector('input')?.focus();
  }, [drawer, open]);
  const listedRow = [...tiles ?? [], ...outlines ?? []].find(tile => tile.path === path);
  const listed = Boolean(listedRow);
  useEffect(() => {
    if (!drawer || open) current.current?.firstElementChild?.scrollIntoView?.({ block: 'nearest' });
  }, [path, listed, folded, drawer, open]);
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!drawer || event.key !== 'Escape' || event.nativeEvent.isComposing) return;
    event.stopPropagation();
    onClose();
  };
  const label = t('compilations.column');
  if (folded && !drawer) {
    return (
      <aside className='compilations-contents' data-folded='' aria-label={label}>
        <div className='browse-column-restore'>
          <Tooltip label={t('compilations.unfoldContents')}>
            <button type='button' className='ui-icon-button browse-column-toggle' aria-label={t('compilations.unfoldContents')} aria-expanded='false' onClick={() => onFold(false)}>
              <PanelLeft size={16} aria-hidden='true' />
            </button>
          </Tooltip>
          {path && <div ref={targetRef} className='compilations-contents-dots' />}
        </div>
      </aside>
    );
  }
  const row = (tile: Row) => {
    const selected = path === tile.path;
    const expanded = !collapsed.has(tile.path);
    return (
      <div key={tile.path} ref={selected ? current : undefined}>
        <NavTreeRow
          title={tile.title}
          tooltip={{ detail: tile.description }}
          icon={tile.outline ? <ListTree size={16} /> : <DisplayIcon display={tile.display} size={16} />}
          selected={selected}
          hasChildren={selected}
          isExpanded={expanded}
          expandAriaLabel={t(expanded ? 'compilations.hideContents' : 'book.showContents')}
          onToggleExpand={() => setCollapsed(previous => {
            const next = new Set(previous);
            if (expanded) next.add(tile.path);
            else next.delete(tile.path);
            return next;
          })}
          onSelect={() => selected ? onClose() : onSwitch(tile.path)}
        />
        {selected && (
          <div hidden={!expanded} className='compilation-row-contents'>
            <input className='ui-control compilations-contents-search' type='search' aria-label={t('compilations.searchContents')} placeholder={t('compilations.searchContents')} value={query} onChange={event => onQuery(event.target.value)} />
            <div ref={targetRef} className='compilations-contents-body' />
          </div>
        )}
      </div>
    );
  };
  // A direct address can load its display before the listing returns; its contents still have a home.
  const pending: Row | null = path && !listed ? { path, title: path.split('/').pop()!.replace(/\.compilation\.ya?ml$|\.outline\.md$/, ''), display: 'book', outline: isOutlinePath(path) || undefined } : null;
  // The open compilation or outline leads the tree, its contents right under the controls; the others keep their order.
  // The pending row and its listed successor share the leading slot, so the portal and its editors stay mounted.
  const currentRow: Row | null = listedRow ?? pending;
  const compilationRows = tiles?.filter(tile => tile.path !== path);
  const outlineRows = outlines?.filter(tile => tile.path !== path);
  const toggle = t(drawer ? 'book.closeContents' : 'compilations.foldContents');
  const column = (
    <aside ref={panel} className='compilations-contents' role={drawer ? 'dialog' : undefined} aria-modal={drawer || undefined} aria-label={label} onKeyDown={onKeyDown}>
      <div className='compilations-contents-head'>
        {controls}
        <Tooltip label={toggle}>
          <button type='button' className='ui-icon-button browse-column-toggle' aria-label={toggle} aria-expanded='true' onClick={drawer ? onClose : () => onFold(true)}>{drawer ? <X size={16} /> : <PanelLeftClose size={16} />}</button>
        </Tooltip>
      </div>
      <NavTree aria-label={t('compilations.tree')} className='compilations-tree'>
        {currentRow && row(currentRow)}
        {compilationRows?.map(row)}
        {Boolean(outlineRows?.length) && (
          <div role='group' aria-label={t('outline.list')}>
            <h3 className='browse-notebooks-heading'>{t('outline.list')}</h3>
            {outlineRows?.map(row)}
          </div>
        )}
      </NavTree>
    </aside>
  );
  if (!drawer) return column;
  return (
    <div className='compilations-contents-drawer' hidden={!open}>
      <div className='compilation-book-drawer-backdrop' onClick={onClose} />
      {column}
    </div>
  );
}
