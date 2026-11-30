import { COMPILATION_MAX_ITEMS, type CompilationRow } from '@mygitnotes/core/compilation';
import { type FilingPlace, filingPlan, type FilingRefusal } from '@mygitnotes/core/compilation-filing';
import type { NoteListItem } from '@mygitnotes/core/note-query';
import { pendingNote } from './board/add.js';
import type { FilingNote } from './filing-actions.js';
import type { I18nContextValue } from './i18n/index.js';

/**
 * Whether a compilation of the 放進合輯 list takes the notes: `ok`; `held` when it holds every one of them already
 * (「已在」); `refused` with the reason shown under it. A pending live note has no path until its first check-in, so
 * it cannot be a custom compilation's item yet (release E open question E2: refused with the reason).
 */
export type FilingRowState = { kind: 'ok'; } | { kind: 'held'; } | { kind: 'refused'; reason: FilingRefusal | 'pending'; };

export function filingRowState(row: CompilationRow, notes: readonly FilingNote[], writable: boolean): FilingRowState {
  if (!writable) return { kind: 'refused', reason: 'readOnly' };
  if (row.kind === 'custom' && notes.some(pendingNote)) return { kind: 'refused', reason: 'pending' };
  const plan = filingPlan(row, notes);
  if (plan.kind === 'refused') return { kind: 'refused', reason: plan.reason };
  return plan.added.length ? { kind: 'ok' } : { kind: 'held' };
}

/** The sentence a refusal reads as under its row. */
export function filingRefusalText(reason: FilingRefusal | 'pending', row: CompilationRow, t: I18nContextValue['t']): string {
  switch (reason) {
    case 'readOnly':
      return t('filing.readOnly');
    case 'filter':
      return t('filing.filter');
    case 'otherNotebook':
      return t('filing.otherNotebook', { title: row.name });
    case 'notTaken':
      return t('filing.notTaken');
    case 'full':
      return t('filing.full', { count: String(COMPILATION_MAX_ITEMS) });
    case 'self':
      return t('compilation.nestSelf');
    case 'nested':
      return t('compilation.nestDeep');
    case 'pending':
      return t('filing.pending');
  }
}

/** One choice of 「接在哪張卡片後」: the end, a chapter's end, or right after an item. `nested` items sit inside a chapter. */
export interface AfterChoice {
  value: string;
  label: string;
  at?: FilingPlace;
  nested?: boolean;
}

const fileName = (path: string) => path.slice(path.lastIndexOf('/') + 1);

/** The choices of 「接在哪張卡片後」 for a custom compilation: 「最後」 first, then its chapters and items in order, an item named by its note's title once known. */
export function afterChoices(row: Extract<CompilationRow, { kind: 'custom'; }>, titles: readonly Pick<NoteListItem, 'notebookId' | 'path' | 'title'>[], t: I18nContextValue['t']): AfterChoice[] {
  const choices: AfterChoice[] = [{ value: 'end', label: t('filing.atEnd') }];
  let inChapter = false;
  for (const item of row.items) {
    if (item.kind === 'heading') {
      inChapter = true;
      choices.push({ value: `chapter:${item.id}`, label: t('filing.chapterEnd', { title: item.title }), at: { chapter: item.id } });
      continue;
    }
    const label = item.kind === 'youtube' ? item.title || item.videoId : titles.find(note => note.notebookId === item.notebookId && note.path === item.path)?.title || fileName(item.path);
    choices.push({ value: `after:${item.id}`, label, at: { after: item.id }, nested: inChapter });
  }
  return choices;
}

/**
 * The rows of a list in the order they were first shown (zk-F004②): those of `shown` (their keys, in that order) stay
 * where they were and drop out when gone; rows not shown yet follow in the order of `next`. So suggestions that arrive
 * later (the note graph) mark their rows without moving one under the pointer.
 */
export function keptOrder<T>(shown: readonly string[], next: readonly T[], key: (item: T) => string): T[] {
  const byKey = new Map(next.map(item => [key(item), item]));
  const kept = shown.flatMap(shownKey => byKey.has(shownKey) ? [byKey.get(shownKey)!] : []);
  const old = new Set(shown);
  return [...kept, ...next.filter(item => !old.has(key(item)))];
}

/** A folder compilation's folder, relative to its notebook's root (null for the root), as a move names it. */
export function folderInNotebook(folder: string, root: string): string | null {
  const base = root.replace(/\/$/, '');
  return folder === base ? null : folder.startsWith(`${base}/`) ? folder.slice(base.length + 1) : folder;
}
