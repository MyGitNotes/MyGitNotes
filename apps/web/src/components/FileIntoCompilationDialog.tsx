import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import type { CompilationRow } from '@mygitnotes/core/compilation';
import { type CompilationSuggestion, filingPlan, suggestCompilations } from '@mygitnotes/core/compilation-filing';
import type { NoteRef } from '@mygitnotes/core/note-query';
import { linkedCandidates } from '../lib/board/drawer.js';
import { repositoryNotebooks } from '../lib/compilation-rows.js';
import type { FilingNote } from '../lib/filing-actions.js';
import { afterChoices, filingRefusalText, filingRowState, folderInNotebook, keptOrder } from '../lib/filing-rows.js';
import { useTranslation } from '../lib/i18n/index.js';
import type { NotebookConfig } from '../lib/types.js';
import { useCompilations } from '../lib/use-compilation.js';
import { useNoteGraph, useNoteLookup } from '../lib/use-note-queries.js';
import { Button } from './Button.js';
import { CompilationPicker, type PickerEntry } from './CompilationPicker.js';
import { WorkspaceDialog } from './WorkspaceDialog.js';

/** Where filed notes went, for the notice: the compilation, how many notes it took and how many it held already. */
export interface FilingResult {
  notebookId: string;
  path: string;
  title: string;
  added: number;
  skipped: number;
}

/**
 * The writes filing into a dynamic compilation takes: a tag compilation's tag (the bulk tag path), a folder
 * compilation's move (null: the notebook root). True once written; false or a thrown error leaves the dialog open.
 */
export interface FilingApply {
  tag: (notes: FilingNote[], tag: string) => Promise<boolean>;
  move: (notes: FilingNote[], notebookId: string, folder: string | null) => Promise<boolean>;
}

const NO_NOTE = { notebookId: '', path: '', tags: [] };

interface Props {
  /** The notes to file, in selection order; the first one's notebook is listed first. */
  notes: FilingNote[];
  notebooks: readonly NotebookConfig[];
  canWrite: (notebookId: string) => boolean;
  apply: FilingApply;
  onFiled: (result: FilingResult) => void;
  onClose: () => void;
}

/**
 * 放進合輯 (decisions 12 and 18): every compilation of a notebook of the notes' repository, those shown as 卡片盒 first
 * and marked, then by suggestion (linked cards, shared tags) and last edit, an order kept once shown. A custom compilation takes the notes as
 * items after the card chosen in a second step; a tag compilation adds its tag, a folder one moves them there; a row
 * that cannot take them is disabled with the reason.
 */
export function FileIntoCompilationDialog({ notes, notebooks, canWrite, apply, onFiled, onClose }: Props) {
  const { t } = useTranslation();
  const choices = repositoryNotebooks(notebooks, notes[0]?.notebookId ?? '');
  const [notebookId, setNotebookId] = useState(choices[0]?.id ?? '');
  const controller = useCompilations(notebookId, notebooks);
  const rows = controller.page.rows;
  // Suggestions read one note's links and tags; several notes keep the 卡片盒-first, last-edit order.
  const single = notes.length === 1 ? notes[0] : undefined;
  const graph = useNoteGraph(Boolean(single));
  const links = useMemo(() => single ? graph.graph?.links ?? [] : [], [single, graph.graph]);
  const linked = useMemo(() => single ? linkedCandidates(links, single, new Set()) : [], [single, links]);
  const members = useNoteLookup(linked, false).notes;
  const suggestions = useShownOrder(suggestCompilations(single ?? NO_NOTE, rows, links, members), notebookId, !controller.loading);
  const [chosenPath, setChosenPath] = useState<string | null>(null);
  const [after, setAfter] = useState('end');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const chosen = rows.find(row => row.path === chosenPath);
  const entries = suggestions.map((suggestion): PickerEntry => {
    const state = filingRowState(suggestion.row, notes, canWrite(suggestion.row.notebookId));
    return { suggestion, disabled: state.kind !== 'ok', note: state.kind === 'held' ? t('filing.held') : state.kind === 'refused' ? filingRefusalText(state.reason, suggestion.row, t) : '' };
  });
  const itemRefs = useMemo<NoteRef[]>(() => chosen?.kind === 'custom' ? chosen.items.flatMap(item => item.kind === 'note' ? [{ notebookId: item.notebookId, path: item.path }] : []) : [], [chosen]);
  const titles = useNoteLookup(itemRefs, false).notes;
  const afterOptions = chosen?.kind === 'custom' ? afterChoices(chosen, titles, t) : [];

  const file = async (row: CompilationRow) => {
    setBusy(true);
    setError('');
    try {
      const plan = filingPlan(row, notes, { at: afterOptions.find(option => option.value === after)?.at, readOnly: !canWrite(row.notebookId) });
      if (plan.kind === 'refused') {
        setError(filingRefusalText(plan.reason, row, t));
        return;
      }
      let written: boolean;
      if (plan.kind === 'items') written = controller.change({ rows: rows.map(candidate => candidate.path === row.path ? plan.row : candidate) }) && await controller.save();
      else if (plan.kind === 'tag') written = await apply.tag(plan.added, plan.tag);
      else {
        const notebook = row.kind === 'dynamic' ? notebooks.find(candidate => candidate.id === row.source.notebookId) : undefined;
        written = Boolean(notebook) && await apply.move(plan.added, notebook!.id, folderInNotebook(plan.folder, notebook!.root));
      }
      if (!written) {
        setError(t('filing.failed'));
        return;
      }
      onFiled({ notebookId: row.notebookId, path: row.path, title: row.name, added: plan.added.length, skipped: plan.skipped.length });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  };

  const subject = notes.length === 1 ? notes[0].title || notes[0].path : t('filing.notes', { count: String(notes.length) });
  return (
    <WorkspaceDialog title={t('filing.title')} onClose={onClose}>
      <div className='space-y-3'>
        <p className='text-sm text-muted break-all'>{subject}</p>
        {chosen ? <FilingStep row={chosen} notebooks={notebooks} options={afterOptions} after={after} onAfter={setAfter} /> : <CompilationPicker notebooks={choices} notebookId={notebookId} onNotebook={setNotebookId} entries={entries} loading={controller.loading} onChoose={row => setChosenPath(row.path)} />}
        {(error || controller.error) && <p role='alert' className='text-sm text-danger'>{error || controller.error}</p>}
        <div className='flex flex-wrap justify-end gap-2'>{chosen ? <Button disabled={busy} onClick={() => setChosenPath(null)}>{t('filing.back')}</Button> : <Button onClick={onClose}>{t('common.cancel')}</Button>}{chosen && <Button variant='primary' disabled={busy} onClick={() => void file(chosen)}>{t('filing.file')}</Button>}</div>
      </div>
    </WorkspaceDialog>
  );
}

const sameKeys = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((key, index) => key === b[index]);

/**
 * The suggestions in the order the list first showed them for the notebook (zk-F004②): the note graph arrives seconds
 * later and its linked cards mark their rows without reordering them, so a row never moves under the pointer. A row
 * new to the list goes last; `shown` is false while the list is not on screen (loading), which fixes no order.
 */
function useShownOrder(suggestions: CompilationSuggestion[], notebookId: string, shown: boolean): CompilationSuggestion[] {
  const [order, setOrder] = useState<{ notebookId: string; keys: string[]; }>({ notebookId, keys: [] });
  if (!shown) return suggestions;
  const ordered = keptOrder(order.notebookId === notebookId ? order.keys : [], suggestions, suggestion => suggestion.row.path);
  const keys = ordered.map(suggestion => suggestion.row.path);
  // Adjusting state while rendering: React renders again at once, before anything is painted.
  if (order.notebookId !== notebookId || !sameKeys(order.keys, keys)) setOrder({ notebookId, keys });
  return ordered;
}

/** The second step: where in a custom compilation the notes go (「接在哪張卡片後」), or what filing into a dynamic one does. */
function FilingStep({ row, notebooks, options, after, onAfter }: { row: CompilationRow; notebooks: readonly NotebookConfig[]; options: ReturnType<typeof afterChoices>; after: string; onAfter: (value: string) => void; }) {
  const { t } = useTranslation();
  const heading = <p className='font-medium'>{row.name}</p>;
  if (row.kind === 'custom') {
    return (
      <div className='space-y-2'>
        {heading}
        <div role='radiogroup' aria-label={t('filing.after')} className='max-h-72 overflow-y-auto rounded-lg border border-line px-3 py-2 space-y-1'>
          <p className='text-xs font-semibold text-muted'>{t('filing.after')}</p>
          {options.map(option => (
            <label key={option.value} className={`flex items-center gap-2 text-sm ${option.nested ? 'pl-5' : ''}`}>
              <input type='radio' name='filing-after' value={option.value} checked={after === option.value} onChange={() => onAfter(option.value)} />
              <span className='truncate'>{option.label}</span>
            </label>
          ))}
        </div>
      </div>
    );
  }
  const source = row.source;
  const notebook = notebooks.find(candidate => candidate.id === source.notebookId);
  const effect = source.kind === 'tag' ? t('filing.addsTag', { tag: source.tag }) : source.kind === 'folder' ? t('filing.moves', { folder: folderInNotebook(source.path, notebook?.root ?? '') ?? notebook?.title ?? source.path }) : '';
  return (
    <div className='space-y-2'>
      {heading}
      <p className='text-sm'>{effect}</p>
    </div>
  );
}

/** The notice after filing: 「已放進「X」」, how many notes it held already, and 打開, which opens the compilation on the 合輯 page. */
export function FilingNotice({ result, onOpen, onDismiss }: { result: FilingResult; onOpen: () => void; onDismiss: () => void; }) {
  const { t } = useTranslation();
  return (
    <div className='fixed top-20 right-6 z-50'>
      <div role='status' className='ui-glass text-fg px-4 py-3 rounded-xl shadow-xl border border-line/80 flex items-center gap-3 text-xs'>
        <span>{t('filing.filed', { title: result.title })}{result.skipped > 0 && ` · ${t('filing.skipped', { count: String(result.skipped) })}`}</span>
        <Button size='small' onClick={onOpen}>{t('filing.open')}</Button>
        <button type='button' aria-label={t('common.close')} onClick={onDismiss} className='text-muted hover:text-fg p-1 rounded hover:bg-fg/10 transition'>
          <X className='w-3.5 h-3.5' />
        </button>
      </div>
    </div>
  );
}
