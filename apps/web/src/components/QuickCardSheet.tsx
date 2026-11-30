import { FilePlus, X } from 'lucide-react';
import { type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from 'react';
import { COMPILATION_MAX_ITEMS, type CompilationRow, contentItems } from '@mygitnotes/core/compilation';
import { suggestCompilations } from '@mygitnotes/core/compilation-filing';
import { type QuickCardResult, saveQuickCard } from '../app/useQuickCard.js';
import type { CardText } from '../lib/card-composer.js';
import type { CompilationActions } from '../lib/compilation-actions.js';
import { repositoryNotebooks } from '../lib/compilation-rows.js';
import { useTranslation } from '../lib/i18n/index.js';
import { cardTarget } from '../lib/new-card.js';
import type { NotebookConfig } from '../lib/types.js';
import { useCompilations } from '../lib/use-compilation.js';
import { Button } from './Button.js';
import { CardComposer, type CardComposerControls } from './CardComposer.js';
import { PhoneSheet } from './PhoneSheet.js';
import { CompilationPicker, type PickerEntry } from './CompilationPicker.js';

const NO_NOTE = { notebookId: '', path: '', tags: [] };

/** The tags typed: separated by commas, spaces or 、, each without its `#`. */
export const typedTags = (text: string): string[] => [...new Set(text.split(/[\s,，、]+/).map(tag => tag.replace(/^#+/, '').trim()).filter(Boolean))];

export interface QuickCardSheetProps {
  notebooks: readonly NotebookConfig[];
  /** The notebook the page shows; the select offers the other notebooks of its repository. */
  notebookId: string;
  /** The compilation the 合輯 page has open, listed first. */
  first?: string | null;
  canWrite: (notebookId: string) => boolean;
  create: NonNullable<CompilationActions['createCard']>;
  newNotesLive?: (notebookId: string) => boolean;
  /** The card was written; with `open`, the person asked to open it (存檔並打開). */
  onSaved: (result: QuickCardResult, open: boolean) => void;
  onClose: () => void;
  /** A phone: the sheet rises from the bottom (decision 15). */
  phone?: boolean;
  /** 新增完整筆記, for a person who cannot long-press the bar's ＋; offered when given. */
  onFullNote?: () => void;
  /** The text the composer opens with: a share's or the capture address's. */
  initial?: CardText;
}

/**
 * 快速卡片's capture sheet, over any page (decision 13): the card composer with 「放進」, whose first entry 「不放（收件匣）」 is chosen
 * each time and whose other entries are the notebook's compilations that take cards in 放進合輯's order (the open compilation first
 * on the 合輯 page), and the tags. Mod+Enter or 存檔 saves and closes; Escape asks first when typed text would be lost. On a phone it
 * is a bottom sheet (decision 15), which also offers 新增完整筆記.
 */
export function QuickCardSheet(props: QuickCardSheetProps) {
  const { t } = useTranslation();
  // Leaving the phone's sheet from its backdrop, close button or a swipe asks first, as the composer's Escape does.
  const composer = useRef<CardComposerControls>(null);
  if (props.phone) {
    return (
      <PhoneSheet title={t('quickCard.title')} className='quick-card-sheet' onClose={() => composer.current ? composer.current.leave() : props.onClose()}>
        <QuickCardForm {...props} controls={composer} />
      </PhoneSheet>
    );
  }
  return (
    <QuickCardDialog label={t('quickCard.title')}>
      <QuickCardForm {...props} />
    </QuickCardDialog>
  );
}

/** The sheet's native modal dialog; its content mounts once the dialog is modal, so the composer's title line takes the focus (as WorkspaceDialog does). */
function QuickCardDialog({ label, children }: { label: string; children: ReactNode; }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [shown, setShown] = useState(false);
  useLayoutEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const element = dialog.current;
    element?.showModal();
    /* eslint-disable react/set-state-in-effect -- The content may mount only after the native dialog is modal, which no render can know beforehand. */
    setShown(true);
    /* eslint-enable react/set-state-in-effect */
    return () => {
      const active = document.activeElement;
      const restore = active === document.body || active === element || Boolean(active && element?.contains(active));
      element?.close();
      if (restore) previous?.focus();
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-label={label}
      className='workspace-dialog ui-dialog quick-card-sheet'
      onCancel={event => {
        // Escape outside the composer's fields: the composer's own Escape asks before typed text is lost, so the focus goes back there.
        event.preventDefault();
        event.stopPropagation();
        dialog.current?.querySelector<HTMLInputElement>('.card-composer-title')?.focus();
      }}
    >
      <div className='workspace-dialog-heading'>
        <h2>{label}</h2>
      </div>
      {shown && children}
    </dialog>
  );
}

/** The sheet's content: the card composer with 「放進」 and the tags, and the save. */
function QuickCardForm({ notebooks, notebookId: initialNotebook, first, canWrite, create, newNotesLive, onSaved, onClose, onFullNote, initial, controls }: QuickCardSheetProps & { controls?: RefObject<CardComposerControls>; }) {
  const { t } = useTranslation();
  const choices = repositoryNotebooks(notebooks, initialNotebook);
  const [notebookId, setNotebookId] = useState(choices[0]?.id ?? initialNotebook);
  const [chosen, setChosen] = useState<string | null>(null);
  const [tagText, setTagText] = useState('');
  const [error, setError] = useState('');
  const controller = useCompilations(notebookId, notebooks);
  const rows = controller.page.rows;
  const latest = useRef(controller);
  useLayoutEffect(() => {
    latest.current = controller;
  });

  /** Why a compilation cannot take the card now (shown under it), '' when it can, or null when it takes no card at all and is left out. */
  const refusal = (row: CompilationRow): string | null => {
    if (!canWrite(row.notebookId)) return null;
    const where = cardTarget(row, notebooks);
    if ('refusal' in where) return null;
    if (row.kind !== 'custom') return '';
    if (newNotesLive?.(where.notebookId)) return t('card.customLive');
    // Chapter headings are counted apart, as filingPlan counts them.
    return contentItems(row.items).length >= COMPILATION_MAX_ITEMS ? t('filing.full', { count: String(COMPILATION_MAX_ITEMS) }) : '';
  };
  const ordered = suggestCompilations(NO_NOTE, rows, [], []);
  const opened = first ? ordered.filter(({ row }) => row.path === first) : [];
  const entries = [...opened, ...ordered.filter(suggestion => !opened.includes(suggestion))].flatMap((suggestion): PickerEntry[] => {
    const note = refusal(suggestion.row);
    return note === null ? [] : [{ suggestion, disabled: Boolean(note), note }];
  });

  const save = async (card: CardText, open: boolean) => {
    setError('');
    const row = chosen ? rows.find(candidate => candidate.path === chosen) : null;
    try {
      if (row === undefined) throw new Error(t('filing.failed'));
      const result = await saveQuickCard({ card, tags: typedTags(tagText), notebookId, row, notebooks, create, newNotesLive, t, items: { current: path => latest.current.page.rows.find(candidate => candidate.path === path), write: async next => latest.current.change({ rows: latest.current.page.rows.map(candidate => candidate.path === next.path ? next : candidate) }) && await latest.current.save() } });
      onSaved(result, open);
      return true;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
      return false;
    }
  };

  // 新增完整筆記 leaves the composer as its close button does, asking first when typed text would be lost.
  const own = useRef<CardComposerControls>(null);
  const composer = controls ?? own;
  return (
    <CardComposer controls={composer} initial={initial} onSave={save} onClose={onClose} saveHint={keys => t('quickCard.saveHint', { keys })}>
      <fieldset className='quick-card-place space-y-2'>
        <legend className='text-xs font-semibold text-muted mb-1'>{t('quickCard.fileInto')}</legend>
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
          choice={{ chosen, none: t('quickCard.inbox'), onNone: () => setChosen(null) }}
        />
      </fieldset>
      <label className='block text-sm'>
        <span className='block mb-1 text-xs font-semibold text-muted'>{t('quickCard.tags')}</span>
        <input className='ui-control w-full' aria-label={t('quickCard.tags')} placeholder={t('quickCard.tagsPlaceholder')} value={tagText} onChange={event => setTagText(event.target.value)} />
      </label>
      {(error || controller.error) && <p role='alert' className='text-sm text-danger'>{error || controller.error}</p>}
      {onFullNote && (
        <Button type='button' size='small' className='quick-card-full-note' onClick={() => composer.current?.leave(onFullNote)}>
          <FilePlus size={14} aria-hidden='true' />
          {t('quickCard.fullNote')}
        </Button>
      )}
    </CardComposer>
  );
}

/** The notice after a quick card: the folder it went to and the compilation it joined, how many drafts wait for Changes when hosted, and 打開. */
export function QuickCardNotice({ result, drafts, onOpen, onDismiss }: { result: QuickCardResult; drafts?: number; onOpen: () => void; onDismiss: () => void; }) {
  const { t } = useTranslation();
  const where = result.compilation ? t('quickCard.savedInto', { folder: result.folder, title: result.compilation.title }) : t('card.saved', { folder: result.folder });
  return (
    <div className='fixed top-20 right-6 z-50'>
      <div role='status' className='ui-glass text-fg px-4 py-3 rounded-xl shadow-xl border border-line/80 flex items-center gap-3 text-xs'>
        <span>{where}{drafts ? ` · ${t('quickCard.drafts', { count: String(drafts) })}` : ''}</span>
        <Button size='small' onClick={onOpen}>{t('filing.open')}</Button>
        <button type='button' aria-label={t('common.close')} onClick={onDismiss} className='text-muted hover:text-fg p-1 rounded hover:bg-fg/10 transition'>
          <X className='w-3.5 h-3.5' />
        </button>
      </div>
    </div>
  );
}

/** What a capture address (the home screen shortcut, a share) opened in a read-only workspace shows instead of the sheet. */
export function QuickCardReadOnly({ onDismiss }: { onDismiss: () => void; }) {
  const { t } = useTranslation();
  return (
    <div className='fixed top-20 right-6 z-50'>
      <div role='status' className='ui-glass text-fg px-4 py-3 rounded-xl shadow-xl border border-line/80 flex items-center gap-3 text-xs'>
        <span>{t('quickCard.readOnly')}</span>
        <button type='button' aria-label={t('common.close')} onClick={onDismiss} className='text-muted hover:text-fg p-1 rounded hover:bg-fg/10 transition'>
          <X className='w-3.5 h-3.5' />
        </button>
      </div>
    </div>
  );
}
