import { X } from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { NoteListItem } from '@mygitnotes/core/note-query';
import { isOutlinePath } from '@mygitnotes/core/outline';
import { compilationIndex, type CompilationTile, compilationTiles, outlineTiles, showsTile } from '../../lib/board/listing.js';
import type { CardComposerControls } from '../../lib/card-composer.js';
import { ContentsColumnContext, type ContentsColumnValue } from '../../lib/contents-column.js';
import { useNotebookBoards, useNotebookOutlines } from '../../lib/board/use-notebook-boards.js';
import { useTranslation } from '../../lib/i18n/index.js';
import { forgetLastCompilation, rememberLastCompilation } from '../../lib/last-compilation.js';
import { useNoteQueryScope } from '../../lib/use-note-queries.js';
import { useNoteEditing } from '../../lib/note-editing.js';
import { compilationsQuery, compilationsRoute, legacyGraphRoute, namedFocusRoute, parseWorkspaceRoute } from '../../lib/routes.js';
import { listedCompilations } from '../../lib/use-named-focus-files.js';
import type { FolderItem, NotebookConfig } from '../../lib/types.js';
import { usePhone } from '../../lib/use-phone.js';
import type { CompilationColumns } from '../../app/useCompilationColumns.js';
import type { BoardPanelActions } from '../board/useBoardPanel.js';
import { Button } from '../Button.js';
import type { NotebookGroup } from '../NotebookColumn.js';
import { NotebookSelect } from '../NotebookSelect.js';
import { CompilationView } from '../CompilationView.js';
import { sidebarToggle, useFocusCounterpart, useStageSlide } from '../sidebar-stages.js';
import { Tooltip } from '../Tooltip.js';
import { CompilationTiles } from './CompilationTiles.js';
import { CompilationControls, type NewCompilationView } from './CompilationControls.js';
import { type ColumnNotebooks, CompilationColumn } from './CompilationColumn.js';
import { OutlineBookView } from './OutlineBookView.js';
import '../browse-columns.css';
import './compilations.css';

export interface CompilationsPageProps {
  notebookId: string;
  notebooks: NotebookConfig[];
  /** With several repositories, the notebooks are listed under each repository's title. */
  notebookGroups?: NotebookGroup[];
  /** Notebooks whose repository cannot serve them. */
  unavailableNotebooks?: string[];
  onSelectNotebook: (id: string) => void;
  /** Another notebook is being opened: the notebooks are out of reach meanwhile. */
  switchDisabled?: boolean;
  /** Why this notebook's repository cannot serve it, shown in place of its compilations. */
  unavailable?: ReactNode;
  folders: FolderItem[];
  /** Whether the notebook takes new files: a read-only notebook has no 新增合輯. */
  writable: boolean;
  /** The sidebar's state, which the header's button and the keyboard change too. */
  columns: CompilationColumns;
  /** 「開進 Focus」 and 「全螢幕」 of the note panel. */
  sidePanel: BoardPanelActions;
  /** Opens a note where the page cannot show it: a heading-anchored item in zoom at its heading, a card on a phone, or a compilation it holds. */
  onOpenNote: (note: NoteListItem, anchor?: string) => void;
  /** Creates an empty custom compilation of the display chosen at the notebook root, giving its repository path. */
  onCreate: (view: NewCompilationView) => Promise<string | undefined>;
}

const ignore = () => {};

/** The switcher's and the sidebar's notebooks, as the page is given them. */
const columnNotebooks = ({ notebooks, notebookGroups, unavailableNotebooks, notebookId, onSelectNotebook, switchDisabled }: CompilationsPageProps): ColumnNotebooks => ({ notebooks, groups: notebookGroups, unavailableNotebooks, selectedNotebookId: notebookId, onSelectNotebook, switchDisabled });

/** The switcher in the head of a page that has neither the sidebar nor its drawer. */
function HeadSwitcher({ switcher: { notebooks, groups, unavailableNotebooks, selectedNotebookId, onSelectNotebook, switchDisabled } }: { switcher: ColumnNotebooks; }) {
  return <NotebookSelect className='compilations-notebook' notebooks={notebooks} selectedNotebookId={selectedNotebookId} onSelectNotebook={onSelectNotebook} disabled={switchDisabled} unavailableNotebooks={unavailableNotebooks} groups={groups} />;
}

/** The page of a notebook whose repository cannot serve it: why, with the other notebooks still in reach. Nothing of it is read. */
function UnavailableNotebook(props: CompilationsPageProps) {
  const { t } = useTranslation();
  const phone = usePhone();
  const { columns, unavailable } = props;
  const { drawer, collapsed } = columns;
  const page = useFocusCounterpart([drawer, collapsed], () => [sidebarToggle()]);
  const switcher = columnNotebooks(props);
  if (phone || drawer) {
    return (
      <div className='compilations-page' data-view='list'>
        <section className='compilations-list' aria-label={t('nav.compilations')}>
          <header className='compilations-list-header'>
            <h2>{t('nav.compilations')}</h2>
            <HeadSwitcher switcher={switcher} />
          </header>
          {unavailable}
        </section>
      </div>
    );
  }
  return (
    <div {...page} className='compilations-page' data-view='list' data-contents='column' data-collapsed={collapsed || undefined} data-stage='list'>
      <CompilationColumn switcher={switcher} onOverview={ignore} unavailable path={null} tiles={[]} outlines={[]} columns={columns} query='' onQuery={ignore} onOpen={ignore} targetRef={ignore} />
      <div className='compilations-display'>{unavailable}</div>
    </div>
  );
}

/**
 * The 合輯 page (`/compilations`): the notebook's compilations as tiles, narrowed by the display filter (`&show=`), or
 * one of them open (`&compilation=<repository path>`): beside the sidebar, which switches between the compilations and the open
 * one's contents, its display, in the one the address asks for this visit (`&display=`) or its default one, with the note panel
 * open on a note (`&note=`) and a card to centre (`&card=`). Below desktop width the sidebar is a drawer opened from the
 * display's header; a phone has none, each display keeping its own list drawer. The notebook's outlines follow under
 * 大綱; one open (`&compilation=<outline path>`) reads as a read-only book (`OutlineBookView`).
 *
 * The sidebar lists every notebook around the open one's compilations, as the Notes page's does, and an overview without a sidebar holds a
 * notebook switcher in its head; the header has none on this page.
 */
export function CompilationsPage(props: CompilationsPageProps) {
  return props.unavailable ? <UnavailableNotebook {...props} /> : <NotebookCompilations {...props} />;
}

function NotebookCompilations(props: CompilationsPageProps) {
  const { notebookId, notebooks, folders, writable, columns, sidePanel, onOpenNote, onCreate, onSelectNotebook } = props;
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const editing = useNoteEditing();
  const phone = usePhone();
  const notebook = notebooks.find(candidate => candidate.id === notebookId);
  const { sourceId } = useNoteQueryScope();
  const { compilation, display, show } = compilationsQuery(location.search);
  const { entries, rows, error, retry } = useNotebookBoards(notebookId, notebooks);
  const tiles = useMemo(() => entries ? compilationTiles(entries) : null, [entries]);
  // Outlines open here as books (`compilation=<outline path>`), listed under 大綱.
  const outlineList = useNotebookOutlines(notebookId);
  const outlines = useMemo(() => outlineList.entries ? outlineTiles(outlineList.entries) : null, [outlineList.entries]);
  const [compilationQuery, setCompilationQuery] = useState('');
  const words = compilationQuery.trim().toLocaleLowerCase();
  // The search and the display filter narrow the column and the overview alike; the open compilation's row always stays.
  const [shown, shownOutlines] = useMemo(() => {
    const narrow = (list: CompilationTile[] | null) => list?.filter(tile => tile.path === compilation || (showsTile(tile, show) && `${tile.title}\n${tile.description ?? ''}`.toLocaleLowerCase().includes(words))) ?? null;
    return [narrow(tiles), narrow(outlines)] as const;
  }, [tiles, outlines, compilation, show, words]);
  const { drawer, drawerOpen, collapsed, available, stage, showStage, toggleSidebar, openDrawer, closeDrawer } = columns;
  // The contents' search belongs to the compilation it was typed on: another starts with every row.
  const [search, setSearch] = useState({ path: compilation, text: '' });
  const contentsQuery = search.path === compilation ? search.text : '';
  const setContentsQuery = (text: string) => setSearch({ path: compilation, text });
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const [dots, setDots] = useState<HTMLElement | null>(null);
  const composer = useRef<CardComposerControls>(null);
  const hidden = drawer ? !drawerOpen : collapsed;
  const contents = useMemo((): ContentsColumnValue => ({ target, dots, composer, query: contentsQuery, drawer, open: drawerOpen, show: openDrawer, close: closeDrawer }), [target, dots, contentsQuery, drawer, drawerOpen, openDrawer, closeDrawer]);
  const slide = useStageSlide({ available, stage, collapsed: hidden });
  const page = useFocusCounterpart([available, stage, drawer, hidden], root => {
    const find = (selector: string) => root.querySelector<HTMLElement>(selector);
    if (hidden) return [drawer ? find('.compilations-display .compilation-list-button') : sidebarToggle()];
    return [stage === 'contents' ? find('[data-stage-back]') : null, find('[data-list-stage] .nav-tree-entry[aria-current]'), find('[data-list-stage] input'), sidebarToggle()];
  });
  const [createError, setCreateError] = useState('');
  const [creating, setCreating] = useState(false);
  // One at a time: 捨棄 pressed twice in the composer's question would create two.
  const createBusy = useRef(false);

  // A former graph address (`/graph`) waits for the notebook's compilations when it names one, then is replaced.
  const { legacyGraph } = parseWorkspaceRoute(location.pathname, location.search);
  // A named Focus shows on the Notes page only: its address here (a link, a nested reference, its note route) goes there.
  const redirect = legacyGraph && notebook ? legacyGraphRoute(location.search, notebook, entries ? compilationIndex(entries) : null) : entries ? namedFocusRoute(notebookId, compilation, listedCompilations(entries)) : null;
  useEffect(() => {
    if (redirect) navigate(redirect, { replace: true });
  }, [redirect, navigate]);

  // Remember the address's display override, never a panel note, selected card or a named Focus.
  useEffect(() => {
    // A named Focus address only passes through on its way to the Notes page: it neither remembers nor forgets.
    if (!sourceId || legacyGraph || redirect) return;
    if (!compilation) {
      if (tiles && outlines) forgetLastCompilation(sourceId, notebookId);
      return;
    }
    const list = isOutlinePath(compilation) ? outlines : tiles;
    if (!list) return;
    if (list.some(tile => tile.path === compilation)) rememberLastCompilation(sourceId, notebookId, { path: compilation, display });
    else forgetLastCompilation(sourceId, notebookId);
  }, [sourceId, notebookId, legacyGraph, redirect, compilation, display, tiles, outlines]);

  const overview = compilationsRoute(notebookId, null, { show });
  // Choosing a compilation shows its contents; one opened by its address keeps the stage the person left.
  const openPath = (path: string) => {
    closeDrawer();
    if (!phone) showStage('contents');
    navigate(compilationsRoute(notebookId, path) + (show ? `&show=${show}` : ''));
  };
  // Leaving the open compilation drops the card being written in its composer, which therefore asks first, as for Escape, where the person sees it.
  const leave = (then: () => void) => {
    if (!composer.current) return then();
    if (!composer.current.leave(then)) return;
    showStage('contents');
    if (hidden) toggleSidebar();
  };
  const toList = async () => {
    if (!await editing.flushEditors()) return;
    if (sourceId) forgetLastCompilation(sourceId, notebookId);
    navigate(overview);
  };
  const switchTo = (path: string) => {
    if (path === compilation) {
      closeDrawer();
      showStage('contents');
      return;
    }
    leave(() => void editing.flushEditors().then(saved => saved && openPath(path)));
  };
  // The sidebar stays at the list: the other notebook opens there, whatever it had open last.
  const switcher: ColumnNotebooks = {
    ...columnNotebooks(props),
    onSelectNotebook: id =>
      leave(() => {
        showStage('list');
        onSelectNotebook(id);
      }),
  };
  const showOverview = () => {
    if (compilation) leave(() => void toList());
  };
  const create = async (view: NewCompilationView) => {
    if (createBusy.current) return;
    createBusy.current = true;
    setCreating(true);
    setCreateError('');
    try {
      if (compilation && !await editing.flushEditors()) return;
      const path = await onCreate(view);
      if (path) openPath(path);
    } catch (caught) {
      setCreateError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      createBusy.current = false;
      setCreating(false);
    }
  };

  if (legacyGraph) {
    return error && !redirect
      ? (
        <div role='alert'>
          {error} <button type='button' onClick={retry}>{t('auth.retry')}</button>
        </div>
      )
      : null;
  }
  // A named Focus is not drawn here on its way to the Notes page.
  if (redirect) return null;
  const controls = (
    <CompilationControls
      query={compilationQuery}
      onQuery={setCompilationQuery}
      show={show}
      onShow={next => {
        const params = new URLSearchParams(location.search);
        if (next) params.set('show', next);
        else params.delete('show');
        navigate({ search: params.toString(), hash: location.hash }, { replace: true, state: location.state });
      }}
      onCreate={writable && !phone
        ? view => leave(() => void create(view))
        : undefined}
      busy={creating}
    />
  );
  const close = (
    <Tooltip label={t('compilations.back')}>
      <Button type='button' size='icon' aria-label={t('compilations.back')} onClick={() => leave(() => void toList())}>
        <X size={16} aria-hidden='true' />
      </Button>
    </Tooltip>
  );
  // Without a sidebar or a drawer the overview's head switches notebooks too.
  const headControls = (
    <>
      <HeadSwitcher switcher={switcher} />
      {controls}
    </>
  );
  const view = !compilation ? <CompilationTiles rows={rows ?? []} notebooks={notebooks} folders={folders} tiles={shown} outlines={shownOutlines} error={createError || error || outlineList.error} noMatch={Boolean((tiles?.length || outlines?.length) && words)} controls={phone || drawer ? headControls : undefined} onOpen={tile => openPath(tile.path)} /> : isOutlinePath(compilation) ? <OutlineBookView key={`${notebookId}:${compilation}`} notebookId={notebookId} path={compilation} notebooks={notebooks} folders={folders} onOpenNote={onOpenNote} sidePanel={sidePanel} trailing={close} /> : <CompilationView key={`${notebookId}:${compilation}`} notebookId={notebookId} path={compilation} notebooks={notebooks} folders={folders} frame='page' level={0} onOpenNote={onOpenNote} onClose={() => navigate(overview, { replace: true })} sidePanel={sidePanel} trailing={close} />;
  const pageView = compilation ? 'open' : 'list';
  if (phone || (drawer && !compilation)) return <div className='compilations-page' data-view={pageView}>{view}</div>;
  return (
    <ContentsColumnContext.Provider value={contents}>
      <div {...page} className='compilations-page' data-view={pageView} data-contents={drawer ? 'drawer' : 'column'} data-collapsed={collapsed || undefined} data-stage={stage} data-slide={slide || undefined}>
        <CompilationColumn switcher={switcher} onOverview={showOverview} path={compilation} tiles={shown} outlines={shownOutlines} controls={controls} columns={columns} query={contentsQuery} onQuery={setContentsQuery} onOpen={switchTo} targetRef={setTarget} />
        {collapsed && compilation && <div ref={setDots} className='browse-column-restore compilations-contents-dots' />}
        <div className='compilations-display'>{compilation && createError && <p role='alert' className='screen-error'>{createError}</p>}{view}</div>
      </div>
    </ContentsColumnContext.Provider>
  );
}
