import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { type CompilationRow, contentItems } from '@mygitnotes/core/compilation';
import type { NotebookFacets } from '@mygitnotes/core/note-query';
import { allChapters, type BookChapter as Chapter, bookChapters, bookEntries, type BookEntry, slotAnchor } from '../lib/book-chapters.js';
import { chapterOfAnchor, type PageStep, resolvePage } from '../lib/book-paging.js';
import { useBookColumnDots, useBookContentsPlace } from '../lib/book-contents-column.js';
import { useBookReadingMode, writeBookReadingMode } from '../lib/book-reading.js';
import { noteViewStyle, useNoteViewPreferences } from '../lib/editor-preferences.js';
import { InlineToolbarContext, useCompilationPaneActions } from '../lib/inline-toolbar.js';
import { useSlotInView } from '../lib/near-viewport.js';
import { BookAgentContext, useSlotShown } from '../lib/pi-agent/book-target.js';
import { useCompilationEditingContext, useHeldNotes, useHeldOrder } from '../lib/compilation-editing.js';
import { compilationRowItems, studyRowItems } from '../lib/compilation-content.js';
import { dragChapters } from '../lib/compilation-drag.js';
import { useLaneNotes } from '../lib/compilation-queries.js';
import { useTranslation } from '../lib/i18n/index.js';
import { useScrollSpy } from '../lib/scroll-spy.js';
import { useBookPageInput } from '../lib/use-book-page-input.js';
import type { StudyController } from '../lib/use-study-workspace.js';
import type { FolderItem } from '../lib/types.js';
import { BookChapter } from './BookChapter.js';
import { BookPager } from './BookPager.js';
import { BookReadingToggle } from './BookReadingToggle.js';
import { BookContents } from './BookContents.js';
import { BookDrawer, ListButton } from './BookDrawer.js';
import type { CompilationContentProps } from './CompilationCard.js';
import { CompilationHeader, type CompilationHeaderProps } from './CompilationHeader.js';
import { type CompilationListActions, CompilationListControls } from './CompilationListControls.js';
import { LoadingStatus } from './LoadingStatus.js';
import { NoteListSentinel } from './NoteListSentinel.js';
import { BookOverviewRail } from './overview-rail/BookOverviewRail.js';
import { InsertEnd, InsertGap } from './CompilationInsert.js';

type BookHeader = Omit<CompilationHeaderProps, 'row' | 'count' | 'scrollButton' | 'noteActions' | 'listButton'> & CompilationListActions;

/** The compilation is narrower than this and the contents list moves into a drawer; the same number is in the book's container query in `workspace.css`. */
const BOOK_DRAWER_BELOW = 720;

const headings = (root: HTMLElement | null, anchor: string) => [...(root?.querySelectorAll<HTMLElement>('[data-book-anchor]') ?? [])].find(element => element.dataset.bookAnchor === anchor);

/**
 * The book arrangement: a contents list beside every item in order as one long document. Notes show their
 * full Markdown and edit in place; assets show a preview, YouTube the player and folders their notes as
 * sub-sections. The body scrolls inside the compilation and the contents follow it.
 */
export function CompilationBook({ row, notebooks, assets, folders = [], onOpen, study, facets, dragDisabled, focusPane, onStudyChange, onSort, onEditOrder, onArrange, onAdd, onCreateInSource, ...header }: Omit<CompilationContentProps, 'notes'> & BookHeader & { row: CompilationRow; study: StudyController; dragDisabled?: boolean; facets?: Record<string, NotebookFacets>; /** Names and orders the chapters of a dynamic compilation grouped by folder. */ folders?: FolderItem[]; /** The book fills a Focus pane, the active one when `active`: its contents go to the Notes page's list column where the page has one. */ focusPane?: { active: boolean; }; }) {
  const { t } = useTranslation();
  // Holding the list column, the book shows its contents there (or nowhere, while the column shows the note list) and takes the whole width.
  const place = useBookContentsPlace(Boolean(focusPane), focusPane?.active ?? false, row.name);
  const column = place.kind === 'column' ? place : null;
  const laneNotes = useLaneNotes(row, { content: true });
  const ordinaryRow = { ...row, study: { ...row.study, filter: 'all' as const, dueFirst: false } };
  // While a section edits, its autosaves must not move or drop anything: the notes keep the copies they had, the items their order.
  const notes = useHeldNotes(laneNotes.notes);
  const items = useHeldOrder(studyRowItems(compilationRowItems(row, notes, assets, notebooks, folders), ordinaryRow, notes, study.study));
  const chapters = bookChapters(items, notes, assets, laneNotes.loading, notebooks);
  const itemChapters = allChapters(chapters);
  const [sections, setSections] = useState<ReadonlyMap<string, readonly BookEntry[]>>(new Map());
  const [liveTitles, setLiveTitles] = useState<ReadonlyMap<string, string>>(new Map());
  const entries = bookEntries(chapters, sections, liveTitles);
  const [body, setBody] = useState<HTMLElement | null>(null);
  const [book, setBook] = useState<HTMLElement | null>(null);
  // Where the section that serves the toolbar puts its note actions: beside the header's controls, or in the Focus pane's tab bar where
  // that holds them; on a phone, in the book's bar beside Done.
  const [noteTarget, setNoteTarget] = useState<HTMLElement | null>(null);
  const [barTarget, setBarTarget] = useState<HTMLElement | null>(null);
  const paneActions = useCompilationPaneActions();
  const [formatTarget, setFormatTarget] = useState<HTMLDivElement | null>(null);
  const [drawer, setDrawer] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const spied = useScrollSpy(body, entries.map(entry => entry.anchor).join('\n'));
  // While a section edits on a phone, the contents name it wherever the reader has scrolled; scrolling decides again once editing ends (B12).
  const { everyEditor, editing, focused, start, finish } = useCompilationEditingContext();
  const editingEntry = editing ? slotAnchor(editing.slot, chapters) : null;
  const readingMode = useBookReadingMode();
  // A section reads in the note editor's type until its editor is there, so the editor takes its place without a jump.
  const viewPreferences = useNoteViewPreferences();
  const paged = readingMode === 'paged';
  // The page is a chapter's id, so a reorder or a chapter that arrives does not move the reader to another chapter; the index is where the chapter was, for one that leaves.
  const [position, setPosition] = useState<{ id: string | null; index: number; }>({ id: null, index: 0 });
  const pageIndex = resolvePage(chapters, position.id, position.index);
  const page = chapters.at(pageIndex);
  const shown = paged && page ? [page] : chapters;
  const editingShown = editingEntry && entries.some(entry => entry.anchor === editingEntry) ? editingEntry : null;
  const active = editingShown ?? (paged ? page?.anchor ?? null : spied);
  const writable = !header.readOnly;
  // The position is kept in step before paint, not by a state update while rendering (an external-store re-render does not survive one). Reading continuously it
  // follows the chapter in view, or the one that edits, so switching to paged, whoever switches it, opens that chapter and no editor is unmounted by the switch (P7).
  // The scroll position only says which chapter is in view once the reader has scrolled since the mode changed; a page turn does not move it.
  const [scrolled, setScrolled] = useState(false);
  // Where the book's own jump left the scroll position: scroll events at that position are the jump's, not the reader's.
  const jumped = useRef<number | null>(null);
  useEffect(() => {
    if (!body || paged) return;
    const note = () => {
      if (jumped.current !== null && Math.abs(body.scrollTop - jumped.current) < 1) return;
      jumped.current = null;
      setScrolled(true);
    };
    body.addEventListener('scroll', note, { passive: true });
    return () => body.removeEventListener('scroll', note);
  }, [body, paged]);
  useLayoutEffect(() => {
    setScrolled(false);
  }, [paged]);
  useLayoutEffect(() => {
    const inView = !paged && (editingShown || scrolled) ? chapterOfAnchor(chapters, editingShown ?? spied ?? '') : undefined;
    const current = paged ? page : inView ?? page;
    if (current && (position.id !== current.id || position.index !== chapters.indexOf(current))) setPosition({ id: current.id, index: chapters.indexOf(current) });
  }, [paged, page, position, chapters, editingShown, spied, scrolled]);
  // What to do with the body once a new page has rendered: show its top, and for a page turn focus the heading or reveal the section the contents chose.
  const arrival = useRef<{ anchor: string; focus: boolean; editor: boolean; } | null>(null);
  const turning = useRef(false);
  const shownBefore = useRef(readingMode);
  // A paged book mounts one chapter at a time, so a folder that leaves keeps its lines in the contents until its chapter does.
  const pagedNow = useRef(paged);
  // Written in a layout effect, which runs before the passive clean-up of a folder that the switch unmounts.
  useLayoutEffect(() => {
    pagedNow.current = paged;
  }, [paged]);

  const onEntries = useCallback((chapterId: string, next: BookEntry[], leaving = false) => {
    if (leaving && pagedNow.current) return;
    setSections(current => {
      const same = (current.get(chapterId) ?? []).length === next.length && next.every((entry, index) => current.get(chapterId)![index].anchor === entry.anchor && current.get(chapterId)![index].title === entry.title && current.get(chapterId)![index].status === entry.status);
      if (same || (!next.length && !current.has(chapterId))) return current;
      const copy = new Map(current);
      if (next.length) copy.set(chapterId, next);
      else copy.delete(chapterId);
      return copy;
    });
  }, []);
  // Members too: a folder under a chapter heading reports its notes under its own id.
  const chapterIds = itemChapters.map(chapter => chapter.id).join('\n');
  useEffect(() => {
    const present = new Set(chapterIds.split('\n'));
    setSections(current => {
      const gone = [...current.keys()].filter(id => !present.has(id));
      if (!gone.length) return current;
      const copy = new Map(current);
      for (const id of gone) copy.delete(id);
      return copy;
    });
  }, [chapterIds]);
  const onLiveTitle = useCallback((anchor: string, title: string | undefined) => {
    setLiveTitles(current => {
      if (current.get(anchor) === title) return current;
      const copy = new Map(current);
      if (title === undefined) copy.delete(anchor);
      else copy.set(anchor, title);
      return copy;
    });
  }, []);

  /** Focuses the entry `heading` names: a note section's editor where every section is one and `editor` asks for it, else the heading. */
  const focusEntry = (heading: HTMLElement, editor: boolean) => {
    const section = editor && everyEditor ? heading.closest<HTMLElement>('[data-inline-slot]') : null;
    if (section?.dataset.inlineSlot && section.dataset.inlineKey) void start({ slot: section.dataset.inlineSlot, key: section.dataset.inlineKey });
    else heading.focus({ preventScroll: true });
  };
  // A jump puts the heading at the top of the body, smoothly unless the reader asked for less motion, and focuses it where it is unless `focus` is off.
  // A jump from the contents (`editor`) focuses a note section's editor, as a click in it would.
  const jump = (anchor: string, behavior: 'smooth' | 'auto' = 'smooth', focus = true, editor = false) => {
    const heading = headings(body, anchor);
    if (!body || !heading) return;
    const top = body.scrollTop + heading.getBoundingClientRect().top - body.getBoundingClientRect().top;
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    body.scrollTo({ top, behavior: reduced ? 'auto' : behavior });
    if (focus) focusEntry(heading, editor);
  };
  // A page turn leaves its sections' editors only once they are saved (P5); a failed save keeps the reader on the page with the editor's notice. False when the page did not turn.
  const goToPage = async (chapter: Chapter | undefined, anchor = chapter?.anchor, editor = false) => {
    if (!chapter || !anchor || turning.current) return false;
    if (chapter.id === page?.id) return true;
    turning.current = true;
    try {
      if ((editing || everyEditor) && !await finish()) return false;
      arrival.current = { anchor, focus: true, editor };
      setPosition({ id: chapter.id, index: chapters.indexOf(chapter) });
      return true;
    } finally {
      turning.current = false;
    }
  };
  const step = (direction: PageStep) => {
    if (direction === 'previous') {
      if (pageIndex > 0) void goToPage(chapters[pageIndex - 1]);
    } else if (pageIndex < chapters.length - 1) void goToPage(chapters[pageIndex + 1]);
    // The last loaded page: the next chapters are fetched before Next gives up (P6).
    else if (laneNotes.hasMore && !laneNotes.loadingMore) laneNotes.loadMore();
  };
  /** The contents' jump: to the entry's page, then the entry, focusing a note section's editor. */
  const jumpTo = async (anchor: string) => {
    const chapter = paged ? chapterOfAnchor(chapters, anchor) : undefined;
    if (!chapter || chapter.id === page?.id) {
      jump(anchor, 'smooth', true, true);
      return true;
    }
    return goToPage(chapter, anchor, true);
  };
  // Folded, the list column it holds keeps a dot per entry that jumps as the contents do.
  useBookColumnDots(place, entries, active, anchor => void jumpTo(anchor));
  useEffect(() => {
    if (!body) return;
    const modeChanged = shownBefore.current !== readingMode;
    shownBefore.current = readingMode;
    const pending = arrival.current;
    arrival.current = null;
    if (!paged) {
      // Back to continuous, the reader is at the chapter the page showed, with focus left where it was.
      if (modeChanged && page) {
        jump(page.anchor, 'auto', false);
        jumped.current = body.scrollTop;
      }
      return;
    }
    if (modeChanged || pending) body.scrollTop = 0;
    if (!pending) return;
    // The page's own heading is there at once, and takes focus; a folder's note section arrives with the folder's notes, and takes it then.
    // A page the contents chose focuses the note section's editor instead, as the contents' jump does.
    if (page && pending.anchor !== page.anchor) headings(body, page.anchor)?.focus({ preventScroll: true });
    const reveal = () => {
      const heading = headings(body, pending.anchor);
      if (!heading) return false;
      if (pending.anchor === page?.anchor) focusEntry(heading, pending.editor);
      else jump(pending.anchor, 'auto', true, pending.editor);
      return true;
    };
    if (reveal()) return;
    const observer = new MutationObserver(() => reveal() && observer.disconnect());
    observer.observe(body, { childList: true, subtree: true });
    const stop = setTimeout(() => observer.disconnect(), 5000);
    return () => {
      observer.disconnect();
      clearTimeout(stop);
    };
    // `jump` reads only the body and the anchor; the effect runs when the page or the mode changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page?.id, paged, body]);
  // Reaching the last loaded page of a dynamic compilation loads the next batch, so Next stays available until every member is reachable.
  useEffect(() => {
    if (paged && chapters.length && pageIndex >= chapters.length - 1 && laneNotes.hasMore && !laneNotes.loadingMore && !laneNotes.loading && !laneNotes.error) laneNotes.loadMore();
    // `loadMore` is a new function each render; the page, the chapter count and the loading flags say when to ask.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paged, pageIndex, chapters.length, laneNotes.hasMore, laneNotes.loadingMore, laneNotes.loading, laneNotes.error]);
  const swipe = useBookPageInput({ active: paged, book, editing: Boolean(editing), onStep: step });
  const closeDrawer = () => {
    setDrawer(false);
    opener.current?.focus();
  };
  // A drawer left open while the compilation widens would cover a list that is now beside the book, or one the list column now shows.
  const ownContents = place.kind === 'book', inColumn = place.kind === 'column';
  useEffect(() => {
    if (inColumn) setDrawer(false);
  }, [inColumn]);
  useEffect(() => {
    if (!drawer || !book || !ownContents || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width >= BOOK_DRAWER_BELOW) setDrawer(false);
    });
    observer.observe(book);
    return () => observer.disconnect();
  }, [drawer, book, ownContents]);
  const grouped = row.kind === 'dynamic' && row.group === 'folder';
  const dragChapter = dragChapters(items, grouped);
  const dragItems = writable && !header.disabled && !dragDisabled && !row.study?.status ? new Map(itemChapters.flatMap(({ id, anchor, kind }) => (grouped && kind === 'heading') || editingEntry === anchor || editingEntry?.startsWith(`${anchor}/`) ? [] : [[anchor, { id, chapterId: dragChapter.get(id) }] as const])) : undefined;
  const contents = { entries, dragItems, active, hasMore: laneNotes.hasMore, loadingMore: laneNotes.loadingMore, onLoadMore: laneNotes.loadMore };
  // The list's controls go with the contents: under the list column's header, the drawer's header, or over the contents beside the book.
  const listActions = { onStudyChange, onSort, onEditOrder, onArrange, onAdd, onCreateInSource };
  const controls = (onAction?: () => void) => <CompilationListControls row={row} disabled={header.disabled} readOnly={header.readOnly} notebooks={notebooks} facets={facets} onAction={onAction} {...listActions} />;
  const count = contentItems(items).length;
  // The 目錄 button opens the drawer, or puts the contents back in the list column the person closed them in. On a desktop it leads the
  // title row as in a Focus tab; on a phone the title row has no room for it, so it stays in the book's bar.
  const listButton = (!column || column.released) && <ListButton kind='contents' compact={everyEditor} buttonRef={opener} className='compilation-book-contents-button' popup={!column} expanded={column ? false : drawer} onClick={() => column ? column.reopen() : setDrawer(true)} />;
  // One toolbar for every section: the one that has or last had focus, else the one in view, puts the Focus pane's note actions there.
  // The reading modes are the book's own, a group of their own after the note's actions, never in the editor's mode group.
  const inView = useSlotInView(body);
  // A change of mode unmounts the editors of the chapters it hides, so where every section is an editor they are saved first, as for a page turn.
  const readingModes = useMemo(() => <BookReadingToggle mode={readingMode} onChange={next => everyEditor ? void finish().then(saved => saved && writeBookReadingMode(next)) : writeBookReadingMode(next)} />, [readingMode, everyEditor, finish]);
  const bound = focused?.slot ?? inView;
  // The agent panel names the note being read: the section that edits on a phone or has (or last had) focus, else the one in view.
  // A focused section is named, with its caret, only while some of it is in view: scrolled away, the section in view is named without one.
  const caretSlot = editing?.slot ?? focused?.slot ?? null;
  const caretShown = useSlotShown(body, caretSlot);
  const agentSlot = (focusPane ? focusPane.active : true) ? caretSlot && caretShown ? caretSlot : inView : null;
  const agentCaret = Boolean(agentSlot && caretSlot === agentSlot);
  const agentBook = useMemo(() => ({ slot: agentSlot, caret: agentCaret, compilation: row.path }), [agentSlot, agentCaret, row.path]);
  const toolbarTarget = everyEditor ? noteTarget : paneActions ?? barTarget;
  const toolbar = useMemo(() => ({ target: toolbarTarget, formatTarget, bound }), [toolbarTarget, formatTarget, bound]);
  const actions = (
    <>
      <div ref={setNoteTarget} className='compilation-note-actions' />
      {readingModes}
    </>
  );

  return (
    <section ref={setBook} id={`screen-lane-${row.id}`} className='screen-lane compilation-book-view' data-reading={readingMode} data-contents={place.kind === 'book' ? undefined : column?.released ? 'released' : place.kind} aria-label={row.name} style={noteViewStyle(viewPreferences)}>
      <CompilationHeader row={row} count={count} {...header} listButton={everyEditor && listButton} noteActions={everyEditor && !paneActions && <div className='focus-pane-note-actions'>{actions}</div>} />
      {everyEditor && paneActions && createPortal(actions, paneActions)}
      {everyEditor && <div className='note-format-toolbar' ref={setFormatTarget} />}
      {!everyEditor && (
        <div className='compilation-book-bar' data-editing={editingEntry ? '' : undefined}>
          {listButton}
          <div ref={setBarTarget} className='compilation-book-edit-toolbar' />
          {readingModes}
        </div>
      )}
      <div className='compilation-book-layout'>
        {place.kind === 'drawer' ? null : column
          ? column.target && createPortal(
            <>
              {controls()}
              <BookContents {...contents} onJump={anchor => void jumpTo(anchor)} />
            </>,
            column.target,
          )
          : !drawer && (
            <div className='compilation-book-aside'>
              {controls()}
              <BookContents {...contents} onJump={anchor => void jumpTo(anchor)} />
            </div>
          )}
        <div {...swipe} ref={setBody} className='compilation-book' aria-label={`${row.name} · ${t('screen.items')}`}>
          <BookAgentContext.Provider value={agentBook}>
            <InlineToolbarContext.Provider value={toolbar}>
              {/* An insertion line between chapters, none above the first. */}
              {shown.map((chapter, index) => (
                <Fragment key={chapter.id}>
                  {index > 0 && <InsertGap at={{ before: chapter.id }} />}
                  <BookChapter chapter={chapter} assets={assets} notebooks={notebooks} folders={folders} writable={writable} onOpen={onOpen} onLiveTitle={onLiveTitle} onEntries={onEntries} />
                </Fragment>
              ))}
            </InlineToolbarContext.Provider>
          </BookAgentContext.Provider>{' '}
          {laneNotes.error && <p role='alert' className='screen-error'>{laneNotes.error}</p>} {laneNotes.loading && <LoadingStatus className='screen-lane-empty'>{t('notes.loading')}</LoadingStatus>} {!paged && <NoteListSentinel hasMore={laneNotes.hasMore} loading={laneNotes.loadingMore} error={laneNotes.error} onLoadMore={laneNotes.loadMore} className='screen-lane-sentinel' ahead />} {!chapters.length && !laneNotes.loading && <div className='screen-lane-empty'>{t(row.kind === 'custom' ? 'screen.emptyCustom' : 'screen.emptyDynamic')}</div>}
          {/* 「＋ 新增一節」 ends the book; a paged book shows it on its last page. */}
          {!laneNotes.loading && (!paged || pageIndex >= chapters.length - 1) && <InsertEnd place='book' />}
        </div>
        <BookOverviewRail body={body} />
      </div>
      {paged && chapters.length > 0 && <BookPager index={pageIndex} total={chapters.length} hasMore={laneNotes.hasMore} loadingMore={laneNotes.loadingMore} onStep={step} />}
      {drawer && book && !column && (
        <BookDrawer
          {...contents}
          container={book}
          title={row.name}
          count={count}
          controls={controls(() => setDrawer(false))}
          onJump={anchor => {
            setDrawer(false);
            // A page that stayed (a save that failed) leaves the reader where the drawer opened from.
            void jumpTo(anchor).then(turned => turned || opener.current?.focus());
          }}
          onClose={closeDrawer}
        />
      )}
    </section>
  );
}
