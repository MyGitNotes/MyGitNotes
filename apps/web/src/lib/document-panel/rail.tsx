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

/** The seat of a host that does not own the rail. */
export const UNSEATED: DocumentPanelSeat = Object.freeze({ owns: false, target: null, mode: null, onChange: () => {} });

/** What a host asks the rail for: its rank, and the note it shows (null for none). */
export interface DocumentPanelRequest {
  rank: DocumentPanelRank;
  note: DocumentPanelClaim['note'];
}

interface DocumentPanelRail {
  owners: DocumentPanelOwners;
  owner: DocumentPanelClaim | null;
  target: HTMLElement | null;
  setTarget: (element: HTMLDivElement | null) => void;
  mode: DocumentToolId | null;
  onChange: (mode: DocumentToolId | null) => void;
}

const DocumentPanelContext = createContext<DocumentPanelRail | null>(null);

/** The workspace's owner of the right rail's document tools; inside the rail's `PanelProvider`, whose open tool is the section shown. */
export function DocumentPanelProvider({ children }: { children: ReactNode; }) {
  const [owners] = useState(createDocumentPanelOwners);
  const owner = useSyncExternalStore(owners.subscribe, owners.owner, owners.owner);
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const panel = usePanelContext();
  const mode = panel.isOpen && isDocumentTool(panel.activeTool) ? panel.activeTool : null;
  const onChange = (next: DocumentToolId | null) => {
    if (!next) panel.close();
    else if (!panel.isOpen || panel.activeTool !== next) panel.openTool(next);
  };
  const rail: DocumentPanelRail = { owners, owner, target, setTarget, mode, onChange };
  return <DocumentPanelContext.Provider value={rail}>{children}</DocumentPanelContext.Provider>;
}

/**
 * Claims the rail's document tools for the calling host while `request` is given, and releases them when it is withdrawn or
 * the host unmounts. Returns the seat the host hands its editor. Outside a workspace (no `DocumentPanelProvider`) there is
 * no rail, and the host never owns it.
 */
export function useDocumentPanelOwner(request: DocumentPanelRequest | null): DocumentPanelSeat {
  const rail = useContext(DocumentPanelContext);
  const host = useId();
  const owners = rail?.owners;
  const rank = request?.rank;
  const notebookId = request?.note?.notebookId, path = request?.note?.path;
  // Claimed before paint, so the rail never shows a frame without the tools of the host that has just mounted.
  useLayoutEffect(() => {
    if (!owners || !rank) return;
    return owners.claim({ host, rank, note: notebookId !== undefined && path !== undefined ? { notebookId, path } : null });
  }, [owners, host, rank, notebookId, path]);
  const owns = rail?.owner?.host === host;
  const target = owns ? rail.target : null, mode = owns ? rail.mode : null, onChange = owns ? rail.onChange : undefined;
  return useMemo(() => onChange ? { owns: true, target, mode, onChange } : UNSEATED, [target, mode, onChange]);
}

/**
 * What the rail offers of the document tools: nothing without an owner; with one, the tools, enabled while it shows a note,
 * and the container its editor renders the open section into.
 */
export function useDocumentPanelRail(): { enabled: boolean; onContainer: (element: HTMLDivElement | null) => void; } | undefined {
  const rail = useContext(DocumentPanelContext);
  if (!rail?.owner) return undefined;
  return { enabled: rail.owner.note !== null, onContainer: rail.setTarget };
}
