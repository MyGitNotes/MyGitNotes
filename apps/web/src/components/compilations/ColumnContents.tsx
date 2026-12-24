import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { type CompilationRow, isCompilationPath } from '@mygitnotes/core/compilation';
import { useContentsColumn } from '../../lib/contents-column.js';
import { useContinueHere } from '../../lib/filing-actions.js';
import { useTranslation } from '../../lib/i18n/index.js';
import { useStatusLabel } from '../../lib/status-color.js';
import type { NotebookConfig } from '../../lib/types.js';
import { BookContents, type BookContentsProps } from '../BookContents.js';
import { CardComposerSlot } from '../CardComposer.js';
import { FoldedBookDots } from '../FoldedNoteDots.js';
import '../filter-chips.css';

/** The chips of a dynamic compilation's filter: what picks its members, to read and not to remove (its list ⋯ edits it). */
function SourceChips({ row, notebooks }: { row: Extract<CompilationRow, { kind: 'dynamic'; }>; notebooks: readonly NotebookConfig[]; }) {
  const { t } = useTranslation();
  const labelOf = useStatusLabel(notebooks.find(notebook => notebook.id === row.notebookId)?.statuses);
  const { source } = row;
  const root = notebooks.find(notebook => notebook.id === source.notebookId)?.root.replace(/\/$/, '');
  const folder = (path: string) => root && path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path;
  const labels = source.kind === 'tag' ? [`#${source.tag}`] : source.kind === 'folder' ? [folder(source.path)] : [...source.tags.map(tag => `#${tag}`), ...source.folders.map(folder), ...(source.status ? [labelOf(source.status)] : []), ...(source.type === 'outline' ? [t('outline.list')] : source.type === 'compilation' ? [t('sidebar.compilations')] : [])];
  if (!labels.length) return null;
  return (
    <div role='group' aria-label={t('compilations.filterChips')} className='filter-chips compilations-contents-chips'>
      {labels.map(label => (
        <span key={label} className='filter-chip filter-chip-context'>
          <span className='filter-chip-label'>{label}</span>
        </span>
      ))}
    </div>
  );
}

export interface ColumnContentsProps extends Omit<BookContentsProps, 'onJump'> {
  row: CompilationRow;
  notebooks: readonly NotebookConfig[];
  /** The list's controls (status, sort, add, the list ⋯), over the rows. */
  controls: ReactNode;
  /** Goes to the row's item in the display. */
  onJump: (anchor: string) => void;
}

/**
 * A display's list in the contents stage of the 合輯 page's sidebar: the card composer while one is open, a dynamic compilation's filter as
 * chips, the list's controls and the rows (the book contents component), narrowed by the stage's search; while the sidebar is collapsed, a
 * dot per row beside the display too. Nothing outside that page.
 */
export function ColumnContents({ row, notebooks, controls, onJump, entries, dragItems, ...contents }: ColumnContentsProps) {
  const { t } = useTranslation();
  const column = useContentsColumn();
  const here = useContinueHere();
  if (!column?.target) return null;
  // A note row's ⋯ continues its note (接續這張卡) where the open compilation takes cards: a row that may leave a custom compilation,
  // whose item is a note other than a compilation.
  const continuable = here && row.kind === 'custom' && contents.removable ? new Map([...contents.removable].filter(([, id]) => row.items.some(item => item.id === id && item.kind === 'note' && !isCompilationPath(item.path)))) : undefined;
  // A row closes the drawer it was chosen in, then the display goes to it.
  const jump = (anchor: string) => {
    column.close();
    onJump(anchor);
  };
  const query = column.query.trim().toLowerCase();
  const shown = query ? entries.filter(entry => entry.title.toLowerCase().includes(query)) : entries;
  return (
    <>
      {column.dots && createPortal(<FoldedBookDots entries={entries} active={contents.active} onJump={jump} />, column.dots)}
      {createPortal(
        <>
          <CardComposerSlot controls={column.composer} />
          {row.kind === 'dynamic' && <SourceChips row={row} notebooks={notebooks} />}
          {controls}
          {/* A search narrows the rows to read, not to reorder: the rows it hides would move with them. */}
          <BookContents {...contents} entries={shown} dragItems={query ? undefined : dragItems} addRow={contents.addRow !== false && !query} onJump={jump} continuing={continuable?.size && here ? { items: continuable, run: here.continueItem, refused: here.refused } : undefined} />
          {query && !shown.length && <p className='compilations-contents-empty'>{t('compilations.noContentsMatch')}</p>}
        </>,
        column.target,
      )}
    </>
  );
}
