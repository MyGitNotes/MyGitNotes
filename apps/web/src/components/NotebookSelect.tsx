import type { NotebookConfig } from '../lib/types.js';
import { useTranslation } from '../lib/i18n/index.js';
import type { NotebookGroup } from './NotebookColumn.js';
import { hasNotebookMark, notebookInitial, NotebookMark } from './NotebookMark.js';
import { Select } from './Select.js';

export interface NotebookSelectProps {
  notebooks: NotebookConfig[];
  selectedNotebookId: string;
  onSelectNotebook: (id: string) => void;
  disabled?: boolean;
  /** Notebooks whose repository cannot serve them; the switcher marks them. */
  unavailableNotebooks?: string[];
  /** With several repositories, the switcher lists notebooks under each repository's title. */
  groups?: NotebookGroup[];
  className: string;
}

/** The notebook switcher where no sidebar lists the notebooks: a phone's Notes list, and the 合輯 page's overview below desktop width. */
export function NotebookSelect({ notebooks, selectedNotebookId, onSelectNotebook, disabled, unavailableNotebooks = [], groups, className }: NotebookSelectProps) {
  const { t } = useTranslation();
  if (!notebooks.length) return null;
  return <Select className={className} aria-label={t('sidebar.notebooks')} value={selectedNotebookId} tooltip={notebooks.find(nb => nb.id === selectedNotebookId)?.title} disabled={disabled} onValueChange={onSelectNotebook} groups={groups?.map(group => ({ label: group.label, values: group.notebooks }))} options={notebooks.map(nb => ({ value: nb.id, label: unavailableNotebooks.includes(nb.id) ? `${nb.title} · ${t('notebook.unavailable')}` : nb.title, leading: hasNotebookMark(nb) ? <NotebookMark notebook={nb} size='tab' className='select-option-mark' /> : <span aria-hidden='true' className='phone-notebook-initial'>{notebookInitial(nb.title)}</span> }))} />;
}
