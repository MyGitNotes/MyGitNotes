import { useCallback, useState } from 'react';
import type { WorkspaceTab } from '../lib/routes.js';

interface RailDocumentParams {
  tab: WorkspaceTab;
  phone: boolean;
  /** Whether the Notes page shows a Focus. */
  focusShown: boolean;
  /** Whether the Focus's active pane shows a note. */
  activePaneNote: boolean;
  /** Whether the 合輯 page's note panel shows a note. */
  notePanel: boolean;
  /** Whether a book section's editor shows its tools in the rail (`useRailClaims`). */
  claimed: boolean;
}

/**
 * Whether the right rail offers a note's document tools (outline, find, frontmatter, view, history, links), and whether
 * they act on a note now. The Notes page's Focus offers the active pane's, disabled while that pane shows no note. The 合輯
 * page offers those of its note panel, or of the book section whose editor serves the book's toolbar, and none while
 * neither shows a note; a phone's 合輯 page has no note panel, and its sections show no tools in a rail.
 */
export function railDocumentPanel({ tab, phone, focusShown, activePaneNote, notePanel, claimed }: RailDocumentParams): { enabled: boolean; } | undefined {
  if (tab === 'notes') return focusShown ? { enabled: activePaneNote } : undefined;
  if (tab === 'compilations' && !phone && (notePanel || claimed)) return { enabled: true };
  return undefined;
}

/**
 * The editors that show their document tools in the rail without the page knowing which (a book's sections): each claims
 * it while it does, and the rail offers the tools while one holds it. A section handing the rail to the next one claims
 * before or after the other lets go, so the claims are counted; each release counts once.
 */
export function useRailClaims() {
  const [claims, setClaims] = useState(0);
  const claim = useCallback(() => {
    setClaims(count => count + 1);
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      setClaims(count => count - 1);
    };
  }, []);
  return { claimed: claims > 0, claim };
}
