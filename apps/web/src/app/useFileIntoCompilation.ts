import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { NavigateFunction } from 'react-router-dom';
import type { FilingApply, FilingResult } from '../components/FileIntoCompilationDialog.js';
import type { FilingActions, FilingNote } from '../lib/filing-actions.js';
import { compilationsRoute } from '../lib/routes.js';
import type { useBulkNoteActions } from './useBulkNoteActions.js';
import type { useNoteMove } from './useNoteMove.js';
import type { WorkspaceState } from './workspace-state.js';

/** How long the notice after filing stays. */
const NOTICE_MS = 10_000;

type BulkWrites = Pick<ReturnType<typeof useBulkNoteActions>, 'tagNotes' | 'moveNotes'>;

interface Params {
  config: WorkspaceState['config'];
  canWriteNotebook: WorkspaceState['canWriteNotebook'];
  /** Saves every editor first, so a tag or move carries what is typed. */
  flushEditors: () => Promise<boolean>;
  /** One note's move, as its own Move does (`useNoteMove`); a refusal is thrown. */
  relocateFile: ReturnType<typeof useNoteMove>['relocateFile'];
  navigate: NavigateFunction;
}

/** The notes the open dialog files, and what to run once they are filed. */
export interface FilingRequest {
  id: number;
  notes: FilingNote[];
  onFiled?: () => void;
}

const fileName = (path: string) => path.slice(path.lastIndexOf('/') + 1);

/**
 * 放進合輯, the `useOutlineActions` pattern: one dialog at a time, opened from a note's ⋯ or the multi-select bar. The
 * dialog writes a custom compilation's items itself (`useCompilations`); a tag compilation's tag goes through the bulk
 * tag path, and a folder compilation's move through the note's own move for one note and the bulk move for several.
 * After filing, a notice names the compilation with 打開, which opens it on the 合輯 page.
 */
export function useFileIntoCompilation({ config, canWriteNotebook, flushEditors, relocateFile, navigate }: Params) {
  const [request, setRequest] = useState<FilingRequest | null>(null);
  const [notice, setNotice] = useState<FilingResult | null>(null);
  const serial = useRef(0);
  const latest = useRef({ flushEditors, relocateFile, navigate, config });
  useLayoutEffect(() => {
    latest.current = { flushEditors, relocateFile, navigate, config };
  });
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  // 接續這張卡's `continueCard` comes from `useContinueCard`.
  const value: Omit<FilingActions, 'continueCard'> = {
    open: (notes, onFiled) => {
      if (!notes.length || !notes.every(note => canWriteNotebook(note.notebookId))) return;
      setNotice(null);
      setRequest({ id: ++serial.current, notes, ...(onFiled ? { onFiled } : {}) });
    },
    canFile: notebookId => canWriteNotebook(notebookId),
  };

  /** The tag and move writes of the dialog, over the bulk writes of the Notes page. */
  const apply = (bulk: BulkWrites): FilingApply => ({
    tag: async (notes, tag) => await latest.current.flushEditors() && await bulk.tagNotes(notes, 'add', tag) !== 'failed',
    move: async (notes, notebookId, folder) => {
      const { flushEditors: flush, relocateFile: relocate, config: current } = latest.current;
      const [note] = notes;
      const root = current?.notebooks.find(notebook => notebook.id === notebookId)?.root.replace(/\/$/, '');
      if (notes.length === 1 && !note.live?.pending && root !== undefined) {
        await relocate(note, `${folder ? `${root}/${folder}` : root}/${fileName(note.path)}`);
        return true;
      }
      return await flush() && await bulk.moveNotes(notes, notebookId, folder);
    },
  });

  const close = () => setRequest(null);
  const filed = (result: FilingResult) => {
    request?.onFiled?.();
    setRequest(null);
    setNotice(result);
  };
  const openFiled = async () => {
    const shown = notice;
    setNotice(null);
    if (shown && await latest.current.flushEditors()) latest.current.navigate(compilationsRoute(shown.notebookId, shown.path));
  };
  return { value, request, close, apply, filed, notice, openFiled, dismissNotice: () => setNotice(null) };
}
