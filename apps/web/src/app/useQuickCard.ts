import { useEffect, useRef, useState } from 'react';
import type { CompilationRow } from '@mygitnotes/core/compilation';
import { filingPlan, inboxFolder } from '@mygitnotes/core/compilation-filing';
import type { CardText } from '../lib/card-composer.js';
import type { BoardNoteReceipt, CompilationActions } from '../lib/compilation-actions.js';
import { filingRefusalText } from '../lib/filing-rows.js';
import type { I18nContextValue } from '../lib/i18n/index.js';
import { cardTarget } from '../lib/new-card.js';
import type { NotebookConfig } from '../lib/types.js';

/** How long the notice after a quick card stays. */
const NOTICE_MS = 10_000;

/** Where a quick card went: the card, its folder (a repository path) and the compilation it was filed into, if one was picked. */
export interface QuickCardResult {
  note: BoardNoteReceipt['note'];
  folder: string;
  compilation?: { notebookId: string; path: string; title: string; };
}

/** The open capture sheet; a new id each opening, so the sheet starts again from 「不放（收件匣）」. */
export interface QuickCardRequest {
  id: number;
  /** The text it opens with: a share's or the capture address's. */
  card?: CardText;
}

/**
 * 快速卡片 (decision 13): the capture sheet's open state and the notice after a save. Opens only while `available` (the notebook may
 * be written); a second opening while the sheet is up keeps it as it is.
 */
export function useQuickCard({ available, capture = null, endCapture }: { available: boolean; capture?: CardText | null; endCapture?: () => void; }) {
  const [request, setRequest] = useState<QuickCardRequest | null>(null);
  const [notice, setNotice] = useState<QuickCardResult | null>(null);
  // A capture address opened where the notebook cannot be written: the Notes page says so instead of opening the sheet.
  const [readOnly, setReadOnly] = useState(false);
  const serial = useRef(0);
  useEffect(() => {
    if (!notice && !readOnly) return;
    const timer = setTimeout(() => {
      setNotice(null);
      setReadOnly(false);
    }, NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice, readOnly]);
  /** Opens the sheet, with `card` in its composer when given; a second opening while it is up keeps it as it is. */
  const open = (card?: CardText) => {
    if (!available) return;
    setNotice(null);
    setRequest(current => current ?? { id: ++serial.current, ...(card ? { card } : {}) });
  };
  // The card a capture address carries (the home screen shortcut, a share) opens the sheet once.
  /* eslint-disable react-hooks/exhaustive-deps -- One capture opens one sheet; `open` changes every render. */
  useEffect(() => {
    if (!capture) return;
    if (available) open(capture);
    /* eslint-disable react/set-state-in-effect -- The capture is consumed as it arrives, and the refusal outlives it. */
    else setReadOnly(true);
    /* eslint-enable react/set-state-in-effect */
    endCapture?.();
  }, [capture]);
  /* eslint-enable react-hooks/exhaustive-deps */
  const saved = (result: QuickCardResult) => {
    setRequest(null);
    setNotice(result);
  };
  return { request, open, close: () => setRequest(null), saved, notice, dismissNotice: () => setNotice(null), readOnly, dismissReadOnly: () => setReadOnly(false) };
}

/** The picked compilation's item writes: its row as the sheet reads it now, and the write of a changed row, true once saved. */
export interface QuickCardItems {
  current: (path: string) => CompilationRow | undefined;
  write: (row: CompilationRow) => Promise<boolean>;
}

export interface QuickCardSave {
  card: CardText;
  /** The tags typed, without `#`. */
  tags: string[];
  /** The notebook the sheet shows, whose inbox takes the card when no compilation is picked. */
  notebookId: string;
  /** The compilation picked, or null for 「不放（收件匣）」. */
  row: CompilationRow | null;
  notebooks: readonly NotebookConfig[];
  create: NonNullable<CompilationActions['createCard']>;
  newNotesLive?: (notebookId: string) => boolean;
  items: QuickCardItems;
  t: I18nContextValue['t'];
}

/**
 * Saves a quick card: with no compilation picked, into the notebook's inbox folder; else where the compilation takes a card
 * (`cardTarget`: its folder or `cards.folder`, a tag compilation's tag), and a custom one gains its item at the end (`filingPlan`).
 * A custom compilation refuses the card where new notes start live (open question E2), since its item needs the path the card has
 * only after its check-in. When the item cannot be written the card is taken away again. Throws the reason it was not saved.
 */
export async function saveQuickCard({ card, tags, notebookId, row, notebooks, create, newNotesLive, items, t }: QuickCardSave): Promise<QuickCardResult> {
  if (!row) {
    const notebook = notebooks.find(candidate => candidate.id === notebookId);
    if (!notebook) throw new Error(t('outline.changed'));
    const folder = inboxFolder(notebook);
    const { note } = await create({ notebookId, folder, tags, ...card });
    return { note, folder };
  }
  const where = cardTarget(row, notebooks);
  if ('refusal' in where) throw new Error(t('card.filterRefused'));
  if (row.kind === 'custom' && newNotesLive?.(where.notebookId)) throw new Error(t('card.customLive'));
  const receipt = await create({ notebookId: where.notebookId, folder: where.folder, tags: [...where.tags, ...tags], ...card });
  const result: QuickCardResult = { note: receipt.note, folder: where.folder, compilation: { notebookId: row.notebookId, path: row.path, title: row.name } };
  if (row.kind !== 'custom') return result;
  const takeBack = async (reason: string): Promise<never> => {
    await receipt.rollback().catch(() => {});
    throw new Error(reason);
  };
  const now = items.current(row.path);
  if (!now) return takeBack(t('filing.failed'));
  const plan = filingPlan(now, [receipt.note]);
  if (plan.kind === 'refused') return takeBack(filingRefusalText(plan.reason, now, t));
  if (plan.kind !== 'items') return takeBack(t('filing.failed'));
  let written: boolean;
  try {
    written = await items.write(plan.row);
  } catch (error) {
    return takeBack(error instanceof Error ? error.message : String(error));
  }
  return written ? result : takeBack(t('filing.failed'));
}
