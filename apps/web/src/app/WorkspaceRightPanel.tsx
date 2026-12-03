import { RightPanel } from '../components/RightPanel.js';
import { useDocumentPanelRail } from '../lib/document-panel/rail.js';
import type { NotebookConfig } from '../lib/types.js';
import type { useChangeDialog } from './useChangeDialog.js';
import type { useDeletionUndo } from './useDeletionUndo.js';
import type { useFilePanel } from './useFilePanel.js';
import type { useNoteActions } from './useNoteActions.js';
import type { useNoteSaving } from './useNoteSaving.js';
import type { useWorkspaceNotes } from './useWorkspaceNotes.js';
import type { useWorkspaceOverview } from './useWorkspaceOverview.js';
import type { WorkspaceState } from './workspace-state.js';

type DeletionUndo = ReturnType<typeof useDeletionUndo>;
type Overview = ReturnType<typeof useWorkspaceOverview>;

interface Props {
  phoneNotes: boolean;
  filePanel: ReturnType<typeof useFilePanel>;
  notebooks: NotebookConfig[];
  selectedNotebookId: string;
  currentFolder: string | undefined;
  remote: WorkspaceState['remote'];
  gitStatus: WorkspaceState['gitStatus'];
  repoRoot: WorkspaceState['repoRoot'];
  updateDraft: WorkspaceState['updateDraft'];
  changeCount: Overview['changeCount'];
  remoteTrash: Overview['remoteTrash'];
  repositoryHeading: Overview['repositoryHeading'];
  deletedNotes: DeletionUndo['deletedNotes'];
  handleRestoreNote: DeletionUndo['handleRestoreNote'];
  changeDialog: ReturnType<typeof useChangeDialog>;
  canWrite: boolean;
  handleOpenNote: ReturnType<typeof useNoteActions>['handleOpenNote'];
  handleSaveNote: ReturnType<typeof useNoteSaving>['handleSaveNote'];
  readNoteForChange: ReturnType<typeof useWorkspaceNotes>['readNoteForChange'];
  refreshAfterSync: () => Promise<void>;
}

/**
 * The workspace's right panel: Calendar, Todo and Changes, and the document tools of the editor that owns the rail (see
 * `useDocumentPanelOwner`); a remote workspace's trash is its drafts.
 */
export function WorkspaceRightPanel({ phoneNotes, filePanel, notebooks, selectedNotebookId, currentFolder, remote, gitStatus, repoRoot, updateDraft, changeCount, remoteTrash, repositoryHeading, deletedNotes, handleRestoreNote, changeDialog, canWrite, handleOpenNote, handleSaveNote, readNoteForChange, refreshAfterSync }: Props) {
  const { setRightPanelWidth } = filePanel;
  const { openCommitModal, panelRemoteChanges, panelGetPreview } = changeDialog;
  const documentPanel = useDocumentPanelRail();
  return <RightPanel phoneSheet={phoneNotes} documentPanel={documentPanel} notebooks={notebooks} selectedNotebookId={selectedNotebookId} currentFolder={currentFolder} onOpenNote={handleOpenNote} onSaveNote={handleSaveNote} onReadNote={readNoteForChange} gitStatus={gitStatus} changeCount={remote ? changeCount - remoteTrash.length : changeCount} deletedNotes={remote ? remoteTrash : deletedNotes} onRestoreNote={remote ? note => updateDraft(note.notebookId, note.path, null) : handleRestoreNote} onOpenCommitModal={openCommitModal} writable={canWrite} remoteChanges={panelRemoteChanges} getPreview={panelGetPreview} onSynced={remote ? undefined : refreshAfterSync} repositoryHeading={repositoryHeading} repoRoot={repoRoot} onWidthChange={setRightPanelWidth} />;
}
