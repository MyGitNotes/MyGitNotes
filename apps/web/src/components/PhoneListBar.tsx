import { Tooltip } from './Tooltip.js';
import './note-search.css';
import './phone-notes.css';
import { type ReactNode, type Ref, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Eye, EyeOff, FolderTree, ListFilter, PanelLeft, Search, X } from 'lucide-react';
import { useTranslation } from '../lib/i18n/index.js';
import type { SortField, SortOrder } from '../lib/note-sort.js';
import type { NotebookConfig } from '../lib/types.js';
import { ViewMode } from '../lib/types.js';
import { type NoteSearchHandle, noteSortOptions, useClearOrClose } from './note-list-search.js';
import { hasNotebookMark, notebookInitial, NotebookMark } from './NotebookMark.js';
import { LoadingStatus } from './LoadingStatus.js';
import { sortFieldLabel } from './ListFilterButtons.js';
import { PhoneSheet } from './PhoneSheet.js';
import { Select } from './Select.js';
import { SidebarLinks } from './SidebarLinks.js';
import { ListKindOptions } from './ListKindOptions.js';
import type { ListKind } from '../lib/filter-controls.js';
import { useSidebarLinks } from '../lib/web-features.js';

export interface PhoneListBarProps {
  /** The Focus button, which opens the Focus menu as a sheet. */
  focusMenu?: ReactNode;
  boardTools?: ReactNode;
  notebooks: NotebookConfig[];
  selectedNotebookId: string;
  onSelectNotebook: (id: string) => void;
  notebookDisabled?: boolean;
  /** Notebooks whose repository cannot serve them; the switcher marks them. */
  unavailableNotebooks?: string[];
  /** With several repositories, the switcher lists notebooks under each repository's title. */
  notebookGroups?: { label: string; notebooks: string[]; }[];
  /** The note search, the `q` query parameter. */
  query: string;
  onQueryChange: (query: string) => void;
  filtersOpen: boolean;
  onToggleFilters: () => void;
  /** Lets the "Search note text" command reach the field, opening it first. */
  searchRef?: Ref<NoteSearchHandle>;
}

/** A phone's list screen top: the sidebar drawer, the notebook switcher, the Focus button and the note search, with 44px touch targets. */
export function PhoneListBar({ focusMenu, boardTools, notebooks, selectedNotebookId, onSelectNotebook, notebookDisabled, unavailableNotebooks = [], notebookGroups, query, onQueryChange, filtersOpen, onToggleFilters, searchRef }: PhoneListBarProps) {
  const { t } = useTranslation();
  const [opened, setSearchOpen] = useState(Boolean(query));
  const searchOpen = opened || Boolean(query);
  const searchInput = useRef<HTMLInputElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  // The same one ✕ as the desktop search: it clears a search, then closes the field.
  const { hasQuery, clearOrClose, closeLabel, onKeyDown } = useClearOrClose({
    query,
    onQueryChange: value => {
      setSearchOpen(true);
      onQueryChange(value);
    },
    open: searchOpen,
    setOpen: setSearchOpen,
    input: searchInput,
    toggle,
  });
  // The field is hidden until it is open, so the cursor goes in once the opening has rendered; a frame later is not enough when the open comes with a page change, which React may render after that frame.
  const [focusRequest, setFocusRequest] = useState(0);
  useEffect(() => {
    if (focusRequest) searchInput.current?.focus();
  }, [focusRequest]);
  useImperativeHandle(searchRef, () => ({
    focus: () => {
      setSearchOpen(true);
      setFocusRequest(request => request + 1);
    },
  }), []);
  return (
    <div className='phone-list-bar' role='group' aria-label={t('phone.listBar')}>
      <Tooltip label={t('filters.notebookPanel')}>
        <button type='button' className='ui-icon-button' aria-label={t('filters.notebookPanel')} aria-expanded={filtersOpen} aria-controls='notebook-panel' onClick={onToggleFilters}>
          <PanelLeft aria-hidden='true' />
        </button>
      </Tooltip>
      {notebooks.length > 0 && <Select className='phone-list-notebook' aria-label={t('sidebar.notebooks')} value={selectedNotebookId} tooltip={notebooks.find(nb => nb.id === selectedNotebookId)?.title} disabled={notebookDisabled} onValueChange={onSelectNotebook} groups={notebookGroups?.map(group => ({ label: group.label, values: group.notebooks }))} options={notebooks.map(nb => ({ value: nb.id, label: unavailableNotebooks.includes(nb.id) ? `${nb.title} · ${t('notebook.unavailable')}` : nb.title, leading: hasNotebookMark(nb) ? <NotebookMark notebook={nb} size='tab' className='select-option-mark' /> : <span aria-hidden='true' className='phone-notebook-initial'>{notebookInitial(nb.title)}</span> }))} />}
      {boardTools}
      {focusMenu}
      <button
        ref={toggle}
        type='button'
        tabIndex={searchOpen ? -1 : undefined}
        className='ui-icon-button note-search-toggle'
        aria-label={t('header.searchPlaceholder')}
        aria-expanded={searchOpen}
        aria-controls='note-toolbar-search'
        data-active={query.trim() ? true : undefined}
        onClick={() => {
          setSearchOpen(true);
          setFocusRequest(request => request + 1);
        }}
      >
        <Search aria-hidden='true' />
      </button>
      <div id='note-toolbar-search' className='note-toolbar-search' role='search' data-open={searchOpen || undefined} data-query={hasQuery || undefined} onKeyDown={onKeyDown}>
        <label className='note-search-field'>
          <Search size={15} aria-hidden='true' />
          <input ref={searchInput} className='note-search-input' type='search' aria-label={t('header.searchPlaceholder')} placeholder={t('header.searchPlaceholder')} value={query} onChange={event => onQueryChange(event.target.value)} />
        </label>
        <Tooltip label={closeLabel}>
          <button type='button' className='ui-icon-button note-search-close' aria-label={closeLabel} onClick={clearOrClose}>
            <X size={16} aria-hidden='true' />
          </button>
        </Tooltip>
      </div>
    </div>
  );
}

export function PhoneListSummary({ count, searching, sortField, onFilter }: { count: number | null; searching: boolean; sortField: SortField; onFilter: () => void; }) {
  const { t } = useTranslation();
  const countLabel = searching ? count === 1 ? 'phone.match' : 'phone.matches' : count === 1 ? 'folder.noteCount' : 'folder.notesCount';
  return (
    <>
      <span className='phone-browse-count' aria-live='polite'>{count === null ? <LoadingStatus as='span'>{t('notes.countsLoading')}</LoadingStatus> : t(countLabel, { count })} {' · '}{t('phone.sortBy', { field: sortFieldLabel(sortField, t) })}</span>
      <button type='button' className='phone-browse-filter' aria-haspopup='dialog' onClick={onFilter}>
        <ListFilter aria-hidden='true' />
        {t('filters.title')}
      </button>
    </>
  );
}

export interface PhoneFilterSheetProps {
  onClose: () => void;
  sortField: SortField;
  sortOrder: SortOrder;
  onSortChange: (field: SortField, order: SortOrder) => void;
  /** Frontmatter fields (`metadata.<key>`) the sort menu offers besides the built-in ones. */
  metadataSortFields?: readonly string[];
  viewMode: ViewMode;
  setViewMode: (mode: ViewMode) => void;
  showHidden: boolean;
  hiddenNoteCount: number | null;
  onShowHiddenChange: (value: boolean) => void;
  /** Present while the list spans subfolders, where it can be grouped by folder. */
  groupByFolder?: { value: boolean; onChange: (value: boolean) => void; };
  /** What the list lists: notes, outlines or every kind. */
  kind?: { value: ListKind; onChange: (kind: ListKind) => void; };
  /** The filter sections: status and tags. */
  children: ReactNode;
}

/** The list screen's filter sheet: how the notes are shown and ordered, then the filter sections the sidebar offers, then an edition's sidebar links. */
export function PhoneFilterSheet({ onClose, sortField, sortOrder, onSortChange, metadataSortFields, viewMode, setViewMode, showHidden, hiddenNoteCount, onShowHiddenChange, groupByFolder, kind, children }: PhoneFilterSheetProps) {
  const { t } = useTranslation();
  const sortOptions = noteSortOptions(t, metadataSortFields);
  const links = useSidebarLinks();
  return (
    <PhoneSheet title={t('phone.filterTitle')} onClose={onClose} className='phone-filter-sheet'>
      <section className='phone-sheet-section' aria-label={t('phone.display')}>
        <div className='phone-sheet-field'>
          <span>{t('filters.noteView')}</span>
          <Select aria-label={t('filters.noteView')} value={viewMode} onValueChange={value => setViewMode(value as ViewMode)} options={[{ value: 'flat', label: t('view.flat') }, { value: 'list', label: t('layout.list') }, { value: 'kanban', label: t('layout.kanban') }]} />
        </div>
        {viewMode !== 'kanban' && (
          <div className='phone-sheet-field'>
            <span>{t('sort.select')}</span>
            <Select
              aria-label={t('sort.select')}
              value={`${sortField}:${sortOrder}`}
              onValueChange={value => {
                const [field, order] = value.split(':') as [SortField, SortOrder];
                onSortChange(field, order);
              }}
              options={sortOptions}
            />
          </div>
        )}
        {kind && <ListKindOptions kind={kind.value} onChange={kind.onChange} className='phone-sheet-field list-display-kind' />}
        <button type='button' className='phone-sheet-item' aria-pressed={showHidden} onClick={() => onShowHiddenChange(!showHidden)}>
          {showHidden ? <Eye aria-hidden='true' /> : <EyeOff aria-hidden='true' />}
          <span>{t('filters.hidden')}{' ('}{hiddenNoteCount ?? '—'})</span>
        </button>
        {groupByFolder && (
          <button type='button' className='phone-sheet-item' aria-pressed={groupByFolder.value} onClick={() => groupByFolder.onChange(!groupByFolder.value)}>
            <FolderTree aria-hidden='true' />
            <span>{t('view.groupByFolder')}</span>
          </button>
        )}
      </section>
      <section className='phone-sheet-section phone-filter-sections'>{children}</section>
      {links.length > 0 && <SidebarLinks links={links} variant='sheet' onNavigate={onClose} />}
    </PhoneSheet>
  );
}
