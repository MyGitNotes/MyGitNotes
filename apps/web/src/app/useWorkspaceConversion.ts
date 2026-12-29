import type { QueryClient } from '@tanstack/react-query';
import { DEFAULT_NOTE_QUERY, type NotebookFacets, type NoteQuery, type NoteRef } from '@mygitnotes/core/note-query';
import { deleteNote, fetchGitStatus } from '../lib/api.js';
import type { CompilationActions } from '../lib/compilation-actions.js';
import { planNewCompilation } from '../lib/compilation-create.js';
import { initialCompilationStatus } from '../lib/compilation-status.js';
import type { I18nContextValue } from '../lib/i18n/index.js';
import type { NoteFocus } from '../lib/use-note-focus.js';
import { settleNoteQueries } from '../lib/use-note-queries.js';
import type { GitStatus, NotebookConfig, NoteItem } from '../lib/types.js';
import type { WorkspaceState } from './workspace-state.js';
import { useCompilationConversion } from './useCompilationConversion.js';

interface Params {
  notebooks: readonly NotebookConfig[];
  remote: boolean;
  actions: CompilationActions;
  readNoteForChange: (note: NoteRef) => Promise<NoteItem>;
  readDraft: WorkspaceState['readDraft'];
  updateDraft: WorkspaceState['updateDraft'];
  invalidateNotes: () => void;
  setGitStatus: (status: GitStatus) => void;
  queryClient: QueryClient;
  flushEditors: () => Promise<boolean>;
  navigate: (to: string, options: { replace: true; }) => void;
  noteFocus: NoteFocus;
  /** The Notes list's query, whose filters 目前的篩選 stores. */
  query: Partial<NoteQuery>;
  facets: Record<string, NotebookFacets> | undefined;
  t: I18nContextValue['t'];
}

/** 轉換 wired to the workspace: files read with their drafts, a new compilation placed as 新增合輯 places one, taken back as the 卡片 tool's note is. */
export function useWorkspaceConversion({ notebooks, remote, actions, readNoteForChange, readDraft, updateDraft, invalidateNotes, setGitStatus, queryClient, flushEditors, navigate, noteFocus, query, facets, t }: Params) {
  const filter = { ...DEFAULT_NOTE_QUERY, ...query };
  return useCompilationConversion({
    notebooks,
    actions,
    read: ref => readNoteForChange(ref).catch(() => null),
    ...(remote ? { drafted: ({ notebookId, path }: NoteRef) => readDraft(notebookId, path) !== undefined } : {}),
    plan: row => {
      const notebook = notebooks.find(candidate => candidate.id === row.notebookId);
      if (!notebook) throw new Error(`Notebook ${row.notebookId} is not configured.`);
      return planNewCompilation(row, notebook, '', row.name, initialCompilationStatus([...notebooks], notebook.id, facets), path => remote && readDraft(notebook.id, path) !== undefined);
    },
    discard: async ({ notebookId, path }) => {
      if (remote) return updateDraft(notebookId, path, null);
      await deleteNote(path, { noCommit: true, notebookId });
      invalidateNotes();
      void fetchGitStatus().then(answer => setGitStatus(answer.status), () => {});
    },
    flushEditors,
    settle: written => void settleNoteQueries(queryClient, [written.notebookId], written),
    navigate,
    focus: noteFocus,
    filter: { notebookId: filter.notebookId, folders: filter.folders, descendants: filter.descendants, tags: filter.tags, tagMode: filter.tagMode, status: filter.status, kind: filter.kind, showHidden: filter.showHidden },
    t,
  });
}
