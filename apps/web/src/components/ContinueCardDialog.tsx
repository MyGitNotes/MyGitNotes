import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { COMPILATION_MAX_ITEMS, type CompilationRow, contentItems } from '@mygitnotes/core/compilation';
import { filingPlan, suggestCompilations } from '@mygitnotes/core/compilation-filing';
import type { NoteListItem } from '@mygitnotes/core/note-query';
import { continuationBody, noteItemId } from '../app/useContinueCard.js';
import type { BoardNoteReceipt } from '../lib/compilation-actions.js';
import type { CardRequest } from '../lib/compilation-insert.js';
import { repositoryNotebooks } from '../lib/compilation-rows.js';
import type { FilingNote } from '../lib/filing-actions.js';
import { useTranslation } from '../lib/i18n/index.js';
import { cardDirectory, cardTarget } from '../lib/new-card.js';
import type { NotebookConfig } from '../lib/types.js';
import { useCompilations } from '../lib/use-compilation.js';
import { Button } from './Button.js';
import { CompilationPicker, type PickerEntry } from './CompilationPicker.js';
import { WorkspaceDialog } from './WorkspaceDialog.js';

interface Props {
  /** The note the card continues (A). */
  note: FilingNote;
  notebooks: readonly NotebookConfig[];
  canWrite: (notebookId: string) => boolean;
  /** Whether a notebook's new notes start as pending live notes, whose card no custom compilation can take yet (open question E2). */
  newNotesLive: (notebookId: string) => boolean;
  /** Writes a card without opening it (`createCard`). */
  create: (card: CardRequest) => Promise<BoardNoteReceipt>;
  /** The card was written, and its item where it has one. */
  onContinued: (card: NoteListItem) => void;
  onClose: () => void;
}

/**
 * 接續這張卡 on the Notes page: reads the custom compilations of the note's notebook and, when exactly one holds the note and takes a card,
 * continues there without showing anything. Otherwise it asks with the 放進合輯 list limited to custom compilations, those holding the
 * note first, under 「不放進合輯」: the card goes right after the note's item, at the end of a compilation that does not hold it, or into
 * the notebook's inbox folder with no item. Its body starts with 「接續：」 and the link to the note.
 */
export function ContinueCardDialog({ note, notebooks, canWrite, newNotesLive, create, onContinued, onClose }: Props) {
  const { t } = useTranslation();
  const choices = repositoryNotebooks(notebooks, note.notebookId);
  const [notebookId, setNotebookId] = useState(note.notebookId);
  const controller = useCompilations(notebookId, notebooks);
  const custom = controller.page.rows.filter(row => row.kind === 'custom');
  const holds = (row: CompilationRow) => noteItemId(row, note) !== undefined;
  // Those holding the note first, then the 放進合輯 order: 卡片盒 first, shared tags, last edit.
  const suggestions = suggestCompilations(note, custom, [], []);
  const ordered = [...suggestions.filter(({ row }) => holds(row)), ...suggestions.filter(({ row }) => !holds(row))];
  /** Why a custom compilation takes no card: it cannot be written, new notes start live there, or it is full. */
  const refusal = (row: CompilationRow) => {
    if (!canWrite(row.notebookId)) return t('filing.readOnly');
    const target = cardTarget(row, notebooks);
    if (!('refusal' in target) && newNotesLive(target.notebookId)) return t('card.customLive');
    if (row.kind === 'custom' && contentItems(row.items).length >= COMPILATION_MAX_ITEMS) return t('filing.full', { count: String(COMPILATION_MAX_ITEMS) });
    return undefined;
  };
  const entries: PickerEntry[] = ordered.map(suggestion => {
    const refused = refusal(suggestion.row);
    return { suggestion, disabled: Boolean(refused), note: refused ?? (holds(suggestion.row) ? t('continue.here') : undefined) };
  });
  // Once the note's notebook is read: one custom compilation holding the note and taking a card is `auto`, continued without asking;
  // anything else asks, the first one holding the note and taking a card chosen (null: 「不放進合輯」).
  const [decision, setDecision] = useState<{ auto?: CompilationRow; } | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  if (!decision && !controller.loading && notebookId === note.notebookId) {
    const held = custom.filter(holds);
    const taking = held.filter(row => !refusal(row));
    setDecision(held.length === 1 && taking.length === 1 && !controller.error ? { auto: taking[0] } : {});
    setChosen(taking[0]?.path ?? null);
  }
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // The rows and the controller as they are when a write that waited on the card goes on.
  const latest = useRef({ rows: controller.page.rows, controller });
  useLayoutEffect(() => {
    latest.current = { rows: controller.page.rows, controller };
  });

  /** Writes the card, then its item in `row`: right after the note's item, else at the end. Resolves whether it was written. */
  const write = async (row: CompilationRow | undefined) => {
    setError('');
    const home = notebooks.find(candidate => candidate.id === note.notebookId);
    const where = row ? cardTarget(row, notebooks) : { notebookId: note.notebookId, folder: home ? cardDirectory(home) ?? '' : '', tags: [] };
    if ('refusal' in where) return false;
    let receipt: BoardNoteReceipt;
    try {
      receipt = await create({ ...where, title: t('createNote.untitled'), body: continuationBody(where.folder, note, t('continue.prefix'), where.notebookId) });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
      return false;
    }
    if (row) {
      const { rows, controller: current } = latest.current;
      const now = rows.find(candidate => candidate.path === row.path);
      const after = now && noteItemId(now, note);
      const plan = now && filingPlan(now, [receipt.note], after ? { at: { after } } : {});
      if (plan?.kind !== 'items' || !current.change({ rows: rows.map(candidate => candidate.path === row.path ? plan.row : candidate) })) {
        await receipt.rollback().catch(() => {});
        setError(t('continue.failed'));
        return false;
      }
      if (!await current.save()) {
        // No card is left behind a compilation that could not take it, as a quick card's save takes it back.
        await receipt.rollback().catch(() => {});
        setError(t('continue.failed'));
        return false;
      }
    }
    onContinued(receipt.note);
    return true;
  };

  // The decision's write runs once, the card then opening; a refusal or failure asks instead, saying why.
  const writing = useRef(write);
  useLayoutEffect(() => {
    writing.current = write;
  });
  const started = useRef(false);
  useEffect(() => {
    if (!decision?.auto || started.current) return;
    started.current = true;
    void writing.current(decision.auto).then(written => written || setFailed(true));
  }, [decision]);

  if (!decision || (decision.auto && !failed)) return null;
  const run = async () => {
    setBusy(true);
    try {
      await write(chosen === null ? undefined : custom.find(row => row.path === chosen));
    } finally {
      setBusy(false);
    }
  };
  return (
    <WorkspaceDialog title={t('continue.title')} onClose={onClose}>
      <div className='space-y-3'>
        <p className='text-sm text-muted break-all'>{note.title || note.path}</p>
        <CompilationPicker
          notebooks={choices}
          notebookId={notebookId}
          onNotebook={id => {
            setNotebookId(id);
            setChosen(null);
          }}
          entries={entries}
          loading={controller.loading}
          onChoose={row => setChosen(row.path)}
          choice={{ chosen, none: t('continue.none'), onNone: () => setChosen(null) }}
        />
        {(error || controller.error) && <p role='alert' className='text-sm text-danger'>{error || controller.error}</p>}
        <div className='flex flex-wrap justify-end gap-2'>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant='primary' disabled={busy || controller.loading} onClick={() => void run()}>{t('continue.run')}</Button>
        </div>
      </div>
    </WorkspaceDialog>
  );
}
