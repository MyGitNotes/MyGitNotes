import { type MouseEvent, type ReactNode, type Ref, useImperativeHandle, useRef } from 'react';
import { BookOpen, Search, X } from 'lucide-react';
import type { NotebookConfig } from '../lib/types.js';
import { useTranslation } from '../lib/i18n/index.js';
import { useSidebarLinks } from '../lib/web-features.js';
import { bindingsFor, keymapEntry } from '../lib/keyboard/keymap.js';
import { ariaKeyShortcuts, formatKeys } from '../lib/keyboard/keys.js';
import { keyEnvironment } from '../lib/keyboard/platform.js';
import { NavTree } from './NavTree.js';
import { hasNotebookMark, NotebookMark } from './NotebookMark.js';
import { SidebarLinks } from './SidebarLinks.js';
import type { NoteSearchHandle } from './note-list-search.js';
import { Tooltip } from './Tooltip.js';

/** Notebooks under a repository's title, when the workspace has several repositories. */
export interface NotebookGroup {
  label: string;
  notebooks: string[];
}

export interface NotebookRowsProps {
  /** The sidebar's element, which names the notebook groups' headings. */
  columnId: string;
  notebooks: NotebookConfig[];
  groups?: NotebookGroup[];
  /** Notebooks whose repository cannot serve them; their rows say so. */
  unavailableNotebooks?: string[];
  selectedNotebookId: string;
  onSelectNotebook: (id: string) => void;
  /** A notebook's row was chosen; the open notebook's own rows report through `current`. */
  onChoose?: () => void;
  switchDisabled?: boolean;
  /** Notes per notebook, once the counts arrive. */
  counts?: Record<string, number>;
  /** The open notebook's row and what unfolds under it, in its place among the notebooks. */
  current: ReactNode;
  /** A notebook's context menu (its row), where the page offers 「外觀…」. */
  onNotebookContextMenu?: (event: MouseEvent<HTMLElement>, notebookId: string) => void;
}

export interface NotebookColumnProps extends NotebookRowsProps {
  /** The note list covers the notebooks: they stay mounted, out of reach. The search above them stays. */
  foldersHidden?: boolean;
  /** The note search, the `q` query parameter. */
  query: string;
  onQueryChange: (query: string) => void;
  searchRef?: Ref<NoteSearchHandle>;
}

/** The notebooks in the order to show them: under each repository's title where there are several, else one untitled group. */
function grouped(notebooks: NotebookConfig[], groups: NotebookGroup[] | undefined): { label?: string; notebooks: NotebookConfig[]; }[] {
  if (!groups?.length) return [{ notebooks }];
  return groups.map(group => ({ label: group.label, notebooks: group.notebooks.flatMap(id => notebooks.filter(nb => nb.id === id)) })).filter(group => group.notebooks.length > 0);
}

/** Every notebook, one click to switch, under each repository's title where there are several, with the open one in its place. */
export function NotebookRows({ columnId, notebooks, groups, unavailableNotebooks = [], selectedNotebookId, onSelectNotebook, onChoose, switchDisabled = false, counts, current, onNotebookContextMenu }: NotebookRowsProps): JSX.Element {
  const { t } = useTranslation();
  const titleOf = (nb: NotebookConfig) => unavailableNotebooks.includes(nb.id) ? `${nb.title} · ${t('notebook.unavailable')}` : nb.title;
  return (
    <NavTree aria-label={t('sidebar.notebooks')} className='browse-notebooks'>
      {grouped(notebooks, groups).map((section, index) => {
        const rows = section.notebooks.map(nb =>
          nb.id === selectedNotebookId ? <div key={nb.id}>{current}</div> : (
            <Tooltip key={nb.id} label={titleOf(nb)} detail={counts?.[nb.id]} side='right'>
              <button
                type='button'
                className='browse-notebook-row'
                disabled={switchDisabled}
                onClick={() => {
                  onSelectNotebook(nb.id);
                  onChoose?.();
                }}
                onContextMenu={onNotebookContextMenu && (event => onNotebookContextMenu(event, nb.id))}
              >
                {hasNotebookMark(nb) ? <NotebookMark notebook={nb} size='row' /> : <BookOpen size={16} aria-hidden='true' />}
                <span className='browse-notebook-title'>{titleOf(nb)}</span>
                {counts?.[nb.id] !== undefined && <span className='sidebar-notebook-count' aria-hidden='true'>{counts[nb.id]}</span>}
              </button>
            </Tooltip>
          )
        );
        if (!section.label) return <div key='notebooks' className='browse-notebooks-group'>{rows}</div>;
        const headingId = `${columnId}-group-${index}`;
        return (
          <div key={section.label} role='group' aria-labelledby={headingId} className='browse-notebooks-group'>
            <h3 id={headingId} className='browse-notebooks-heading'>{section.label}</h3>
            {rows}
          </div>
        );
      })}
    </NavTree>
  );
}

/**
 * The Notes page sidebar's search, and its first stage: every notebook, one click to switch, with the open notebook unfolded in its place into
 * its folders, and an edition's links at the foot; the list's options menu chooses whether it lists notes, outlines or both (slice 27). A
 * notebook with an icon or a colour shows its mark (`NotebookMark`) in place of the book; every row is named by a tooltip (`Tooltip`), not a
 * native title.
 */
export function NotebookColumn({ foldersHidden = false, query, onQueryChange, searchRef, ...rows }: NotebookColumnProps): JSX.Element {
  const { t } = useTranslation();
  const links = useSidebarLinks();
  const input = useRef<HTMLInputElement>(null);
  useImperativeHandle(searchRef, () => ({ focus: () => input.current?.focus() }), []);
  const [searchKeys] = bindingsFor(keymapEntry('note.searchList'), keyEnvironment);
  const searchShortcut = searchKeys && formatKeys(searchKeys, keyEnvironment).join(' ');
  const footer = links.length > 0 && (
    <div className='browse-notebooks-footer'>
      <SidebarLinks links={links} variant='sidebar' />
    </div>
  );

  return (
    <>
      <div className='browse-notebooks-top'>
        <label className='browse-search' role='search'>
          <Search size={15} aria-hidden='true' />
          <input
            ref={input}
            type='search'
            aria-label={t('header.searchPlaceholder')}
            placeholder={t('browse.searchShort')}
            aria-keyshortcuts={searchKeys && ariaKeyShortcuts(searchKeys, keyEnvironment)}
            value={query}
            onChange={event => onQueryChange(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Escape' && query) {
                event.preventDefault();
                onQueryChange('');
              }
            }}
          />
          {query
            ? (
              <Tooltip label={t('header.clearSearch')}>
                <button
                  type='button'
                  className='browse-search-clear'
                  aria-label={t('header.clearSearch')}
                  onClick={() => {
                    onQueryChange('');
                    input.current?.focus();
                  }}
                >
                  <X size={14} aria-hidden='true' />
                </button>
              </Tooltip>
            )
            : searchShortcut && <kbd>{searchShortcut}</kbd>}
        </label>
      </div>
      <div className='browse-stage-folders' {...(foldersHidden ? { inert: '' } : {})}>
        <div className='browse-notebooks-scroll'>
          <NotebookRows {...rows} />
        </div>
        {footer}
      </div>
    </>
  );
}
