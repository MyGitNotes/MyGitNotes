import { type ReactNode, useLayoutEffect, useMemo, useRef } from 'react';
import { type NoteListItem, type NoteRef, noteRefKey } from '@mygitnotes/core/note-query';
import { useLocation, useNavigate } from 'react-router-dom';
import { type CompilationRow, isCompilationItem, nestedDisplay } from '@mygitnotes/core/compilation';
import { boardPanelNote } from '../../lib/board/panel.js';
import { type CompilationDisplay, compilationsQuery } from '../../lib/routes.js';
import type { NotebookConfig } from '../../lib/types.js';
import { usePhone } from '../../lib/use-phone.js';
import type { CompilationContentProps } from '../CompilationCard.js';
import { BoardSidePanel } from './BoardSidePanel.js';
import { type BoardPanelActions, useBoardPanel } from './useBoardPanel.js';

interface Params {
  /** `page` is the 合輯 page, which may draw the board for one visit (`display=board`); `pane` draws it when the compilation is arranged as one. */
  frame: 'pane' | 'page';
  row: CompilationRow | undefined;
  notebooks: readonly NotebookConfig[];
  /** Opens note cards in the side panel; without it (a Focus pane, a phone) they open where the host opens notes. */
  sidePanel: BoardPanelActions | undefined;
}

/**
 * What a compilation view adds around its display on the 合輯 page: the note panel a card or a followed link opens a
 * note in (`&note=`), the card an address names to centre and select (`&card=`), and the display the address asks for
 * this visit (`&display=`), which `keepDisplay` drops once the person writes one and `visit` sets for one that cannot be written.
 */
export function useBoardHost({ frame, row, notebooks, sidePanel }: Params) {
  const location = useLocation();
  const navigate = useNavigate();
  const phone = usePhone();
  const page = frame === 'page';
  const enabled = Boolean(sidePanel) && !phone;
  const query = compilationsQuery(location.search);
  const panel = useBoardPanel({ enabled, row, notebooks });
  // A jump from a side panel names the card to centre and select: once per arrival at the address.
  const card = page ? query.card : null;
  const reveal = useMemo(() => card ? { card, key: location.key } : undefined, [card, location.key]);
  /** The display the address asks for this visit; the 合輯 page draws it whatever the compilation's default display. */
  const display = page ? query.display : null;
  /** Drops the display asked for this visit, so the compilation shows in its default display again (the person chose one). */
  const keepDisplay = () => {
    if (!display) return;
    const next = new URLSearchParams(location.search);
    next.delete('display');
    navigate({ pathname: location.pathname, search: `?${next}`, hash: location.hash }, { replace: true, state: location.state });
  };
  /** Shows the compilation in `view` for this visit (a read-only one's Select), replacing the entry; its own default display drops the parameter. */
  const visit = (view: CompilationRow['view']) => {
    const next = new URLSearchParams(location.search);
    const chosen = nestedDisplay(view) as CompilationDisplay;
    if (row && chosen === nestedDisplay(row.view)) next.delete('display');
    else next.set('display', chosen);
    navigate({ pathname: location.pathname, search: `?${next}`, hash: location.hash }, { replace: true, state: location.state });
  };
  /**
   * A note card opens in the side panel where there is one; a folder, asset or video, or a missing note, opens as in a
   * lane, once the panel's note is saved, since a folder or a note in zoom leaves the board.
   */
  const openCard = (open: CompilationContentProps['onOpen']): CompilationContentProps['onOpen'] => (item, note) => {
    // A compilation card opens the compilation where the host opens it, never as a note in the side panel; a heading-anchored item opens
    // the whole note in zoom at its heading.
    if (item.kind === 'note' && note && enabled && !isCompilationItem(item) && !item.anchor) return void panel.open(note);
    if (!panel.note) return open(item, note);
    void panel.saved().then(saved => saved && open(item, note));
  };
  /** A note the 卡片 tool created opens in the side panel with its title selected, or, without a panel, through `open`. */
  const openCreated = <T extends NoteRef>(open: (note: T) => void) => (note: T) => enabled ? void panel.open(note, { title: true }) : open(note);
  /** A note written whole (a card saved and opened) opens in the side panel, or, without a panel, through `open`. */
  const openWritten = <T extends NoteRef>(open: (note: T) => void) => (note: T) => enabled ? void panel.open(note) : open(note);
  /** A note a link names opens in the note panel where there is one and it can show the note (one of the compilation's repository); false leaves the link to the page. */
  const openLink = (note: NoteListItem) => {
    if (!enabled || !row || !boardPanelNote(note.path, row, notebooks)) return false;
    void panel.open(note);
    return true;
  };
  // The display keeps its place whether the panel is open, so opening a card keeps a board's selection, undo and camera, and a book's place.
  const withPanel = (display: ReactNode, current: CompilationRow) => {
    if (!sidePanel) return display;
    return <NotePanelFrame open={Boolean(panel.note)}>{display} {panel.note && <BoardSidePanel key={panel.note.notebookId} note={panel.note} row={current} notebooks={notebooks} actions={sidePanel} leaving={panel.leaving} selectTitle={panel.selectTitle} onTitleSelected={panel.titleSelected} onClose={() => void panel.close()} />}</NotePanelFrame>;
  };
  /** The rail's document panel for a book's sections: the note panel's editor holds it while the panel shows a note. */
  const bookDocumentPanel = enabled && !panel.note ? sidePanel?.documentPanel : undefined;
  return { page, display, keepDisplay, visit, reveal, openCard, openCreated, openWritten, openLink, links: enabled, withPanel, saved: panel.saved, panelNote: panel.note ? noteRefKey(panel.note) : undefined, bookDocumentPanel };
}

/**
 * The display and its note panel side by side. Where the panel lies over the display (below desktop width) it starts below the display's
 * header, so the header's Select, ⋯ and ✕ stay reachable: the frame names where that header ends (`--note-panel-top`) while the panel is open.
 */
function NotePanelFrame({ open, children }: { open: boolean; children: ReactNode; }) {
  const frame = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = frame.current;
    // The display's own header, the first in the frame: the display comes before the panel, and its header before its body.
    const header = element?.querySelector<HTMLElement>('.screen-lane-header');
    if (!open || !element || !header) return;
    const place = () => element.style.setProperty('--note-panel-top', `${Math.max(0, Math.round(header.getBoundingClientRect().bottom - element.getBoundingClientRect().top))}px`);
    place();
    if (typeof ResizeObserver === 'undefined') return;
    // The header wraps to two rows on a narrow display.
    const observer = new ResizeObserver(place);
    observer.observe(header);
    return () => observer.disconnect();
  });
  return <div ref={frame} className='board-with-panel'>{children}</div>;
}
