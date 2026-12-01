import { ListTree, Zap } from 'lucide-react';
import type { ReactNode } from 'react';
import type { CompilationRow } from '@mygitnotes/core/compilation';
import { compilationRowItems } from '../../lib/compilation-content.js';
import { useLaneNotes } from '../../lib/compilation-queries.js';
import type { FolderItem, NotebookConfig } from '../../lib/types.js';
import { useCompilationAssets } from '../useCompilationItemOpen.js';
import type { CompilationTile } from '../../lib/board/listing.js';
import { formatDateYMD } from '../../lib/date-utils.js';
import { useTranslation } from '../../lib/i18n/index.js';
import { DisplayIcon } from '../NestedCompilation.js';
import { LoadingStatus } from '../LoadingStatus.js';
export type { NewCompilationView } from './CompilationControls.js';

type Scope = { notebooks: NotebookConfig[]; folders: FolderItem[]; };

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

export interface CompilationTilesProps extends Scope {
  /** The notebook's compilations that open, parsed: a dynamic one's tile counts its members from them. */
  rows: CompilationRow[];
  tiles: CompilationTile[] | null;
  /** The notebook's outlines, which open as books: listed under 大綱 after the compilations. */
  outlines?: CompilationTile[] | null;
  error: string;
  noMatch: boolean;
  controls?: ReactNode;
  onOpen: (tile: CompilationTile) => void;
}

/**
 * The 合輯 page's list: one tile per compilation of the notebook (display icon, title, description, counts, last edit),
 * newest edit first, narrowed by a search of titles and descriptions (for this visit) and by the display filter.
 */
export function CompilationTiles({ rows, notebooks, folders, tiles: shown, outlines: shownOutlines, error, noMatch, controls, onOpen }: CompilationTilesProps) {
  const { t } = useTranslation();
  const dynamic = new Map(rows.flatMap(row => row.kind === 'dynamic' ? [[row.path, row] as const] : []));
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
  return (
    <section className='compilations-list' aria-label={t('nav.compilations')}>
      {controls && (
        <header className='compilations-list-header'>
          <h2>{t('nav.compilations')}</h2>
          {controls}
        </header>
      )}
      {error && <p role='alert' className='screen-error'>{error}</p>}
      {/* 「找不到」 or 「沒有合輯」 only when no tile at all is shown, 大綱 included. */}
      {!shown ? <LoadingStatus>{t('compilations.loading')}</LoadingStatus> : !shown.length ? !shownOutlines?.length && <p className='compilations-empty'>{noMatch ? t('compilations.noMatch') : t('compilations.empty')}</p> : <ul className='compilations-tiles' aria-label={t('compilations.list')}>{shown.map(renderTile)}</ul>}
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
