import type { CompilationRow } from '@mygitnotes/core/compilation';
import type { NoteListItem } from '@mygitnotes/core/note-query';
import { continuationBody, noteItemId } from '../app/useContinueCard.js';
import { useCompilationActions } from '../lib/compilation-actions.js';
import { insertNewCard, type NewCardInsert } from '../lib/compilation-insert.js';
import type { ContinueHere } from '../lib/filing-actions.js';
import { useTranslation } from '../lib/i18n/index.js';
import { cardTarget } from '../lib/new-card.js';
import type { NotebookConfig } from '../lib/types.js';

interface Params extends Pick<NewCardInsert, 'capture' | 'finish' | 'current' | 'change' | 'save' | 'onError'> {
  row: CompilationRow | undefined;
  notebooks: readonly NotebookConfig[];
  /** Whether this is the 合輯 page's open compilation, where a note it shows continues and a card continued elsewhere opens. */
  page: boolean;
  /** Whether the compilation can be written now: only then does a note continue in it. */
  writable: boolean;
  /** Opens a card once written, here or elsewhere (in another compilation holding the note, or in none): the note panel. */
  open: (card: NoteListItem) => void;
}

/**
 * 接續這張卡 in the 合輯 page's open custom compilation: from a note row's ⋯ in the contents column, or from the ⋯ of a note it shows
 * (its note panel, a book section) when it holds that note. The card is written where the compilation takes cards (`cardTarget`), its
 * body starting with 「接續：」 and the link to the note, and its item goes right after the note's; then it opens in the note panel. A
 * note the compilation holds no item of, or one shown in a compilation that takes no card (dynamic, or not writable now), is left to the
 * Notes page's way, its card opening in the note panel all the same.
 */
export function useCompilationContinue({ row, notebooks, page, writable, capture, finish, current, change, save, onError, open }: Params): ContinueHere | null {
  const { t } = useTranslation();
  const actions = useCompilationActions();
  const create = actions.createCard;
  if (!page || !row) return null;
  // Only a custom compilation that can be written takes the card; any other leaves the note to the Notes page's way.
  const taking = writable && row.kind === 'custom' && create ? create : undefined;
  const target = cardTarget(row, notebooks);
  const refused = taking && !('refusal' in target) && actions.newNotesLive?.(target.notebookId) ? t('card.customLive') : undefined;
  const continueItem = (itemId: string, title: string) => {
    if (!taking) return;
    if (refused) return onError(refused);
    const now = current();
    const item = now?.kind === 'custom' ? now.items.find(candidate => candidate.id === itemId) : undefined;
    if (!now || item?.kind !== 'note') return;
    const where = cardTarget(now, notebooks);
    if ('refusal' in where) return;
    const card = { ...where, title: t('createNote.untitled'), body: continuationBody(where.folder, { path: item.path, title }, t('continue.prefix'), where.notebookId) };
    void insertNewCard({ row: now, at: { after: itemId }, card, capture, finish, create: taking, current, change, save, onError }).then(placed => placed && open(placed.note));
  };
  return {
    continueCard: note => {
      const itemId = taking && noteItemId(current() ?? row, note);
      if (!itemId) return false;
      continueItem(itemId, note.title);
      return true;
    },
    open,
    continueItem,
    ...(refused ? { refused } : {}),
  };
}
