import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { noteRefKey } from '@mygitnotes/core/note-query';
import { useNoteEditing } from './note-editing.js';
import { usePhone } from './use-phone.js';

/** A note slot of an open compilation: a Book section or a lane card, and the note's `noteRefKey`. */
export interface EditingSlot {
  /** The card or section id: an item id, plus the note path for a folder sub-section. */
  slot: string;
  key: string;
  /** Text the editor selects when it takes focus, so typing replaces it (a new note's placeholder body); the caret goes to the end where it is not found. */
  select?: string;
}

export interface CompilationEditing {
  /**
   * Whether every slot is its note's editor, as a Focus pane is: wider than a phone. On a phone a slot reads, and one at a
   * time edits in place after a double tap.
   */
  everyEditor: boolean;
  /** On a phone, the slot that edits in place; always null where every slot is an editor. */
  editing: EditingSlot | null;
  /** Where every slot is an editor: the slot that has or last had focus, whose editor the shared toolbar serves. */
  focused: EditingSlot | null;
  /** A slot asked to take focus (a note just inserted, a contents jump): its editor mounts, comes into view and focuses. */
  request: EditingSlot | null;
  /**
   * On a phone, saves the slot being edited, then edits `next`; false (and nothing changes) when that save failed. Where
   * every slot is an editor, asks `next`'s editor to take focus.
   */
  start: (next: EditingSlot) => Promise<boolean>;
  /**
   * Saves the compilation's editors and lets its order go (a page turn, a change of arrangement, a note inserted); false when
   * a save failed. On a phone the slot being edited returns to reading.
   */
  finish: () => Promise<boolean>;
  /** Focus arrived in `slot`'s editor or heading. */
  enter: (slot: EditingSlot) => void;
  /** Focus left the compilation: no slot holds the order or the toolbar any more. */
  leave: () => void;
  /** `slot`'s editor took the focus it was asked to. */
  served: (slot: string) => void;
  /** A slot's editor mounted, for `finish` to save; returns its unmount. */
  mount: (key: string) => () => void;
  /** Counts the compilation's own changes (a move, an item added or removed): a held order is taken again from each. */
  generation: number;
  /** The compilation itself changed: the order held for the slot in focus becomes the new one. */
  rehold: () => void;
}

/**
 * The editing state of one open compilation. Wider than a phone every note slot is its note's editor and the state follows
 * focus; on a phone at most one slot edits at a time, and a slot only gives way once its note is saved, so a failed save
 * keeps it in edit mode with the editor's notice.
 */
export function useCompilationEditing(): CompilationEditing {
  const { saveEditors, refreshNotes } = useNoteEditing();
  const everyEditor = !usePhone();
  const [editing, setEditing] = useState<EditingSlot | null>(null);
  const [focused, setFocused] = useState<EditingSlot | null>(null);
  const [request, setRequest] = useState<EditingSlot | null>(null);
  const [generation, setGeneration] = useState(0);
  const rehold = useCallback(() => setGeneration(count => count + 1), []);
  const current = useRef<EditingSlot | null>(null);
  /** The notes of the mounted editors, each counted per editor. */
  const mounted = useRef(new Map<string, number>());
  // Requests run one after another, so two quick clicks cannot both save and then both win.
  const queue = useRef<Promise<boolean> | Promise<void>>(Promise.resolve());
  const commit = useCallback((next: EditingSlot | null) => {
    current.current = next;
    setEditing(next);
  }, []);
  /**
   * Saves `keys`, then, when an editor wrote its note, reads the notes again so a slot that reads shows them as saved; false when a
   * save failed. An editor with nothing to save leaves the notes as they are: reading every note again would hold each page turn.
   */
  const save = useCallback(async (keys: readonly string[]) => {
    if (!keys.length) return true;
    try {
      const outcome = await saveEditors(keys);
      if (outcome === 'failed') return false;
      if (outcome === 'unchanged') return true;
    } catch {
      return false;
    }
    try {
      await refreshNotes();
    } catch {
      // The editor's own save already succeeded; a stale reading view heals on the next refresh.
    }
    return true;
  }, [saveEditors, refreshNotes]);
  const run = useCallback((task: () => Promise<boolean>) => {
    const result = queue.current.then(task);
    queue.current = result;
    return result;
  }, []);
  const switchTo = useCallback((next: EditingSlot | null) =>
    run(async () => {
      const from = current.current;
      if (from && from.slot !== next?.slot && !await save([from.key])) return false;
      commit(next);
      return true;
    }), [run, save, commit]);
  const start = useCallback(async (next: EditingSlot) => {
    if (!everyEditor) return switchTo(next);
    setFocused(next);
    setRequest(next);
    return true;
  }, [everyEditor, switchTo]);
  const finish = useCallback(() => {
    if (!everyEditor) return switchTo(null);
    return run(async () => {
      if (!await save([...mounted.current.keys()])) return false;
      setFocused(null);
      return true;
    });
  }, [everyEditor, switchTo, run, save]);
  const enter = useCallback((slot: EditingSlot) => setFocused(shown => shown?.slot === slot.slot && shown.key === slot.key ? shown : { slot: slot.slot, key: slot.key }), []);
  const leave = useCallback(() => setFocused(null), []);
  const served = useCallback((slot: string) => setRequest(shown => shown?.slot === slot ? null : shown), []);
  const mount = useCallback((key: string) => {
    mounted.current.set(key, (mounted.current.get(key) ?? 0) + 1);
    return () => {
      const count = (mounted.current.get(key) ?? 1) - 1;
      if (count > 0) mounted.current.set(key, count);
      else mounted.current.delete(key);
    };
  }, []);
  return useMemo(() => ({ everyEditor, editing: everyEditor ? null : editing, focused: everyEditor ? focused : null, request: everyEditor ? request : null, start, finish, enter, leave, served, mount, generation, rehold }), [everyEditor, editing, focused, request, start, finish, enter, leave, served, mount, generation, rehold]);
}

const CompilationEditingContext = createContext<CompilationEditing | null>(null);
export const CompilationEditingProvider = CompilationEditingContext.Provider;

/** The open compilation's editing state; a note slot only exists inside one. */
export function useCompilationEditingContext(): CompilationEditing {
  const context = useContext(CompilationEditingContext);
  if (!context) throw new Error('useCompilationEditingContext must be used within a CompilationEditingProvider');
  return context;
}

/**
 * The order of `items` while a slot edits or holds focus (E11): the order they had when that began, members that arrive
 * appended, members that left kept, each as the latest copy there is. With nothing held, `items` as they are.
 */
export function holdOrder<T extends { id: string; }>(items: readonly T[], held: readonly T[] | null): T[] {
  if (!held) return [...items];
  const live = new Map(items.map(item => [item.id, item]));
  const kept = held.map(item => live.get(item.id) ?? item);
  const known = new Set(held.map(item => item.id));
  return [...kept, ...items.filter(item => !known.has(item.id))];
}

/**
 * `items` in the order `holdOrder` keeps while the open compilation edits a slot (a phone) or a slot holds focus, so an
 * autosave never moves the note being typed in; as they are otherwise. A change the reader makes to the compilation itself
 * (a move, an item added or removed) shows at once: the order is taken again from it.
 */
export function useHeldOrder<T extends { id: string; }>(items: readonly T[]): T[] {
  const { editing, focused, generation } = useCompilationEditingContext();
  const holding = Boolean(editing ?? focused);
  const [held, setHeld] = useState<{ items: readonly T[]; generation: number; } | null>(null);
  // Derived while rendering, so the order captured is the one on screen when editing began.
  if (holding && (!held || held.generation !== generation)) setHeld({ items, generation });
  else if (!holding && held) setHeld(null);
  return holdOrder(items, holding && held?.generation === generation ? held.items : null);
}

/**
 * `notes` in the order and with the copies `useHeldOrder` keeps while a slot edits. A note's `id` is not unique
 * across folders and notebooks (two `index.md`), so they are held under their repository key.
 */
export function useHeldNotes<T extends { notebookId: string; path: string; }>(notes: readonly T[]): T[] {
  return useHeldOrder(notes.map(note => ({ id: noteRefKey(note), note }))).map(held => held.note);
}
