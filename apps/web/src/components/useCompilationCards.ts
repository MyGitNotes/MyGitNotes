import { useRef, useState } from 'react';
import type { CompilationRow } from '@mygitnotes/core/compilation';
import type { CardComposerValue } from '../lib/card-composer.js';
import type { BoardNoteReceipt } from '../lib/compilation-actions.js';
import { useCompilationActions } from '../lib/compilation-actions.js';
import { INSERT_END, insertNewCard, type NewCardInsert } from '../lib/compilation-insert.js';
import { useTranslation } from '../lib/i18n/index.js';
import { type CardTarget, cardTarget } from '../lib/new-card.js';
import type { NotebookConfig } from '../lib/types.js';

interface Params extends Pick<NewCardInsert, 'capture' | 'finish' | 'current' | 'change' | 'save' | 'onError'> {
  row: CompilationRow | undefined;
  notebooks: readonly NotebookConfig[];
  /** Whether the compilation may gain a card here: the 合輯 page's open compilation, while it can be written. */
  offered: boolean;
  /** A card was written to `folder`. */
  onSaved: (folder: string) => void;
  /** Opens a card once written (存檔並打開). */
  open: (note: BoardNoteReceipt['note']) => void;
}

/**
 * 新增卡片 for the open compilation: whether its list's ＋ offers it (or shows it refused, with why), and the composer while it is
 * open. Each save writes a card where the compilation takes one (`cardTarget`) and, in a custom compilation, its item: the first at the
 * end, each next one after the card before it, so a burst of cards keeps the order it was written in.
 */
export function useCompilationCards({ row, notebooks, offered, capture, finish, current, change, save, onError, onSaved, open }: Params) {
  const { t } = useTranslation();
  const actions = useCompilationActions();
  const [composing, setComposing] = useState(false);
  // The item of the card saved last in this composer, which the next card follows.
  const last = useRef<string | undefined>(undefined);
  const create = actions.createCard;
  /**
   * Why the compilation takes no card: a general filter decides its notes itself; a custom compilation needs its card's path for the
   * item, which a card has no sooner than its check-in where new notes start live (open question E2), while a tag or folder compilation
   * takes it all the same.
   */
  const refusal = (current: CompilationRow, where: CardTarget) => 'refusal' in where ? t('card.filterRefused') : current.kind === 'custom' && actions.newNotesLive?.(where.notebookId) ? t('card.customLive') : undefined;
  const available = Boolean(offered && row && create);
  const target = available && row ? cardTarget(row, notebooks) : undefined;
  const refused = target && refusal(row!, target);
  const start = () => {
    last.current = undefined;
    setComposing(true);
  };
  const saveCard: CardComposerValue['save'] = async ({ title, body }, opening) => {
    const now = current();
    if (!now || !create) return false;
    const where = cardTarget(now, notebooks);
    const refusing = refusal(now, where);
    if (refusing || 'refusal' in where) {
      onError(refusing ?? t('card.filterRefused'));
      return false;
    }
    const placed = await insertNewCard({ row: now, at: last.current ? { after: last.current } : INSERT_END, card: { ...where, title, body }, capture, finish, create, current, change, save, onError });
    if (!placed) return false;
    last.current = placed.item ?? last.current;
    onSaved(where.folder);
    if (opening) {
      setComposing(false);
      open(placed.note);
    }
    return true;
  };
  const value: CardComposerValue | null = composing && available && !refused ? { save: saveCard, close: () => setComposing(false) } : null;
  return { offered: available, refused, start, value };
}
