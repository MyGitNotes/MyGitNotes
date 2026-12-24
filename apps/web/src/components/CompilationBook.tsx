import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { type CompilationRow, contentItems } from '@mygitnotes/core/compilation';
import type { NotebookFacets } from '@mygitnotes/core/note-query';
import { allChapters, type BookChapter as Chapter, bookChapters, bookEntries, type BookEntry, slotAnchor } from '../lib/book-chapters.js';
import { chapterOfAnchor, type PageStep } from '../lib/book-paging.js';
import { bookPositionKey } from '../lib/book-position.js';
import { type BookPage, type BookPart, pageIndexOf, partOfAnchor } from '../lib/book-scope.js';
import { BOOK_SCOPE_ALL, BOOK_SCOPE_HIDDEN, BookScopeProvider } from '../lib/book-scope-context.js';
import { useBookReadingMode, writeBookReadingMode } from '../lib/book-reading.js';
import { noteViewStyle, useNoteViewPreferences } from '../lib/editor-preferences.js';
import { InlineToolbarContext, useCompilationPaneActions } from '../lib/inline-toolbar.js';
import { useSlotInView } from '../lib/near-viewport.js';
import { BookAgentContext, useSlotShown } from '../lib/pi-agent/book-target.js';
import { useContentsColumn } from '../lib/contents-column.js';
import { useCompilationEditingContext, useHeldNotes, useHeldOrder } from '../lib/compilation-editing.js';
import { compilationRowItems, studyRowItems } from '../lib/compilation-content.js';
import { contentsDragItems, contentsRemovable } from '../lib/book-contents.js';
import { outlineChapters, type OutlineNode } from '../lib/outline-book.js';
import { useLaneNotes } from '../lib/compilation-queries.js';
import { useTranslation } from '../lib/i18n/index.js';
import { useScrollSpy } from '../lib/scroll-spy.js';
import { pinScroll } from '../lib/scroll-pin.js';
import { useBookPageInput } from '../lib/use-book-page-input.js';
import { useBookPlace } from '../lib/use-book-place.js';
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
import { createNoteMenuHost, NoteMenuHostContext } from './note-editor/note-menu-host.js';
import { NoteListSentinel } from './NoteListSentinel.js';
import { BookOverviewRail } from './overview-rail/BookOverviewRail.js';
import { InsertEnd, InsertGap } from './CompilationInsert.js';
import { ColumnContents } from './compilations/ColumnContents.js';

type BookHeader = Omit<CompilationHeaderProps, 'row' | 'count' | 'scrollButton' | 'noteActions' | 'listButton'> & CompilationListActions;

/** The compilation is narrower than this and the contents list moves into a drawer; the same number is in the book's container query in `workspace.css`. */
const BOOK_DRAWER_BELOW = 720;

const headings = (root: HTMLElement | null, anchor: string) => [...(root?.querySelectorAll<HTMLElement>('[data-book-anchor]') ?? [])].find(element => element.dataset.bookAnchor === anchor);

/**
 * The book arrangement: a contents list beside every item in order as one long document. Notes show their
 * full Markdown and edit in place; assets show a preview, YouTube the player and folders their notes as
 * sub-sections. The body scrolls inside the compilation and the contents follow it.
 */
export function CompilationBook({ row, nesting, notebooks, assets, folders = [], onOpen, study, facets, dragDisabled, focusPane, outline, onStudyChange, onSort, onEditOrder, onEditFilter, onArrange, onAdd, onCreateInSource, onRemove, ...header }: Omit<CompilationContentProps, 'notes'> & BookHeader & { row: CompilationRow; /** Removes an item or a chapter heading from a writable custom compilation, from its row in the 合輯 page's contents column. */ onRemove?: (id: string) => void; study: StudyController; dragDisabled?: boolean; facets?: Record<string, NotebookFacets>; /** Names and orders the chapters of a dynamic compilation grouped by folder. */ folders?: FolderItem[]; /** The book fills a Focus pane, the active one when `active`: its contents open as a drawer from 目錄, never in the Notes page's list column. */ focusPane?: { active: boolean; }; /** An outline read as a book: its entries are the chapters (`row` holds the notes they link), and its structure, edited in the outline, is fixed here. */ outline?: readonly OutlineNode[]; }) {
  const { t } = useTranslation();
  // In a Focus pane the book takes the pane's whole width and opens its contents as a drawer, so its width stays when its pane becomes the
  // active one; on the 合輯 page its contents are the page's contents column; elsewhere (a phone) they stand beside it until it is too
  // narrow for them.
  const column = useContentsColumn();
  const ownContents = !focusPane && !column;
  const laneNotes = useLaneNotes(row, { content: true });
  const ordinaryRow = { ...row, study: { ...row.study, filter: 'all' as const, dueFirst: false } };
  // While a section edits, its autosaves must not move or drop anything: the notes keep the copies they had, the items their order.
  const notes = useHeldNotes(laneNotes.notes);
  const items = useHeldOrder(studyRowItems(compilationRowItems(row, notes, assets, notebooks, folders), ordinaryRow, notes, study.study));
  const chapters = outline ? outlineChapters(outline, notes, assets, laneNotes.loading, notebooks) : bookChapters(items, notes, assets, laneNotes.loading, notebooks);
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
  // What the body shows (a part or a page), for the scroll spy to measure again when it changes.
  const [shownKey, setShownKey] = useState('');
  const spied = useScrollSpy(body, `${shownKey}\n${entries.map(entry => entry.anchor).join('\n')}`);
  // While a section edits on a phone, the contents name it wherever the reader has scrolled; scrolling decides again once editing ends (B12).
  const { everyEditor, editing, focused, start, finish } = useCompilationEditingContext();
  const editingEntry = editing ? slotAnchor(editing.slot, chapters) : null;
  const readingMode = useBookReadingMode();
  // A section reads in the note editor's type until its editor is there, so the editor takes its place without a jump.
  const viewPreferences = useNoteViewPreferences();
  const paged = readingMode === 'paged';
  const editingShown = editingEntry && entries.some(entry => entry.anchor === editingEntry) ? editingEntry : null;
  // The scroll position only says where the reader is once they have scrolled since the mode or the part changed; a turn does not move it.
  const [scrolled, setScrolled] = useState(false);
  // Reading continuously, the page follows the entry in view, or the one that edits, so switching to paged, whoever switches it, opens that
  // note and no editor is unmounted by the switch (P7).
  const { parts, pages, part, partIndex, page, pageIndex, go } = useBookPlace({ storageKey: bookPositionKey(row), chapters, sections, entries, paged, inView: !paged && (editingShown || scrolled) ? editingShown ?? spied : null });
  // Continuous reading shows a part, paged reading the chapter that holds its page; the other chapters stay mounted for what they list in
  // the contents and show nothing.
  const pageChapter = paged && page ? chapterOfAnchor(chapters, page.anchor) : undefined;
  const pageScope = useMemo(() => ({ page: page?.anchor ?? null, hidden: false }), [page?.anchor]);
  const scopeOf = (chapter: Chapter) => paged ? chapter === pageChapter ? pageScope : BOOK_SCOPE_HIDDEN : part?.chapters.includes(chapter) ? BOOK_SCOPE_ALL : BOOK_SCOPE_HIDDEN;
  const units: readonly (BookPart | BookPage)[] = paged ? pages : parts;
  const unitIndex = paged ? pageIndex : partIndex;
  const unit = paged ? page?.anchor : part?.id;
  // Where a turn arrives: the page itself, or the first chapter of the part.
  const unitAnchor = paged ? page?.anchor : part?.anchor;
  const last = unitIndex >= units.length - 1;
  const active = editingShown ?? (paged ? page?.anchor ?? null : spied ?? part?.anchor ?? null);
  const writable = !header.readOnly;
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
  }, [paged, part?.id]);
  useLayoutEffect(() => {
    setShownKey(`${readingMode}:${unit ?? ''}`);
  }, [readingMode, unit]);
  // What to do with the body once a turn has rendered: show its top, and focus the part's or page's heading or reveal the entry the contents chose.
  const arrival = useRef<{ anchor: string; editor: boolean; } | null>(null);
  const turning = useRef(false);
  // The focus a turn puts on the part's or page's heading (or the editor the contents chose) is the book's, not a caret the person
  // placed: until they click or type in an editor, the agent is told the note shown without its caret.
  const [turnFocus, setTurnFocus] = useState(false);
  const shownBefore = useRef(readingMode);

  const onEntries = useCallback((chapterId: string, next: BookEntry[]) => {
    setSections(current => {
      const same = (current.get(chapterId) ?? []).length === next.length && next.every((entry, index) => current.get(chapterId)![index].anchor === entry.anchor && current.get(chapterId)![index].title === entry.title && current.get(chapterId)![index].note?.status === entry.note?.status);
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
  // A jump from the contents (`editor`) focuses a note section's editor, as a click in it would. The heading stays pinned there while the
  // sections it passes and those above it settle their height (each laid out once near the view), until the reader scrolls or acts; unless
  // `pinned` is off, for a place kept across a change of mode, which the reader's own scrolling decides again (P7).
  const pin = useRef<(() => void) | null>(null);
  useEffect(() => () => pin.current?.(), []);
  const jump = (anchor: string, behavior: 'smooth' | 'auto' = 'smooth', focus = true, editor = false, pinned = true) => {
    const heading = headings(body, anchor);
    if (!body || !heading) return;
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    pin.current?.();
    pin.current = null;
    // A sticky page heading stays on screen as its body scrolls. Jump to the page's start, not its pinned heading.
    const scrollTarget = (element: HTMLElement) => element.closest<HTMLElement>('.compilation-book-section[data-page]') ?? element;
    if (pinned) {
      pin.current = pinScroll(body, () => {
        const current = heading.isConnected ? heading : headings(body, anchor);
        return current ? scrollTarget(current) : null;
      }, { behavior: reduced ? 'auto' : behavior });
    } else body.scrollTo({ top: body.scrollTop + scrollTarget(heading).getBoundingClientRect().top - body.getBoundingClientRect().top, behavior: reduced ? 'auto' : behavior });
    if (focus) focusEntry(heading, editor);
  };
  // A turn leaves the editors shown only once they are saved (P5); a failed save keeps the reader where they were with the editor's notice.
  // False when the reader stayed.
  const turn = async (to: { part?: BookPart; page?: BookPage; }, anchor: string, editor = false) => {
    if (turning.current) return false;
    turning.current = true;
    try {
      if ((editing || everyEditor) && !await finish()) return false;
      arrival.current = { anchor, editor };
      setTurnFocus(true);
      go(to);
      return true;
    } finally {
      turning.current = false;
    }
  };
  // The previous or next part (continuous) or page (paged).
  const step = (direction: PageStep) => {
    const target = units[unitIndex + (direction === 'previous' ? -1 : 1)];
    if (target) void turn(paged ? { page: target } : { part: target as BookPart }, target.anchor);
    // The last loaded one: the next members are fetched before Next gives up (P6).
    else if (direction === 'next' && laneNotes.hasMore && !laneNotes.loadingMore) laneNotes.loadMore();
  };
  /** The contents' jump: to the entry's part or page, then the entry, focusing a note section's editor. */
  const jumpTo = async (anchor: string) => {
    const atPage = pages.at(pageIndexOf(pages, entries, anchor));
    if (paged) {
      if (!atPage) return false;
      if (atPage.anchor !== page?.anchor) return turn({ page: atPage }, atPage.anchor, true);
    } else {
      const atPart = partOfAnchor(parts, chapters, anchor);
      if (atPart && atPart !== part) return turn({ part: atPart, ...(atPage ? { page: atPage } : {}) }, anchor, true);
    }
    jump(paged ? atPage!.anchor : anchor, 'smooth', true, true);
    return true;
  };
  useEffect(() => {
    if (!body) return;
    // A turn shows other sections: a heading pinned before it no longer says where the reader is.
    pin.current?.();
    const modeChanged = shownBefore.current !== readingMode;
    shownBefore.current = readingMode;
    const pending = arrival.current;
    arrival.current = null;
    if (!paged && modeChanged) {
      // Back to continuous, the reader is at the note the page showed, with focus left where it was.
      if (page) {
        jump(page.anchor, 'auto', false, false, false);
        jumped.current = body.scrollTop;
      }
      return;
    }
    if (modeChanged || pending) {
      body.scrollTop = 0;
      jumped.current = 0;
    }
    if (!pending) return;
    // The part's or page's own heading is there at once, and takes focus; a folder's note section arrives with the folder's notes, and takes it then.
    // An entry the contents chose focuses the note section's editor instead, as the contents' jump does.
    if (unitAnchor && pending.anchor !== unitAnchor) headings(body, unitAnchor)?.focus({ preventScroll: true });
    const reveal = () => {
      const heading = headings(body, pending.anchor);
      if (!heading) return false;
      if (pending.anchor === unitAnchor) focusEntry(heading, pending.editor);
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
    // `jump` reads only the body and the anchor; the effect runs when the part, the page or the mode changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unit, paged, body]);
  // Reaching the last loaded page of a dynamic compilation loads the next batch, so Next stays available until every member is reachable.
  useEffect(() => {
    if (paged && pages.length && pageIndex >= pages.length - 1 && laneNotes.hasMore && !laneNotes.loadingMore && !laneNotes.loading && !laneNotes.error) laneNotes.loadMore();
    // `loadMore` is a new function each render; the page, the page count and the loading flags say when to ask.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paged, pageIndex, pages.length, laneNotes.hasMore, laneNotes.loadingMore, laneNotes.loading, laneNotes.error]);
  useEffect(() => {
    if (!body || !turnFocus) return;
    const placed = (event: Event) => {
      if (event.target instanceof Element && event.target.closest('.compilation-inline-editor')) setTurnFocus(false);
    };
    body.addEventListener('pointerdown', placed, true);
    body.addEventListener('keydown', placed, true);
    return () => {
      body.removeEventListener('pointerdown', placed, true);
      body.removeEventListener('keydown', placed, true);
    };
  }, [body, turnFocus]);
  const swipe = useBookPageInput({ active: paged, book, editing: Boolean(editing), onStep: step });
  const closeDrawer = () => {
    setDrawer(false);
    opener.current?.focus();
  };
  // A drawer left open while the compilation widens would cover a list that is now beside the book.
  useEffect(() => {
    if (!drawer || !book || !ownContents || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width >= BOOK_DRAWER_BELOW) setDrawer(false);
    });
    observer.observe(book);
    return () => observer.disconnect();
  }, [drawer, book, ownContents]);
  // An outline's order is the outline's: nothing moves, is removed or is added here.
  const dragItems = contentsDragItems(row, items, chapters, writable && !header.disabled && !dragDisabled && !outline, editingEntry);
  const contents = { entries, dragItems, active, hasMore: laneNotes.hasMore, loadingMore: laneNotes.loadingMore, onLoadMore: laneNotes.loadMore };
  // The list's controls go with the contents: under the drawer's header, or over the contents beside the book.
  const listActions = { onStudyChange, onSort, onEditOrder, onEditFilter, onArrange, onAdd, onCreateInSource };
  const controls = (onAction?: () => void) => <CompilationListControls row={row} disabled={header.disabled} readOnly={header.readOnly || Boolean(outline)} notebooks={notebooks} facets={facets} onAction={onAction} {...listActions} />;
  const count = contentItems(items).length;
  // The 目錄 button opens the drawer. On a desktop it leads the title row as in a Focus tab; on a phone the title row has no room for it, so
  // it stays in the book's bar.
  const listButton = <ListButton kind='contents' compact={everyEditor} buttonRef={opener} className='compilation-book-contents-button' popup expanded={drawer} onClick={() => setDrawer(true)} />;
  // One toolbar for every section: the one that has or last had focus, else the one in view, puts the Focus pane's note actions there.
  // The reading modes are the book's own, a group of their own after the note's actions, never in the editor's mode group.
  const inView = useSlotInView(body);
  // A change of mode unmounts the editors of the chapters it hides, so where every section is an editor they are saved first, as for a page turn.
  const readingModes = useMemo(() => <BookReadingToggle mode={readingMode} onChange={next => everyEditor ? void finish().then(saved => saved && writeBookReadingMode(next)) : writeBookReadingMode(next)} />, [readingMode, everyEditor, finish]);
  const bound = focused?.slot ?? inView;
  // The agent panel names the note being read: the section that edits on a phone or has (or last had) focus, else the one in view.
  // A focused section is named, with its caret, only while some of it is in view: scrolled away, the section in view is named without one.
  // Focus a turn put there names no caret until the person clicks or types in an editor.
  const caretSlot = editing?.slot ?? (turnFocus ? null : focused?.slot) ?? null;
  const caretShown = useSlotShown(body, caretSlot);
  const agentSlot = (focusPane ? focusPane.active : true) ? caretSlot && caretShown ? caretSlot : inView : null;
  const agentCaret = Boolean(agentSlot && caretSlot === agentSlot);
  const agentBook = useMemo(() => ({ slot: agentSlot, caret: agentCaret, compilation: row.path }), [agentSlot, agentCaret, row.path]);
  const toolbarTarget = everyEditor ? noteTarget : paneActions ?? barTarget;
  const toolbar = useMemo(() => ({ target: toolbarTarget, formatTarget, bound }), [toolbarTarget, formatTarget, bound]);
  // The title row holds both the note's toolbar and the compilation's ⋯, which then lists the note's actions too. In a Focus pane that hides
  // this row the toolbar is in the tab bar, away from the compilation's ⋯, and keeps the note's.
  const [noteMenu] = useState(createNoteMenuHost);
  const noteMenuHost = everyEditor && !paneActions && header.menu ? noteMenu : null;
  const actions = (
    <>
      <div ref={setNoteTarget} className='compilation-note-actions' />
      {readingModes}
    </>
  );

  return (
    <NoteMenuHostContext.Provider value={noteMenuHost}>
      <section ref={setBook} id={`screen-lane-${row.id}`} className='screen-lane compilation-book-view' data-reading={readingMode} data-contents={ownContents ? undefined : 'drawer'} aria-label={row.name} style={noteViewStyle(viewPreferences)}>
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
          {ownContents && !drawer && (
            <div className='compilation-book-aside'>
              {controls()}
              <BookContents {...contents} onJump={anchor => void jumpTo(anchor)} />
            </div>
          )}
          <div {...swipe} ref={setBody} className='compilation-book' aria-label={`${row.name} · ${t('screen.items')}`}>
            <BookAgentContext.Provider value={agentBook}>
              <InlineToolbarContext.Provider value={toolbar}>
                {/* An insertion line between the chapters a part shows, none above its first. */}
                {chapters.map(chapter => {
                  const scope = scopeOf(chapter);
                  return (
                    <BookScopeProvider key={chapter.id} value={scope}>
                      {scope === BOOK_SCOPE_ALL && chapter !== part?.chapters[0] && <InsertGap at={{ before: chapter.id }} />}
                      <BookChapter chapter={chapter} nesting={nesting} assets={assets} notebooks={notebooks} folders={folders} writable={writable} onOpen={onOpen} onLiveTitle={onLiveTitle} onEntries={onEntries} />
                    </BookScopeProvider>
                  );
                })}
              </InlineToolbarContext.Provider>
            </BookAgentContext.Provider>
            {laneNotes.error && <p role='alert' className='screen-error'>{laneNotes.error}</p>}
            {laneNotes.loading && <LoadingStatus className='screen-lane-empty'>{t('notes.loading')}</LoadingStatus>}
            {!paged && last && <NoteListSentinel hasMore={laneNotes.hasMore} loading={laneNotes.loadingMore} error={laneNotes.error} onLoadMore={laneNotes.loadMore} className='screen-lane-sentinel' ahead />}
            {!chapters.length && !laneNotes.loading && <div className='screen-lane-empty'>{t(outline ? 'outlineBook.empty' : row.kind === 'custom' ? 'screen.emptyCustom' : 'screen.emptyDynamic')}</div>}
            {/* 「＋ 新增一節」 ends the book, on its last part or page. */}
            {!laneNotes.loading && last && <InsertEnd place='book' />}
            {/* What is shown ends as a document does: the previous and the next part or page. */}
            {(units.length > 1 || laneNotes.hasMore) && <BookPager unit={paged ? 'page' : 'section'} previous={units[unitIndex - 1]?.title ?? null} next={units[unitIndex + 1]?.title ?? null} more={laneNotes.hasMore && !laneNotes.loadingMore} onStep={step} />}
          </div>
          <BookOverviewRail body={body} />
        </div>
        {/* In the 合輯 page's column every row goes to its entry in the book, a folder's row to its chapter, as in the book drawer. */}
        {column && <ColumnContents {...contents} row={row} notebooks={notebooks} controls={controls()} removable={contentsRemovable(row, chapters, writable && !header.disabled && Boolean(onRemove) && !outline)} onRemove={onRemove} onJump={anchor => void jumpTo(anchor)} />}
        {drawer && book && (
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
    </NoteMenuHostContext.Provider>
  );
}
