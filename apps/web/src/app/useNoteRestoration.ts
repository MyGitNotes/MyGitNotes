import { type NoteListItem, type NoteRef } from '@mygitnotes/core/note-query';
import { useLocation, useNavigate } from 'react-router-dom';
import { LIVE_EDIT_PARAM } from '../lib/live-edit-url.js';
import { noteRoute } from '../lib/routes.js';
import React from 'react';
import { fetchGitStatus, readNote, restoreNote, saveNote } from '../lib/api.js';
import { useQueryClient } from '@tanstack/react-query';
import { noteLookupOptions, useNoteQueryScope } from '../lib/use-note-queries.js';
import { draftedNow } from '../lib/new-note.js';
import { noteStatusChange } from '../lib/note-mutations.js';
import type { NoteItem } from '../lib/types.js';
import type { I18nContextValue } from '../lib/i18n/index.js';
import type { WorkspaceState } from './workspace-state.js';
import type { useNoteSaving } from './useNoteSaving.js';

interface Params {
  remote: WorkspaceState['remote'];
  readDraft: WorkspaceState['readDraft'];
  updateDraft: WorkspaceState['updateDraft'];
  setEditingNote: React.Dispatch<React.SetStateAction<NoteListItem | null>>;
  navigate: ReturnType<typeof useNavigate>;
  returnTo: string;
  invalidateNotes: () => void;
  setGitStatus: WorkspaceState['setGitStatus'];
  setActionError: WorkspaceState['setActionError'];
  handleSaveNote: ReturnType<typeof useNoteSaving>['handleSaveNote'];
  readNoteForChange: (note: NoteRef) => Promise<NoteItem>;
  selectedNotebookId: WorkspaceState['selectedNotebookId'];
  canWriteNotebook: WorkspaceState['canWriteNotebook'];
  t: I18nContextValue['t'];
  config: WorkspaceState['config'];
  queryClient: ReturnType<typeof useQueryClient>;
  queryScope: ReturnType<typeof useNoteQueryScope>;
  stageWorkingNote: WorkspaceState['stageWorkingNote'];
  revisionFor: WorkspaceState['revisionFor'];
  location: ReturnType<typeof useLocation>;
  /** Whether a note being edited live (編輯中) keeps its status until it is checked in. */
  liveLocked?: (note: NoteListItem) => boolean;
}

export function useNoteRestoration({ remote, readDraft, updateDraft, setEditingNote, navigate, returnTo, invalidateNotes, setGitStatus, setActionError, handleSaveNote, readNoteForChange, selectedNotebookId, canWriteNotebook, t, config, queryClient, queryScope, stageWorkingNote, revisionFor, location, liveLocked = note => Boolean(note.live) }: Params) {
  // Restore single note file uncommitted changes from Git HEAD
  const handleRestoreNoteFile = async (notePath: string, notebookId: string, beforeDrop?: () => boolean): Promise<NoteItem | null> => {
    try {
      if (remote) {
        if (readDraft(notebookId, notePath)?.base === null) {
          if (beforeDrop?.() === false) return null;
          updateDraft(notebookId, notePath, null);
          setEditingNote(null);
          navigate(returnTo, { replace: true });
          return null;
        }
        const latest = await readNote(notePath, notebookId);
        if (beforeDrop?.() === false) return null;
        updateDraft(notebookId, notePath, null);
        setEditingNote(latest);
        return latest;
      }
      const res = await restoreNote({ path: notePath, notebookId });
      const restored = res.note;
      invalidateNotes();
      setEditingNote(res.note);
      if (!restored) navigate(returnTo, { replace: true });
      const statusRes = await fetchGitStatus();
      setGitStatus(statusRes.status);
      return res.note;
    } catch (err) {
      console.error('Failed to restore note file:', err);
      throw err;
    }
  };

  // In-table status change without opening note
  const handleUpdateNoteStatus = async (note: NoteListItem, newStatus: string) => {
    setActionError('');
    // A note being edited live (編輯中) changes its status in the live editor until it is checked in.
    if (liveLocked(note)) {
      setActionError(t('live.checkedOut'));
      return false;
    }
    // No write may put a second block in front of frontmatter that cannot be read; it is fixed in the editor first.
    if (note.frontmatterInvalid) {
      setActionError(t('editor.frontmatterInvalidLive'));
      return false;
    }
    // The row carries no body; the note is read in full before the status is written.
    try {
      await handleSaveNote(await noteStatusChange(readNoteForChange, note, newStatus, t('editor.frontmatterInvalidLive')));
      return true;
    } catch (error) {
      setActionError((error as Error).message);
      return false;
    }
  };

  const handleOpenFolderIndex = async (folder: string, folderRevision?: string, notebookId = selectedNotebookId) => {
    if (!canWriteNotebook(notebookId)) throw new Error(t('folder.readOnly'));
    const notebook = config?.notebooks.find(item => item.id === notebookId);
    if (!notebook) throw new Error(t('route.notebookNotFound'));
    const path = `${notebook.root.replace(/\/$/, '')}/${folder}/index.md`;
    const existing = (await queryClient.fetchQuery(noteLookupOptions(queryScope, [{ notebookId: notebook.id, path }], true))).notes[0];
    let note: NoteListItem | undefined = (remote ? readDraft(notebook.id, path)?.note : undefined) || existing;
    if (!note) {
      const metadata = { title: t('folder.index'), tags: [] };
      const content = `# ${t('folder.index')}\n\n`;
      note = remote ? stageWorkingNote({ id: path, path, notebookId: notebook.id, title: metadata.title, content, metadata: draftedNow(metadata), tags: [], revision: folderRevision || revisionFor(notebook.id) }, null) : (await saveNote({ path, notebookId: notebook.id, content, metadata, createOnly: true, noCommit: true })).note;
      if (!remote) invalidateNotes();
    }
    setEditingNote(note);
    const query = new URLSearchParams(location.search);
    query.delete('notebook');
    // The `?edit` request of a note address is that note's, not the folder index's.
    query.delete(LIVE_EDIT_PARAM);
    query.set('folder', folder);
    navigate(noteRoute(notebook.id, `${folder}/index.md`) + '?' + query.toString());
    if (!remote) void fetchGitStatus().then(result => setGitStatus(result.status)).catch(error => setActionError(error.message));
  };

  return { handleRestoreNoteFile, handleUpdateNoteStatus, handleOpenFolderIndex };
}
