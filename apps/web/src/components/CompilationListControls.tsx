import { Tooltip } from './Tooltip.js';
import { ChevronDown, Filter, ListOrdered, MoreHorizontal, Plus, TableOfContents } from 'lucide-react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import type { CompilationRow, CompilationSort } from '@mygitnotes/core/compilation';
import { type NotebookFacets, noteQueryStatuses } from '@mygitnotes/core/note-query';
import { type CompilationInsert, CompilationInsertContext, INSERT_END, useCompilationInsert } from '../lib/compilation-insert.js';
import { useTranslation } from '../lib/i18n/index.js';
import { useStatusLabel } from '../lib/status-color.js';
import type { NotebookConfig } from '../lib/types.js';
import { InsertMenu } from './CompilationInsert.js';
import { FilterPopover } from './ListFilterButtons.js';

/** What a compilation's list offers to change: the status it shows, a dynamic list's sort and order, adding, and arranging. */
export interface CompilationListActions {
  onStudyChange?: (study: NonNullable<CompilationRow['study']>) => void;
  onSort?: (sort: CompilationSort) => void;
  /** Opens the dialog that sets a dynamic compilation's manual order. */
  onEditOrder?: () => void;
  /** Opens the dialog that edits a dynamic compilation's filter, where the list shows that filter as chips (the 合輯 page's contents column). */
  onEditFilter?: () => void;
  /** Opens the dialog that arranges a custom compilation's items and chapters. */
  onArrange?: () => void;
  /** Opens the picker that adds items to a custom compilation. */
  onAdd?: () => void;
  /** Adds a note to a dynamic compilation's source. */
  onCreateInSource?: () => void;
}

export interface CompilationListControlsProps extends CompilationListActions {
  row: CompilationRow;
  disabled: boolean;
  readOnly?: boolean;
  notebooks: NotebookConfig[];
  facets?: Record<string, NotebookFacets>;
  /** A whiteboard shows every member where it is placed, so it has no status filter or sort, and its 「加入」 adds without the insert menu. */
  board?: boolean;
  /** Runs before a control hands the person to a dialog or to the body (a picker, a chapter's title): a drawer closes first. */
  onAction?: () => void;
}

const SORTS = [['updated:desc', 'sort.updatedDesc'], ['updated:asc', 'sort.updatedAsc'], ['created:desc', 'sort.createdDesc'], ['created:asc', 'sort.createdAsc'], ['title:asc', 'sort.titleAsc'], ['title:desc', 'sort.titleDesc'], ['status:asc', 'sort.status']] as const;

/**
 * The controls of a compilation's list, which go with the list wherever it is (the list column's header on the Notes page, the header of
 * the list drawer of a compilation in a Focus tab): the status shown, a dynamic list's sort, 「＋ 加入」 and the list's ⋯, the same chips as the
 * note list's. Nothing here while the compilation cannot be written.
 */
export function CompilationListControls({ row, disabled, readOnly, notebooks, facets, board = false, onAction, onStudyChange, onSort, onEditOrder, onEditFilter, onArrange, onAdd, onCreateInSource }: CompilationListControlsProps) {
  const { t } = useTranslation();
  const insert = useCompilationInsert();
  const labelOf = useStatusLabel(notebooks.find(notebook => notebook.id === row.notebookId)?.statuses);
  if (readOnly) return null;
  const query = row.study || { filter: 'all' as const, dueFirst: false };
  const statuses = noteQueryStatuses(notebooks, row.notebookId, Object.keys(facets?.[row.notebookId]?.statuses || {}));
  const sorted = row.kind === 'dynamic' ? `${row.sort?.field || 'title'}:${row.sort?.order || 'asc'}` : '';
  // A `metadata.<key>` sort, set in the file, has no fixed option: it gets one named by its key, so the chip shows it.
  const metadataKey = row.kind === 'dynamic' && row.sort?.field.startsWith('metadata.') ? row.sort.field.slice('metadata.'.length) : '';
  const sorts: (readonly [string, string])[] = [...SORTS.map(([value, label]) => [value, t(label)] as const), ...(row.kind === 'dynamic' && (row.manualOrder?.length || row.sort?.field === 'manual') ? [['manual:asc', t('sort.manual')] as const] : []), ...(metadataKey ? [[sorted, t(row.kind === 'dynamic' && row.sort?.order === 'desc' ? 'sort.metadataDesc' : 'sort.metadataAsc', { key: metadataKey })] as const] : [])];
  const sortLabel = sorts.find(([value]) => value === sorted)?.[1] ?? t('sort.titleAsc');
  const act = (run: (() => void) | undefined) =>
    run && (() => {
      onAction?.();
      run();
    });
  const adding = row.kind === 'custom' ? onAdd : onCreateInSource;
  const add = act(adding);
  // A board's ＋ adds without the insert menu; where it offers a card (新增卡片), its menu holds the card and that add.
  const boardMenu = board && insert?.choices.includes('card') ? insert : undefined;
  const choices: CompilationInsert | undefined = boardMenu ? { ...boardMenu, choices: ['card', ...adding ? [row.kind === 'custom' ? 'existing' as const : 'note' as const] : []], choose: (choice, at) => choice === 'card' ? boardMenu.choose(choice, at) : adding?.() } : !board && insert?.choices.length ? insert : undefined;
  // A drawer closes before an insert choice opens its picker, or puts a chapter's title field in the body; a card's composer opens at
  // the top of the list, so the drawer stays.
  const scoped = choices && onAction
    ? {
      ...choices,
      choose: (...args: Parameters<typeof choices.choose>) => {
        if (args[0] !== 'card') onAction();
        choices.choose(...args);
      },
    }
    : choices;
  const addLabel = `${t(row.kind === 'custom' ? 'screen.addItem' : 'screen.createNoteInLane')}: ${row.name}`;
  const addFace = (
    <>
      <Plus aria-hidden='true' />
      <span>{t('compilation.add')}</span>
    </>
  );
  const more = [...(row.kind === 'custom' && onArrange ? [{ key: 'arrange', label: t('compilation.arrange'), icon: <TableOfContents size={14} aria-hidden='true' />, run: act(onArrange)! }] : []), ...(row.kind === 'dynamic' && onEditOrder ? [{ key: 'order', label: t('compilation.editOrder'), icon: <ListOrdered size={14} aria-hidden='true' />, run: act(onEditOrder)! }] : []), ...(row.kind === 'dynamic' && onEditFilter ? [{ key: 'filter', label: t('compilation.editFilter'), icon: <Filter size={14} aria-hidden='true' />, run: act(onEditFilter)! }] : [])];
  return (
    <div className='compilation-list-controls' role='group' aria-label={`${t('compilation.listControls')}: ${row.name}`}>
      {!board && (
        <FilterPopover label={t('browse.statusButton', { value: query.status ? labelOf(query.status) : t('browse.statusAll') })} title={t('sidebar.status')} active={Boolean(query.status)}>
          {close => (
            <>
              {['', ...statuses].map(status => (
                <button
                  key={status}
                  type='button'
                  className='list-sort-option'
                  disabled={disabled}
                  aria-pressed={(query.status || '') === status}
                  onClick={() => {
                    onStudyChange?.({ ...query, status: status || undefined });
                    close();
                  }}
                >
                  <span>{status ? labelOf(status) : t('study.filter.all')}</span>
                </button>
              ))}
            </>
          )}
        </FilterPopover>
      )}
      {row.kind === 'dynamic' && !board && (
        <FilterPopover label={t('browse.sortButton', { value: sortLabel })} title={t('sort.select')}>
          {close => (
            <>
              {sorts.map(([value, label]) => (
                <button
                  key={value}
                  type='button'
                  className='list-sort-option'
                  disabled={disabled}
                  aria-pressed={value === sorted}
                  onClick={() => {
                    const [field, order] = value.split(':') as [CompilationSort['field'], CompilationSort['order']];
                    onSort?.({ field, order });
                    close();
                  }}
                >
                  <span>{label}</span>
                </button>
              ))}
            </>
          )}
        </FilterPopover>
      )}
      {scoped
        ? (
          <CompilationInsertContext.Provider value={scoped}>
            <InsertMenu at={INSERT_END} card>
              <button type='button' className='list-filter-button compilation-list-add' disabled={disabled} aria-label={addLabel}>
                {addFace}
                <ChevronDown aria-hidden='true' />
              </button>
            </InsertMenu>
          </CompilationInsertContext.Provider>
        )
        : add && <button type='button' className='list-filter-button compilation-list-add' disabled={disabled} aria-label={addLabel} onClick={add}>{addFace}</button>}
      {more.length > 0 && (
        <DropdownMenu.Root>
          <Tooltip label={t('compilation.listOptions')}>
            <DropdownMenu.Trigger className='ui-icon-button compilation-list-more' aria-label={`${t('compilation.listOptions')}: ${row.name}`}>
              <MoreHorizontal size={16} aria-hidden='true' />
            </DropdownMenu.Trigger>
          </Tooltip>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              className='focus-menu'
              align='end'
              sideOffset={4}
              collisionPadding={8}
              onEscapeKeyDown={event => event.stopPropagation()}
            >
              {more.map(item => (
                <DropdownMenu.Item key={item.key} disabled={disabled} onSelect={item.run}>
                  {item.icon}
                  <span>{item.label}</span>
                </DropdownMenu.Item>
              ))}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      )}
    </div>
  );
}
