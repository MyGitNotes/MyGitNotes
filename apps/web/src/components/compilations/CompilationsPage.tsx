import { X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { NoteListItem } from '@mygitnotes/core/note-query';
import { compilationIndex, compilationTiles } from '../../lib/board/listing.js';
import { useNotebookBoards } from '../../lib/board/use-notebook-boards.js';
import { useTranslation } from '../../lib/i18n/index.js';
import { useNoteEditing } from '../../lib/note-editing.js';
import { compilationsQuery, compilationsRoute, legacyGraphRoute, parseWorkspaceRoute } from '../../lib/routes.js';
import type { FolderItem, NotebookConfig } from '../../lib/types.js';
import { usePhone } from '../../lib/use-phone.js';
import type { BoardPanelActions } from '../board/useBoardPanel.js';
import { Button } from '../Button.js';
import { CompilationView } from '../CompilationView.js';
import { Tooltip } from '../Tooltip.js';
import { CompilationTiles, type NewCompilationView } from './CompilationTiles.js';
import './compilations.css';

export interface CompilationsPageProps {
  notebookId: string;
  notebooks: NotebookConfig[];
  folders: FolderItem[];
  /** Whether the notebook takes new files: a read-only notebook has no 新增合輯. */
  writable: boolean;
  /** 「開進 Focus」 and 「全螢幕」 of the note panel. */
  sidePanel: BoardPanelActions;
  /** Opens a note where the page cannot show it: a heading-anchored item in zoom at its heading, a card on a phone, or a compilation it holds. */
  onOpenNote: (note: NoteListItem, anchor?: string) => void;
  /** Creates an empty custom compilation of the display chosen at the notebook root, giving its repository path. */
  onCreate: (view: NewCompilationView) => Promise<string | undefined>;
}

/**
 * The 合輯 page (`/compilations`): the notebook's compilations as tiles, narrowed by the display filter (`&show=`), or
 * one of them open (`&compilation=<repository path>`), drawn as a board for this visit when the address asks for one
 * (`&display=board`), with its note panel open on a card (`&note=`) and a card to centre (`&card=`). The open
 * compilation fills the page; its contents column and note panel for every display come with slice 19.
 */
export function CompilationsPage({ notebookId, notebooks, folders, writable, sidePanel, onOpenNote, onCreate }: CompilationsPageProps) {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const editing = useNoteEditing();
  const phone = usePhone();
  const notebook = notebooks.find(candidate => candidate.id === notebookId);
  const { compilation, show } = compilationsQuery(location.search);
  const { entries, rows, error, retry } = useNotebookBoards(notebookId, notebooks);
  const tiles = useMemo(() => entries ? compilationTiles(entries) : null, [entries]);
  const [createError, setCreateError] = useState('');
  const [creating, setCreating] = useState(false);

  // A former graph address (`/graph`) waits for the notebook's compilations when it names one, then is replaced.
  const { legacyGraph } = parseWorkspaceRoute(location.pathname, location.search);
  const redirect = legacyGraph && notebook ? legacyGraphRoute(location.search, notebook, entries ? compilationIndex(entries) : null) : null;
  useEffect(() => {
    if (redirect) navigate(redirect, { replace: true });
  }, [redirect, navigate]);

  // ✕ saves the note panel's note, then goes back to the list in a new history entry.
  const toList = async () => {
    if (await editing.flushEditors()) navigate(compilationsRoute(notebookId));
  };
  const create = async (view: NewCompilationView) => {
    setCreating(true);
    setCreateError('');
    try {
      const path = await onCreate(view);
      if (path) navigate(compilationsRoute(notebookId, path));
    } catch (caught) {
      setCreateError(caught instanceof Error ? caught.message : String(caught));
    } finally {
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
  if (compilation) {
    const close = (
      <Tooltip label={t('compilations.back')}>
        <Button type='button' size='icon' aria-label={t('compilations.back')} onClick={() => void toList()}>
          <X size={16} aria-hidden='true' />
        </Button>
      </Tooltip>
    );
    return (
      <div className='compilations-page' data-view='open'>
        <CompilationView key={`${notebookId}:${compilation}`} notebookId={notebookId} path={compilation} notebooks={notebooks} folders={folders} frame='page' level={0} onOpenNote={onOpenNote} onClose={() => navigate(compilationsRoute(notebookId), { replace: true })} sidePanel={sidePanel} trailing={close} />
      </div>
    );
  }
  return (
    <div className='compilations-page' data-view='list'>
      <CompilationTiles rows={rows ?? []} notebooks={notebooks} folders={folders} tiles={tiles} error={createError || error} busy={creating} show={show} onShow={next => navigate(compilationsRoute(notebookId, null, { show: next }), { replace: true })} onOpen={tile => navigate(compilationsRoute(notebookId, tile.path))} onCreate={writable && !phone ? view => void create(view) : undefined} />
    </div>
  );
}
