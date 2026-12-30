import type { QueryClient } from '@tanstack/react-query';
import { type NotebookFacets, noteQueryStatuses } from '@mygitnotes/core/note-query';
import { withNoteStatus } from '@mygitnotes/core/note-status';
import { deleteNote, fetchGitStatus, saveNote } from '../lib/api.js';
import type { BoardNoteReceipt } from '../lib/compilation-actions.js';
import type { I18nContextValue } from '../lib/i18n/index.js';
import { cardCandidates, cardDirectory, cardStem, cardTitle } from '../lib/new-card.js';
import { buildNewNoteDraft, draftedNow, type NewNoteDraft } from '../lib/new-note.js';
import type { FolderItem, GitStatus, NotebookConfig, NoteItem } from '../lib/types.js';
import { noteLookupOptions, type NoteQueryScope } from '../lib/use-note-queries.js';
import { untitledCandidates } from './useCreateNote.js';
import type { WorkspaceState } from './workspace-state.js';

interface Params {
  config: { notebooks: NotebookConfig[]; } | null;
  folders: FolderItem[];
  foldersLoading: boolean;
  remote: boolean;
  canWriteNotebook: (notebookId: string) => boolean;
  repositoryFor: WorkspaceState['repositoryFor'];
  readDraft: WorkspaceState['readDraft'];
  updateDraft: WorkspaceState['updateDraft'];
  queryClient: QueryClient;
  queryScope: NoteQueryScope;
  stageWorkingNote: (note: NoteItem, base: NoteItem | null) => NoteItem;
  revisionFor: (notebookId: string) => string | undefined;
  invalidateNotes: () => void;
  setGitStatus: (status: GitStatus) => void;
  /** The notebooks' facets, whose statuses decide a notebook's initial status as the New note action's do. */
  facets: Record<string, NotebookFacets> | undefined;
  t: I18nContextValue['t'];
}

/**
 * The 卡片 tool's note: a blank note made as the New note action makes one (the next free `untitled` name, the
 * notebook's initial status, the heading as its title) in the notebook asked, whichever notebook the page has
 * selected, at its root or in the folder or with the tag a dynamic board draws from. It is not opened; the board
 * gets a receipt whose `rollback` takes the note away again when the board cannot hold it: a hosted workspace drops
 * its own new browser draft (the note was never in Git), a local one deletes the uncommitted file and says when it
 * could not. The receipt comes back once the note is written, whatever the page did meanwhile. `newNotesLive` says
 * where new notes start as pending live notes, which have no Git path a board item could name: the tool is off there.
 * `createCard` writes a card the same way, under a timestamp name, wherever the notebook may be written.
 */
export function useBoardNoteCreation({ config, folders, foldersLoading, remote, canWriteNotebook, repositoryFor, readDraft, updateDraft, queryClient, queryScope, stageWorkingNote, revisionFor, invalidateNotes, setGitStatus, facets, t }: Params) {
  const refreshStatus = () => void fetchGitStatus().then(answer => setGitStatus(answer.status)).catch(() => {});
  const newNotesLive = (notebookId: string) => {
    const repository = repositoryFor(notebookId);
    return Boolean(repository?.live && repository.write);
  };
  const writableNotebook = (notebookId: string) => {
    const notebook = config?.notebooks.find(candidate => candidate.id === notebookId);
    if (!notebook) throw new Error(t('outline.changed'));
    if (!canWriteNotebook(notebookId)) throw new Error(t('outline.readOnly'));
    return notebook;
  };
  const notebookFor = (notebookId: string) => {
    const notebook = writableNotebook(notebookId);
    if (newNotesLive(notebookId)) throw new Error(t('board.cardLive'));
    return notebook;
  };
  /** The first of `candidates` no note of the notebook and, when hosted, no browser draft holds; undefined when all are taken. */
  const freePath = async (notebookId: string, candidates: string[]) => {
    const existing = new Set((await queryClient.fetchQuery(noteLookupOptions(queryScope, candidates.map(path => ({ notebookId, path })), false))).notes.map(note => note.path));
    return candidates.find(candidate => !existing.has(candidate) && !(remote && readDraft(notebookId, candidate)));
  };
  /** The notebook's initial status, as the New note action gives a new note. */
  const firstStatus = (notebookId: string) => noteQueryStatuses(config?.notebooks ?? [], notebookId, Object.keys(facets?.[notebookId]?.statuses ?? {}))[0];
  /**
   * Writes a new note whose title is its heading (its metadata carries no `title`, so editing the heading renames it)
   * and gives the receipt: hosted, a new browser draft that rollback drops; local, an uncommitted file that rollback deletes.
   */
  const writeNewNote = async ({ notebookId, path, title, draft }: { notebookId: string; path: string; title: string; draft: NewNoteDraft; }): Promise<BoardNoteReceipt> => {
    const { title: _title, ...untitled } = draft.metadata;
    const metadata = withNoteStatus(untitled, draft.status);
    if (remote) {
      const id = String(metadata.id);
      const note = stageWorkingNote({ id, path, notebookId, title, content: draft.content, metadata: draftedNow(metadata), status: draft.status, tags: Array.isArray(metadata.tags) ? metadata.tags.map(String) : [], revision: revisionFor(notebookId) }, null);
      return { note, rollback: async () => updateDraft(notebookId, path, null) };
    }
    const { note } = await saveNote({ path, notebookId, createOnly: true, content: draft.content, metadata, noCommit: true });
    invalidateNotes();
    refreshStatus();
    return {
      note,
      rollback: async () => {
        await deleteNote(path, { noCommit: true, notebookId });
        invalidateNotes();
        refreshStatus();
      },
    };
  };
  const createBoardNote = async ({ notebookId, folder = '', tag }: { notebookId: string; folder?: string; tag?: string; }): Promise<BoardNoteReceipt> => {
    const notebook = notebookFor(notebookId);
    const relative = folder.trim().replace(/^\/+|\/+$/g, '');
    if (relative && foldersLoading) throw new Error(t('createNote.foldersLoading'));
    if (relative && !folders.some(item => item.notebookId === notebookId && item.path === relative)) throw new Error(t('createNote.invalidFolder'));
    const directory = [notebook.root.replace(/\/$/, ''), relative].filter(Boolean).join('/');
    const path = await freePath(notebookId, untitledCandidates(directory, '.md'));
    if (!path) throw new Error(t('createNote.tooManyUntitled'));
    const slug = path.slice(path.lastIndexOf('/') + 1, -'.md'.length);
    const title = t('createNote.untitled');
    const draft = buildNewNoteDraft({ slug, title, tags: tag ? [tag] : [], status: firstStatus(notebookId), body: t('createNote.body') });
    return writeNewNote({ notebookId, path, title, draft });
  };
  /**
   * A card (卡片盒筆記法): a note named by this second in local time (`-2` … when that second is taken, never the
   * untitled names, so a burst of capture has no cap), its title as heading (`cardTitle`: the title typed, else the
   * body's first line, else the untitled word), the body, the tags given and the notebook's initial status. It goes to
   * `folder` (a repository path inside the notebook: a box's own folder, which need not exist yet) or the notebook's
   * inbox folder. Not opened; the receipt is the board note's. Written so where new notes start live too (open question
   * E2): only a custom compilation, whose item would need the path a live note lacks until its check-in, refuses it, and
   * that is its caller's to say.
   */
  const createCard = async ({ notebookId, folder, tags = [], title, body }: { notebookId: string; folder?: string; tags?: string[]; title: string; body: string; }): Promise<BoardNoteReceipt> => {
    const notebook = writableNotebook(notebookId);
    const directory = cardDirectory(notebook, folder);
    if (directory === undefined) throw new Error(t('card.invalidFolder'));
    const path = await freePath(notebookId, cardCandidates(directory, cardStem(new Date())));
    if (!path) throw new Error(t('card.namesTaken'));
    const slug = path.slice(path.lastIndexOf('/') + 1, -'.md'.length);
    const heading = cardTitle(title, body, t('createNote.untitled'));
    const text = body.replace(/^(?:[ \t]*\n)+/, '').trimEnd();
    const draft = buildNewNoteDraft({ slug, title: heading, tags: [...new Set(tags.map(tag => tag.trim()).filter(Boolean))], status: firstStatus(notebookId), body: text });
    return writeNewNote({ notebookId, path, title: heading, draft: { ...draft, content: draft.content.replace(/\n+$/, '\n') } });
  };
  return { createBoardNote, createCard, newNotesLive };
}
