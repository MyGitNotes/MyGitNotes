import { Check } from 'lucide-react';
import { useState } from 'react';
import type { CompilationRow } from '@mygitnotes/core/compilation';
import type { CompilationSuggestion } from '@mygitnotes/core/compilation-filing';
import { useTranslation } from '../lib/i18n/index.js';
import { nestedCardDisplay } from '../lib/nested-compilation.js';
import type { NotebookConfig } from '../lib/types.js';
import { LoadingStatus } from './LoadingStatus.js';
import { DisplayIcon } from './NestedCompilation.js';
import { Select } from './Select.js';

/** The list shows a search field once it has more rows than this. */
const SEARCH_FROM = 10;

/** One compilation of the picker, in the order given: why it is suggested, and whether it is disabled with the note shown under it. */
export interface PickerEntry {
  suggestion: CompilationSuggestion;
  disabled?: boolean;
  /** Shown under the title: 「已在」 or why the compilation does not take what is filed. */
  note?: string;
}

export interface CompilationPickerProps {
  /** The notebooks the select offers (none when there is one): the notebooks of one repository. */
  notebooks: readonly Pick<NotebookConfig, 'id' | 'title'>[];
  notebookId: string;
  onNotebook: (notebookId: string) => void;
  entries: readonly PickerEntry[];
  loading: boolean;
  onChoose: (row: CompilationRow) => void;
  /**
   * A choice of one: the path of the chosen compilation, or null for the entry above them labelled `none`; each row is a radio.
   * Without it a row is a button that goes on with its compilation (放進合輯's second step).
   */
  choice?: { chosen: string | null; none: string; onNone: () => void; };
}

/**
 * The compilations of a notebook to file into (放進合輯, 快速卡片, 接續這張卡): the notebook select when the repository has several,
 * a search field once there are more than ten, and the list, each row with its display icon, title, 「卡片盒」 mark and suggestion
 * reason, or why it is disabled.
 */
export function CompilationPicker({ notebooks, notebookId, onNotebook, entries, loading, onChoose, choice }: CompilationPickerProps) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const needle = query.trim().toLocaleLowerCase();
  const shown = needle ? entries.filter(({ suggestion: { row } }) => `${row.name}\n${row.description ?? ''}`.toLocaleLowerCase().includes(needle)) : entries;
  return (
    <>
      {notebooks.length > 1 && (
        <label className='block text-sm'>
          <span className='block mb-1.5'>{t('filing.notebook')}</span>
          <Select aria-label={t('filing.notebook')} value={notebookId} onValueChange={onNotebook} options={notebooks.map(notebook => ({ value: notebook.id, label: notebook.title }))} className='w-full' />
        </label>
      )}
      {entries.length > SEARCH_FROM && (
        <input
          type='search'
          className='ui-control w-full'
          aria-label={t('filing.search')}
          placeholder={t('filing.search')}
          value={query}
          onChange={event => setQuery(event.target.value)}
        />
      )}
      {loading ? <LoadingStatus>{t('notes.loading')}</LoadingStatus> : (
        <ul aria-label={t('filing.list')} role={choice ? 'radiogroup' : undefined} className='filing-list max-h-80 overflow-y-auto rounded-lg border border-line divide-y divide-line'>
          {choice && (
            <li>
              <button type='button' role='radio' aria-checked={choice.chosen === null} className={rowClass(choice.chosen === null)} onClick={choice.onNone}>
                <span className='filing-row-title font-medium flex-1'>{choice.none}</span>
                {choice.chosen === null && <Chosen />}
              </button>
            </li>
          )}
          {shown.map(entry => (
            <PickerRow
              key={entry.suggestion.row.path}
              entry={entry}
              checked={choice ? choice.chosen === entry.suggestion.row.path : undefined}
              onChoose={() => onChoose(entry.suggestion.row)}
            />
          ))}
          {!shown.length && <li className='px-3 py-2 text-sm text-muted'>{t('filing.none')}</li>}
        </ul>
      )}
    </>
  );
}

/** The mark of the chosen row in a choice of one. */
const Chosen = () => <Check size={16} aria-hidden='true' className='shrink-0 mt-0.5 text-primary' />;

const rowClass = (checked = false) => `filing-row w-full text-left px-3 py-2 flex items-start gap-2 hover:bg-fg/5 disabled:opacity-60 disabled:hover:bg-transparent${checked ? ' bg-primary-soft' : ''}`;

/** One compilation of the list: its display icon, title, 卡片盒 mark and suggestion reason, or why it is disabled. */
function PickerRow({ entry, checked, onChoose }: { entry: PickerEntry; checked: boolean | undefined; onChoose: () => void; }) {
  const { t } = useTranslation();
  const { row, box, linked, tags } = entry.suggestion;
  const reasons = [...(linked ? [t('filing.linked', { count: String(linked) })] : []), ...tags.map(tag => t('filing.sharedTag', { tag }))];
  return (
    <li>
      <button type='button' role={checked === undefined ? undefined : 'radio'} aria-checked={checked} className={rowClass(checked)} disabled={entry.disabled} onClick={onChoose}>
        <span className='mt-0.5 text-muted shrink-0'>
          <DisplayIcon display={nestedCardDisplay(row)} />
        </span>
        <span className='min-w-0 flex-1'>
          <span className='flex items-center gap-2'>
            <span className='filing-row-title font-medium truncate'>{row.name}</span>
            {box && <span className='shrink-0 rounded px-1.5 text-xs bg-primary-soft text-primary'>{t('filing.box')}</span>}
          </span>
          {reasons.length > 0 && <span className='block text-xs text-muted'>{reasons.join(' · ')}</span>}
          {entry.note && <span className='block text-xs text-muted'>{entry.note}</span>}
        </span>
        {checked && <Chosen />}
      </button>
    </li>
  );
}
