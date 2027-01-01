import { BookOpen, ChevronLeft, ListTree, X } from 'lucide-react';
import { type KeyboardEvent, type ReactNode, useEffect, useLayoutEffect, useRef } from 'react';
import type { CompilationColumns } from '../../app/useCompilationColumns.js';
import type { CompilationStage } from '../../lib/compilation-columns.js';
import type { CompilationTile } from '../../lib/board/listing.js';
import { useTranslation } from '../../lib/i18n/index.js';
import { bindingsFor, keymapEntry } from '../../lib/keyboard/keymap.js';
import { formatKeys } from '../../lib/keyboard/keys.js';
import { keyEnvironment } from '../../lib/keyboard/platform.js';
import { NavTree, NavTreeRow } from '../NavTree.js';
import { DisplayIcon } from '../NestedCompilation.js';
import { NotebookRows, type NotebookRowsProps } from '../NotebookColumn.js';
import { hasNotebookMark, NotebookMark } from '../NotebookMark.js';
import { Tooltip } from '../Tooltip.js';

export const COMPILATION_SIDEBAR_ID = 'compilation-sidebar';

/** The notebooks the first stage lists, and how one is chosen. */
export type ColumnNotebooks = Pick<NotebookRowsProps, 'notebooks' | 'groups' | 'unavailableNotebooks' | 'selectedNotebookId' | 'onSelectNotebook' | 'switchDisabled'>;

interface CompilationColumnProps {
  switcher: ColumnNotebooks;
  /** The open notebook's own row was chosen: the overview of its compilations. */
  onOverview: () => void;
  /** The open notebook's repository cannot serve it: its row says so and nothing unfolds under it. */
  unavailable?: boolean;
  path: string | null;
  tiles: CompilationTile[] | null;
  outlines: CompilationTile[] | null;
  /** The compilation search, the display filter and 新增合輯. */
  controls?: ReactNode;
  columns: CompilationColumns;
  /** The search over the open compilation's contents. */
  query: string;
  onQuery: (query: string) => void;
  onOpen: (path: string) => void;
  /** Where the open compilation's display puts its list. */
  targetRef: (element: HTMLDivElement | null) => void;
}

/** The second stage's header: back to the compilations, naming the open one. The name is cut short, so the tooltip carries it whole, on several lines if it must. */
function BackButton({ name, onBack }: { name: string; onBack: () => void; }) {
  const { t } = useTranslation();
  const [keys] = bindingsFor(keymapEntry('browse.switchStage'), keyEnvironment);
  return (
    <Tooltip label={<span className='compilations-full-title'>{name}</span>} detail={keys && formatKeys(keys, keyEnvironment).join(' ')}>
      <button type='button' className='browse-list-back' data-stage-back='' aria-label={t('compilations.backToList', { title: name })} onClick={onBack}>
        <ChevronLeft size={16} aria-hidden='true' />
        <span className='compilations-contents-title'>{name}</span>
      </button>
    </Tooltip>
  );
}

/**
 * The 合輯 page's sidebar, and the same tree as a drawer below desktop width. It shows one stage at a time: every notebook, as the Notes page's
 * sidebar lists them, with the open one unfolded into its compilations, or over them the open compilation's contents, which its display fills. A stage that does not show stays laid out, so the contents keep their scroll
 * and the display its list, but out of reach.
 */
export function CompilationColumn({ switcher, onOverview, unavailable = false, path, tiles, outlines, controls, columns, query, onQuery, onOpen, targetRef }: CompilationColumnProps) {
  const { t } = useTranslation();
  const { drawer, drawerOpen, collapsed, stage, showStage, closeDrawer, foldedNotebook, toggleNotebook, listScroll, keepListScroll } = columns;
  const notebook = switcher.notebooks.find(candidate => candidate.id === switcher.selectedNotebookId);
  const expanded = foldedNotebook !== switcher.selectedNotebookId;
  // Nothing to unfold, so no chevron.
  const empty = tiles?.length === 0 && outlines?.length === 0;
  const panel = useRef<HTMLElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const listed = [...tiles ?? [], ...outlines ?? []].find(tile => tile.path === path);
  // A direct address can load its display before the listing returns: the contents are named by the file until then.
  const title = listed?.title ?? path?.split('/').pop()!.replace(/\.compilation\.ya?ml$|\.outline\.md$/, '');
  useEffect(() => {
    // Opened to ask about a card being written, it leaves the focus on the question.
    if (drawerOpen && !panel.current?.querySelector('[role="alertdialog"]')) panel.current?.querySelector<HTMLElement>('.compilations-stage:not([inert]) input')?.focus();
  }, [drawerOpen]);
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = listScroll.current;
  }, [listScroll]);
  // The list alone scrolls to the open row: scrolling it into view would also move the sidebar while it is narrowed to nothing.
  useLayoutEffect(() => {
    const scroller = list.current, row = scroller?.querySelector('.nav-tree-entry[aria-current]');
    if (!scroller || !row || row.closest('[hidden]')) return;
    const bounds = scroller.getBoundingClientRect(), box = row.getBoundingClientRect();
    if (box.top < bounds.top) scroller.scrollTop -= bounds.top - box.top;
    else if (box.bottom > bounds.bottom) scroller.scrollTop += box.bottom - bounds.bottom;
  }, [path, listed?.path, stage, drawerOpen]);
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!drawer || event.key !== 'Escape' || event.nativeEvent.isComposing) return;
    event.stopPropagation();
    closeDrawer();
  };
  const row = (tile: CompilationTile) => <NavTreeRow key={tile.path} title={tile.title} tooltip={{ detail: tile.description }} icon={tile.outline ? <ListTree size={16} /> : <DisplayIcon display={tile.display} size={16} />} selected={path === tile.path} onSelect={() => onOpen(tile.path)} />;
  const close = drawer && (
    <Tooltip label={t('book.closeContents')}>
      <button type='button' className='ui-icon-button compilations-drawer-close' aria-label={t('book.closeContents')} onClick={closeDrawer}>
        <X size={16} aria-hidden='true' />
      </button>
    </Tooltip>
  );
  const reach = (own: CompilationStage) => stage === own ? {} : { inert: '' };
  const current = notebook && (
    <section className='sidebar-notebook-group' data-selected>
      <NavTreeRow hasChildren={!unavailable && !empty} isExpanded={expanded} onToggleExpand={() => toggleNotebook(notebook.id)} icon={hasNotebookMark(notebook) ? <NotebookMark notebook={notebook} size='row' /> : <BookOpen size={16} />} title={unavailable ? `${notebook.title} · ${t('notebook.unavailable')}` : notebook.title} selected={!path} onSelect={onOverview} tooltip={{}} />
      {!unavailable && (
        <div id={`notebook-compilations-${notebook.id}`} hidden={!expanded} className='sidebar-notebook-folders'>
          <NavTree aria-label={t('compilations.tree')}>
            {tiles?.map(row)}
            {Boolean(outlines?.length) && (
              <div role='group' aria-label={t('outline.list')}>
                <h3 className='browse-notebooks-heading'>{t('outline.list')}</h3>
                {outlines?.map(row)}
              </div>
            )}
          </NavTree>
        </div>
      )}
    </section>
  );
  return (
    <>
      {drawerOpen && <div className='compilation-book-drawer-backdrop compilations-drawer-backdrop' onClick={closeDrawer} />}
      <aside ref={panel} id={COMPILATION_SIDEBAR_ID} className='browse-column browse-column-sidebar compilations-sidebar' role={drawer ? 'dialog' : undefined} aria-modal={drawer || undefined} aria-label={t('compilations.column')} hidden={drawer && !drawerOpen} {...(collapsed ? { inert: '' } : {})} onKeyDown={onKeyDown}>
        <div className='compilations-stage' data-list-stage='' {...reach('list')}>
          {controls && <div className='compilations-list-head'>{controls} {close}</div>}
          <div ref={list} className='compilations-list-scroll' onScroll={event => keepListScroll(event.currentTarget.scrollTop)}>
            <NotebookRows columnId={COMPILATION_SIDEBAR_ID} {...switcher} current={current} />
          </div>
        </div>
        {path && (
          <div className='compilations-stage' data-contents-stage='' {...reach('contents')}>
            <header className='compilations-contents-head'>
              <h2 className='browse-list-heading'>
                <BackButton name={title!} onBack={() => showStage('list')} />
              </h2>
              {listed?.items !== undefined && <span className='browse-list-count'>{t(listed.display === 'board' ? 'boards.cards' : 'compilations.items', { count: String(listed.items) })}</span>}
              {close}
            </header>
            <input className='ui-control compilations-contents-search' type='search' aria-label={t('compilations.searchContents')} placeholder={t('compilations.searchContents')} value={query} onChange={event => onQuery(event.target.value)} />
            <div ref={targetRef} className='compilations-contents-body' />
          </div>
        )}
      </aside>
    </>
  );
}
