import { useQueries } from '@tanstack/react-query';
import { insideDocumentRail } from '../../lib/document-panel/rail.js';
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ListTree } from 'lucide-react';
import type { NoteListItem } from '@mygitnotes/core/note-query';
import { emptyStudyWorkspace } from '@mygitnotes/core/study';
import { CompilationEditingProvider, useCompilationEditing } from '../../lib/compilation-editing.js';
import { useTranslation } from '../../lib/i18n/index.js';
import { useCompilationPaneActions } from '../../lib/inline-toolbar.js';
import { registerNotePanelLinks } from '../../lib/note-panel-links.js';
import { useNoteEditing } from '../../lib/note-editing.js';
import { outlineBookModel, outlineLinkCandidates, outlineSlugFolders } from '../../lib/outline-book.js';
import type { FolderItem, NotebookConfig } from '../../lib/types.js';
import { overlayDraftPaths } from '../../lib/draft-overlay.js';
import { noteDrafts } from '../../lib/note-templates.js';
import { linkFolderTree, slugListingQuery } from '../../lib/use-linked-note-preload.js';
import { notePathsOptions, noteQueryInput, useNoteLookup, useNoteQueryScope } from '../../lib/use-note-queries.js';
import type { StudyController } from '../../lib/use-study-workspace.js';
import type { BoardPanelActions } from '../board/useBoardPanel.js';
import { useBoardHost } from '../board/useBoardHost.js';
import { Button } from '../Button.js';
import { CompilationActionsMenu } from '../CompilationActionsMenu.js';
import { CompilationBook } from '../CompilationBook.js';
import { LoadingStatus } from '../LoadingStatus.js';
import { useCompilationAssets, useCompilationItemOpen } from '../useCompilationItemOpen.js';

export interface OutlineBookViewProps {
  notebookId: string;
  /** The outline note's repository path. */
  path: string;
  notebooks: NotebookConfig[];
  folders: FolderItem[];
  /** Opens a note where the page cannot show it: a heading-anchored section in zoom at its heading, or a compilation it links. */
  onOpenNote: (note: NoteListItem, anchor?: string) => void;
  /** The note panel's actions; its 「開進 Focus」 is also how 編輯大綱 opens the outline on the Notes page. */
  sidePanel?: BoardPanelActions;
  /** The 合輯 page's ✕ back to its list. */
  trailing?: ReactNode;
}

const ignore = () => {};
/** An outline's book has no study session: nothing here is reviewed or written. */
const NO_STUDY: StudyController = { study: emptyStudyWorkspace(), save: async () => false, action: async () => false, reload: async () => {}, loading: false, saving: false, error: '', writable: false };

/**
 * An outline note read as a book on the 合輯 page (`compilation=<outline path>`): a read-only compilation with no file of its own, shown
 * only as a book. Its book sections are the note editors of any book; its structure is edited in the outline, which 「編輯大綱」 opens on
 * the Notes page, in its Focus. It has no other display, no Focus and no 轉換: 轉成 Focus shows disabled with its reason.
 */
export function OutlineBookView({ notebookId, path, notebooks, folders, onOpenNote, sidePanel, trailing }: OutlineBookViewProps) {
  const { t } = useTranslation();
  const editing = useNoteEditing();
  const slots = useCompilationEditing();
  const lookup = useNoteLookup([{ notebookId, path }], true);
  const outline = lookup.notes[0];
  const linked = useMemo(() => outline && typeof outline.content === 'string' ? outlineBookModel(outline, notebooks) : undefined, [outline, notebooks]);
  // A link naming a note without its file name (a site URL such as `/posts/a/`) becomes that note once a lookup finds one of its candidates.
  const named = useNoteLookup(useMemo(() => linked ? outlineLinkCandidates(linked) : [], [linked]), false);
  const found = useMemo(() => new Set(named.notes.map(note => note.path)), [named.notes]);
  // One whose candidates are none names a note by its site slug (`/posts/a/9meta-ground/`) or through slugged folder names
  // (`/posts/trpg/gm/x/` for `trpg/GM/x.md`), found in a listing of its real folder.
  const scope = useNoteQueryScope();
  const tree = useMemo(() => linkFolderTree(folders, notebooks), [folders, notebooks]);
  const slugFolders = useMemo(() => linked && !named.loading ? outlineSlugFolders(linked, found, tree) : [], [linked, named.loading, found, tree]);
  const listings = useQueries({ queries: slugFolders.map(({ notebookId, path: folder }) => notePathsOptions(scope, slugListingQuery(notebookId, folder))) });
  const listed = listings.map(listing => listing.data);
  const listedAt = listings.map(listing => listing.dataUpdatedAt).join();
  const folderNotes = useMemo(() => {
    const byFolder = new Map<string, string[]>();
    // This browser's drafts over each listing, as the note graph has them: a staged note is found, a deleted one is not.
    slugFolders.forEach(({ notebookId, path: folder }, index) => byFolder.set(folder, [...byFolder.get(folder) ?? [], ...overlayDraftPaths(listed[index]?.notes ?? [], noteQueryInput(slugListingQuery(notebookId, folder)), noteDrafts(scope.drafts)).map(note => note.path)]));
    return byFolder.size ? { notes: new Set([...byFolder.values()].flat()), of: (folder: string) => byFolder.get(folder) ?? [] } : undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `listed` is a new array each render; `listedAt` changes with its data.
  }, [slugFolders, listedAt, scope.drafts]);
  const model = useMemo(() => {
    if (!outline || !linked || (!found.size && !folderNotes)) return linked;
    return outlineBookModel(outline, notebooks, path => found.has(path) || Boolean(folderNotes?.notes.has(path)), folderNotes?.of, tree);
  }, [outline, notebooks, linked, found, folderNotes, tree]);
  const row = model?.row;
  const { assets, error: assetError } = useCompilationAssets(notebooks, model?.notebookIds ?? [notebookId]);
  const [missing, setMissing] = useState(false);
  const itemOpen = useCompilationItemOpen({ notebooks, assets, onOpenNote, onMissing: () => setMissing(true), beforeLeave: () => editing.flushEditors() });
  const host = useBoardHost({ frame: 'page', row, notebooks, sidePanel });
  // Links followed in a book section or in the note panel open in the note panel, replacing its note, as in any book on this page.
  const root = useRef<HTMLDivElement>(null);
  const openLink = useRef(host.openLink);
  useLayoutEffect(() => {
    openLink.current = host.openLink;
  });
  const { links } = host;
  useEffect(() => {
    if (!links || !root.current) return;
    return registerNotePanelLinks(root.current, note => openLink.current(note));
  }, [links]);
  // Focus that leaves the book (not for one of its menus, nor for the agent panel) lets the section it was in go, as a compilation's does.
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
  // 編輯大綱: the outline note opens on the Notes page, in its Focus, once the sections shown here are saved.
  const editOutline = outline && sidePanel ? () => void editing.flushEditors().then(saved => saved && sidePanel.openInFocus(outline)) : undefined;
  const open = (...args: Parameters<typeof itemOpen.open>) => {
    setMissing(false);
    itemOpen.open(...args);
  };
  const menu = row && (
    <>
      {editOutline && (
        <Button type='button' size='small' onClick={editOutline}>
          <ListTree aria-hidden='true' />
          <span>{t('outlineBook.edit')}</span>
        </Button>
      )}
      <CompilationActionsMenu name={row.name} disabled={false} writable={false} toFocus={{ reason: t('convert.toFocusOutline'), onSelect: ignore }} onEdit={ignore} onCopy={ignore} onDelete={ignore} />
    </>
  );
  return (
    <CompilationEditingProvider value={slots}>
      <div ref={root} className='compilation-view' data-frame='page' data-arrangement='book' data-outline=''>
        <div className='compilation-body'>{!lookup.loading && !model && (!outline || lookup.error) && <div className='compilation-view-exit'>{trailing}</div>} {assetError && <p role='alert' className='screen-error'>{t('screen.assetsError')}</p>} {missing && <p role='alert' className='screen-error'>{t('screen.missing')}</p>} {lookup.error && <p role='alert' className='screen-error'>{lookup.error}</p>} {lookup.loading ? <LoadingStatus>{t('screen.loading')}</LoadingStatus> : !outline && !lookup.error ? <p role='alert' className='screen-error'>{t('outlineBook.notFound')}</p> : model && host.withPanel(<CompilationBook row={model.row} outline={model.nodes} nesting={0} notebooks={notebooks} assets={assets} folders={folders} onOpen={host.openCard(open)} study={NO_STUDY} disabled={false} hideArrangement menu={menu} trailing={trailing} />, model.row)}</div>
        {itemOpen.preview}
      </div>
    </CompilationEditingProvider>
  );
}
