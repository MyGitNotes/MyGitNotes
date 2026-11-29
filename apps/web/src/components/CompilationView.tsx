import { Tooltip } from './Tooltip.js';
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { DndContext, DragOverlay, TouchSensor, useSensor, useSensors } from '@dnd-kit/core';
import { useQueryClient } from '@tanstack/react-query';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Copy, FolderInput, LayoutGrid, ListTree, MoreHorizontal, Pencil, Trash2, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { insideAssistantDock } from '../lib/assistant-dock.js';
import { COMPILATION_MAX_ORDER, type CompilationItem, type CompilationRow, moveCompilationItem, nestedDisplay } from '@mygitnotes/core/compilation';
import type { NoteListItem } from '@mygitnotes/core/note-query';
import { useCompilationPaneActions } from '../lib/inline-toolbar.js';
import { useNoteEditing } from '../lib/note-editing.js';
import { useCompilationActions } from '../lib/compilation-actions.js';
import { chapterItem, type CompilationInsert, CompilationInsertContext, type InsertAt, insertIntoRow, insertionIndex, insertNewNote } from '../lib/compilation-insert.js';
import { CompilationEditingProvider, useCompilationEditing } from '../lib/compilation-editing.js';
import { useOutlineActions } from '../lib/outline-actions.js';
import { planCompilationCopy } from '../lib/compilation-copy.js';
import { initialCompilationStatus } from '../lib/compilation-status.js';
import { compilationRowItems } from '../lib/compilation-content.js';
import { dynamicOrderAfterDrop, screenCollision } from '../lib/compilation-drag.js';
import { CompilationMoveContext, type KeyboardMove, MousePenSensor, TOUCH_DRAG_CONSTRAINT } from '../lib/compilation-move.js';
import { readLaneMembers } from '../lib/compilation-queries.js';
import { useTranslation } from '../lib/i18n/index.js';
import { usePanelContext } from '../lib/panel-context.js';
import { compilationStudyRoute } from '../lib/routes.js';
import type { FolderItem, NotebookConfig } from '../lib/types.js';
import { useNoteFacets, useNoteQueryScope } from '../lib/use-note-queries.js';
import { useCompilation } from '../lib/use-compilation.js';
import { useStudyWorkspace } from '../lib/use-study-workspace.js';
import { usePhone } from '../lib/use-phone.js';
import { Button } from './Button.js';
import type { CompilationContentProps } from './CompilationCard.js';
import { CompilationAddItem, CompilationEditRow } from './CompilationDialogs.js';
import { CompilationLane, createLaneNoteContext } from './CompilationLane.js';
import { shownView } from './CompilationHeader.js';
import { CompilationOrderDialog } from './CompilationOrderDialog.js';
import { CompilationBook } from './CompilationBook.js';
import { CompilationBoard } from './board/CompilationBoard.js';
import type { BoardPanelActions } from './board/useBoardPanel.js';
import type { BoardCardNote } from './board/useBoardAdding.js';
import { useBoardHost } from './board/useBoardHost.js';
import { LoadingStatus } from './LoadingStatus.js';
import { useCompilationAssets, useCompilationItemOpen } from './useCompilationItemOpen.js';
import { compilationNotebookIds } from '../lib/compilation-rows.js';
import { WorkspaceDialog } from './WorkspaceDialog.js';

const ignoreSaved = () => {};

export interface CompilationViewProps {
  notebookId: string;
  path: string;
  notebooks: NotebookConfig[];
  folders: FolderItem[];
  /** `zoom` is the full-screen dialog; `pane` fills a Focus pane; `page` is the 白板 page, which always draws the board. */
  frame: 'zoom' | 'pane' | 'page';
  /** Opens a pinned note where the host opens notes; with `anchor`, a heading-anchored item opens the whole note in zoom at that heading. */
  onOpenNote: (note: NoteListItem, anchor?: string) => void;
  /** Opens a pinned folder inside the Notes page; false lets the item navigate to it. */
  onOpenFolder?: (item: Extract<CompilationItem, { kind: 'folder'; }>) => boolean;
  /** Closes the view: the zoom dialog, or the Focus tab once the file is deleted. */
  onClose?: () => void;
  /** Opens a board's note cards in its side panel (`&note=` in the address), wider than a phone; without it they open through `onOpenNote`. */
  sidePanel?: BoardPanelActions;
  /** What the header shows before the title: the 白板 page's breadcrumb. */
  lead?: ReactNode;
  /** What ends the header's actions: a lone Focus pane's menu and close button. */
  trailing?: ReactNode;
  /** In a pane: whether it is the Focus's active pane, whose book shows its contents in the Notes page's list column. */
  active?: boolean;
}

/** One open compilation: its header, then the lane, book or whiteboard arrangement. Edits write the file through the note actions. */
export function CompilationView({ notebookId, path, notebooks, folders, frame, onOpenNote, onOpenFolder, onClose, sidePanel, lead, trailing, active = false }: CompilationViewProps) {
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
  // The 白板 page draws any compilation it lists as a board, whatever its arrangement.
  const page = frame === 'page';
  const host = useBoardHost({ frame, notebookId, path, row, notebooks, sidePanel, flushEditors: () => editing.flushEditors(), change: next => compilation.change({ rows: [next] }), save: compilation.save, capture: compilation.capture });
  const writable = compilation.writable && !(phone && row !== undefined && (page || shownView(row.view) === 'board'));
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
  // Focus that leaves the compilation (not for one of its menus) lets the section it was in go: the order is no longer held for it, and the toolbar serves the section in view.
  const root = useRef<HTMLDivElement>(null);
  const { leave } = slots;
  const paneActions = useCompilationPaneActions();
  useEffect(() => {
    const onFocus = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof Element) || root.current?.contains(target) || paneActions?.contains(target) || target.closest('[data-radix-popper-content-wrapper]')) return;
      leave();
    };
    document.addEventListener('focusin', onFocus);
    return () => document.removeEventListener('focusin', onFocus);
  }, [leave, paneActions]);
  const { setHasOpenNote } = usePanelContext();
  // Like a zoomed note, a zoomed compilation hides the workspace rail before the first paint, so both dialogs share the same edges.
  useLayoutEffect(() => {
    if (frame !== 'zoom') return;
    setHasOpenNote(true);
    return () => setHasOpenNote(false);
  }, [frame, setHasOpenNote]);

  // In zoom the Escape key closes the view, unless a dialog of its own is open.
  useEffect(() => {
    if (frame !== 'zoom' || !onClose) return;
    const close = (event: KeyboardEvent) => {
      // Escape typed in the assistant dock beside the view belongs to the dock.
      if (event.key !== 'Escape' || event.defaultPrevented || dragging !== undefined || insideAssistantDock(event.target) || document.querySelectorAll('[role="dialog"]').length > 1) return;
      void editing.flushEditors().then(saved => saved && onClose());
    };
    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  }, [frame, onClose, editing, dragging]);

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
      const next = await planCompilationCopy(row, initialCompilationStatus(notebooks, notebookId, facets.facets));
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
  const startStudy = async () => {
    if (await editing.flushEditors()) navigate(compilationStudyRoute(notebookId, path));
  };
  // The reader's own changes to the compilation show at once, though a section in focus holds the order against its autosaves.
  const change = (next: CompilationRow) => {
    slots.rehold();
    return compilation.change({ rows: [next] });
  };
  /** Puts item `id` in `target`'s place, for a drop on it or a keyboard move onto it; resolves whether the order changed. */
  const reorder = async (id: string, target: string): Promise<boolean> => {
    if (!row || id === target || disabled || dragDisabled || row.study?.status || pendingDrop.current) return false;
    if (slots.editing?.slot === id) return false;
    if (row.kind === 'custom') {
      // A heading moves alone, shifting the chapter boundary. A card lands in the chapter its drop index falls in.
      const from = row.items.findIndex(item => item.id === id);
      const to = target === `lane:${row.id}` ? row.items.length - 1 : row.items.findIndex(item => item.id === target);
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
    void insertNewNote({ row: current, at, context, capture: compilation.capture, finish: slots.finish, create: actions.createBoardNote, current: () => latest.current?.row, change, save: compilation.save, start: slots.start, select: t('createNote.body'), onError: compilation.setError });
  };
  const insert: CompilationInsert | undefined = row && writable && !disabled
    ? {
      gaps: row.kind === 'custom' && !row.study?.status,
      dragging: dragging !== undefined,
      choices: row.kind === 'custom' ? [...canCreateInPlace(row) ? ['note' as const] : [], 'existing', 'chapter', 'asset'] : canCreateInPlace(row) || actions.createNote ? ['note'] : [],
      choose: (choice, at) => {
        if (choice === 'note') addNote(row, at);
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
  const rearrange = (current: CompilationRow, next: CompilationRow) => {
    if (next.view === current.view) return void change(next);
    // A board's side panel goes with the board, so its note is saved too. The rows read now are not written past a hold taken meanwhile.
    const fresh = compilation.capture();
    if (!fresh) return;
    void host.saved().then(saved => saved && slots.finish()).then(saved => saved && fresh() && change(next));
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
    const common = {
      row: current,
      notebooks,
      assets,
      folders,
      onOpen: open,
      disabled,
      dragDisabled,
      readOnly: !writable,
      study,
      facets: facets.facets,
      onStudy: () => void startStudy(),
      // The 白板 page's switch leaves the page for the book or a lane.
      onView: (next: CompilationRow['view']) => host.page ? void host.leave(current, next) : rearrange(current, { ...current, view: next }),
      onStudyChange: (value: NonNullable<CompilationRow['study']>) => change({ ...current, study: value }),
      onAdd: () => {
        setAdding(null);
        setDialog('add');
      },
      extra: (
        <>
          {outlines?.canAdd(notebookId) && writable && compilation.note && (
            <Tooltip label={t('outline.add')}>
              <button
                type='button'
                className='ui-icon-button'
                disabled={disabled}
                aria-label={t('outline.add')}
                onClick={() => outlines.add({ ...compilation.note!, content: compilation.note!.content ?? '' })}
              >
                <ListTree aria-hidden='true' />
              </button>
            </Tooltip>
          )}
          {(writable || addToFocus) && (
            // Secondary actions share one menu so the header stays on one line in a narrow Focus pane.
            <DropdownMenu.Root>
              <Tooltip label={t('compilation.more')}>
                <DropdownMenu.Trigger className='ui-icon-button' aria-label={`${t('compilation.more')}: ${current.name}`}>
                  <MoreHorizontal size={16} aria-hidden='true' />
                </DropdownMenu.Trigger>
              </Tooltip>
              <DropdownMenu.Portal>
                <DropdownMenu.Content className='focus-menu' align='end' sideOffset={4} collisionPadding={8} onEscapeKeyDown={event => event.stopPropagation()}>
                  {addToFocus && (
                    <DropdownMenu.Item onSelect={addToFocus}>
                      <LayoutGrid size={14} aria-hidden='true' />
                      <span>{t('focus.addTo')}</span>
                    </DropdownMenu.Item>
                  )}
                  {writable && (
                    <>
                      <DropdownMenu.Item
                        disabled={disabled}
                        onSelect={() => setDialog('edit')}
                      >
                        <Pencil size={14} aria-hidden='true' />
                        <span>{t('screen.editRow')}</span>
                      </DropdownMenu.Item>
                      <DropdownMenu.Item disabled={disabled} onSelect={() => void copy()}>
                        <Copy size={14} aria-hidden='true' />
                        <span>{t('compilation.copy')}</span>
                      </DropdownMenu.Item>
                      {move && (
                        <DropdownMenu.Item disabled={disabled} onSelect={move}>
                          <FolderInput size={14} aria-hidden='true' />
                          <span>{t('compilation.move')}</span>
                        </DropdownMenu.Item>
                      )}
                      <DropdownMenu.Item
                        disabled={disabled}
                        onSelect={() => setDialog('delete')}
                      >
                        <Trash2 size={14} aria-hidden='true' />
                        <span>{t('compilation.delete')}</span>
                      </DropdownMenu.Item>
                    </>
                  )}
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          )}
          {trailing}
        </>
      ),
      onSort: (sort: NonNullable<Extract<CompilationRow, { kind: 'dynamic'; }>['sort']>) => current.kind === 'dynamic' && change({ ...current, sort }),
      onEditOrder: current.kind === 'dynamic' && writable ? () => setDialog('order') : undefined,
      onArrange: current.kind === 'custom' && writable ? () => setDialog('arrange') : undefined,
      onRename: rename(current),
      onCreateNote: actions.createNote,
    };
    // The 白板 page draws every compilation it lists as a board, a book holding board data too. In a Focus pane, Focus being top-level only, a Focus compilation reads as a book.
    if ((frame === 'pane' ? nestedDisplay(current.view) : current.view) === 'book' && !page) return <CompilationBook {...common} focusPane={frame === 'pane' ? { active } : undefined} />;
    if (page || shownView(current.view) === 'board') {
      // A board draws its items where the file places them; its status filter does not apply, and on a phone it is for looking.
      const createInSource = () => {
        const context = createLaneNoteContext(current, notebooks);
        if (context) actions.createNote?.(context);
      };
      // The 白板 page draws a book or lane holding board data as its board, and its edits keep the stored arrangement.
      const drawn = page && shownView(current.view) !== 'board' ? { ...current, view: 'board' as const } : current;
      // The 卡片 tool: a blank note at the notebook root, or in a dynamic board's folder or with its tag.
      const context = current.kind === 'custom' ? { notebookId: current.notebookId, folder: '' } : createLaneNoteContext(current, notebooks);
      const cardNote: BoardCardNote | undefined = actions.createBoardNote && context ? { create: () => actions.createBoardNote!({ ...context, notebookId: context.notebookId ?? current.notebookId }), live: actions.newNotesLive?.(context.notebookId ?? current.notebookId) ?? false, open: host.openCreated((note: NoteListItem) => onOpenNote(note)), hold: compilation.hold } : undefined;
      const edit = drawn === current ? change : (next: CompilationRow) => change({ ...next, view: current.view });
      const board = <CompilationBoard row={drawn} notebooks={notebooks} assets={assets} assetsLoading={assetsLoading} folders={folders} onOpen={host.openCard(open)} disabled={disabled} readOnly={common.readOnly} facets={common.facets} extra={common.extra} onStudy={common.onStudy} onView={common.onView} onAdd={common.onAdd} onEditOrder={common.onEditOrder} onArrange={common.onArrange} onRename={common.onRename} onCreateInSource={createInSource} onChange={writable ? edit : undefined} hideQuery lead={lead} reveal={host.reveal} drawer={page ? host.panelNote ? { panel: host.panelNote } : {} : undefined} cardNote={cardNote} />;
      return host.withPanel(board, current);
    }
    return (
      <CompilationLane
        {...common}
        onRemove={id => {
          if (current.kind !== 'custom') return;
          const next = { ...current, items: current.items.filter(item => item.id !== id) };
          if (slots.editing?.slot === id || slots.focused?.slot === id) void slots.finish().then(saved => saved && change(next));
          else change(next);
        }}
      />
    );
  };

  return (
    <CompilationEditingProvider value={slots}>
      <div ref={root} className='compilation-view' data-frame={frame} data-arrangement={row && (page ? 'board' : shownView(row.view))}>
        {frame === 'zoom' && onClose && (
          <div className='compilation-frame-bar'>
            <Tooltip label={t('common.close')}>
              <Button type='button' size='icon' aria-label={t('common.close')} onClick={() => void editing.flushEditors().then(saved => saved && onClose())}>
                <X size={18} />
              </Button>
            </Tooltip>
          </div>
        )}
        <div className='compilation-body'>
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
                  <CompilationInsertContext.Provider value={insert?.choices.length ? insert : undefined}>{view(row)}</CompilationInsertContext.Provider>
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
