import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import type { CompilationItem, CompilationRow } from '@mygitnotes/core/compilation';
import type { NotebookFacets, NoteListItem } from '@mygitnotes/core/note-query';
import { noteRefKey } from '@mygitnotes/core/note-query';
import { boardNotes } from '../../lib/board/add.js';
import { type BoardElementKey, drawnArrows, noteLinkLines, noteLinkNeighbours } from '../../lib/board/connections.js';
import { arrowText, cardDescription } from '../../lib/board/describe.js';
import { usedLabels } from '../../lib/board/edit.js';
import { boardEntries } from '../../lib/board/model.js';
import { placeBoard } from '../../lib/board/placement.js';
import { readBoardNoteLinks, saveBoardNoteLinks } from '../../lib/board/storage.js';
import { compilationRowItems } from '../../lib/compilation-content.js';
import { useLaneNotes } from '../../lib/compilation-queries.js';
import { useContentsColumn } from '../../lib/contents-column.js';
import { useTranslation } from '../../lib/i18n/index.js';
import { useStatusDotClass, useStatusLabel } from '../../lib/status-color.js';
import type { FolderItem } from '../../lib/types.js';
import { useNoteGraph } from '../../lib/use-note-queries.js';
import { usePhone } from '../../lib/use-phone.js';
import { Button } from '../Button.js';
import type { CompilationContentProps } from '../CompilationCard.js';
import { CompilationHeader, type CompilationHeaderProps } from '../CompilationHeader.js';
import { type CompilationListActions, CompilationListControls } from '../CompilationListControls.js';
import { BookDrawer, ListButton } from '../BookDrawer.js';
import { boardListEntries } from '../../lib/compilation-list-entries.js';
import { LoadingStatus } from '../LoadingStatus.js';
import { DisplayContents } from '../compilations/DisplayContents.js';
import { BoardCanvas } from './BoardCanvas.js';
import { BoardDrawer, useDrawerFold } from './BoardDrawer.js';
import { BoardLinked } from './BoardLinked.js';
import type { CardView } from './BoardCard.js';
import { cardView } from './card-view.js';
import { type BoardCardNote, useBoardAdding } from './useBoardAdding.js';
import { useBoardCamera } from './useBoardCamera.js';
import { useBoardEditor } from './useBoardEditor.js';
import './board.css';

type BoardHeader = Omit<CompilationHeaderProps, 'row' | 'count' | 'scrollButton' | 'noteActions' | 'listButton'> & CompilationListActions;

/**
 * The whiteboard arrangement of a compilation, drawn: its cards where the file places them and the rest auto-placed,
 * its sections, free text and arrows, the dashed links written inside its notes, and the minimap. A card opens where
 * the compilation's host opens items (`onOpen`). With `onChange` on a writable board wider than a phone the board is
 * edited in place, each gesture one `onChange`; on a phone it is for looking, without the arrangement switch, the
 * minimap or the tools. `reveal` names a card to centre and select once the board is drawn, once per `key` (an
 * arrival at an address that names it). On the 白板 page (`drawer`) an editable board has the 筆記庫 drawer on its
 * left, folded while a side panel is open (`drawer.panel` names its note); `cardNote` gives it the 卡片 tool.
 */
export function CompilationBoard({ row, nesting, notebooks, assets, assetsLoading = false, dragDisabled = false, folders = [], onOpen, onChange, onRemove, facets, reveal, drawer, cardNote, onStudyChange, onSort, onEditOrder, onEditFilter, onArrange, onAdd, onCreateInSource, menu, ...header }: Omit<CompilationContentProps, 'notes'> & BoardHeader & { row: CompilationRow; assetsLoading?: boolean; /** The contents column cannot reorder now (a folder source's assets are still read). */ dragDisabled?: boolean; /** Removes an item or a chapter heading from a custom board, from its row in the contents column. */ onRemove?: (id: string) => void; facets?: Record<string, NotebookFacets>; folders?: FolderItem[]; onChange?: (row: CompilationRow) => void; reveal?: { card: string; key: string; }; drawer?: { panel?: string; }; cardNote?: BoardCardNote; }) {
  const { t } = useTranslation();
  const phone = usePhone();
  // A board places every member, so it reads them all, with the body each card's first lines come from. The status
  // filter of the other arrangements does not apply: it stays in the file and the board shows every member.
  const unfiltered = useMemo(() => row.study?.status ? { ...row, study: { ...row.study, status: undefined } } : row, [row]);
  const lane = useLaneNotes(unfiltered, { content: true, all: true });
  const notes = lane.notes;
  const place = useCallback((value: CompilationRow) => placeBoard(boardEntries(value, compilationRowItems(value, notes, assets, notebooks, folders)), value.board?.texts), [notes, assets, notebooks, folders]);
  const placed = useMemo(() => place(row), [place, row]);
  // Custom positions are known at once; a dynamic board's members arrive with the query.
  const loaded = row.kind === 'custom' || !lane.loading;
  const camera = useBoardCamera({ board: `${row.notebookId}:${row.path}`, bounds: placed.bounds, loaded, phone });
  const editable = Boolean(onChange) && !phone && !header.readOnly && !header.disabled;
  const adding = useBoardAdding({ row, placed, camera, ...(editable && cardNote ? { cardNote } : {}) });
  const editor = useBoardEditor({ row, placed, place, editable, onChange, camera, held: adding.held, ...(adding.card ? { card: adding.card } : {}) });
  useLayoutEffect(() => {
    adding.bind(editor);
  });
  const fold = useDrawerFold(drawer?.panel);
  const revealed = useRef<string>(undefined);
  const { ready, centreOn, viewport } = camera, { setSelection } = editor;
  useEffect(() => {
    if (!reveal || revealed.current === reveal.key || !ready) return;
    const card = placed.cards.find(candidate => candidate.key === reveal.card);
    // A card the board does not hold (yet: a dynamic board's members arrive with the query) is waited for while the board loads.
    if (!card && !loaded) return;
    revealed.current = reveal.key;
    if (!card) return;
    centreOn({ x: card.rect.x + card.rect.w / 2, y: card.rect.y + card.rect.h / 2 });
    setSelection(new Set([`card:${card.key}` as const]));
    // The keyboard lands on it too, once the camera has drawn it where it is centred.
    requestAnimationFrame(() => [...viewport.current?.querySelectorAll<HTMLElement>('[data-board-key]') ?? []].find(element => element.dataset.boardKey === `card:${card.key}`)?.focus({ preventScroll: true }));
  }, [reveal, ready, placed, loaded, centreOn, setSelection, viewport]);
  // A gesture under way is drawn from the row it would write.
  const shown = editor.preview ?? row;
  const board = editor.previewBoard ?? placed;
  const arrows = useMemo(() => drawnArrows(board, shown.board?.arrows), [board, shown.board?.arrows]);
  const [showNoteLinks, setShowNoteLinks] = useState(readBoardNoteLinks);
  const graph = useNoteGraph(showNoteLinks && board.cards.filter(card => card.item.kind === 'note').length > 1);
  const noteLinks = useMemo(() => graph.graph ? noteLinkLines(board.cards, graph.graph.links) : [], [board, graph.graph]);
  const dotClass = useStatusDotClass();
  const statusLabel = useStatusLabel();

  const byNote = new Map<string, NoteListItem>(notes.map(note => [noteRefKey(note), note]));
  const views = new Map<string, CardView>(board.cards.map(card => [card.key, cardView(card, { nesting, noteAt: (notebookId, path) => byNote.get(noteRefKey({ notebookId, path })), assets, notebooks, folders, notebookId: row.notebookId, loading: lane.loading, assetsLoading, dotClass })]));
  const sectionTitles = new Map(board.sections.map(section => [section.key, section.title]));
  const textTitles = new Map(board.texts.map(text => [text.id, text.text.split('\n')[0]]));
  const titleOf = (key: BoardElementKey) => {
    const [kind, ...rest] = key.split(':'), id = rest.join(':');
    return kind === 'card' ? views.get(id)?.title ?? id : kind === 'section' ? sectionTitles.get(id) ?? id : textTitles.get(id) ?? id;
  };
  const neighbours = noteLinkNeighbours(showNoteLinks ? noteLinks : []);
  const descriptions = new Map(
    board.cards.map((card): [string, string] => {
      const view = views.get(card.key)!;
      return [card.key, cardDescription({ key: card.key, ...(view.note?.status ? { status: statusLabel(view.note.status) } : {}), ...(card.section ? { section: sectionTitles.get(card.section) } : {}), ...(view.notebook ? { notebook: view.notebook.title } : {}) }, arrows, (neighbours.get(card.key) ?? []).map(key => views.get(key)?.title ?? key), titleOf, t)];
    }).filter(([, text]) => text),
  );
  const arrowTexts = arrows.map(arrow => ({ id: arrow.id, text: arrowText(arrow, titleOf, t) }));
  const changeNoteLinks = (shown: boolean) => {
    setShowNoteLinks(shown);
    saveBoardNoteLinks(shown);
  };
  const empty = !board.cards.length && !board.texts.length;
  const onBoard = useMemo(() => new Set(boardNotes(placed).keys()), [placed]);
  // 「＋N 相連」 shows on the one selected note card of an editable custom board; a selected element an undo took away does not count.
  const drawnKeys = new Set<string>([...board.cards.map(card => `card:${card.key}`), ...board.sections.map(section => `section:${section.key}`), ...board.texts.map(text => `text:${text.id}`), ...arrows.map(arrow => `arrow:${arrow.id}`)]);
  const live = [...editor.selection].filter(key => drawnKeys.has(key));
  const only = live.length === 1 ? live[0] : undefined;
  const linked = editable && row.kind === 'custom' && !editor.draft && !editor.preview ? board.cards.find(card => `card:${card.key}` === only && card.item.kind === 'note') : undefined;
  // The board's list: a drawer over it with the list's controls, as a book's contents are in a Focus tab.
  const [list, setList] = useState<HTMLElement | null>(null);
  const host = useRef<HTMLElement>(null), opener = useRef<HTMLButtonElement>(null);
  const closeList = () => {
    setList(null);
    opener.current?.focus();
  };
  const jump = (anchor: string) => {
    setList(null);
    const [kind, ...rest] = anchor.split(':'), key = rest.join(':');
    // A row centres its card or section and selects the card, leaving the keyboard where it was.
    const target = kind === 'card' ? board.cards.find(candidate => candidate.key === key) : board.sections.find(candidate => candidate.key === key);
    if (!target) return;
    centreOn({ x: target.rect.x + target.rect.w / 2, y: target.rect.y + target.rect.h / 2 });
    if (kind === 'card') setSelection(new Set([`card:${key}` as const]));
  };
  const column = useContentsColumn();
  // What the contents column may change: the order and the items of a board that can be written now, on a page wider than a phone.
  const columnWrites = !header.readOnly && !header.disabled && !adding.holding && !phone;
  const listControls = (onAction?: () => void) => <CompilationListControls row={row} disabled={header.disabled || adding.holding} readOnly={header.readOnly || phone} notebooks={notebooks} facets={facets} board onAction={onAction} onStudyChange={onStudyChange} onSort={onSort} onEditOrder={onEditOrder} onEditFilter={onEditFilter} onArrange={onArrange} onAdd={onAdd} onCreateInSource={onCreateInSource} />;
  // In the 合輯 page's contents column a row centres its item's card, or its chapter's section.
  const columnReveal = (item: CompilationItem) => {
    const card = board.cards.find(candidate => candidate.item.id === item.id);
    if (card) jump(`card:${card.key}`);
    else if (board.sections.some(candidate => candidate.key === item.id)) jump(`section:${item.id}`);
  };
  const entries = boardListEntries(
    board.sections,
    board.cards.map(card => {
      const view = views.get(card.key);
      return { key: card.key, section: card.section, title: view?.title ?? card.key, note: card.item.kind === 'note', status: view?.note?.status };
    }),
  );
  const section = (
    <section ref={host} id={`screen-lane-${row.id}`} className={`screen-lane screen-view-board board-arrangement ${row.kind === 'dynamic' ? 'screen-lane-dynamic' : ''}`}>
      <CompilationHeader {...header} disabled={header.disabled || adding.holding} row={row} count={board.cards.length} menu={phone ? undefined : menu} hideArrangement={phone} listButton={<ListButton kind='list' compact buttonRef={opener} expanded={Boolean(list)} onClick={() => setList(host.current)} />} />
      {lane.error && <p role='alert' className='screen-error'>{lane.error}</p>}
      {graph.error && showNoteLinks && <p role='alert' className='screen-error'>{graph.error}</p>}
      <BoardCanvas title={row.name} board={board} arrows={arrows} noteLinks={noteLinks} views={views} descriptions={descriptions} arrowTexts={arrowTexts} phone={phone} showNoteLinks={showNoteLinks} onNoteLinks={changeNoteLinks} onOpen={onOpen} camera={camera} editor={editor} dynamic={row.kind === 'dynamic'} labels={usedLabels(row)} titleOf={titleOf} onDropNote={drawer && editable ? adding.dropAt : undefined} overlay={linked?.item.kind === 'note' && <BoardLinked key={linked.key} card={linked} note={linked.item} camera={camera.camera} shown={onBoard} onAdd={notes => adding.addLinked(linked.key, notes)} />} />
      {lane.loading && !board.cards.length && <LoadingStatus className='board-empty'>{t('notes.loading')}</LoadingStatus>}
      {empty && !lane.loading && !editor.draft && (
        <div className='board-empty'>
          <p>{t('board.empty')}</p>
          {!header.readOnly && !header.disabled && row.kind === 'custom' && onAdd && (
            <Button onClick={onAdd}>
              <Plus size={14} aria-hidden='true' />
              {t('screen.addItem')}
            </Button>
          )}
        </div>
      )}
      {list && <BookDrawer kind='list' container={list} title={row.name} count={board.cards.length} controls={listControls(() => setList(null))} entries={entries} active={null} hasMore={false} loadingMore={false} onLoadMore={() => {}} addRow={false} onJump={jump} onClose={closeList} />}
      {column && <DisplayContents row={row} items={compilationRowItems(unfiltered, notes, assets, notebooks, folders)} notes={notes} assets={assets} notebooks={notebooks} loading={lane.loading} hasMore={false} loadingMore={false} onLoadMore={() => {}} controls={listControls()} movable={columnWrites && !dragDisabled} onReveal={columnReveal} onOpen={onOpen} onRemove={columnWrites ? onRemove : undefined} />}
    </section>
  );
  if (!drawer || !editable) return section;
  return (
    <div className='board-page-body'>
      <BoardDrawer row={row} placed={placed} selection={editor.selection} notebooks={notebooks} adding={adding} folded={fold.folded} onFold={fold.onFold} />
      {section}
    </div>
  );
}
