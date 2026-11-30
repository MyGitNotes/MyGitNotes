import { type NoteListItem } from '@mygitnotes/core/note-query';
import { planTagAdd, planTagDelete } from '@mygitnotes/core/tag-ops';
import { useState } from 'react';
import { applyTagEntries, PartialTagChangeError, skippedTagNotice, wasSkipped } from '../lib/tag-changes.js';
import { repositoryOf } from '../lib/workspace-repositories.js';
import { fetchFiles, type FileResult, mutateFile } from '../lib/files-api.js';
import type { I18nContextValue } from '../lib/i18n/index.js';
import type { useTagOperations } from '../lib/use-tag-operations.js';
import type { WorkspaceState } from './workspace-state.js';
import { baseName } from '../lib/paths.js';
import { retargetLive } from '../lib/live-api.js';
import type { FileChangeScope } from '../lib/file-change-scope.js';

/** What a tag or move reads of a note: where it is, its tags, and whether it is a pending live note. */
type FiledNote = Pick<NoteListItem, 'notebookId' | 'path' | 'tags' | 'live'>;

interface Params {
  selectedNotes: NoteListItem[];
  clearSelection: () => void;
  onUpdateNoteStatus: (note: NoteListItem, newStatus: string) => Promise<boolean>;
  beforeFileChange: (scope?: FileChangeScope) => Promise<void>;
  onFilesChanged: (result: FileResult) => Promise<void>;
  repositories: WorkspaceState['repositories'];
  remote: boolean;
  canWrite: boolean;
  t: I18nContextValue['t'];
  invalidateNotes: () => void;
  setRepositoryRevision: WorkspaceState['setRepositoryRevision'];
  setActionError: WorkspaceState['setActionError'];
  tagOperations: ReturnType<typeof useTagOperations>;
  config: WorkspaceState['config'];
}

/** Bulk set-status, add/remove-tag, and move-to-folder for the selected browse notes. Each writes
 * through the exact same APIs a single-note edit uses (`onUpdateNoteStatus`, `/api/tags/apply`,
 * `/api/files`), just looped or batched across the selection, so both local and remote workspaces
 * work without any new endpoint. */
export function useBulkNoteActions({ selectedNotes, clearSelection, onUpdateNoteStatus, beforeFileChange, onFilesChanged, repositories, remote, canWrite, t, invalidateNotes, setRepositoryRevision, setActionError, tagOperations, config }: Params) {
  const [bulkBusy, setBulkBusy] = useState(false);

  const runBulkStatus = async (status: string) => {
    if (!canWrite || bulkBusy || selectedNotes.length === 0) return;
    setActionError('');
    setBulkBusy(true);
    try {
      for (const note of selectedNotes) {
        if (!(await onUpdateNoteStatus(note, status))) return;
      }
      clearSelection();
    } finally {
      setBulkBusy(false);
    }
  };

  /**
   * Adds or removes `tag` on `notes` through `/api/tags/apply`, one commit per repository, recorded for undo: `empty`
   * when no note changes, `failed` when refused or the write failed (the page says why).
   */
  const tagNotes = async (notes: FiledNote[], kind: 'add' | 'remove', tag: string): Promise<'done' | 'empty' | 'failed'> => {
    if (!canWrite || bulkBusy || notes.length === 0 || !tag.trim()) return 'failed';
    setActionError('');
    setBulkBusy(true);
    try {
      const plan = kind === 'add' ? planTagAdd(notes, tag) : planTagDelete(notes, tag);
      if (plan.affected.length === 0) return 'empty';
      const entries = plan.affected.map(({ path, notebookId, nextTags }) => ({ path, notebookId, tags: nextTags }));
      const label = { key: kind === 'add' ? 'bulk.tagAddedLabel' as const : 'bulk.tagRemovedLabel' as const, params: { tag, count: plan.affected.length } };
      let skipped: Awaited<ReturnType<typeof applyTagEntries>>;
      try {
        skipped = await applyTagEntries(repositories, entries, t(label.key, label.params), (repository, revision) => {
          if (remote && revision) setRepositoryRevision(repository.id, revision);
        });
      } catch (error) {
        // Repositories committed before the failure keep their change, so their part stays undoable.
        if (error instanceof PartialTagChangeError) tagOperations.record(kind, label, { ...plan, affected: plan.affected.filter(entry => error.committed.includes(repositoryOf(repositories, entry.notebookId)?.id ?? '') && !wasSkipped(error.skipped, entry)) });
        throw error;
      } finally {
        if (!remote) invalidateNotes();
      }
      // A compilation the server skipped kept its tags: the undo leaves it alone, and the page names it.
      const written = plan.affected.filter(entry => !wasSkipped(skipped, entry));
      if (written.length) tagOperations.record(kind, label, { ...plan, affected: written });
      if (skipped.length) setActionError(skippedTagNotice(t, skipped));
      return 'done';
    } catch (error) {
      setActionError([(error as Error).message, error instanceof PartialTagChangeError ? skippedTagNotice(t, error.skipped) : ''].filter(Boolean).join(' '));
      return 'failed';
    } finally {
      setBulkBusy(false);
    }
  };

  const runBulkTag = async (kind: 'add' | 'remove', tag: string) => {
    if (await tagNotes(selectedNotes, kind, tag) === 'done') clearSelection();
  };

  /**
   * Moves `notes` into `destinationFolder` of `notebookId` (null for its root): a pending live note (未歸檔) is
   * retargeted, the rest moved as files. False when refused or a move failed (the page says why).
   */
  const moveNotes = async (notes: FiledNote[], notebookId: string, destinationFolder: string | null): Promise<boolean> => {
    if (!canWrite || bulkBusy || notes.length === 0) return false;
    const notebook = config?.notebooks.find(nb => nb.id === notebookId);
    if (!notebook) return false;
    setActionError('');
    setBulkBusy(true);
    let changed: FileResult | undefined;
    let operationError: Error | undefined;
    // A pending live note (未歸檔) has no file yet: its move sets where its check-in files it, and the rest move as files.
    const drafts = notes.filter(note => note.live?.pending);
    const moved = notes.filter(note => !note.live?.pending);
    let retargeted = false;
    try {
      for (const draft of drafts) {
        await retargetLive(notebookId, draft.path, { folder: destinationFolder ?? '' });
        retargeted = true;
      }
      const root = notebook.root.replace(/\/$/, '');
      const targetDir = destinationFolder ? `${root}/${destinationFolder}` : root;
      if (moved.length) await beforeFileChange({ notebookId, paths: moved.flatMap(note => [note.path, `${targetDir}/${baseName(note.path)}`]) });
      let currentRevision = moved.length ? (await fetchFiles(notebookId)).revision : '';
      for (const note of moved) {
        const destination = `${targetDir}/${baseName(note.path)}`;
        if (destination === note.path) continue;
        const result = await mutateFile({ kind: 'move', notebookId, path: note.path, destination }, currentRevision);
        currentRevision = result.revision;
        changed = changed ? { ...result, pathMap: { ...changed.pathMap, ...result.pathMap }, deletedPaths: [...changed.deletedPaths, ...result.deletedPaths] } : result;
      }
    } catch (error) {
      operationError = error as Error;
    }
    if (retargeted) invalidateNotes();
    try {
      if (changed) await onFilesChanged(changed);
    } catch (error) {
      operationError = operationError ? new Error(`${operationError.message}; ${(error as Error).message}`) : error as Error;
    } finally {
      setBulkBusy(false);
    }
    if (operationError) setActionError(operationError.message);
    return !operationError;
  };

  const runBulkMove = async (notebookId: string, destinationFolder: string | null) => {
    if (await moveNotes(selectedNotes, notebookId, destinationFolder)) clearSelection();
  };

  return { bulkBusy, runBulkStatus, runBulkTag, runBulkMove, tagNotes, moveNotes };
}
