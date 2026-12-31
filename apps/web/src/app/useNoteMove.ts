import { useState } from 'react';
import { relocateFocusPaths } from '@mygitnotes/core/focus-page';
import { CASE_COLLISION_ERROR } from '@mygitnotes/core/case-collision';
import type { QueryClient } from '@tanstack/react-query';
import { noteRefKey } from '@mygitnotes/core/note-query';
import { readNote } from '../lib/api.js';
import { retargetLive } from '../lib/live-api.js';
import { liveActionLocked } from '../components/live/live-drafts.js';
import { type FileResult, mutateFile } from '../lib/files-api.js';
import { beginNoteMove } from '../lib/moving-notes.js';
import type { I18nContextValue } from '../lib/i18n/index.js';
import { noteSuffix, planRelocation, retitle } from '../lib/note-move.js';
import { titleAccepted, titledPath } from '../lib/new-card.js';
import { noteLookupOptions, type NoteQueryScope } from '../lib/use-note-queries.js';
import type { NoteItem } from '../lib/types.js';
import type { FileChangeScope } from '../lib/file-change-scope.js';
import type { WorkspaceState } from './workspace-state.js';

interface Params {
  config: WorkspaceState['config'];
  remote: boolean;
  canWriteNotebook: WorkspaceState['canWriteNotebook'];
  readDraft: WorkspaceState['readDraft'];
  updateDraft: WorkspaceState['updateDraft'];
  stageWorkingNote: WorkspaceState['stageWorkingNote'];
  /** Saves a note the way its editor does: a remote draft, or the local working tree. */
  saveNote: (params: { path: string; notebookId: string; content: string; metadata?: Record<string, unknown>; }) => Promise<NoteItem>;
  focus: WorkspaceState['focus'];
  queryClient: QueryClient;
  queryScope: NoteQueryScope;
  flushEditors: (keys?: readonly string[]) => Promise<boolean>;
  beforeFileChange: (scope?: FileChangeScope) => Promise<void>;
  onFilesChanged: (result: FileResult, options?: { background?: boolean; }) => Promise<void>;
  /** Records the revision a hosted move committed, so the note is looked up at its new path against the commit that holds it. */
  setNotebookRevision?: (notebookId: string, revision: string) => void;
  /** Drops the unsaved copy this browser keeps of a note path and carries its conflicted copy to `destination`, once the note lies there. */
  forgetDrafts?: (notebookId: string, path: string, destination: string) => void;
  setActionError: WorkspaceState['setActionError'];
  t: I18nContextValue['t'];
  /** Whether the live editor of a notebook's repository can move and rename a pending note (未歸檔); none by default. */
  retargets?: (notebookId: string) => boolean;
  /** Whether the built-in editor releases a note nobody typed in as soon as its last editor leaves: such a note is not locked. */
  releasesUntouched?: (notebookId: string) => boolean;
}

/**
 * The note a move or rename names: a list row is enough, since the note itself is read where it lies. `editing`: the
 * note's own collab editor asks, so the note is live and the person moving it has it open.
 */
export type MovedNote = Pick<NoteItem, 'notebookId' | 'path' | 'title'> & { live?: NoteItem['live']; editing?: boolean; };

/** What the Move or Rename dialog acts on. A compilation keeps its name in its own file, so it applies the new name itself; false keeps the file where it is. */
export type NoteMoveRequest = { mode: 'move'; note: MovedNote; } | { mode: 'rename'; note: MovedNote; applyTitle?: (title: string) => boolean | void; name?: string; };

const isCompilation = (path: string) => noteSuffix(path) === '.compilation.yml';

/** The Move and Rename actions of an open note, outline or compilation, and the dialogs that choose the folder or name. */
export function useNoteMove({ config, remote, canWriteNotebook, readDraft, updateDraft, stageWorkingNote, saveNote, focus, queryClient, queryScope, flushEditors, beforeFileChange, onFilesChanged, setNotebookRevision, forgetDrafts, setActionError, t, retargets, releasesUntouched }: Params) {
  const [request, setRequest] = useState<NoteMoveRequest | null>(null);
  const [busy, setBusy] = useState(false);
  // A note being edited live (編輯中) is neither moved nor renamed until it is checked in; a pending one (未歸檔) is, where
  // its live editor can retarget it: that sets where its check-in files it, and moves no file.
  const pendingDraft = (note: MovedNote) => Boolean(note.live?.pending && retargets?.(note.notebookId));
  const movable = (note: MovedNote) => canWriteNotebook(note.notebookId) && (pendingDraft(note) || !liveActionLocked(note, 'move', { discards: () => false, retargets: () => false, ...(releasesUntouched ? { releasesUntouched } : {}) }));

  /** Moves (`folder`) or renames (`name`) where a pending note is filed; nothing is committed, and the lists read it again. */
  const retarget = async (note: MovedNote, change: { folder?: string; name?: string; }) => {
    await retargetLive(note.notebookId, note.path, change);
    await onFilesChanged({ revision: '', selectedPath: note.path, pathMap: {}, deletedPaths: [] }, { background: true });
  };
  const moveNote = (note: MovedNote) => movable(note) ? () => setRequest({ mode: 'move', note }) : undefined;
  /** The Rename dialog for `note`, named after its title until confirmed; `name`, a title already typed, starts its field. */
  const renameNote = (note: MovedNote, applyTitle?: (title: string) => boolean | void, name?: string) => movable(note) ? () => setRequest({ mode: 'rename', note, applyTitle, ...(name !== undefined ? { name } : {}) }) : undefined;

  /** The error a refused move shows: a taken destination reads as the dialog's own message. */
  const moveError = (error: unknown, destination: string) => {
    if (!(error instanceof Error)) return error;
    if (error.message === 'Destination already exists.') return new Error(t('files.moveTaken', { path: destination }));
    if (error.message === CASE_COLLISION_ERROR) return new Error(t('files.moveCaseTaken', { path: destination }));
    return error;
  };

  /** Puts `note` at `destination`, retitled `title` when given (a compilation has already applied it). */
  const relocate = async (note: MovedNote, destination: string, title?: string) => {
    // The editors' pending edits are saved first, so the move carries them.
    if (!await flushEditors()) throw new Error(t('folder.draftsHint'));
    const retitled = title && !isCompilation(note.path) ? title : undefined;
    const withTitle = (current: NoteItem) => retitled ? { ...current, ...retitle(current.content, current.metadata, retitled, noteSuffix(current.path) === '.outline.md', current.title), title: retitled } : current;
    // A filed live note (編輯中) moves on the server, which records where its check-in moves it and retitles its live text (§20.4).
    const liveFiled = Boolean(note.editing || (note.live && !note.live.pending));
    if (liveFiled && destination === note.path && !retitled) return;
    const plan = liveFiled ? { kind: 'file' as const } : planRelocation(note.path, destination, remote ? readDraft(note.notebookId, note.path) : undefined);
    const taken = () => new Error(t('files.moveTaken', { path: destination }));
    // A committed destination is refused by the server that holds the files; a draft exists only in this browser, and a draft that moves has no file to ask.
    if (plan.kind !== 'none' && readDraft(note.notebookId, destination)) throw taken();
    if (plan.kind === 'draft' && (await queryClient.fetchQuery(noteLookupOptions(queryScope, [{ notebookId: note.notebookId, path: destination }], false))).notes.length > 0) throw taken();
    if (plan.kind === 'draft') {
      // Its new path was free at the commit just read; at the one the note was made on, another note may have lain there.
      const revision = queryScope.revisions[queryScope.repositories[note.notebookId]] ?? plan.draft.note.revision;
      stageWorkingNote(withTitle({ ...plan.draft.note, path: destination, ...(revision ? { revision } : {}) }), null);
      updateDraft(note.notebookId, note.path, null);
      forgetDrafts?.(note.notebookId, note.path, destination);
      // A named Focus's tab of the draft follows it, as a file move relocates the tabs of a committed note; this browser's
      // (current) Focus follows with the files changed, by the path map.
      const from = focus.page, page = structuredClone(from);
      if (relocateFocusPaths(page, note.notebookId, path => path === note.path ? destination : path)) focus.change(page, from);
      await onFilesChanged({ revision: '', selectedPath: destination, pathMap: { [note.path]: destination }, deletedPaths: [] }, { background: true });
      return;
    }
    if (plan.kind === 'none') {
      // Same file name, new title only: the note is saved where it lies, before the workspace is read again.
      if (retitled) {
        const read = readDraft(note.notebookId, note.path)?.note ?? await readNote(note.path, note.notebookId);
        // A title is not written into a note whose frontmatter cannot be read: a block put in front would leave two.
        if (read.frontmatterInvalid) throw new Error(t('editor.frontmatterInvalidLive'));
        const current = withTitle(read);
        await saveNote({ path: note.path, notebookId: note.notebookId, content: current.content, metadata: current.metadata });
      }
      await onFilesChanged({ revision: '', selectedPath: note.path, pathMap: {}, deletedPaths: [] }, { background: true });
      return;
    }
    // A remote draft of the committed note moves with it: its base takes the new path too, so the commit that sends
    // it merges the draft with the moved file, links the move rewrote included.
    const carried = remote ? readDraft(note.notebookId, note.path) : undefined;
    await beforeFileChange({ notebookId: note.notebookId, paths: [note.path, destination], carried: carried ? [note.path] : [] });
    // The file is retitled where it is moved, in the same write or commit, so there is nothing to save after it. Editors
    // open on the old path know of the move and do not take its disappearance for a deletion.
    const endMove = beginNoteMove(noteRefKey({ notebookId: note.notebookId, path: note.path }));
    let result: FileResult;
    try {
      const command = { kind: 'move' as const, notebookId: note.notebookId, path: note.path, destination, ...(retitled ? { title: retitled } : {}) };
      result = await (note.editing ? mutateFile(command, undefined, { editing: true }) : mutateFile(command));
    } catch (error) {
      endMove(false);
      throw moveError(error, destination);
    }
    endMove(true);
    // What was typed while the move ran is staged where the note lay, whether or not it had a draft before. Only this
    // note's editor is asked: another one may be busy, or ask the person something first. A live text is on the server.
    if (remote && !liveFiled) await flushEditors([noteRefKey({ notebookId: note.notebookId, path: note.path })]).catch(() => false);
    // The commit is the revision the workspace reads from now on; the background refresh may not have landed when the editor looks the note up at its new path.
    if (remote && result.revision) setNotebookRevision?.(note.notebookId, result.revision);
    const latest = remote ? readDraft(note.notebookId, note.path) ?? carried : undefined;
    if (latest) {
      updateDraft(note.notebookId, note.path, null);
      updateDraft(note.notebookId, destination, { ...latest, note: withTitle({ ...latest.note, path: destination }), base: latest.base && { ...latest.base, path: destination } });
    }
    // Nothing is left to recover at the old path. A Focus of this browser follows the note like the named ones the server
    // rewrote, once, where the files changed relocate its tabs by the path map (review4 F002).
    forgetDrafts?.(note.notebookId, note.path, destination);
    await onFilesChanged(result, { background: true });
  };

  const target = (note: MovedNote, folder: string | null) => {
    const notebook = config?.notebooks.find(nb => nb.id === note.notebookId);
    if (!notebook) return;
    const base = notebook.root.replace(/\/$/, '');
    return `${folder ? `${base}/${folder}` : base}/${note.path.slice(note.path.lastIndexOf('/') + 1)}`;
  };

  const perform = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setActionError('');
    try {
      await action();
    } catch (error) {
      setActionError((error as Error).message);
    } finally {
      setRequest(null);
      setBusy(false);
    }
  };
  const run = (action: (current: NoteMoveRequest) => Promise<void>) => request ? perform(() => action(request)) : Promise.resolve();

  /** Puts `note` in `folder` (relative to its notebook root, null for the root), as a dropped note asks. */
  const moveTo = (note: MovedNote, folder: string | null) =>
    perform(async () => {
      if (pendingDraft(note) && canWriteNotebook(note.notebookId)) return retarget(note, { folder: folder ?? '' });
      const destination = canWriteNotebook(note.notebookId) ? target(note, folder) : undefined;
      if (destination) await relocate(note, destination);
    });

  const confirmMove = (folder: string | null) =>
    run(async ({ note }) => {
      if (pendingDraft(note)) return retarget(note, { folder: folder ?? '' });
      const destination = target(note, folder);
      if (destination) await relocate(note, destination);
    });

  const rename = async (note: MovedNote, name: string, applyTitle?: (title: string) => boolean | void) => {
    const title = name.trim();
    if (!titleAccepted(note.path, title)) throw new Error(t('files.renameInvalid'));
    // A pending note's rename fixes the file name its check-in files it as; its title is the live text's.
    if (pendingDraft(note)) return retarget(note, { name: title });
    // A compilation that refused the title (its view says why) keeps its file where it is.
    if (applyTitle?.(title) === false) return;
    // A card keeps its timestamp name: only its title changes (owner decision E3).
    await relocate(note, titledPath(note.path, title), title);
  };

  const confirmRename = (name: string) => run(current => rename(current.note, name, current.mode === 'rename' ? current.applyTitle : undefined));

  /** Renames `note` to `name` at once, as the title typed in the editor asks, without the dialog. */
  const renameNoteTo = (note: MovedNote, name: string) => movable(note) ? perform(() => rename(note, name)) : Promise.resolve();

  /** Puts the file of `note` at `destination` as it is, its title and text untouched, as a template file is renamed; a refusal is thrown to the caller. */
  const relocateFile = async (note: MovedNote, destination: string) => {
    if (!canWriteNotebook(note.notebookId)) throw new Error(t('outline.readOnly'));
    setBusy(true);
    try {
      await relocate(note, destination);
    } finally {
      setBusy(false);
    }
  };

  return { request, busy, moveNote, renameNote, renameNoteTo, relocateFile, moveTo, confirmMove, confirmRename, cancel: () => setRequest(null) };
}
