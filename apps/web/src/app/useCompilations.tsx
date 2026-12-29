import type { CompilationRow } from '@mygitnotes/core/compilation';
import type { ReactNode } from 'react';
import type { NoteListItem } from '@mygitnotes/core/note-query';
import { configuredNoteStatuses } from '@mygitnotes/core/note-status';
import { CompilationView } from '../components/CompilationView.js';
import { planNewCompilation } from '../lib/compilation-create.js';
import { initialCompilationStatus } from '../lib/compilation-status.js';
import type { I18nContextValue } from '../lib/i18n/index.js';
import { isCompilationPath } from '@mygitnotes/core/compilation';
import { useNavigate } from 'react-router-dom';
import { compilationsRoute } from '../lib/routes.js';
import type { useBoardNoteCreation } from './useBoardNoteCreation.js';
import type { useBrowseFacets } from './useBrowseFacets.js';
import { useCompilationActionsValue } from './useCompilationActionsValue.js';
import { UNTITLED_STEM, type useCreateNote } from './useCreateNote.js';
import type { useDeletionUndo } from './useDeletionUndo.js';
import type { useFocusNoteNavigation } from './useFocusNoteNavigation.js';
import type { useNoteActions } from './useNoteActions.js';
import type { useNoteSaving } from './useNoteSaving.js';
import type { WorkspaceState } from './workspace-state.js';

interface Params {
  config: WorkspaceState['config'];
  remote: WorkspaceState['remote'];
  folders: WorkspaceState['folders'];
  canWriteNotebook: WorkspaceState['canWriteNotebook'];
  draftsFor: WorkspaceState['draftsFor'];
  repositoryFor: WorkspaceState['repositoryFor'];
  revisionFor: WorkspaceState['revisionFor'];
  stageWorkingNote: WorkspaceState['stageWorkingNote'];
  setGitStatus: WorkspaceState['setGitStatus'];
  setActionError: WorkspaceState['setActionError'];
  invalidateNotes: () => void;
  facets: ReturnType<typeof useBrowseFacets>['facetsQuery']['facets'];
  t: I18nContextValue['t'];
  selectedNotebookId: string;
  /** The selected notebook's root, whose folders filter the browse region. */
  folderRoot: string | undefined;
  setSelectedFolder: (folder: string | null) => void;
  handleSaveNote: ReturnType<typeof useNoteSaving>['handleSaveNote'];
  handleDeleteNote: ReturnType<typeof useDeletionUndo>['handleDeleteNote'];
  createNote: ReturnType<typeof useCreateNote>['createNote'];
  handleOpenNote: ReturnType<typeof useNoteActions>['handleOpenNote'];
  openInFocus: ReturnType<typeof useFocusNoteNavigation>['openInFocus'];
  /** Saves every editor of the page before it is left. */
  flushEditors: () => Promise<boolean>;
  /** The 卡片 tool's notes. */
  boardNotes: ReturnType<typeof useBoardNoteCreation>;
  /** The notes list's status write, which a compilation's contents rows make too. */
  updateNoteStatus: (note: NoteListItem, status: string) => Promise<boolean>;
}

/** Compilations: their actions, a new one, and a compilation shown in a Focus pane. */
export function useCompilations({ config, remote, folders, canWriteNotebook, draftsFor, repositoryFor, revisionFor, stageWorkingNote, setGitStatus, setActionError, invalidateNotes, facets, t, selectedNotebookId, folderRoot, setSelectedFolder, handleSaveNote, handleDeleteNote, createNote, handleOpenNote, openInFocus, flushEditors, boardNotes, updateNoteStatus }: Params) {
  const navigate = useNavigate();
  const compilationActions = useCompilationActionsValue({ remote, canWriteNotebook, draftsFor, repositoryId: notebookId => repositoryFor(notebookId)?.id, revisionFor, save: handleSaveNote, remove: handleDeleteNote, stageWorkingNote, invalidateNotes, setGitStatus, createNote: options => void createNote(options), createBoardNote: boardNotes.createBoardNote, createCard: boardNotes.createCard, newNotesLive: boardNotes.newNotesLive, noteStatus: { statuses: notebookId => configuredNoteStatuses(config?.notebooks.find(notebook => notebook.id === notebookId)), update: updateNoteStatus } });
  /** Writes a new compilation at the notebook root, the path rule of 新增合輯. */
  const writeCompilation = async (row: CompilationRow) => {
    const notebook = config?.notebooks.find(nb => nb.id === row.notebookId);
    if (!notebook) return undefined;
    const plan = await planNewCompilation(row, notebook, '', UNTITLED_STEM, initialCompilationStatus(config?.notebooks || [], notebook.id, facets), path => compilationActions.drafted?.(notebook.id, path) ?? false);
    return compilationActions.create(notebook.id, plan.path, plan.content, plan.metadata);
  };
  const untitled = (name: string, view: CompilationRow['view']): CompilationRow => ({ id: crypto.randomUUID(), name, notebookId: selectedNotebookId, path: '', view, kind: 'custom', items: [] });
  /**
   * 新增合輯 on the 合輯 page: an empty custom compilation of the chosen display (未命名合輯, 未命名白板 for a board) at the
   * notebook root; its path, for the page to open. Throws what the write throws.
   */
  const createUntitled = async (view: 'book' | 'board' | 'small') => (await writeCompilation(untitled(t(view === 'board' ? 'boards.untitled' : 'compilation.untitled'), view)))?.path;
  // The Notes page's 新增合輯 writes a book and opens it on the 合輯 page.
  const createUntitledCompilation = async () => {
    try {
      const path = await createUntitled('book');
      if (path && await flushEditors()) navigate(compilationsRoute(selectedNotebookId, path));
    } catch (error) {
      setActionError((error as Error).message);
    }
  };
  const openCompilationFolder = (item: { notebookId: string; path: string; }) => {
    // A folder of this notebook filters the browse region and keeps the Focus; others open as they do elsewhere.
    const notebook = config?.notebooks.find(nb => nb.id === item.notebookId);
    if (item.notebookId !== selectedNotebookId || !notebook || !folderRoot) return false;
    const assetRoot = `${folderRoot}/${notebook.assets || 'assets'}`;
    if (item.path === assetRoot || item.path.startsWith(`${assetRoot}/`)) return false;
    if (item.path !== folderRoot && !item.path.startsWith(`${folderRoot}/`)) return false;
    setSelectedFolder(item.path === folderRoot ? null : item.path.slice(folderRoot.length + 1));
    return true;
  };
  /** The compilation at `path` of `notebookId` (the selected one, or another of its repository), in a Focus pane (`pane`, the active one when `active`), nesting level 1. */
  const renderCompilation = (path: string, notebookId: string, pane: string, trailing?: ReactNode, active = false) => (
    <CompilationView
      key={`${notebookId}:${path}`}
      notebookId={notebookId}
      path={path}
      notebooks={config?.notebooks || []}
      folders={folders}
      frame='pane'
      level={1}
      // A card opens its note in another pane (splitting when there is only one); when the Focus cannot take it, it opens in zoom.
      // A heading-anchored item always opens in zoom, scrolled to its heading, and a compilation it holds opens on the 合輯 page.
      onOpenNote={(note, anchor) => void (async () => {
        if (anchor || isCompilationPath(note.path) || !await openInFocus(note, pane, 'beside')) await handleOpenNote(note, anchor);
      })()}
      onOpenFolder={openCompilationFolder}
      trailing={trailing}
      active={active}
    />
  );
  return { compilationActions, createUntitled, createUntitledCompilation, renderCompilation };
}
