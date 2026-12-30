import type React from 'react';
import { AgentFocusCommand } from '../components/pi-agent/AgentFocusCommand.js';
import { LiveDraftsProvider } from '../components/live/live-drafts.js';
import { NoteActionSheetProvider, type NoteSheetActions } from '../components/NoteActionSheet.js';
import { WorkspaceLinks } from '../components/WorkspaceLinks.js';
import { CompilationActionsProvider } from '../lib/compilation-actions.js';
import { NoteEditingProvider } from '../lib/note-editing.js';
import { NoteLocationProvider } from '../lib/note-location.js';
import { OutlineActionsProvider } from '../lib/outline-actions.js';
import { FilingActionsProvider } from '../lib/filing-actions.js';
import { PhoneNotesProvider } from '../lib/phone-notes.js';
import { AgentDocumentsProvider } from '../lib/pi-agent/documents.js';
import { PiAgentProvider } from '../lib/pi-agent/session.js';
import { StatusColorProvider } from '../lib/status-color.js';
import type { NotebookConfig } from '../lib/types.js';
import { TypstPreviewProvider } from '../lib/typst-preview/preview-target.js';
import { WorkspaceGitSyncProvider } from '../lib/workspace-git-sync.js';
import { EditorModeRouteProvider } from './editor-mode-route.js';
import { LiveEditLinkProvider } from './live-edit-link.js';
import { AddressedNoteContext } from '../lib/addressed-note.js';
import type { WorkspaceState } from './workspace-state.js';

/** A stable empty list while the workspace config loads, so the agent provider's value does not churn. */
const NO_NOTEBOOKS: NotebookConfig[] = [];

type Prop<C extends React.JSXElementConstructor<any>, K extends keyof React.ComponentProps<C>> = React.ComponentProps<C>[K];

interface Props {
  remote: WorkspaceState['remote'];
  loading: WorkspaceState['loading'];
  sourceId: WorkspaceState['sourceId'];
  notebooks: NotebookConfig[] | undefined;
  folders: WorkspaceState['folders'];
  repositories: WorkspaceState['repositories'];
  agentEnabled: boolean;
  webAgentTools: Prop<typeof PiAgentProvider, 'webTools'>;
  outlineActions: Prop<typeof OutlineActionsProvider, 'value'>;
  filingActions: Prop<typeof FilingActionsProvider, 'value'>;
  statusEntries: Prop<typeof StatusColorProvider, 'statuses'>;
  phoneNotes: Prop<typeof PhoneNotesProvider, 'value'>;
  syncTargets: Prop<typeof WorkspaceGitSyncProvider, 'targets'>;
  onSynced: Prop<typeof WorkspaceGitSyncProvider, 'onSynced'>;
  liveEditTarget: Prop<typeof LiveEditLinkProvider, 'target'>;
  /** The path of the note the address names, whose editor goes to the heading in it. */
  addressedNote: string | null;
  compilationActions: Prop<typeof CompilationActionsProvider, 'value'>;
  liveDrafts: Prop<typeof LiveDraftsProvider, 'value'>;
  openLink: Prop<typeof WorkspaceLinks, 'onOpenNote'>;
  /** Opens a note in zoom, from a link's preview card. */
  zoomLink: Prop<typeof WorkspaceLinks, 'onZoomNote'>;
  locateNote: Prop<typeof NoteLocationProvider, 'locate'>;
  /** What every note editor shares: how it registers, its props, and the note actions it offers. */
  noteEditing: Omit<React.ComponentProps<typeof NoteEditingProvider>, 'children'>;
  /** A phone's note menu, which its list rows and whiteboard cards open on a hold; none wider than a phone. */
  noteSheet?: NoteSheetActions;
  children: React.ReactNode;
}

/** The contexts the workspace's views read: the agent, outlines, filing (放進合輯), status colours, Typst preview, phone screens, git sync, live edit links, note editing and a phone's note menu. */
export function WorkspaceProviders({ remote, loading, sourceId, notebooks, folders, repositories, agentEnabled, webAgentTools, outlineActions, filingActions, statusEntries, phoneNotes, syncTargets, onSynced, liveEditTarget, addressedNote, compilationActions, liveDrafts, openLink, zoomLink, locateNote, noteEditing, noteSheet, children }: Props) {
  // A local workspace starts its Pi agent in the background, so the agent tab opens onto a warm session.
  return (
    <PiAgentProvider webTools={remote ? webAgentTools : undefined} enabled={agentEnabled} defaultRepository={sourceId} notebooks={notebooks ?? NO_NOTEBOOKS} repositories={repositories}>
      <AgentDocumentsProvider>
        <AgentFocusCommand />
        <OutlineActionsProvider value={outlineActions}>
          <FilingActionsProvider value={filingActions}>
            <StatusColorProvider statuses={statusEntries}>
              {/* The Typst preview and its citations run on this machine, so only a local workspace has them. */}
              <TypstPreviewProvider enabled={!remote && !loading}>
                <PhoneNotesProvider value={phoneNotes}>
                  <EditorModeRouteProvider>
                    <WorkspaceGitSyncProvider enabled={!remote} targets={syncTargets} onSynced={onSynced} flushEditors={noteEditing.flushEditors}>
                      <LiveEditLinkProvider target={liveEditTarget}>
                        <CompilationActionsProvider value={compilationActions}>
                          <LiveDraftsProvider value={liveDrafts}>
                            <WorkspaceLinks notebooks={notebooks || []} folders={folders} onOpenNote={openLink} onZoomNote={zoomLink} addToFocus={noteEditing.addToFocus}>
                              <NoteLocationProvider locate={locateNote}>
                                <NoteEditingProvider {...noteEditing}>
                                  <AddressedNoteContext.Provider value={addressedNote}>
                                    <NoteActionSheetProvider actions={noteSheet}>{children}</NoteActionSheetProvider>
                                  </AddressedNoteContext.Provider>
                                </NoteEditingProvider>
                              </NoteLocationProvider>
                            </WorkspaceLinks>
                          </LiveDraftsProvider>
                        </CompilationActionsProvider>
                      </LiveEditLinkProvider>
                    </WorkspaceGitSyncProvider>
                  </EditorModeRouteProvider>
                </PhoneNotesProvider>
              </TypstPreviewProvider>
            </StatusColorProvider>
          </FilingActionsProvider>
        </OutlineActionsProvider>
      </AgentDocumentsProvider>
    </PiAgentProvider>
  );
}
