import { createContext, useContext } from 'react';
import type { CompilationHeadingItem, CompilationItem, CompilationRow } from '@mygitnotes/core/compilation';
import { noteRefKey } from '@mygitnotes/core/note-query';
import type { BoardNoteReceipt } from './compilation-actions.js';
import type { EditingSlot } from './compilation-editing.js';

/**
 * Where a new item goes in a custom compilation: before an item, after one (an empty chapter's heading), or at the
 * end. It names items, not an index, so a reorder while a picker is open still inserts where the reader pointed.
 */
export type InsertAt = { before: string; } | { after: string; } | { end: true; };

export const INSERT_END: InsertAt = { end: true };

/** A stable key for a place, to tell which gap a draft chapter heading belongs to. */
export const insertKey = (at: InsertAt) => 'before' in at ? `before:${at.before}` : 'after' in at ? `after:${at.after}` : 'end';

/** The index in `items` that `at` names; the end when the item it names is gone. */
export function insertionIndex(items: readonly { id: string; }[], at: InsertAt): number {
  if ('end' in at) return items.length;
  const index = items.findIndex(item => item.id === ('before' in at ? at.before : at.after));
  if (index < 0) return items.length;
  return 'before' in at ? index : index + 1;
}

/** `items` with `item` at `index` (clamped to the list). Before a chapter heading is the end of the chapter above it. */
export function insertItemAt<T>(items: readonly T[], item: T, index: number): T[] {
  const at = Math.max(0, Math.min(index, items.length));
  return [...items.slice(0, at), item, ...items.slice(at)];
}

/** A custom compilation with `item` inserted where `at` points. */
export function insertIntoRow(row: Extract<CompilationRow, { kind: 'custom'; }>, item: CompilationItem, at: InsertAt): Extract<CompilationRow, { kind: 'custom'; }> {
  return { ...row, items: insertItemAt(row.items, item, insertionIndex(row.items, at)) };
}

/** A chapter heading titled `title`, trimmed; undefined for a title with nothing in it. */
export function chapterItem(title: string, id: string = crypto.randomUUID()): CompilationHeadingItem | undefined {
  const trimmed = title.trim().slice(0, 100);
  return trimmed ? { id, kind: 'heading', title: trimmed } : undefined;
}

/** The slot id a dynamic compilation gives the member at `path`, as `compilationRowItems` names it. */
export const dynamicSlot = (row: CompilationRow, path: string) => `dynamic:${row.id}:${path}`;

/** What adding a new note to a compilation needs from the workspace and the open compilation. */
export interface NewNoteInsert {
  row: CompilationRow;
  /** Custom compilations: where the note's item goes. */
  at: InsertAt;
  /**
   * Where the note is created: the compilation's notebook root for a custom one, or the folder or tag a dynamic
   * one draws from, so the note is one of its members.
   */
  context: { notebookId: string; folder?: string; tag?: string; };
  /** Reads the rows now for a write made later; see `CompilationController.capture`. */
  capture: () => (() => boolean) | undefined;
  /** Saves and ends the slot that edits, so the order is not held while the new item is placed. */
  finish: () => Promise<boolean>;
  /** Creates the blank note without opening it, as the board's 卡片 tool does. */
  create: (context: NewNoteInsert['context']) => Promise<BoardNoteReceipt>;
  /** The compilation's row as it is now, after the note was created. */
  current: () => CompilationRow | undefined;
  change: (row: CompilationRow) => boolean;
  save: () => Promise<boolean>;
  /** Starts editing the new note's slot in place. */
  start: (slot: EditingSlot) => Promise<boolean>;
  /** The placeholder text of a new note's body, selected when its editor opens so typing replaces it. */
  select?: string;
  onError: (message: string) => void;
  newId?: () => string;
}

/**
 * Creates a blank note and edits it in place in the compilation: a custom compilation pins it where `at` points
 * (the note is taken away again when the compilation cannot hold it); a dynamic one picks it up from its source.
 * Resolves the slot that edits, or undefined when nothing was added.
 */
export async function insertNewNote({ row, at, context, capture, finish, create, current, change, save, start, select, onError, newId = () => crypto.randomUUID() }: NewNoteInsert): Promise<EditingSlot | undefined> {
  const fresh = capture();
  if (!fresh || !await finish()) return undefined;
  let receipt: BoardNoteReceipt;
  try {
    receipt = await create(context);
  } catch (error) {
    onError(error instanceof Error ? error.message : String(error));
    return undefined;
  }
  const key = noteRefKey(receipt.note);
  let slot: string;
  if (row.kind === 'custom') {
    const now = current();
    const item: CompilationItem = { id: newId(), kind: 'note', notebookId: receipt.note.notebookId, path: receipt.note.path };
    if (!fresh() || now?.kind !== 'custom' || now.path !== row.path || !change(insertIntoRow(now, item, at))) {
      await receipt.rollback().catch((error: unknown) => onError(error instanceof Error ? error.message : String(error)));
      return undefined;
    }
    void save();
    slot = item.id;
  } else slot = dynamicSlot(row, receipt.note.path);
  const editing: EditingSlot = { slot, key, ...(select ? { select } : {}) };
  await start(editing);
  return editing;
}

/** What a card is: the composer's title line and body, the notebook and folder it is written to, and its tags. */
export interface CardRequest {
  notebookId: string;
  folder: string;
  tags: string[];
  title: string;
  body: string;
}

/** What adding a card to a compilation needs: `NewNoteInsert`'s writes, with the card's text and place instead of a blank note's. */
export interface NewCardInsert extends Pick<NewNoteInsert, 'row' | 'at' | 'capture' | 'finish' | 'current' | 'change' | 'save' | 'onError' | 'newId'> {
  card: CardRequest;
  /** Writes the card without opening it. */
  create: (card: CardRequest) => Promise<BoardNoteReceipt>;
}

/**
 * Writes a card for a compilation (新增卡片): a custom compilation gains its `note` item where `at` points, and the card is taken away
 * again when the compilation cannot hold it (it changed file, another write took it, or it refused the item); a dynamic one takes the
 * card through its tag or folder, so nothing else is written. Resolves the card and its item, or undefined when nothing was added.
 */
export async function insertNewCard({ row, at, card, capture, finish, create, current, change, save, onError, newId = () => crypto.randomUUID() }: NewCardInsert): Promise<{ note: BoardNoteReceipt['note']; item?: string; } | undefined> {
  const fresh = capture();
  if (!fresh || !await finish()) return undefined;
  let receipt: BoardNoteReceipt;
  try {
    receipt = await create(card);
  } catch (error) {
    onError(error instanceof Error ? error.message : String(error));
    return undefined;
  }
  if (row.kind !== 'custom') return { note: receipt.note };
  const now = current();
  const item: CompilationItem = { id: newId(), kind: 'note', notebookId: receipt.note.notebookId, path: receipt.note.path };
  if (!fresh() || now?.kind !== 'custom' || now.path !== row.path || !change(insertIntoRow(now, item, at))) {
    await receipt.rollback().catch((error: unknown) => onError(error instanceof Error ? error.message : String(error)));
    return undefined;
  }
  void save();
  return { note: receipt.note, item: item.id };
}

/** What a menu of the insertion line or the end row can add; a card only from the list's ＋ on the 合輯 page, where its composer opens. */
export type InsertChoice = 'card' | 'note' | 'existing' | 'chapter' | 'asset';

/** The open compilation's insertion controls, for the book and its contents; absent where nothing may be added. */
export interface CompilationInsert {
  /** Insertion lines between items: custom compilations only, and only while their order is the file's. */
  gaps: boolean;
  /** Hides the lines while an item is dragged. */
  dragging: boolean;
  /** What the menus offer; a dynamic compilation offers a new note and a card only. */
  choices: readonly InsertChoice[];
  /** Choices shown disabled, with the reason they are not offered here. */
  refused?: Partial<Record<InsertChoice, string>>;
  choose: (choice: InsertChoice, at: InsertAt) => void;
  /** The place a chapter heading is being titled at, if any. */
  draftChapter: InsertAt | null;
  /** Saves the drafted heading; an empty title drops the draft. */
  saveChapter: (title: string) => void;
  cancelChapter: () => void;
}

export const CompilationInsertContext = createContext<CompilationInsert | undefined>(undefined);
export const useCompilationInsert = () => useContext(CompilationInsertContext);
