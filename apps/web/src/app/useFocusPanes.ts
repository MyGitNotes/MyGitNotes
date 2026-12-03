import { useLocation, useNavigate } from 'react-router-dom';
import { FOCUS_NOTE_STATE, focusCompilationRoute, parseWorkspaceRoute, withoutDefaultFocus, WorkspaceTab } from '../lib/routes.js';
import { useEffect, useState } from 'react';
import { useNoteEditorRegistry } from '../lib/note-editing.js';
import type { CompilationActions } from '../lib/compilation-actions.js';
import { useNamedFocusFiles } from '../lib/use-named-focus-files.js';
import type { NotebookConfig } from '../lib/types.js';
import { type FocusTab } from '@mygitnotes/core/focus-page';
import { useNoteFocus } from '../lib/use-note-focus.js';
import { CURRENT_FOCUS, displayedPanes } from '../lib/focus-view.js';
import { parseNotebookKey } from '@mygitnotes/core/notebook-key';
import { usePaneCapacity } from '../components/FocusArea.js';
import { isDocumentTool, usePanelContext } from '../lib/panel-context.js';
import { isCompilationPath } from '@mygitnotes/core/compilation';
import type { NotePanelMode } from '../components/note-editor/types.js';
import type { WorkspaceState } from './workspace-state.js';
import { isPhoneViewport } from '../lib/use-phone.js';
import type { FocusMenuDialog } from '../components/focus/FocusMenuDialogs.js';
import { useRailClaims } from './rail-document-panel.js';

interface Params {
  selectedNotebookId: WorkspaceState['selectedNotebookId'];
  /** The id of the repository serving the selected notebook, which scopes this device's Focus view of it. */
  notebookRepository: string;
  focusPage: WorkspaceState['focus'];
  remote: WorkspaceState['remote'];
  sourceId: WorkspaceState['sourceId'];
  repoRoot: WorkspaceState['repoRoot'];
  activeTab: WorkspaceTab;
  route: ReturnType<typeof parseWorkspaceRoute>;
  /** Whether the Focus document may be saved; it lives in its repository. */
  canWrite: boolean;
  editorRegistry: ReturnType<typeof useNoteEditorRegistry>;
  location: ReturnType<typeof useLocation>;
  navigate: ReturnType<typeof useNavigate>;
  editorRoute: ReturnType<typeof parseWorkspaceRoute>;
  resolveBareNotebook: WorkspaceState['resolveBareNotebook'];
  /** Whether the URL names a note the Focus shows (or the link the page was loaded on, which opens there): the Focus displayed last is shown with it. */
  focusNoteRoute: boolean;
  /** The selected notebook's root: its Focus tabs follow a moved note only within it. */
  notebookRoot?: string;
  /** The workspace's notebooks, which the named Focus files' items are read against. */
  notebooks: readonly NotebookConfig[];
  /** Whether a notebook lies in the selected notebook's repository, whose notes its Focus opens too. */
  sameRepository: (notebookId: string) => boolean;
  /** What writes the named Focus files: the compilation actions the workspace gives its compilations. */
  compilationActions: CompilationActions;
}

export function useFocusPanes({ selectedNotebookId, notebookRepository, focusPage, remote, sourceId, repoRoot, activeTab, route, canWrite, editorRegistry, location, navigate, editorRoute, resolveBareNotebook, focusNoteRoute, notebookRoot, notebooks, sameRepository, compilationActions }: Params) {
  // Focus: the URL names the displayed one; named Focuses are the notebook's compilation files arranged as Focus.
  const focusCapacity = usePaneCapacity();
  const compilations = useNamedFocusFiles({ actions: compilationActions, register: editorRegistry.register }, selectedNotebookId, notebooks);
  const focusNotebooks = notebooks.filter(notebook => notebook.id === selectedNotebookId || sameRepository(notebook.id));
  // A view kept before notebook keys belongs to the notebook its local id stands for, as an old URL's does.
  const localId = parseNotebookKey(selectedNotebookId)?.localId;
  const focusScope = localId && resolveBareNotebook(localId) === selectedNotebookId ? remote ? sourceId : `local:${repoRoot}` : null;
  // A Notes page whose URL names no Focus shows the one it displayed last, decided while rendering so the list never paints first.
  const noteFocus = useNoteFocus({ page: focusPage, compilations, notebooks: focusNotebooks, notebookId: selectedNotebookId, notebookRoot, repository: notebookRepository, scope: focusScope, focusKey: activeTab === 'notes' ? route.focus : null, restoreLast: activeTab === 'notes' || Boolean(editorRoute.note), writable: canWrite, splitBeside: focusCapacity === 'all', flushEditors: editorRegistry.flushEditors });
  // `?focus=<id>` of a compilation that is no named Focus (converted to a book since) opens it on the 合輯 page instead.
  const elsewhere = activeTab === 'notes' ? focusCompilationRoute(selectedNotebookId, route.focus, noteFocus.compilationAt) : null;
  useEffect(() => {
    if (elsewhere) navigate(elsewhere, { replace: true });
  }, [elsewhere, navigate]);
  // `?focus=current` names the default Focus, which needs no parameter: once it is the one this device shows last (so the
  // address without it still shows it), the parameter is dropped, the entry and its Focus note mark kept.
  const plain = activeTab === 'notes' && noteFocus.shown === CURRENT_FOCUS && noteFocus.view.last === CURRENT_FOCUS ? withoutDefaultFocus(location.search) : null;
  useEffect(() => {
    if (plain !== null) navigate({ pathname: location.pathname, search: plain, hash: location.hash }, { replace: true, state: location.state });
  }, [plain, navigate, location.pathname, location.hash, location.state]);
  const focusDisplay = noteFocus.layout && noteFocus.entry ? displayedPanes(noteFocus.entry, noteFocus.layout, focusCapacity) : undefined;
  /** On phones the browse region and the Focus take turns filling the screen; a phone starts on the list. */
  const [focusNarrowView, setFocusNarrowView] = useState<'focus' | 'browse'>(() => isPhoneViewport() ? 'browse' : 'focus');
  const [addingToFocus, setAddingToFocus] = useState<{ tab: FocusTab; label: string; } | null>(null);
  // The rail shows the active pane's document panel when that pane displays a note.
  const panel = usePanelContext();
  const [documentContainer, setDocumentContainer] = useState<HTMLDivElement | null>(null);
  const activeKey = noteFocus.entry ? focusDisplay?.panes.find(pane => pane.panes.includes(noteFocus.entry!.activePane))?.key : undefined;
  // A compilation pane has no editor, so it has no document panel either.
  /** Whether the active pane shows a tab at all: a phone's note screen has nothing to show without one. */
  const hasActiveTab = Boolean(activeKey);
  /** The path of the note the active pane shows, if it shows one. */
  const activeNotePath = activeKey?.startsWith('note:') ? activeKey.slice('note:'.length) : undefined;
  const activePaneNote = Boolean(activeKey?.startsWith('note:') && !isCompilationPath(activeKey.slice('note:'.length)));
  // A book section on the 合輯 page claims the rail while it shows its tools there; the page offers them while one does.
  const { claimed: railClaimed, claim } = useRailClaims();
  const focusDocumentPanel = {
    claim,
    target: documentContainer,
    mode: panel.isOpen && isDocumentTool(panel.activeTool) ? panel.activeTool : null,
    onChange: (mode: NotePanelMode | null) => {
      if (!mode) panel.close();
      else if (!panel.isOpen || panel.activeTool !== mode) panel.openTool(mode);
    },
  };
  /** Shows a Focus (`current` or an id). */
  const showFocus = async (key: string) => {
    if (!await editorRegistry.flushEditors()) return;
    const query = new URLSearchParams(location.search);
    query.set('focus', key);
    setFocusNarrowView('focus');
    // The address of the Focus's note stays one until the Focus shown next names its own note.
    navigate({ pathname: location.pathname, search: query.toString() }, { state: focusNoteRoute ? FOCUS_NOTE_STATE : null });
  };
  /** The open dialog of the Focus menu, whichever surface (the header's menu, a phone's sheet, the palette) opened it. */
  const [focusDialog, setFocusDialog] = useState<FocusMenuDialog | null>(null);
  return { focusDialog, setFocusDialog, hasActiveTab, focusCapacity, noteFocus, focusDisplay, focusNarrowView, setFocusNarrowView, addingToFocus, setAddingToFocus, activePaneNote, activeNotePath, focusDocumentPanel, setDocumentContainer, railClaimed, showFocus };
}
