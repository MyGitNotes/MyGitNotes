import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { insideDocumentRail } from '../lib/document-panel/rail.js';
import { DndContext, DragOverlay, TouchSensor, useSensor, useSensors } from '@dnd-kit/core';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { COMPILATION_MAX_ORDER, type CompilationItem, type CompilationRow, isNamedFocus, moveCompilationItem, withItemTabs } from '@mygitnotes/core/compilation';
import type { NoteListItem } from '@mygitnotes/core/note-query';
import { useCompilationPaneActions } from '../lib/inline-toolbar.js';
import { useNoteEditing } from '../lib/note-editing.js';
import { useCompilationActions } from '../lib/compilation-actions.js';
import { chapterItem, type CompilationInsert, CompilationInsertContext, type InsertAt, type InsertChoice, insertIntoRow, insertionIndex, insertNewNote } from '../lib/compilation-insert.js';
import { CardComposerContext } from '../lib/card-composer.js';
import { ContinueHereProvider } from '../lib/filing-actions.js';
import { isCardBoxRow } from '@mygitnotes/core/compilation-filing';
import { CompilationEditingProvider, useCompilationEditing } from '../lib/compilation-editing.js';
import { useOutlineActions } from '../lib/outline-actions.js';
import { planCompilationCopy } from '../lib/compilation-copy.js';
import { initialCompilationStatus } from '../lib/compilation-status.js';
import { compilationRowItems } from '../lib/compilation-content.js';
import { dynamicOrderAfterDrop, screenCollision } from '../lib/compilation-drag.js';
import { CompilationMoveContext, type KeyboardMove, MousePenSensor, TOUCH_DRAG_CONSTRAINT } from '../lib/compilation-move.js';
import { readLaneMembers } from '../lib/compilation-queries.js';
import { useTranslation } from '../lib/i18n/index.js';
import { compilationsRoute, compilationStudyRoute, focusRoute } from '../lib/routes.js';
import { useCompilationConversionActions } from '../lib/compilation-conversion.js';
import { toFocusUnavailable } from '../lib/focus-convert.js';
import { toFocusReason } from './ConvertDialogs.js';
import type { FolderItem, NotebookConfig } from '../lib/types.js';
import { registerNotePanelLinks } from '../lib/note-panel-links.js';
import { useNoteFacets, useNoteQueryScope } from '../lib/use-note-queries.js';
import { useCompilation } from '../lib/use-compilation.js';
import { useStudyWorkspace } from '../lib/use-study-workspace.js';
import { usePhone } from '../lib/use-phone.js';
import { Button } from './Button.js';
import type { CompilationContentProps } from './CompilationCard.js';
import { CompilationActionsMenu } from './CompilationActionsMenu.js';
import { CompilationAddItem, CompilationEditRow } from './CompilationDialogs.js';
import { CompilationLane, createLaneNoteContext } from './CompilationLane.js';
import { DisplayForVisitContext, shownView } from './CompilationHeader.js';
import { CompilationOrderDialog } from './CompilationOrderDialog.js';
import { CompilationBook } from './CompilationBook.js';
import type { NestingLevel } from '../lib/nested-compilation.js';
import { CompilationBoard } from './board/CompilationBoard.js';
import type { BoardPanelActions } from './board/useBoardPanel.js';
import type { BoardCardNote } from './board/useBoardAdding.js';
import { useBoardHost } from './board/useBoardHost.js';
import { LoadingStatus } from './LoadingStatus.js';
import { useCompilationAssets, useCompilationItemOpen } from './useCompilationItemOpen.js';
import { useCompilationCards } from './useCompilationCards.js';
import { useCompilationContinue } from './useCompilationContinue.js';
import { compilationNotebookIds } from '../lib/compilation-rows.js';
import { WorkspaceDialog } from './WorkspaceDialog.js';

const ignoreSaved = () => {};

export interface CompilationViewProps {
  notebookId: string;
  path: string;
  notebooks: NotebookConfig[];
  folders: FolderItem[];
  /** `pane` fills a Focus pane; `page` is the 合輯 page's open compilation, drawn in the display its address asks for this visit (`display=`), else its default one. */
  frame: 'pane' | 'page';
  /** Opens a pinned note where the host opens notes; with `anchor`, a heading-anchored item opens the whole note in zoom at that heading. */
  onOpenNote: (note: NoteListItem, anchor?: string) => void;
  /** Opens a pinned folder inside the Notes page; false lets the item navigate to it. */
  onOpenFolder?: (item: Extract<CompilationItem, { kind: 'folder'; }>) => boolean;
  /** Closes the view once the file is deleted: the 合輯 page goes back to its list. */
  onClose?: () => void;
  /** Opens note cards and followed links in the note panel (`&note=` in the address), wider than a phone; without it they open through `onOpenNote`. */
  sidePanel?: BoardPanelActions;
  /** What ends the header's actions: a lone Focus pane's menu and close button, or the 合輯 page's ✕ back to its list. */
  trailing?: ReactNode;
  /** In a pane: whether it is the Focus's active pane, the one the agent panel reads. */
  active?: boolean;
  /** The compilation's nesting level: 0 where a page opens it, 1 as a tab in a Focus pane, which leaves its compilation items unexpanded. */
  level: NestingLevel;
}

/**
 * One open compilation: its header, then the lane, book or whiteboard arrangement. Edits write the file through the note actions. On the
 * 合輯 page its list goes to the page's contents column and its notes open in the note panel beside it.
 */
export function CompilationView({ notebookId, path, notebooks, folders, frame, onOpenNote, onOpenFolder, onClose, sidePanel, trailing, active = false, level }: CompilationViewProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const editing = useNoteEditing();
  const slots = useCompilationEditing();
  const actions = useCompilationActions();
  const outlines = useOutlineActions();
  const compilation = useCompilation({ notebookId, path }, notebooks);
  const study = useStudyWorkspace(actions.repository(notebookId), ignoreSaved);
  const { assets, error: assetError, loading: assetsLoading } = useCompilationAssets(notebooks, compilationNotebookIds(compilation.page.rows[0] as CompilationRow | undefined, notebookId));
  const facets = useNoteFacets(false);
  const [dialog, setDialog] = useState<'edit' | 'add' | 'delete' | 'order' | 'arrange' | null>(null);
  // Where the add-item picker inserts, and what it opens on; without a place it adds at the end or to a chosen chapter.
  const [adding, setAdding] = useState<{ at: InsertAt; kind: 'note' | 'asset'; } | null>(null);
  const [draftChapter, setDraftChapter] = useState<InsertAt | null>(null);
  const [dragging, setDragging] = useState<string>();
  const [readingOrder, setReadingOrder] = useState(false);
  const pendingDrop = useRef(false);
  const queryClient = useQueryClient();
  const scope = useNoteQueryScope();
  const [missing, setMissing] = useState(false);
  const [notice, setNotice] = useState('');
  const row = compilation.page.rows[0] as CompilationRow | undefined;
  const itemOpen = useCompilationItemOpen({ notebooks, assets, onOpenNote, onMissing: () => setMissing(true), beforeLeave: () => editing.flushEditors() });
  // Rows and card headers are the drag activators, so a mouse drag waits for movement (a click still clicks) and a touch drag for a long press (a swipe still scrolls). Alt+arrows move from the keyboard.
  const sensors = useSensors(useSensor(MousePenSensor, { activationConstraint: { distance: 6 } }), useSensor(TouchSensor, { activationConstraint: TOUCH_DRAG_CONSTRAINT }));
  const [announcement, setAnnouncement] = useState('');
  // On a phone a board is for looking: nothing there changes the compilation file, the outline or the compilation's place.
  const phone = usePhone();
  const host = useBoardHost({ frame, row, notebooks, sidePanel });
  // The 合輯 page draws a compilation in the display its address asks for this visit (the former 白板 page's addresses ask for the board),
  // whatever its default one.
  // A named Focus in a Focus pane shows the display its Select chose for this visit (the 合輯 page keeps it in the address instead).
  const [paneDisplay, setPaneDisplay] = useState<CompilationRow['view'] | null>(null);
  const visitDisplay = host.display ?? (row && isNamedFocus(row) ? paneDisplay : null);
  const drawnView = row && (visitDisplay ?? shownView(row.view));
  const writable = compilation.writable && !(phone && drawnView === 'board');
  const disabled = !writable || compilation.loading;
  // A folder source includes assets, so an incomplete asset read must not become a saved manual order.
  const dragDisabled = row?.kind === 'dynamic' && row.source.kind === 'folder' && (assetsLoading || assetError);
  const latest = useRef<{ row: CompilationRow | undefined; scope: typeof scope; assets: typeof assets; blocked: boolean; } | null>(null);
  useLayoutEffect(() => {
    latest.current = { row, scope, assets, blocked: disabled || dragDisabled };
    return () => {
      latest.current = null;
    };
  }, [row, scope, assets, disabled, dragDisabled]);
  // Focus that leaves the compilation (not for one of its menus, nor for the agent panel, which names that section and its caret) lets the
  // section it was in go: the order is no longer held for it, and the toolbar serves the section in view.
  const root = useRef<HTMLDivElement>(null);
  // Links followed in the display or in its note panel open in the note panel, replacing its note.
  const openLink = useRef(host.openLink);
  useLayoutEffect(() => {
    openLink.current = host.openLink;
  });
  const { links } = host;
  useEffect(() => {
    if (!links || !root.current) return;
    return registerNotePanelLinks(root.current, note => openLink.current(note));
  }, [links]);
  const { leave } = slots;
  const paneActions = useCompilationPaneActions();
  useEffect(() => {
    const onFocus = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof Element) || root.current?.contains(target) || paneActions?.contains(target) || target.closest('[data-radix-popper-content-wrapper], .pi-agent-panel') || insideDocumentRail(target)) return;
      leave();
    };
    document.addEventListener('focusin', onFocus);
    return () => document.removeEventListener('focusin', onFocus);
  }, [leave, paneActions]);
  const open: CompilationContentProps['onOpen'] = (item, note) => {
    setMissing(false);
    if (item.kind === 'folder' && onOpenFolder?.(item)) return;
    itemOpen.open(item, note);
  };
  const copy = async () => {
    if (!row) return;
    // A copy written from a legacy layout a whiteboard cannot keep would lose positions as a save would.
    const loss = compilation.upgradeLoss.get(row.path);
    if (loss) return compilation.setError(loss);
    // Nor while a held write may yet be taken back (the 卡片 tool's new card): the copy would keep it.
    if (!compilation.capture()) return;
    try {
      const next = await planCompilationCopy(row, initialCompilationStatus(notebooks, notebookId, facets.facets), path => actions.drafted?.(notebookId, path) ?? false, () => actions.draftedIds?.(notebookId) ?? []);
      await actions.create(notebookId, next.path, next.content, next.metadata);
      setNotice(t('compilation.copied', { title: next.title }));
    } catch (error) {
      compilation.setError((error as Error).message);
    }
  };
  const remove = async () => {
    // Deleting closes the view, and the note of its side panel with it; not while a held write is out, which would write the file again.
    if (!compilation.note || !compilation.capture() || !await host.saved() || !compilation.capture()) return;
    setDialog(null);
    try {
      await actions.remove(compilation.note);
      onClose?.();
    } catch (error) {
      compilation.setError((error as Error).message);
    }
  };
  // In a Focus pane, ⋯ 在合輯頁打開 shows the compilation as the 合輯 page's open compilation, in a new history entry; a named
  // Focus shows on the Notes page instead, as its Focus (打開這個 Focus).
  const leaveFor = (to: string) => () => void editing.flushEditors().then(saved => saved && navigate(to));
  const namedFocus = row !== undefined && isNamedFocus(row);
  const openOnPage = frame === 'pane' && !namedFocus ? leaveFor(compilationsRoute(notebookId, path)) : undefined;
  const openFocus = frame === 'pane' && namedFocus ? leaveFor(focusRoute(notebookId, row.id)) : undefined;
  // On the 合輯 page, ⋯ 轉成 Focus asks the workspace's 轉換, which confirms first; shown disabled with the reason where it cannot be.
  const conversion = useCompilationConversionActions();
  const toFocus = (current: CompilationRow) => {
    if (frame !== 'page' || !conversion) return undefined;
    const unavailable = toFocusUnavailable(current, compilation.writable);
    return { ...(unavailable ? { reason: toFocusReason(t, unavailable) } : {}), onSelect: () => void conversion.requestToFocus({ notebookId, path }).catch((error: unknown) => compilation.setError((error as Error).message)) };
  };
  const startStudy = async () => {
    if (await editing.flushEditors()) navigate(compilationStudyRoute(notebookId, path));
  };
  // The reader's own changes to the compilation show at once, though a section in focus holds the order against its autosaves.
  // A named Focus's note items follow its tabs, so a note added to one gets a tab in its first pane; past the tab limit it is refused.
  const change = (next: CompilationRow) => {
    let tabbed: CompilationRow;
    try {
      tabbed = withItemTabs(next);
    } catch (error) {
      compilation.setError((error as Error).message);
      return false;
    }
    slots.rehold();
    return compilation.change({ rows: [tabbed] });
  };
  /** Puts item `id` in `target`'s place, for a drop on it or a keyboard move onto it; resolves whether the order changed. */
  const reorder = async (id: string, target: string): Promise<boolean> => {
    if (!row || id === target || disabled || dragDisabled || row.study?.status || pendingDrop.current) return false;
    if (slots.editing?.slot === id) return false;
    if (row.kind === 'custom') {
      // A heading moves alone, shifting the chapter boundary. A card lands in the chapter its drop index falls in.
      const from = row.items.findIndex(item => item.id === id);
      const to = row.items.findIndex(item => item.id === target);
      if (from < 0 || to < 0 || from === to) return false;
      slots.rehold();
      compilation.change(moveCompilationItem(compilation.page, id, row.id, to));
      void compilation.save();
      return true;
    }
    pendingDrop.current = true;
    setReadingOrder(true);
    try {
      const notes = await readLaneMembers(queryClient, scope, row);
      const current = latest.current;
      if (!current || current.row !== row || current.blocked) return false;
      if (!notes || current.scope !== scope || current.assets !== assets) throw new Error(t('compilation.orderChanged'));
      const items = compilationRowItems(row, notes, assets, notebooks, folders);
      const manualOrder = dynamicOrderAfterDrop(items, row.group === 'folder', id, target);
      if (!manualOrder) return false;
      if (manualOrder.length > COMPILATION_MAX_ORDER) throw new Error(t('compilation.orderTooLong', { limit: COMPILATION_MAX_ORDER }));
      change({ ...row, sort: { field: 'manual', order: 'asc' }, manualOrder });
      void compilation.save();
      return true;
    } catch (error) {
      if (latest.current?.row === row) compilation.setError((error as Error).message);
      return false;
    } finally {
      pendingDrop.current = false;
      if (latest.current) setReadingOrder(false);
    }
  };
  const moveByKey = (move: KeyboardMove) => {
    void reorder(move.id, move.target).then(moved => moved && setAnnouncement(t(move.after ? 'compilation.movedAfter' : 'compilation.movedBefore', { title: move.title, target: move.targetTitle })));
  };
  // Adding in place. A custom compilation inserts where the reader points; a dynamic one can only gain a note made in its source.
  const newNotesLive = (id: string) => actions.newNotesLive?.(id) ?? false;
  const noteContext = (current: CompilationRow) => {
    if (current.kind === 'custom') return { notebookId: current.notebookId, folder: '' };
    const context = createLaneNoteContext(current, notebooks);
    return context ? { ...context, notebookId: context.notebookId ?? current.notebookId } : undefined;
  };
  // Where new notes start as live notes they have no path to pin or place yet: a custom compilation does not offer a new note, a dynamic one opens the New note action's.
  const canCreateInPlace = (current: CompilationRow) => {
    const context = noteContext(current);
    return Boolean(context && actions.createBoardNote && !newNotesLive(context.notebookId));
  };
  const addNote = (current: CompilationRow, at: InsertAt) => {
    const context = noteContext(current);
    if (!context) return;
    if (!actions.createBoardNote || newNotesLive(context.notebookId)) {
      if (current.kind === 'dynamic') actions.createNote?.(context);
      return;
    }
    // A book edits the new note in its section; a 卡片盒 or a board, which edit nothing in place, open it where a card's note opens.
    const body = (visitDisplay ?? shownView(current.view)) === 'book';
    const create = actions.createBoardNote;
    let created: NoteListItem | undefined;
    const made = (receipt: Awaited<ReturnType<typeof create>>) => {
      created = receipt.note;
      return receipt;
    };
    void insertNewNote({ row: current, at, context, capture: compilation.capture, finish: slots.finish, create: next => create(next).then(made), current: () => latest.current?.row, change, save: compilation.save, start: body ? slots.start : async () => true, select: t('createNote.body'), onError: compilation.setError }).then(placed => {
      if (placed && !body && created) host.openCreated((note: NoteListItem) => onOpenNote(note))(created);
    });
  };
  // 新增卡片: the 合輯 page's open compilation takes cards written in the composer at the top of its list.
  const cards = useCompilationCards({ row, notebooks, offered: frame === 'page' && writable && !disabled, capture: compilation.capture, finish: slots.finish, current: () => latest.current?.row, change, save: compilation.save, onError: compilation.setError, onSaved: folder => setNotice(t('card.saved', { folder })), open: host.openWritten((note: NoteListItem) => onOpenNote(note)) });
  // 接續這張卡: a note row's ⋯ and the ⋯ of a note shown here continue in the 合輯 page's open custom compilation, the card opening in the note panel.
  const continuing = useCompilationContinue({ row, notebooks, page: frame === 'page', writable: writable && !disabled, capture: compilation.capture, finish: slots.finish, current: () => latest.current?.row, change, save: compilation.save, onError: compilation.setError, open: host.openWritten((note: NoteListItem) => onOpenNote(note)) });
  const insertChoices = (current: CompilationRow): InsertChoice[] => {
    const choices: InsertChoice[] = current.kind === 'custom' ? [...canCreateInPlace(current) ? ['note' as const] : [], 'existing', 'chapter', 'asset'] : canCreateInPlace(current) || actions.createNote ? ['note'] : [];
    if (!cards.offered) return choices;
    // A card comes first in a 卡片盒, else after a new note.
    return isCardBoxRow(current) ? ['card', ...choices] : choices[0] === 'note' ? ['note', 'card', ...choices.slice(1)] : ['card', ...choices];
  };
  const insert: CompilationInsert | undefined = row && writable && !disabled
    ? {
      gaps: row.kind === 'custom' && !row.study?.status,
      dragging: dragging !== undefined,
      choices: insertChoices(row),
      ...(cards.refused ? { refused: { card: cards.refused } } : {}),
      choose: (choice, at) => {
        if (choice === 'card') cards.start();
        else if (choice === 'note') addNote(row, at);
        else if (choice === 'chapter') setDraftChapter(at);
        else {
          setAdding({ at, kind: choice === 'asset' ? 'asset' : 'note' });
          setDialog('add');
        }
      },
      draftChapter,
      saveChapter: title => {
        setDraftChapter(null);
        const heading = chapterItem(title);
        if (draftChapter && heading && row.kind === 'custom') change(insertIntoRow(row, heading, draftChapter));
      },
      cancelChapter: () => setDraftChapter(null),
    }
    : undefined;
  // A change of arrangement unmounts the slot being edited, so its note is saved first and a failed save keeps everything as it is (E8).
  // Resolves whether the change was made.
  const rearrange = async (current: CompilationRow, next: CompilationRow): Promise<boolean> => {
    if (next.view === current.view) return change(next);
    // A board's side panel goes with the board, so its note is saved too. The rows read now are not written past a hold taken meanwhile.
    const fresh = compilation.capture();
    if (!fresh) return false;
    return Boolean(await host.saved() && await slots.finish() && fresh() && change(next));
  };
  const addToFocus = compilation.note ? editing.addToFocus({ ...compilation.note, content: compilation.note.content ?? '' }) : undefined;
  // Moving and renaming relocate the file, so neither opens while a held write is out.
  const opener = (open: (() => void) | undefined) => open && (() => void (compilation.capture() && open()));
  const move = writable && compilation.note ? opener(editing.moveNote?.({ ...compilation.note, content: compilation.note.content ?? '' })) : undefined;
  // Renaming retitles the compilation through its own row, then the file follows the new name; a refused title keeps the file where it is.
  const rename = (current: CompilationRow) => {
    if (!writable || !compilation.note) return undefined;
    let fresh: (() => boolean) | undefined;
    const open = editing.renameNote?.({ ...compilation.note, content: compilation.note.content ?? '', title: current.name }, title => Boolean(fresh?.()) && change({ ...current, name: title }));
    return open && (() => {
      fresh = compilation.capture();
      if (fresh) open();
    });
  };

  const view = (current: CompilationRow) => {
    // A display asked for this visit draws the compilation in it; edits keep the default display the file stores.
    const shown = visitDisplay ?? shownView(current.view);
    const drawn = shown === shownView(current.view) ? current : { ...current, view: shown };
    const common = {
      row: drawn,
      nesting: level,
      notebooks,
      assets,
      folders,
      // A note card opens in the note panel where there is one.
      onOpen: host.openCard(open),
      disabled,
      dragDisabled,
      readOnly: !writable,
      study,
      facets: facets.facets,
      // Choosing a display writes it as the default; on the 合輯 page the display the address asked for this visit then gives way to it.
      // A compilation that cannot be written, and a named Focus (which changes page only through 轉換), show the one chosen for this visit.
      onView: (next: CompilationRow['view']) => {
        if (isNamedFocus(current) && !host.page) setPaneDisplay(next);
        else if (writable && !isNamedFocus(current)) void rearrange(current, { ...current, view: next }).then(changed => changed && host.keepDisplay());
        else host.visit(next);
      },
      onStudyChange: (value: NonNullable<CompilationRow['study']>) => change({ ...current, study: value }),
      onAdd: () => {
        setAdding(null);
        setDialog('add');
      },
      // The compilation's own properties: its ⋯ in the title row. The lone pane's menu and ✕ end the toolbar row.
      menu: <CompilationActionsMenu name={current.name} disabled={disabled} writable={writable} onStudy={writable ? () => void startStudy() : undefined} onAddToOutline={outlines?.canAdd(notebookId) && writable && compilation.note ? () => outlines.add({ ...compilation.note!, content: compilation.note!.content ?? '' }) : undefined} onAddToFocus={addToFocus} onOpenOnPage={openOnPage} onOpenFocus={openFocus} toFocus={toFocus(current)} onRename={rename(current)} onEdit={() => setDialog('edit')} onCopy={() => void copy()} onMove={move} onDelete={() => setDialog('delete')} />,
      trailing,
      onSort: (sort: NonNullable<Extract<CompilationRow, { kind: 'dynamic'; }>['sort']>) => current.kind === 'dynamic' && change({ ...current, sort }),
      onEditOrder: current.kind === 'dynamic' && writable ? () => setDialog('order') : undefined,
      onEditFilter: current.kind === 'dynamic' && writable ? () => setDialog('edit') : undefined,
      onArrange: current.kind === 'custom' && writable ? () => setDialog('arrange') : undefined,
      onRename: rename(current),
      onCreateNote: actions.createNote,
      // An item or a chapter heading leaves a custom compilation (a heading alone, its items staying); a section that edits it is saved first.
      onRemove: (id: string) => {
        if (current.kind !== 'custom') return;
        const next = { ...current, items: current.items.filter(item => item.id !== id) };
        if (slots.editing?.slot === id || slots.focused?.slot === id) void slots.finish().then(saved => saved && change(next));
        else change(next);
      },
    };
    // A `focus` arrangement reads as a book until the Notes page shows a compilation's own Focus.
    if (shown === 'book') return host.withPanel(<CompilationBook {...common} focusPane={frame === 'pane' ? { active } : undefined} />, current);
    if (shown === 'board') {
      // A board draws its items where the file places them; its status filter does not apply, and on a phone it is for looking.
      const createInSource = () => {
        const context = createLaneNoteContext(current, notebooks);
        if (context) actions.createNote?.(context);
      };
      // The 卡片 tool: a blank note at the notebook root, or in a dynamic board's folder or with its tag.
      const context = current.kind === 'custom' ? { notebookId: current.notebookId, folder: '' } : createLaneNoteContext(current, notebooks);
      const cardNote: BoardCardNote | undefined = actions.createBoardNote && context ? { create: () => actions.createBoardNote!({ ...context, notebookId: context.notebookId ?? current.notebookId }), live: actions.newNotesLive?.(context.notebookId ?? current.notebookId) ?? false, open: host.openCreated((note: NoteListItem) => onOpenNote(note)), hold: compilation.hold } : undefined;
      const edit = drawn === current ? change : (next: CompilationRow) => change({ ...next, view: current.view });
      const board = <CompilationBoard row={drawn} nesting={level} notebooks={notebooks} assets={assets} assetsLoading={assetsLoading} dragDisabled={Boolean(dragDisabled)} folders={folders} onOpen={host.openCard(open)} disabled={disabled} readOnly={common.readOnly} facets={common.facets} menu={common.menu} trailing={common.trailing} onView={common.onView} onAdd={common.onAdd} onEditOrder={common.onEditOrder} onEditFilter={common.onEditFilter} onArrange={common.onArrange} onRename={common.onRename} onCreateInSource={createInSource} onChange={writable ? edit : undefined} reveal={host.reveal} drawer={host.page ? host.panelNote ? { panel: host.panelNote } : {} : undefined} cardNote={cardNote} onRemove={common.onRemove} />;
      return host.withPanel(board, current);
    }
    return host.withPanel(<CompilationLane {...common} />, current);
  };

  return (
    <CompilationEditingProvider value={slots}>
      <div ref={root} className='compilation-view' data-frame={frame} data-arrangement={drawnView}>
        <div className='compilation-body'>
          {/* Without a row there is no header, so the page's ✕ stands here: a phone or a tablet has no sidebar to leave by. */}
          {frame === 'page' && !compilation.loading && !row && <div className='compilation-view-exit'>{trailing}</div>}
          {compilation.error && <p role='alert' className='screen-error'>{compilation.error}</p>}
          {assetError && <p role='alert' className='screen-error'>{t('screen.assetsError')}</p>}
          {missing && <p role='alert' className='screen-error'>{t('screen.missing')}</p>}
          {notice && <p role='status' className='screen-dialog-hint'>{notice}</p>}
          {readingOrder && <p role='status' className='screen-dialog-hint'>{t('compilation.loadingOrder')}</p>}
          <p className='sr-only' aria-live='polite'>{announcement}</p>
          {compilation.loading ? <LoadingStatus>{t('screen.loading')}</LoadingStatus> : compilation.missing ? <p role='alert' className='screen-error'>{t('compilation.notFound')}</p> : !row
            ? (
              <div className='screen-board-empty' role='alert'>
                <h3>{compilation.invalid[0]?.title ?? path.split('/').pop()}</h3>
                <p>{t('compilation.invalid')}</p>
                <p className='screen-form-error'>{compilation.invalid[0]?.error}</p>
              </div>
            )
            : (
              <DndContext
                sensors={sensors}
                collisionDetection={screenCollision}
                onDragStart={({ active }) => setDragging(String(active.data.current?.title ?? active.id))}
                onDragCancel={() => setDragging(undefined)}
                onDragEnd={({ active, over }) => {
                  setDragging(undefined);
                  if (over) void reorder(String(active.id), String(over.id));
                }}
              >
                <CompilationMoveContext.Provider value={moveByKey}>
                  {/* eslint-disable-next-line react/refs -- The insert controls read the latest row from a ref only when a menu choice runs, never while rendering. */}
                  <CompilationInsertContext.Provider value={insert?.choices.length ? insert : undefined}>
                    <CardComposerContext.Provider value={cards.value}>
                      <ContinueHereProvider value={continuing}>
                        <DisplayForVisitContext.Provider value={frame === 'page'}>{view(row)}</DisplayForVisitContext.Provider>
                      </ContinueHereProvider>
                    </CardComposerContext.Provider>
                  </CompilationInsertContext.Provider>
                </CompilationMoveContext.Provider>
                <DragOverlay dropAnimation={null} style={{ pointerEvents: 'none' }}>
                  {dragging !== undefined && (
                    // Keep the measured drag rectangle as large as the source, even though the label is compact.
                    <div className='screen-drag-overlay-frame'>
                      <div className='screen-drag-overlay'>{dragging}</div>
                    </div>
                  )}
                </DragOverlay>
              </DndContext>
            )}
        </div>
        {row && dialog === 'edit' && <CompilationEditRow row={row} disabled={disabled} notebooks={notebooks} assets={assets} folders={folders} selectedNotebookId={notebookId} onClose={() => setDialog(null)} onApply={next => rearrange(row, next)} onRemove={() => setDialog('delete')} />}
        {row?.kind === 'custom' && dialog === 'add' && (
          <CompilationAddItem
            notebooks={notebooks}
            assets={assets}
            folders={folders}
            target={row}
            notebookId={row.notebookId}
            items={row.items}
            index={adding ? insertionIndex(row.items, adding.at) : undefined}
            initialKind={adding?.kind}
            onClose={() => {
              setDialog(null);
              setAdding(null);
            }}
            onAdd={items => change({ ...row, items })}
          />
        )}
        {row?.kind === 'custom' && dialog === 'arrange' && <CompilationOrderDialog row={row} notebooks={notebooks} assets={assets} disabled={disabled} onClose={() => setDialog(null)} onSave={() => {}} onSaveItems={items => change({ ...row, items })} />}
        {row?.kind === 'dynamic' && dialog === 'order' && <CompilationOrderDialog row={row} notebooks={notebooks} assets={assets} folders={folders} disabled={disabled} onClose={() => setDialog(null)} onSave={order => change({ ...row, sort: { field: 'manual', order: 'asc' }, manualOrder: order })} />}
        {row && dialog === 'delete' && (
          <WorkspaceDialog title={t('compilation.delete')} onClose={() => setDialog(null)}>
            <p>{t('compilation.deleteHint', { title: row.name })}</p>
            <div className='workspace-dialog-actions'>
              <Button onClick={() => setDialog(null)}>{t('common.cancel')}</Button>
              <Button variant='primary' onClick={() => void remove()}>{t('compilation.delete')}</Button>
            </div>
          </WorkspaceDialog>
        )}
        {itemOpen.preview}
      </div>
    </CompilationEditingProvider>
  );
}
