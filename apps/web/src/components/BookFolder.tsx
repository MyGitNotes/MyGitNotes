import { Tooltip } from './Tooltip.js';
import { useEffect } from 'react';
import { ExternalLink, Image as ImageIcon } from 'lucide-react';
import type { CompilationItem } from '@mygitnotes/core/compilation';
import type { NoteListItem } from '@mygitnotes/core/note-query';
import { type BookEntry, sectionAnchor } from '../lib/book-chapters.js';
import { BOOK_SCOPE_ALL, BookScopeProvider, isScopePage, scopeShows, useBookScope } from '../lib/book-scope-context.js';
import { useHeldOrder } from '../lib/compilation-editing.js';
import { useTranslation } from '../lib/i18n/index.js';
import { useNoteList } from '../lib/use-note-queries.js';
import type { BookLevel } from './BookChapter.js';
import { BookSection } from './BookSection.js';
import type { CompilationAsset } from './CompilationCard.js';
import { LoadingStatus } from './LoadingStatus.js';
import { NoteListSentinel } from './NoteListSentinel.js';

export interface BookFolderProps {
  item: Extract<CompilationItem, { kind: 'folder'; }>;
  anchor: string;
  title: string;
  /** The folder's own heading level: 2 for a chapter, 3 under a chapter heading, 4 as a subsection; its notes sit one level down, a subsection's beside it. */
  level?: BookLevel;
  assets: CompilationAsset[];
  writable: boolean;
  onOpen: (item: CompilationItem, note?: NoteListItem) => void;
  onLiveTitle: (anchor: string, title: string | undefined) => void;
  /** Reports the note sections the folder lists, for the contents list; an empty list, with `leaving`, once the folder stops showing (a paged book turned away, or the chapter left). */
  onEntries: (chapterId: string, entries: BookEntry[], leaving?: boolean) => void;
}

/**
 * A folder chapter: its notes as sub-sections in title order, a page of 200 at a time, then its assets as a compact list. Outside
 * the scope it draws only a paged book's page among its notes, or nothing, and still lists its notes for the contents.
 */
export function BookFolder({ item, anchor, title, level = 2, assets, writable, onOpen, onLiveTitle, onEntries }: BookFolderProps) {
  const { t } = useTranslation();
  const scope = useBookScope();
  const list = useNoteList({ notebookId: item.notebookId, folders: [item.path], descendants: true, sort: 'title', order: 'asc' }, { limit: 200, content: true });
  // While a section edits, its autosaves must not move it, so the folder holds its order like the book does.
  const members = useHeldOrder([...list.uncommitted, ...list.notes].map(note => ({ id: note.path, note }))).map(member => member.note);
  const memberAssets = assets.filter(asset => asset.notebookId === item.notebookId && asset.path.startsWith(`${item.path}/`));
  const signature = members.map(note => `${note.path}\n${note.title}\n${note.status ?? ''}`).join('\n\n');
  useEffect(() => {
    onEntries(item.id, members.map(note => ({ anchor: sectionAnchor(item, note.path), title: note.title, level: 1, note: true, ...(note.status ? { status: note.status } : {}) })));
    return () => onEntries(item.id, [], true);
    // The signature stands for the member list: the entries are rebuilt from it, not from the note objects' identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id, signature, onEntries]);
  const memberItem = (note: NoteListItem): CompilationItem => ({ id: item.id, kind: 'note', notebookId: note.notebookId, path: note.path });
  const Heading = (['h2', 'h3', 'h4'] as const)[level - 2];
  // The contents never go deeper than a subsection, so the notes of a folder that is one sit at its level.
  const noteLevel = Math.min(level + 1, 4) as 3 | 4;
  const section = (note: NoteListItem, page = false) => <BookSection key={note.path} anchor={sectionAnchor(item, note.path)} slot={`${item.id}:${note.path}`} level={noteLevel} page={page} note={note} writable={writable} onOpenZoom={() => onOpen(memberItem(note), note)} onLiveTitle={onLiveTitle} />;
  if (!scopeShows(scope, anchor)) return <>{members.flatMap(note => isScopePage(scope, sectionAnchor(item, note.path)) ? [section(note, true)] : [])}</>;
  const folder = (
    <>
      <div className='compilation-book-heading-row'>
        <Heading className='compilation-book-heading' data-book-anchor={anchor} tabIndex={-1}>
          <Tooltip label={title}>
            <button type='button' className='compilation-book-title' onClick={() => onOpen(item)}>{title}</button>
          </Tooltip>
        </Heading>
        <button type='button' className='screen-open ui-icon-button' aria-label={`${t('links.open')}: ${title}`} onClick={() => onOpen(item)}>
          <ExternalLink size={13} />
        </button>
      </div>
      <div className='compilation-book-content'>
        {list.error && <p role='alert' className='screen-missing'>{list.error}</p>}
        {list.loading && <LoadingStatus className='screen-summary'>{t('notes.loading')}</LoadingStatus>}
        {members.map(note => section(note))}
        <NoteListSentinel hasMore={list.hasMore} loading={list.loadingMore} error={list.error} onLoadMore={list.loadMore} />
        {memberAssets.length > 0 && (
          <ul className='compilation-book-assets'>
            {memberAssets.map(asset => (
              <li key={asset.path}>
                <button
                  type='button'
                  onClick={() => onOpen({ id: item.id, kind: 'asset', notebookId: asset.notebookId, path: asset.path })}
                >
                  <ImageIcon size={14} aria-hidden='true' />
                  <span>{asset.name}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {!members.length && !memberAssets.length && !list.loading && !list.error && <p className='screen-summary'>{t('screen.emptyFolder')}</p>}
      </div>
    </>
  );
  // A folder that is the page itself (its notes not known yet, or none) shows all it has.
  return isScopePage(scope, anchor) ? <BookScopeProvider value={BOOK_SCOPE_ALL}>{folder}</BookScopeProvider> : folder;
}
