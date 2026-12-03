import { createContext, type ReactNode, useContext, useId, useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { type DocumentToolId, isDocumentTool, usePanelContext } from '../panel-context.js';
import { createDocumentPanelOwners, type DocumentPanelClaim, type DocumentPanelOwners, type DocumentPanelRank } from './owners.js';

/**
 * Where an editor shows its document tools, as its host hands it: the rail's container and open section while the host owns
 * the rail, nothing while another host does. An editor given no seat (zoom) keeps its own panel beside the note.
 */
export interface DocumentPanelSeat {
  /** Whether the host owns the rail now, so its editor shows its tools there and answers their keys. */
  owns: boolean;
  /** The rail's container for the tools; null while the rail shows none of them. */
  target: HTMLElement | null;
  /** The section the rail shows; null while it shows none or the host does not own it. */
  mode: DocumentToolId | null;
  /** Opens a section in the rail, or closes it (null); does nothing for a host that does not own it. */
  onChange: (mode: DocumentToolId | null) => void;
}

/** Marks the rail's container for the document tools (`useDocumentPanelRail`'s `onContainer`). */
export const DOCUMENT_RAIL_ATTRIBUTE = 'data-document-rail';

/**
 * Whether `element` lies in the rail's document tools: focus there belongs to the editor that owns the rail, so a compilation
 * whose section owns it keeps that section focused rather than letting it go as focus leaving the compilation.
 */
export const insideDocumentRail = (element: Element) => Boolean(element.closest(`[${DOCUMENT_RAIL_ATTRIBUTE}]`));

/** The seat of a host that does not own the rail. */
export const UNSEATED: DocumentPanelSeat = Object.freeze({ owns: false, target: null, mode: null, onChange: () => {} });

/** What a host asks the rail for: its rank, and the note it shows (null for none). */
export interface DocumentPanelRequest {
  rank: DocumentPanelRank;
  note: DocumentPanelClaim['note'];
}

/** What the rail shows of the document tools: its container (null while it shows none) and the open section. */
interface RailView {
  target: HTMLElement | null;
  mode: DocumentToolId | null;
}

/**
 * The workspace's document-tool rail, the same object for the provider's life: hosts and the rail subscribe to the parts they
 * read (`useSyncExternalStore`), so a change of owner or section re-renders only the hosts it concerns, never the whole page.
 */
interface DocumentPanelWorkspace {
  owners: DocumentPanelOwners;
  view: () => RailView;
  subscribeView: (listener: () => void) => () => void;
  setTarget: (element: HTMLElement | null) => void;
  /** Follows the rail's panel (`PanelProvider`): its open tool, and what `onChange` asks to open or close. */
  follow: (panel: Panel) => void;
  onChange: (mode: DocumentToolId | null) => void;
}

const DocumentPanelContext = createContext<DocumentPanelWorkspace | null>(null);
const NO_SUBSCRIPTION = () => () => {};

type Panel = ReturnType<typeof usePanelContext>;
const modeOf = (panel: Panel) => panel.isOpen && isDocumentTool(panel.activeTool) ? panel.activeTool : null;

function createWorkspace(initial: Panel): DocumentPanelWorkspace {
  let panel = initial;
  let view: RailView = { target: null, mode: modeOf(panel) };
  const listeners = new Set<() => void>();
  const setView = (next: RailView) => {
    if (next.target === view.target && next.mode === view.mode) return;
    view = next;
    for (const listener of listeners) listener();
  };
  return {
    owners: createDocumentPanelOwners(),
    view: () => view,
    subscribeView: listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setTarget: target => setView({ ...view, target }),
    follow: next => {
      panel = next;
      setView({ ...view, mode: modeOf(next) });
    },
    onChange: next => {
      if (!next) panel.close();
      else if (!panel.isOpen || panel.activeTool !== next) panel.openTool(next);
    },
  };
}

/** The workspace's owner of the right rail's document tools; inside the rail's `PanelProvider`, whose open tool is the section shown. */
export function DocumentPanelProvider({ children }: { children: ReactNode; }) {
  const panel = usePanelContext();
  const [workspace] = useState(() => createWorkspace(panel));
  useLayoutEffect(() => workspace.follow(panel), [workspace, panel]);
  return <DocumentPanelContext.Provider value={workspace}>{children}</DocumentPanelContext.Provider>;
}

/**
 * Claims the rail's document tools for the calling host while `request` is given, and releases them when it is withdrawn or
 * the host unmounts. Returns the seat the host hands its editor. Outside a workspace (no `DocumentPanelProvider`) there is
 * no rail, and the host never owns it. A host re-renders when it gains or loses the rail, and while it owns it when the rail's
 * container or section changes; another host's hand-over leaves it alone.
 */
export function useDocumentPanelOwner(request: DocumentPanelRequest | null): DocumentPanelSeat {
  const workspace = useContext(DocumentPanelContext);
  const host = useId();
  const owners = workspace?.owners;
  const rank = request?.rank;
  const notebookId = request?.note?.notebookId, path = request?.note?.path;
  // Claimed before paint, so the rail never shows a frame without the tools of the host that has just mounted.
  useLayoutEffect(() => {
    if (!owners || !rank) return;
    return owners.claim({ host, rank, note: notebookId !== undefined && path !== undefined ? { notebookId, path } : null });
  }, [owners, host, rank, notebookId, path]);
  const ownsNow = () => owners?.owner()?.host === host;
  const owns = useSyncExternalStore(owners?.subscribe ?? NO_SUBSCRIPTION, ownsNow, ownsNow);
  const viewNow = () => owns && workspace ? workspace.view() : null;
  const view = useSyncExternalStore(workspace?.subscribeView ?? NO_SUBSCRIPTION, viewNow, viewNow);
  const onChange = workspace?.onChange;
  return useMemo(() => view && onChange ? { owns: true, target: view.target, mode: view.mode, onChange } : UNSEATED, [view, onChange]);
}

/**
 * What the rail offers of the document tools: nothing without an owner; with one, the tools, enabled while it shows a note,
 * and the container its editor renders the open section into.
 */
export function useDocumentPanelRail(): { enabled: boolean; onContainer: (element: HTMLDivElement | null) => void; } | undefined {
  const workspace = useContext(DocumentPanelContext);
  const owners = workspace?.owners;
  const enabledNow = () => {
    const owner = owners?.owner();
    return owner ? owner.note !== null : undefined;
  };
  const enabled = useSyncExternalStore(owners?.subscribe ?? NO_SUBSCRIPTION, enabledNow, enabledNow);
  const onContainer = workspace?.setTarget;
  return useMemo(() => enabled === undefined || !onContainer ? undefined : { enabled, onContainer }, [enabled, onContainer]);
}
