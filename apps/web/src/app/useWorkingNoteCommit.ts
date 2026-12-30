import { blockedKey, COMMIT_CONFLICT, COMMIT_DELETED_CHANGED, COMMIT_MOVED_OR_DELETED, type CommittedNote, committedNote, readWorkingNotes, type WorkingNote, type WorkingNotes } from '../lib/working-notes.js';
import { announceCommittedNotes } from '../lib/committed-notes.js';
import { handOverDraft, LIVE_MERGE_CONFLICT } from '../lib/live-handover.js';
import { liveEditableKind } from '../lib/live-api.js';
import { serializeNoteFile } from '@mygitnotes/core/note-file';
import { addVersion } from '@mygitnotes/core/note-versions';
import { noteRefKey } from '@mygitnotes/core/note-query';
import { mergeCompilation, mergeNote, sameIgnoringTimestamps, sameValue } from '../lib/merge-note.js';
import { isCompilationPath } from '@mygitnotes/core/compilation';
import { ApiError, commitRemoteNotes, fetchWorkspace, type GistConfirmation, type GistSync, type PublishSync, readNotes, syncConfirmedGists } from '../lib/api.js';
import { createdGistConfirmations, forgetCreatedGist } from '../lib/created-gists.js';
import { draftScope, draftStore, type WorkspaceRepository } from '../lib/workspace-repositories.js';
import { repositoryName } from '../lib/note-location.js';
import { appendLocalCommit, committedLayer, localCurrentRaw, localVersions, type NoteChangeInput, readLocalCommits } from '../lib/local-commits.js';
import { readDocumentDraft, settleDocumentDraft, type WorkspaceDocumentClient } from '../lib/use-workspace-document.js';
import { documentClientsOf } from '../lib/workspace-document-clients.js';
import { conversionSelectionRefusal, focusDeletionClient, settleConversionRecord } from '../lib/old-focus-conversion.js';
import type { FileChange, NoteItem } from '../lib/types.js';
import { announceHistoryChange, fetchHistoryContent, fetchServerVersions, type NewVersionRequest } from '../lib/history-api.js';
import { useDemo } from '../lib/demo.js';
import type { I18nContextValue } from '../lib/i18n/index.js';
import type { WorkspaceState } from './workspace-state.js';

/** Whether `head` holds what a commit of `entry` stores, but for the timestamps the server stamps: `own` is that note. */
const holds = (own: NoteItem, head: NoteItem) => own.content === head.content && sameIgnoringTimestamps(own.metadata, head.metadata);

/** Whether the file at a new note's path is that note as its own commit stores it, as when the commit's answer was lost. */
function holdsNew(entry: WorkingNote, head: NoteItem): boolean {
  try {
    return holds(committedNote(entry, head.revision!), head);
  } catch {
    return false;
  }
}

/**
 * The note an editor goes on from once `head` holds all of `entry`: the head, or where it holds another person's change as well, the entry as
 * its own commit stored it, so that the next read or commit merges that change into what was typed since. Nothing when that cannot be told.
 */
function standingOn(entry: WorkingNote, head: NoteItem): NoteItem | undefined {
  try {
    const own = committedNote(entry, head.revision!);
    return holds(own, head) ? head : own;
  } catch {
    return undefined;
  }
}

interface Params {
  documents: WorkspaceState['documents'];
  sourceId: WorkspaceState['sourceId'];
  t: I18nContextValue['t'];
  stageWorkingNote: WorkspaceState['stageWorkingNote'];
  clearCommittedDrafts: WorkspaceState['clearCommittedDrafts'];
  setRepositoryRevision: WorkspaceState['setRepositoryRevision'];
  /** Reports what a successful commit could not finish, such as a Gist it did not update. */
  setActionError: WorkspaceState['setActionError'];
  /**
   * Asks the person whether to publish notes to Gists a commit did not push: ones not yet bound to the note on the
   * server and not created by this browser for it. Without it, or when the person declines, each note gets a draft without its
   * Gist link instead.
   */
  confirmGists?: (entries: GistConfirmation[]) => Promise<boolean>;
}

/** What one repository's commit could not finish: Gists it failed to update or did not push, and publishing reports. */
interface GroupReports {
  gists: GistSync[];
  published: PublishSync[];
  /** Notes whose Gist waits for the person's confirmation, with the commit that holds them and the notes as committed. */
  unconfirmed?: Unconfirmed;
}
interface Unconfirmed {
  repository: WorkspaceRepository;
  revision: string;
  entries: GistConfirmation[];
  notes: NoteItem[];
}

/** A note without its text, as a local commit keeps the server's note it replaces. */
const withoutContent = ({ content: _content, ...rest }: NoteItem) => rest;
/** The text of a note at the repository head, as the server stores it; undefined when it cannot be read. */
const headText = (revision: string, path: string, notebookId: string) => fetchHistoryContent({ path, notebookId }, { commit: revision }).then(read => 'content' in read ? read.content : undefined, () => undefined);

/** A document draft read from one repository's storage for its commit. */
interface PreparedDocument {
  client: WorkspaceDocumentClient<unknown>;
  path: string;
  page: unknown;
  base: unknown;
  id?: string;
}
interface CommitGroup {
  repository: WorkspaceRepository;
  entries: WorkingNote[];
  documents: PreparedDocument[];
}

/** Commits selected drafts one repository at a time, one commit each, stopping at the first repository that fails. */
export function useWorkingNoteCommit({ documents, sourceId, t, stageWorkingNote, clearCommittedDrafts, setRepositoryRevision, setActionError, confirmGists }: Params) {
  const inDemo = useDemo() !== null;
  /** Why the draft of `entry` is not committed, in the person's language. */
  const refusal = (entry: WorkingNote, blocked: string) => new Error(`${entry.note.path}: ${t(blockedKey(blocked, entry.note.path))}`);
  /**
   * Demo mode: records the selected drafts as one commit in this browser. Nothing is sent to the server; the commit joins
   * the repository's history in the version panel and is cleared with the rest of the visitor's demo data after 24 hours.
   */
  const commitLocally = async ({ repository, entries, documents: sentDocuments }: CommitGroup, message: string, version?: NewVersionRequest): Promise<GroupReports> => {
    const store = draftStore(repository), scope = draftScope(repository);
    const sent: WorkingNotes = {};
    const changes: Record<string, NoteChangeInput> = {};
    const layer = committedLayer(readLocalCommits(scope));
    for (const entry of entries) {
      if (entry.blocked) throw refusal(entry, entry.blocked);
      if (!sameValue(readWorkingNotes(store)[entry.note.path], entry)) throw new Error(t('changes.draftChanged'));
      const { path, notebookId } = entry.note;
      sent[path] = entry;
      // The server's note this change replaces: the one an earlier local commit already replaced, else the draft's own base.
      const known = layer[noteRefKey(entry.note)];
      const server = known ? known.server : entry.base;
      const serverNote = server ? withoutContent(server) : null;
      if (entry.deleted) {
        changes[path] = { notebookId, server: serverNote, deleted: true };
        continue;
      }
      const stored = localCurrentRaw(scope, path);
      const existing = stored ?? (entry.base ? await headText(repository.revision, path, notebookId) : undefined);
      changes[path] = { notebookId, server: serverNote, raw: serializeNoteFile(path, entry.note.metadata, entry.note.content, !entry.base, new Date(), existing) };
    }
    const pages = Object.fromEntries(sentDocuments.map(document => [document.path, document.page]));
    if (!Object.keys(changes).length && !sentDocuments.length) return { gists: [], published: [] };
    const onVersion = version && changes[version.path];
    const serverVersions = onVersion ? await fetchServerVersions({ path: version.path, notebookId: onVersion.notebookId }).catch(() => []) : [];
    await appendLocalCommit(scope, repository.revision, { message, author: t('demo.author'), notes: changes, documents: pages, ...(version && onVersion ? { version: { path: version.path, numberVersion: ({ id, date, blob }) => addVersion({ versions: [...serverVersions, ...localVersions(scope, version.path)] }, { blob, commit: id, authored: date }, { name: version.name, note: version.note }, version.today) } } : {}) });
    for (const document of sentDocuments) {
      if (!settleDocumentDraft(document.client, repository, document, repository.revision)) setActionError(t('changes.reviewRequired'));
      documents.find(live => live.file === document.path && live.repository === repository.id)?.refresh();
    }
    clearCommittedDrafts(repository, sent);
    // A conversion's record goes once its files are committed.
    settleConversionRecord(repository, ref => Boolean(readWorkingNotes(draftStore(repository))[ref.path]));
    announceHistoryChange({ repositories: [repository.id], paths: [...Object.keys(changes), ...Object.keys(pages)] });
    return { gists: [], published: [] };
  };

  /** One repository's drafts, merged onto its latest revision and committed as one commit; answers the Gists it failed to update. */
  const commitGroup = async (group: CommitGroup, message: string, version?: NewVersionRequest): Promise<GroupReports> => {
    if (group.repository.demo) return commitLocally(group, message, version);
    // The demo page says a commit stays in this browser: a repository of the signed-in person's own never gets one sent from it.
    if (inDemo) throw new Error(t('demo.referrer'));
    const { repository, documents: sentDocuments } = group;
    let { entries } = group;
    if (!repository.write) throw new Error(t('changes.signInToCommit'));
    const store = draftStore(repository);
    const expected = repository.revision;
    const sent: WorkingNotes = {};
    let reviewRequired = false;
    const existingPaths = entries.filter(entry => entry.base).map(entry => entry.note.path);
    // The server leaves out a path without a file, which a new note's is. A read that fails tells nothing: the commit still refuses a taken path.
    const newPaths = entries.filter(entry => !entry.base && !entry.blocked).map(entry => entry.note.path);
    const [latestNotes, takenNotes] = await Promise.all([existingPaths.length ? readNotes(repository.id, existingPaths, expected) : [], newPaths.length ? readNotes(repository.id, newPaths, expected).catch(() => null) : []]);
    const latestByPath = new Map(latestNotes.map(note => [note.path, note]));
    const takenByPath = new Map(takenNotes?.map(note => [note.path, note]));
    // A new note typed on after a commit whose answer was lost: the file is that commit's text, so the draft is an edit of it from here on.
    entries = entries.map(entry => {
      const { path } = entry.note, taken = entry.base ? undefined : takenByPath.get(path);
      if (!taken || !entry.sent || holdsNew(entry, taken)) return entry;
      const sent = { ...entry.note, ...entry.sent };
      if (!holdsNew({ note: sent, base: null }, taken)) return entry;
      const landed: CommittedNote = { sent, base: null, stored: taken, onto: expected };
      clearCommittedDrafts(repository, { [path]: { note: sent, base: null } }, { [path]: landed });
      announceCommittedNotes(draftScope(repository), [landed]);
      const rebased = readWorkingNotes(store)[path];
      if (!rebased?.base) throw new Error(t('changes.draftChanged'));
      latestByPath.set(path, taken);
      return rebased;
    });
    /** Marks the draft of `entry` as refused, as it is stored now: what was typed while the head was read stays, and a draft discarded meanwhile is not put back. */
    const blockDraft = (entry: WorkingNote, reason: string) => {
      const stored = readWorkingNotes(store)[entry.note.path];
      if (stored && !stored.deleted) stageWorkingNote(stored.note, stored.base, reason);
    };
    // A draft of a note that is live now goes to the live note (collab-first A3.2.3), whose commit the server would refuse
    // as checked out: merged on the text it was made from, and cleared once the merge is stored; a conflict keeps it.
    const isLiveNow = (entry: WorkingNote) => Boolean(repository.live?.kind === 'builtin' && entry.base && !entry.deleted && !entry.blocked && liveEditableKind(entry.note.path) && latestByPath.get(entry.note.path)?.live && !latestByPath.get(entry.note.path)!.live!.pending);
    const merged = entries.filter(isLiveNow);
    for (const entry of merged) {
      const answer = await handOverDraft(entry, { scope: draftScope(repository), notebookRoot: '' });
      if (answer.kind === 'conflict') {
        blockDraft(entry, LIVE_MERGE_CONFLICT);
        throw refusal(entry, LIVE_MERGE_CONFLICT);
      }
      if (answer.kind === 'failed') throw answer.error;
      clearCommittedDrafts(repository, { [entry.note.path]: entry });
    }
    for (const entry of entries) {
      if (merged.includes(entry)) continue;
      if (entry.blocked) throw refusal(entry, entry.blocked);
      const taken = entry.base ? undefined : takenByPath.get(entry.note.path);
      if (taken) {
        if (!holdsNew(entry, taken)) throw new Error(t('files.moveTaken', { path: entry.note.path }));
        // The file is this draft's own, from a commit whose answer was lost: cleared as that answer would have, with the open editors going on from it.
        const landed: CommittedNote = { sent: entry.note, base: null, stored: taken, onto: expected };
        clearCommittedDrafts(repository, { [entry.note.path]: entry }, { [entry.note.path]: landed });
        announceCommittedNotes(draftScope(repository), [landed]);
        settleConversionRecord(repository, ref => Boolean(readWorkingNotes(store)[ref.path]));
        continue;
      }
      let prepared = entry;
      if (entry.base) {
        let latest: NoteItem;
        try {
          latest = latestByPath.get(entry.note.path)!;
          if (!latest) throw new ApiError(`${entry.note.path}: ${t('editor.remoteNoteMovedOrDeleted')}`, 404);
        } catch (error) {
          if (error instanceof ApiError && error.status === 404) {
            blockDraft(entry, COMMIT_MOVED_OR_DELETED);
          }
          throw error;
        }
        if (latest.revision !== expected) throw new Error(t('changes.remoteChanged'));
        if (entry.deleted) {
          // A deletion removes the note it was made from; a note changed since then is the person's to look at again.
          if (!sameValue({ content: latest.content, metadata: latest.metadata }, { content: entry.base.content, metadata: entry.base.metadata })) {
            stageWorkingNote(entry.note, entry.base, COMMIT_DELETED_CHANGED, true);
            throw refusal(entry, COMMIT_DELETED_CHANGED);
          }
          if (!sameValue(readWorkingNotes(store)[entry.note.path], entry)) throw new Error(t('changes.draftChanged'));
          sent[entry.note.path] = entry;
          continue;
        }
        // A compilation merges by entry, so moves of cards on neighbouring lines do not conflict.
        const merged = isCompilationPath(entry.note.path) ? mergeCompilation(entry.note.path, entry.base, entry.note, latest) : mergeNote(entry.base, entry.note, latest);
        if (merged.conflict) {
          blockDraft(entry, COMMIT_CONFLICT);
          throw refusal(entry, COMMIT_CONFLICT);
        }
        // The timestamps the server stamped on the person's own last commit are nothing to review, nor is a head that already holds this text.
        const held = merged.draft.content === latest.content && sameIgnoringTimestamps(merged.draft.metadata, latest.metadata);
        if (!held && (merged.draft.content !== entry.note.content || !sameIgnoringTimestamps(merged.draft.metadata, entry.note.metadata))) reviewRequired = true;
        prepared = { base: latest, note: { ...entry.note, ...merged.draft, revision: latest.revision } };
      }
      // Compare again after network reads so another tab's newer draft survives.
      if (!sameValue(readWorkingNotes(store)[entry.note.path], entry)) throw new Error(t('changes.draftChanged'));
      if (prepared.base) stageWorkingNote(prepared.note, prepared.base);
      else {
        // Remembered before it is sent. While the head could not be read, an earlier commit's text may still be the one that landed.
        const sending = !takenNotes && entry.sent || { content: prepared.note.content, metadata: prepared.note.metadata };
        try {
          stageWorkingNote(prepared.note, null, undefined, undefined, sending);
        } catch {
          // A browser too full to remember it commits all the same.
        }
      }
      const persisted = readWorkingNotes(store)[entry.note.path];
      if (persisted) sent[entry.note.path] = persisted;
      // The head holds this text already, such as a commit whose answer was lost: nothing is left to send, and the open editors go on from there.
      else if (prepared.base) {
        const stored = standingOn(entry, prepared.base);
        if (stored) announceCommittedNotes(draftScope(repository), [{ sent: entry.note, base: entry.base, stored, onto: expected }]);
      }
    }
    if (reviewRequired) throw new Error(t('changes.reviewRequired'));
    // Without a change of the note there is no commit to number: the person marks the one that holds the text instead.
    if (version && !sent[version.path]) throw new Error(t('history.versionAlreadyCommitted'));
    if (!Object.keys(sent).length && !sentDocuments.length) return { gists: [], published: [] };
    // A Gist this browser created for a note is confirmed by the commit itself; the server asks about any other.
    const created = createdGistConfirmations(repository.id, Object.values(sent).filter(entry => !entry.deleted).map(entry => entry.note));
    const result = await commitRemoteNotes(repository.id, Object.values(sent).map(entry => entry.deleted ? { path: entry.note.path, delete: true as const } : { path: entry.note.path, content: entry.note.content, metadata: entry.note.metadata, createOnly: !entry.base }), expected, message, sentDocuments.map(({ path, page, base }) => ({ path, page, base })), version, created);
    // The push bound the Gist to the note on the server, so later commits push it without a confirmation from this browser.
    for (const pushed of result.gists ?? []) if (!pushed.error && created.some(entry => entry.path === pushed.path && entry.gist === pushed.gist)) forgetCreatedGist(repository.id, pushed.path);
    for (const document of sentDocuments) {
      if (!settleDocumentDraft(document.client, repository, document, result.revision)) setActionError(t('changes.reviewRequired'));
      // The open notebook's document shows the committed page and any edit made meanwhile (none, once its deletion is committed).
      documents.find(live => live.file === document.path && live.repository === repository.id)?.refresh();
    }
    const committed: Record<string, CommittedNote> = {};
    for (const [path, entry] of Object.entries(sent)) {
      if (entry.deleted) continue;
      try {
        committed[path] = { sent: entry.note, base: entry.base, stored: committedNote(entry, result.revision), onto: expected };
      } catch {
        // The commit stands: a note that cannot be read back here takes its base from the next read, as before.
      }
    }
    // An edit made meanwhile and the open editors of the note move to the committed note in one step, so nothing typed next is staged on the old one.
    clearCommittedDrafts(repository, sent, committed);
    announceCommittedNotes(draftScope(repository), Object.values(committed));
    // A conversion's record goes once its files are committed.
    settleConversionRecord(repository, ref => Boolean(readWorkingNotes(draftStore(repository))[ref.path]));
    setRepositoryRevision(repository.id, result.revision);
    return { gists: (result.gists ?? []).filter(gist => gist.error), published: (result.published ?? []).filter(entry => entry.error || entry.notices?.length), ...(result.gistsNeedConfirm?.length ? { unconfirmed: { repository, revision: result.revision, entries: result.gistsNeedConfirm, notes: Object.values(sent).filter(entry => !entry.deleted).map(entry => ({ ...entry.note, revision: result.revision })) } } : {}) };
  };

  /**
   * Drops the Gist link from each declined note: a draft of the note as committed, without its `gist`, which the person
   * sees in Changes and commits like any change. Left in, the link would only ask again on the note's next app commit,
   * since nothing bound the Gist to the note. A draft made meanwhile loses the link too; a note whose head no longer names that Gist is left alone.
   * Answers the notes whose draft could not be changed, such as one held by a live merge conflict, for the person to fix.
   */
  const dropDeclinedGists = async ({ repository, revision, entries, notes }: Unconfirmed): Promise<GistSync[]> => {
    const failed: GistSync[] = [];
    const store = draftStore(repository);
    // The note as the server reads it now is the draft's base, so its next commit merges cleanly; the committed text stands in when that read fails.
    const read = await readNotes(repository.id, entries.map(entry => entry.path), revision).catch(() => [] as NoteItem[]);
    for (const { path, gist } of entries) {
      const withoutGist = (item: NoteItem): NoteItem => {
        const { gist: _dropped, ...metadata } = item.metadata;
        return { ...item, metadata };
      };
      try {
        const pending = readWorkingNotes(store)[path];
        if (pending && !pending.deleted) {
          if (pending.note.metadata.gist === gist) stageWorkingNote(withoutGist(pending.note), pending.base, pending.blocked);
          continue;
        }
        const committed = read.find(item => item.path === path) ?? notes.find(item => item.path === path);
        if (committed?.metadata.gist === gist) stageWorkingNote(withoutGist(committed), committed);
      } catch (error) {
        failed.push({ path, gist, error: (error as Error).message });
      }
    }
    return failed;
  };

  /**
   * Asks once about every note a commit left unpublished to its Gist and, when the person publishes, has the server push
   * each from the commit that holds it; answers the pushes that failed. Without an asker the notes are reported.
   */
  const confirmUnpublished = async (unconfirmed: Unconfirmed[]): Promise<GistSync[]> => {
    const entries = unconfirmed.flatMap(group => group.entries);
    if (!entries.length) return [];
    const publish = confirmGists ? await confirmGists(entries) : false;
    if (!publish) {
      const failed: GistSync[] = [];
      for (const group of unconfirmed) failed.push(...await dropDeclinedGists(group));
      if (!confirmGists && !failed.length) setActionError(t('editor.gistNotConfirmed', { notes: entries.map(entry => `${entry.path} → ${entry.gist}`).join('; ') }));
      return failed;
    }
    const failed: GistSync[] = [];
    for (const group of unconfirmed) {
      try {
        failed.push(...(await syncConfirmedGists(group.repository.id, group.revision, group.entries)).filter(gist => gist.error));
      } catch (error) {
        failed.push(...group.entries.map(entry => ({ ...entry, error: (error as Error).message })));
      }
    }
    return failed;
  };

  /** Commits the selected changes, each named by its repository and path. */
  /** With `version`, the one selected note's version file joins its commit. */
  const commitWorkingNotes = async (files: Pick<FileChange, 'path' | 'repository'>[], message: string, version?: NewVersionRequest) => {
    const workspace = await fetchWorkspace(true);
    if ((workspace.defaultRepository ?? '') !== sourceId) throw new Error(t('changes.signInToCommit'));
    const repositories = workspace.repositories.filter(repository => !repository.unavailable);
    const groups = new Map<string, CommitGroup>();
    for (const file of files) {
      if (file.path === '.mygitnotes-bookmarks.yaml') throw new Error(t('changes.legacyBookmarks'));
      const repository = repositories.find(candidate => candidate.id === file.repository);
      if (!repository) throw new Error(t('changes.selectionChanged'));
      const group = groups.get(repository.id) ?? { repository, entries: [], documents: [] };
      groups.set(repository.id, group);
      const clients = documentClientsOf(file.path);
      if (clients.length) {
        const drafted = clients.map(client => ({ client, draft: readDocumentDraft(client, repository, client.document.empty()) })).find(entry => entry.draft);
        if (!drafted?.draft) throw new Error(t('changes.selectionChanged'));
        const { client, draft } = drafted;
        group.documents.push({ client, path: file.path, page: draft.page, base: draft.base, id: draft.id });
        continue;
      }
      const entry = readWorkingNotes(draftStore(repository))[file.path];
      if (!entry) throw new Error(t('changes.selectionChanged'));
      group.entries.push(entry);
    }
    // The old Focus file's online deletion and the files its conversion drafted go in one commit, or neither does.
    for (const group of groups.values()) {
      const missing = conversionSelectionRefusal(group.repository, { deletion: group.documents.some(document => document.client === focusDeletionClient), paths: group.entries.map(entry => entry.note.path) }, ref => Boolean(readWorkingNotes(draftStore(group.repository))[ref.path]));
      if (missing) throw new Error(t('changes.focusConversionGroup', { files: missing.join(', ') }));
    }
    const committed: string[] = [];
    const failedGists: GistSync[] = [];
    const publishReports: PublishSync[] = [];
    const unconfirmed: Unconfirmed[] = [];
    for (const group of groups.values()) {
      try {
        const reports = await commitGroup(group, message, version);
        failedGists.push(...reports.gists);
        publishReports.push(...reports.published);
        if (reports.unconfirmed) unconfirmed.push(reports.unconfirmed);
      } catch (error) {
        if (!committed.length) throw error;
        // The repositories already committed still ask about their Gists, so none is left to the next commit unasked.
        const failed = await confirmUnpublished(unconfirmed);
        if (failed.length) setActionError(t('editor.gistSyncFailed', { errors: failed.map(gist => `${gist.path}: ${gist.error}`).join('; ') }));
        throw new Error(t('changes.partialCommit', { repositories: committed.join(', '), error: (error as Error).message }));
      }
      committed.push(repositoryName(group.repository));
    }
    failedGists.push(...await confirmUnpublished(unconfirmed));
    if (failedGists.length) setActionError(t('editor.gistSyncFailed', { errors: failedGists.map(gist => `${gist.path}: ${gist.error}`).join('; ') }));
    else if (publishReports.length) setActionError(t('editor.publishSyncReport', { details: publishReports.flatMap(entry => [...entry.error ? [entry.error] : [], ...entry.notices ?? []].map(detail => `${entry.path}: ${detail}`)).join('; ') }));
  };

  return { commitWorkingNotes };
}
