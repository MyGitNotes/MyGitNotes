import type { NoteRef } from '@mygitnotes/core/note-query';

/**
 * How strongly a host asks for the rail's document tools. A book's section yields to a Focus, which decides for the panes it
 * contains (a book among them), and to the 合輯 page's note panel, which lies over the book while it is open.
 */
export type DocumentPanelRank = 'section' | 'focus' | 'panel';
const RANK_ORDER: Record<DocumentPanelRank, number> = { section: 0, focus: 1, panel: 2 };

/** One host's request for the rail's document tools: a Focus, the 合輯 page's note panel, or a book's section. */
export interface DocumentPanelClaim {
  /** The host asking; it holds one claim at a time. */
  readonly host: string;
  readonly rank: DocumentPanelRank;
  /** The note whose tools the rail shows; null offers them disabled (a Focus whose active pane shows a compilation). */
  readonly note: NoteRef | null;
}

/**
 * Who owns the right rail's document tools (outline, find, frontmatter, view, history, links): of the hosts that claim them,
 * the one of the highest rank, and among those the latest to claim, so a book section handing the tools to the next one
 * keeps them owned whichever of the two lets go first. There is at most one owner, and none once every claim is released.
 */
export interface DocumentPanelOwners {
  /** Claims the rail for `host` (replacing a claim it held), as the latest of its rank; returns the release, which counts once. */
  claim: (claim: DocumentPanelClaim) => () => void;
  /** The claim that owns the rail now; the same object until the owner or its note changes. */
  owner: () => DocumentPanelClaim | null;
  subscribe: (listener: () => void) => () => void;
}

export function createDocumentPanelOwners(): DocumentPanelOwners {
  // In claiming order, so the latest of a rank is the last of it.
  let claims: readonly DocumentPanelClaim[] = [];
  let current: DocumentPanelClaim | null = null;
  const listeners = new Set<() => void>();
  const settle = (next: readonly DocumentPanelClaim[]) => {
    claims = next;
    const top = claims.reduce<DocumentPanelClaim | null>((best, claim) => !best || RANK_ORDER[claim.rank] >= RANK_ORDER[best.rank] ? claim : best, null);
    if (top === current) return;
    current = top;
    for (const listener of listeners) listener();
  };
  return {
    claim: claim => {
      const held = { ...claim };
      settle([...claims.filter(other => other.host !== held.host), held]);
      return () => {
        if (claims.includes(held)) settle(claims.filter(other => other !== held));
      };
    },
    owner: () => current,
    subscribe: listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
