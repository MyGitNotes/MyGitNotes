import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { ChevronDown, ListTree, Plus, Zap } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { CompilationRow } from '@mygitnotes/core/compilation';
import { compilationRowItems } from '../../lib/compilation-content.js';
import { useLaneNotes } from '../../lib/compilation-queries.js';
import type { FolderItem, NotebookConfig } from '../../lib/types.js';
import { useCompilationAssets } from '../useCompilationItemOpen.js';
import { type CompilationTile, showsTile } from '../../lib/board/listing.js';
import { formatDateYMD } from '../../lib/date-utils.js';
import { useTranslation } from '../../lib/i18n/index.js';
import { COMPILATIONS_SHOW, type CompilationsShow } from '../../lib/routes.js';
import { DisplayIcon } from '../NestedCompilation.js';
import { LoadingStatus } from '../LoadingStatus.js';
import { Select } from '../Select.js';
import { SelectButtonGroup, SelectButtonPrimary, SelectButtonTrigger } from '../SelectButton.js';
import { Tooltip } from '../Tooltip.js';

type Scope = { notebooks: NotebookConfig[]; folders: FolderItem[]; };
/** What 新增合輯 creates: a book (the default), a board, or a lane of small cards. */
export type NewCompilationView = 'book' | 'board' | 'small';

/** A dynamic compilation's members, counted as its display counts them: a board's cards and sections, else its items and chapters. */
function DynamicCounts({ row, board, notebooks, folders }: Scope & { row: Extract<CompilationRow, { kind: 'dynamic'; }>; board: boolean; }) {
  const lane = useLaneNotes({ ...row, study: undefined }, { all: true });
  const assets = useCompilationAssets(notebooks, row.source.kind === 'folder' ? [row.source.notebookId] : []);
  if (lane.loading || assets.loading || lane.error || assets.error) return null;
  const items = compilationRowItems(row, lane.notes, assets.assets, notebooks, folders);
  const headings = items.filter(item => item.kind === 'heading').length;
  return <Counts board={board} items={items.length - headings} chapters={headings} />;
}

function Counts({ board, items, chapters }: { board: boolean; items: number; chapters: number; }) {
  const { t } = useTranslation();
  if (board) {
    return (
      <>
        <span>{t('boards.cards', { count: String(items) })}</span>
        <span>{t('boards.sections', { count: String(chapters) })}</span>
      </>
    );
  }
  return (
    <>
      {chapters > 0 && <span>{t('compilations.chapters', { count: String(chapters) })}</span>}
      <span>{t('compilations.items', { count: String(items) })}</span>
    </>
  );
}

/** 新增合輯 ▾: the main part creates a book, the chevron offers the book, the board and the lane. */
function NewCompilationMenu({ busy, onCreate }: { busy: boolean; onCreate: (view: NewCompilationView) => void; }) {
  const { t } = useTranslation();
  const views = [['book', t('screen.book')], ['board', t('screen.board')], ['small', t('screen.lane')]] as const;
  return (
    <SelectButtonGroup className='compilations-new'>
      <SelectButtonPrimary className='ui-button-primary' aria-label={t('compilation.new')} disabled={busy} onClick={() => onCreate('book')}>
        <Plus aria-hidden='true' />
        <span>{t('compilation.new')}</span>
      </SelectButtonPrimary>
      <DropdownMenu.Root>
        <Tooltip label={t('compilations.newAs')}>
          <SelectButtonTrigger className='ui-button-primary' aria-label={t('compilations.newAs')} disabled={busy}>
            <ChevronDown aria-hidden='true' />
          </SelectButtonTrigger>
        </Tooltip>
        <DropdownMenu.Portal>
          <DropdownMenu.Content className='focus-menu' align='end' sideOffset={4} collisionPadding={8} aria-label={t('compilations.newAs')}>
            {views.map(([view, label]) => (
              <DropdownMenu.Item
                key={view}
                onSelect={() => onCreate(view)}
              >
                <DisplayIcon display={view} />
                {label}
              </DropdownMenu.Item>
            ))}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </SelectButtonGroup>
  );
}

export interface CompilationTilesProps extends Scope {
  /** The notebook's compilations that open, parsed: a dynamic one's tile counts its members from them. */
  rows: CompilationRow[];
  tiles: CompilationTile[] | null;
  /** The notebook's outlines, which open as books: listed under 大綱 after the compilations. */
  outlines?: CompilationTile[] | null;
  error: string;
  busy?: boolean;
  /** The display filter the address keeps (`show=`), and how it changes. */
  show: CompilationsShow | null;
  onShow: (show: CompilationsShow | null) => void;
  onOpen: (tile: CompilationTile) => void;
  /** 新增合輯; absent in a read-only notebook and on a phone. */
  onCreate?: (view: NewCompilationView) => void;
}

/**
 * The 合輯 page's list: one tile per compilation of the notebook (display icon, title, description, counts, last edit),
 * newest edit first, narrowed by a search of titles and descriptions (for this visit) and by the display filter.
 */
export function CompilationTiles({ rows, notebooks, folders, tiles, outlines, error, busy = false, show, onShow, onOpen, onCreate }: CompilationTilesProps) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const dynamic = new Map(rows.flatMap(row => row.kind === 'dynamic' ? [[row.path, row] as const] : []));
  const narrow = useMemo(() => {
    const words = query.trim().toLocaleLowerCase();
    return (list: CompilationTile[] | null | undefined) => list?.filter(tile => showsTile(tile, show) && (!words || `${tile.title}\n${tile.description ?? ''}`.toLocaleLowerCase().includes(words))) ?? null;
  }, [show, query]);
  const shown = useMemo(() => narrow(tiles), [narrow, tiles]);
  const shownOutlines = useMemo(() => narrow(outlines), [narrow, outlines]);
  const renderTile = (tile: CompilationTile) => (
    <li key={tile.path}>
      <button type='button' className='compilations-tile' data-compilation-tile={tile.path} data-display={tile.display} data-outline={tile.outline ? '' : undefined} onClick={() => onOpen(tile)}>
        <span className='compilations-tile-title'>
          {tile.outline ? <ListTree size={16} aria-hidden='true' /> : <DisplayIcon display={tile.display} size={16} />}
          <span>{tile.title}</span>
        </span>
        {tile.description && <span className='compilations-tile-description'>{tile.description}</span>}
        <span className='compilations-tile-meta'>
          {tile.outline ? null : tile.source
            ? (
              <span>
                <Zap size={12} aria-hidden='true' />
                {t(tile.source === 'tag' ? 'compilations.fromTag' : tile.source === 'folder' ? 'compilations.fromFolder' : 'compilations.fromFilter')}
              </span>
            )
            : <Counts board={tile.display === 'board'} items={tile.items ?? 0} chapters={tile.chapters ?? 0} />}
          {dynamic.has(tile.path) && <DynamicCounts row={dynamic.get(tile.path)!} board={tile.display === 'board'} notebooks={notebooks} folders={folders} />}
          {tile.updated > 0 && <time dateTime={new Date(tile.updated).toISOString()}>{t('boards.edited', { date: formatDateYMD(new Date(tile.updated)) })}</time>}
        </span>
      </button>
    </li>
  );
  const showLabels: Record<CompilationsShow, string> = { book: t('screen.book'), board: t('screen.board'), lane: t('screen.lane') };
  return (
    <section className='compilations-list' aria-labelledby='compilations-list-title'>
      <header className='compilations-list-header'>
        <h2 id='compilations-list-title'>{t('nav.compilations')}</h2>
        <input className='ui-control compilations-search' type='search' aria-label={t('compilations.search')} placeholder={t('compilations.search')} value={query} onChange={event => setQuery(event.target.value)} />
        <Select className='compilations-show' aria-label={t('compilations.show')} value={show ?? 'all'} onValueChange={value => onShow(value === 'all' ? null : value as CompilationsShow)} options={[{ value: 'all', label: t('compilations.showAll') }, ...COMPILATIONS_SHOW.map(value => ({ value, label: showLabels[value] }))]} />
        {onCreate && <NewCompilationMenu busy={busy} onCreate={onCreate} />}
      </header>
      {error && <p role='alert' className='screen-error'>{error}</p>}
      {/* 「找不到」 or 「沒有合輯」 only when no tile at all is shown, 大綱 included. */}
      {!shown ? <LoadingStatus>{t('compilations.loading')}</LoadingStatus> : !shown.length ? !shownOutlines?.length && <p className='compilations-empty'>{(tiles?.length || outlines?.length) && query.trim() ? t('compilations.noMatch') : t('compilations.empty')}</p> : <ul className='compilations-tiles' aria-label={t('compilations.list')}>{shown.map(renderTile)}</ul>}
      {/* Outlines read as books: listed under 大綱 once the compilations are listed. */}
      {shown && shownOutlines && shownOutlines.length > 0 && (
        <>
          <h3 className='compilations-group-title' id='compilations-outlines-title'>{t('outline.list')}</h3>
          <ul className='compilations-tiles' aria-labelledby='compilations-outlines-title'>{shownOutlines.map(renderTile)}</ul>
        </>
      )}
    </section>
  );
}
