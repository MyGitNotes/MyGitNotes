import { useEffect, useRef, useState } from 'react';
import { type CompilationRow, compilationToFocus, focusToCompilation, NamedFocusError, updateCompilationText } from '@mygitnotes/core/compilation';
import type { FocusLayout } from '@mygitnotes/core/focus-page';
import type { NoteRef } from '@mygitnotes/core/note-query';
import type { CompilationActions } from '../lib/compilation-actions.js';
import type { NewCompilation } from '../lib/compilation-create.js';
import { compilationMetadata, parseCompilationNote } from '../lib/compilation-rows.js';
import type { CommandSpec } from '../lib/commands/registry.js';
import { CURRENT_FOCUS } from '../lib/focus-view.js';
import type { DefaultFocusSnapshot } from '../lib/use-note-focus.js';
import { defaultFocusCompilation, focusTabsOf, type NotesFilter, notesFilterSource, type ToCompilationAnswer, type ToFocusUnavailable, toFocusUnavailable } from '../lib/focus-convert.js';
import type { I18nContextValue } from '../lib/i18n/index.js';
import type { WrittenNote } from '../lib/use-note-queries.js';
import { compilationsRoute, focusRoute, notebookRoute } from '../lib/routes.js';
import type { NotebookConfig } from '../lib/types.js';
import { ConversionNotice, ToFocusDialog } from '../components/ConvertDialogs.js';

/** How long a conversion's notice offers 復原. */
export const CONVERSION_UNDO_MS = 10_000;

/** A file as it reads now (a hosted draft included). */
export interface ConvertedFile {
  content?: string;
  metadata: Record<string, unknown>;
}

/** The parts of the Notes page's Focus a conversion reads and changes. */
export interface ConversionFocus {
  notebookId: string;
  /** The Focus shown: `current`, a named Focus's id, or null while none is. */
  shown: string | null;
  focuses: readonly { id: string; legacy: boolean; readOnly: boolean; path?: string; }[];
  notebookOf: (path: string) => string;
  /** The default Focus's tree, tabs by path. */
  defaultLayout: () => FocusLayout | null | undefined;
  /** Resets the default Focus to one empty pane, its view moved to `id` (the compilation it became); what 復原 restores. */
  releaseDefault: (id: string) => DefaultFocusSnapshot;
  restoreDefault: (snapshot: DefaultFocusSnapshot) => void;
  /** The Notes page no longer shows `id` first: the default Focus stands in for it next time. */
  forget: (id: string) => void;
}

interface Params {
  notebooks: readonly NotebookConfig[];
  actions: Pick<CompilationActions, 'save' | 'create' | 'canWrite'>;
  /** The file at `ref` as it reads now, null when there is none. */
  read: (ref: NoteRef) => Promise<ConvertedFile | null>;
  /** Where a new compilation is written, and its text: `planNewCompilation`. */
  plan: (row: CompilationRow) => Promise<NewCompilation>;
  /** Online, whether this browser holds a draft at `ref`; absent locally, where every file is written in place. */
  drafted?: (ref: NoteRef) => boolean;
  /** Takes a new file back: a hosted draft is dropped, a local uncommitted file deleted. */
  discard: (ref: NoteRef) => Promise<void>;
  flushEditors: () => Promise<boolean>;
  /**
   * Shows the file as written (null: gone) in the note queries at once, so the page landed on lists it where it belongs
   * now, and reads them again in the background; the conversion lands without waiting for that.
   */
  settle: (written: WrittenNote) => unknown;
  navigate: (to: string, options: { replace: true; }) => void;
  focus: ConversionFocus;
  /** The Notes filters in force, which 目前的篩選 stores. */
  filter: NotesFilter;
  t: I18nContextValue['t'];
}

/** A conversion 復原 can take back: the file, its text before (null: it was new) and the text the conversion left. */
interface Undoable {
  kind: 'compilation' | 'focus';
  name: string;
  ref: NoteRef;
  id: string;
  before: ConvertedFile | null;
  /** Online, the file had no draft before the conversion: 復原 drops the one it made rather than drafting its old text. */
  undrafted?: boolean;
  after: string | undefined;
  snapshot?: DefaultFocusSnapshot;
  /** Where 復原 returns. */
  back: string;
  error?: string;
}

/** What 轉成 Focus asks before it writes: the compilation, how many notes open as tabs, or why it cannot. */
export interface ToFocusRequest {
  ref: NoteRef;
  name: string;
  notes: number;
  unavailable?: ToFocusUnavailable;
}

/**
 * 轉換 (spec 2026-11-29-focus-compilation): 轉成合輯 from the Notes page's Focus menu and 轉成 Focus from the 合輯 page,
 * each one write of the file (a new file for the default Focus) that replaces the address with the page the
 * compilation now belongs to, then a notice whose 復原 takes it back for ten seconds, refused once the file changed.
 */
export function useCompilationConversion({ notebooks, actions, read, drafted, plan, discard, flushEditors, settle, navigate, focus, filter, t }: Params) {
  const [undoable, setUndoable] = useState<Undoable | null>(null);
  const [asking, setAsking] = useState<ToFocusRequest | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const offer = (next: Undoable) => {
    clearTimeout(timer.current);
    setUndoable(next);
    timer.current = setTimeout(() => setUndoable(null), CONVERSION_UNDO_MS);
  };
  const dismiss = () => {
    clearTimeout(timer.current);
    setUndoable(null);
  };
  /** The compilation at `ref` as stored, with its text; throws when it does not read. */
  const stored = async (ref: NoteRef) => {
    const file = await read(ref);
    const row = file && parseCompilationNote({ ...ref, title: '', content: file.content }, notebooks).row;
    if (!file || !row) throw new Error(t('convert.unreadable'));
    return { file, row };
  };
  /** Writes `next` over the stored file's text, keeping every byte it does not change; the text it left. */
  const rewrite = async (ref: NoteRef, file: ConvertedFile, next: CompilationRow) => {
    const text = updateCompilationText(file.content, next);
    await actions.save(ref, text, compilationMetadata(next));
    return (await read(ref))?.content ?? text;
  };

  /** 轉成合輯 of the Focus shown: a named Focus changes its display; the default Focus becomes a new compilation and starts empty. */
  const toCompilation = async (answer: ToCompilationAnswer) => {
    if (!await flushEditors()) return;
    const { notebookId } = focus;
    const named = focus.shown && focus.shown !== CURRENT_FOCUS ? focus.focuses.find(entry => entry.id === focus.shown) : undefined;
    if (named?.path) {
      const ref = { notebookId, path: named.path };
      const { file, row } = await stored(ref);
      const undrafted = drafted?.(ref) === false;
      const after = await rewrite(ref, file, focusToCompilation(row, answer.display));
      focus.forget(row.id);
      settle({ ...ref, content: after });
      offer({ kind: 'compilation', name: row.name, ref, id: row.id, before: file, ...(undrafted ? { undrafted } : {}), after, back: focusRoute(notebookId, row.id) });
      navigate(compilationsRoute(notebookId, ref.path), { replace: true });
      return;
    }
    if (focus.shown !== CURRENT_FOCUS) return;
    const row = defaultFocusCompilation({ layout: focus.defaultLayout() ?? { root: { kind: 'pane', id: 'p1', tabs: [] } }, name: answer.name?.trim() || t('compilation.untitled'), notebookId, notebookOf: focus.notebookOf, display: answer.display, contents: answer.contents ?? 'open', filter });
    const next = await plan(row);
    await actions.create(notebookId, next.path, next.content, next.metadata);
    const ref = { notebookId, path: next.path };
    const after = (await read(ref))?.content ?? next.content;
    const snapshot = focus.releaseDefault(row.id);
    settle({ ...ref, content: after });
    offer({ kind: 'compilation', name: row.name, ref, id: row.id, before: null, after, snapshot, back: notebookRoute(notebookId) });
    navigate(compilationsRoute(notebookId, next.path), { replace: true });
  };

  /** Asks 轉成 Focus of the compilation at `ref`: its confirmation, or why it cannot. Throws when the file does not read. */
  const requestToFocus = async (ref: NoteRef) => {
    const { row } = await stored(ref);
    const unavailable = toFocusUnavailable(row, actions.canWrite(ref.notebookId));
    setAsking({ ref, name: row.name, notes: focusTabsOf(row), ...(unavailable ? { unavailable } : {}) });
  };
  /** 轉成 Focus: the file arranged as Focus, every note tabbed, shown on the Notes page. Throws the refusal. */
  const toFocus = async (ref: NoteRef) => {
    if (!await flushEditors()) return;
    const { file, row } = await stored(ref);
    if (!actions.canWrite(ref.notebookId)) throw new Error(t('convert.toFocusReadOnly'));
    let next: CompilationRow;
    try {
      next = compilationToFocus(row);
    } catch (error) {
      throw error instanceof NamedFocusError ? new Error(t(error.code === 'dynamic' ? 'convert.toFocusDynamic' : 'convert.toFocusTabLimit')) : error;
    }
    const undrafted = drafted?.(ref) === false;
    const after = await rewrite(ref, file, next);
    settle({ ...ref, content: after });
    offer({ kind: 'focus', name: row.name, ref, id: row.id, before: file, ...(undrafted ? { undrafted } : {}), after, back: compilationsRoute(ref.notebookId, ref.path) });
    navigate(focusRoute(ref.notebookId, row.id), { replace: true });
  };

  /** 復原: the file's text before, or the new file taken back and the default Focus restored; refused once the file changed. */
  const undo = async () => {
    const last = undoable;
    if (!last || !await flushEditors()) return;
    clearTimeout(timer.current);
    try {
      const now = await read(last.ref);
      if (!now || now.content !== last.after) {
        setUndoable({ ...last, error: t('convert.changedSince', { name: last.name }) });
        return;
      }
      if (last.before && !last.undrafted) await actions.save(last.ref, last.before.content ?? '', last.before.metadata);
      else await discard(last.ref);
      if (last.snapshot !== undefined) focus.restoreDefault(last.snapshot);
      if (last.kind === 'focus') focus.forget(last.id);
      settle({ ...last.ref, content: last.before ? last.before.content ?? '' : null });
      setUndoable(null);
      navigate(last.back, { replace: true });
    } catch (error) {
      setUndoable({ ...last, error: error instanceof Error ? error.message : String(error) });
    }
  };

  const element = (
    <>
      {asking && (
        <ToFocusDialog
          request={asking}
          onClose={() => setAsking(null)}
          onConfirm={async () => {
            await toFocus(asking.ref);
            setAsking(null);
          }}
        />
      )}
      {undoable && (
        <ConversionNotice
          kind={undoable.kind}
          name={undoable.name}
          error={undoable.error}
          onUndo={() => void undo()}
          onDismiss={dismiss}
        />
      )}
    </>
  );
  return { toCompilation, requestToFocus, toFocus, undo, dismiss, notice: undoable, asking, filterAvailable: Boolean(notesFilterSource(filter, focus.notebookId)), element };
}
export type CompilationConversion = ReturnType<typeof useCompilationConversion>;

/** The palette's 「轉成 Focus」 on the 合輯 page, for its open compilation. */
export function toFocusCommand(conversion: Pick<CompilationConversion, 'requestToFocus'>, open: NoteRef | null, t: I18nContextValue['t']): CommandSpec {
  return { id: 'compilation-to-focus', group: 'focus', title: t('convert.toFocus'), description: t('shortcuts.describe.compilationToFocus'), availability: () => open ? { enabled: true } : { enabled: false, reason: t('shortcuts.requiresOpenCompilation') }, run: () => void (open && conversion.requestToFocus(open).catch(() => {})) };
}
