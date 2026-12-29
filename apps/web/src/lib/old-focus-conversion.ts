import { convertFocusPage, FocusConversionError } from '@mygitnotes/core/focus-conversion';
import { FOCUS_DOCUMENT, FOCUS_PAGE_FILE, type FocusPage, FocusPageSchema } from '@mygitnotes/core/focus-page';
import type { NoteListItem, NoteRef } from '@mygitnotes/core/note-query';
import { responseError } from './api.js';
import { storageOwner } from './demo-storage.js';
import { listedCompilationMetadata } from './staged-note.js';
import { focusDocumentClient } from './use-focus-page.js';
import { deviceDocumentKey, discardDocumentDraft, type DocumentRepository, readDocumentDraft, type WorkspaceDocumentClient, writeDocumentDraft } from './use-workspace-document.js';

/*
 * The one-time conversion of the old Focus file (`.github-notes-focus.yaml`) into named Focus files, spec
 * 2026-11-29-focus-compilation, Converting named Focuses. A local worktree converts through the local server; online the
 * files become browser drafts and the Focus file's deletion a draft of its own, committed together from Changes.
 */

/**
 * The online deletion of the old Focus file, waiting in Changes: a document draft whose page is `null` and whose base is
 * the file as the repository held it, which the commit deletes only while the file still reads so. It has no device
 * copy, so Changes lists it, unlike the Focus layout itself (`focusDocumentClient`).
 */
export const focusDeletionClient: WorkspaceDocumentClient<FocusPage | null> = { document: { file: FOCUS_PAGE_FILE, schema: FocusPageSchema.nullable(), empty: () => null, read: value => value === null ? null : FOCUS_DOCUMENT.read(value), mapNotebookIds: (page, map) => page === null ? null : FOCUS_DOCUMENT.mapNotebookIds(page, map) }, endpoint: '/api/focus-page', draftKey: 'focus-deletion', messages: focusDocumentClient.messages };

/** The note drafts the online deletion of `repository`'s old Focus file goes with; none without that deletion (or for one drafted before groups). */
export function conversionGroup(repository: DocumentRepository): NoteRef[] {
  try {
    const deletion = readDocumentDraft(focusDeletionClient, repository, null);
    if (deletion) return deletion.group ?? [];
  } catch {
    return [];
  }
  return readRecord(repository)?.group ?? [];
}

/**
 * Where a conversion that drafts no deletion (the Focuses lived only on this device) keeps its files and this device's
 * removed copy, until the files are committed (`settleConversionRecord`) or discarded (`discardConversionGroup`).
 */
export const conversionRecordKey = (repository: string) => `github-notes:focus-conversion-record:${storageOwner(repository)}`;
interface ConversionRecord {
  group: NoteRef[];
  device?: string;
}
function readRecord(repository: DocumentRepository): ConversionRecord | undefined {
  try {
    const value = JSON.parse(localStorage.getItem(conversionRecordKey(repository.id)) ?? 'null');
    if (!value || !Array.isArray(value.group)) return;
    return { group: value.group.filter((ref: Partial<NoteRef> | null) => typeof ref?.path === 'string' && typeof ref.notebookId === 'string'), ...(typeof value.device === 'string' ? { device: value.device } : {}) };
  } catch {
    return;
  }
}

/** Forgets the conversion record once none of its files waits as a draft (`drafted`): they were committed. */
export function settleConversionRecord(repository: DocumentRepository, drafted: (ref: NoteRef) => boolean): void {
  const record = readRecord(repository);
  if (record && !record.group.some(drafted)) localStorage.removeItem(conversionRecordKey(repository.id));
}

/**
 * Why a Changes selection of one repository cannot be committed: it holds the old Focus file's deletion without every
 * file the conversion drafted, or one of those files without the deletion. Answers the paths the selection lacks, or
 * undefined when it can be committed; files whose drafts are gone (`drafted`) are left out. Committed apart, other devices would lose the named Focuses, or keep both.
 */
export function conversionSelectionRefusal(repository: DocumentRepository, selected: { deletion: boolean; paths: readonly string[]; }, drafted: (ref: NoteRef) => boolean): string[] | undefined {
  // Only the files still waiting as drafts: one committed or discarded since is no longer asked for.
  const group = conversionGroup(repository).filter(drafted).map(ref => ref.path);
  if (!group.length) return;
  const picked = new Set(selected.paths);
  if (!selected.deletion && !group.some(path => picked.has(path))) return;
  const deletion = selected.deletion || !focusDeletionPending(repository);
  const missing = [...(deletion ? [] : [FOCUS_PAGE_FILE]), ...group.filter(path => !picked.has(path))];
  return missing.length ? missing : undefined;
}

/**
 * Discards the old Focus file's online deletion with every draft it goes with (`discardNote` drops one), and puts back
 * this device's copy of the Focus file the conversion removed; answers those drafts.
 */
export function discardConversionGroup(repository: DocumentRepository, discardNote: (ref: NoteRef) => void): NoteRef[] {
  const group = conversionGroup(repository);
  let device = readRecord(repository)?.device;
  try {
    device = readDocumentDraft(focusDeletionClient, repository, null)?.device ?? device;
  } catch {
    // An unreadable deletion keeps no copy.
  }
  discardDocumentDraft(focusDeletionClient, repository.id);
  localStorage.removeItem(conversionRecordKey(repository.id));
  if (device !== undefined) localStorage.setItem(deviceDocumentKey(focusDocumentClient, repository.id), device);
  for (const ref of group) discardNote(ref);
  return group;
}

/** Whether this browser holds the online deletion of `repository`'s old Focus file: its named Focuses are converted then. */
export function focusDeletionPending(repository: DocumentRepository): boolean {
  try {
    return readDocumentDraft(focusDeletionClient, repository, null) !== undefined;
  } catch {
    return false;
  }
}

/** Where this device records that it asked about converting a repository's old named Focuses: it asks once, on the first load. */
const askedKey = (repository: string) => `github-notes:focus-conversion-asked:${storageOwner(repository)}`;
export const conversionAsked = (repository: string) => localStorage.getItem(askedKey(repository)) !== null;
export const recordConversionAsked = (repository: string) => localStorage.setItem(askedKey(repository), new Date().toISOString());

/** The old Focus file as the repository holds it now, its notebooks named by key, with its revision. */
async function readFocusFile(repository: string): Promise<{ page: FocusPage; revision: string; }> {
  const response = await fetch(`/api/focus-page?repository=${encodeURIComponent(repository)}`);
  if (!response.ok) throw await responseError(response, 'The Focus configuration could not be read.');
  const record = await response.json();
  return { page: FocusPageSchema.parse(record.page), revision: String(record.revision) };
}

/** A converted file: the named Focus's file, where it was written or drafted. */
export interface ConvertedFocusFile {
  focusId: string;
  id: string;
  path: string;
}

/** Local worktree: one call writes every file and deletes the Focus file, uncommitted, or writes nothing. */
export async function convertLocally(repository: string): Promise<ConvertedFocusFile[]> {
  const { revision } = await readFocusFile(repository);
  const response = await fetch('/api/focus-page/convert', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision, repository }) });
  if (!response.ok) throw await responseError(response, 'The named Focuses could not be converted.');
  return (await response.json()).files;
}

export interface HostedConversion {
  repository: DocumentRepository;
  /** The old Focus file as this person sees it: this device's copy when it keeps one, else the repository's file. */
  page: FocusPage;
  /** The repository's notebooks, by key. */
  notebooks: readonly { id: string; root: string; }[];
  /** Every compilation of the workspace as listed: their paths and ids are taken. */
  listCompilations: () => Promise<NoteListItem[]>;
  /** Whether this browser holds a file at `ref` the listing does not know yet, uncommitted or committed in a demo (`CompilationActions.drafted`). */
  drafted: (ref: NoteRef) => boolean;
  /** The ids of the repository's files the listing does not know yet, uncommitted ones among them (`CompilationActions.draftedIds`). */
  draftedIds: () => readonly string[];
  /** Drafts a new file; a taken path fails. */
  create: (notebookId: string, path: string, content: string, metadata: Record<string, unknown>) => Promise<unknown>;
  /** Drops a draft this conversion staged. */
  discard: (ref: NoteRef) => Promise<void> | void;
}

/**
 * Online: every named Focus file staged as a draft, all or nothing (a draft that fails takes back the ones staged), then
 * the Focus file's deletion drafted against the file as the repository holds it, when it holds named Focuses, and this
 * device's copy dropped.
 */
export async function convertHosted({ repository, page, notebooks, listCompilations, drafted, draftedIds, create, discard }: HostedConversion): Promise<ConvertedFocusFile[]> {
  const ours = new Set(notebooks.map(notebook => notebook.id));
  const listed = (await listCompilations()).filter(entry => ours.has(entry.notebookId));
  const paths = new Set(listed.map(entry => entry.path));
  const notebookOf = new Map(page.focuses.map(focus => [focus.id, focus.notebookId]));
  const rootOf = new Map(notebooks.map(notebook => [notebook.id, notebook.root]));
  const owner = (path: string) => [...rootOf].find(([, root]) => path.startsWith(`${root}/`))?.[0] ?? '';
  let conversion;
  try {
    conversion = convertFocusPage({ page, notebooks, pathTaken: path => paths.has(path) || drafted({ notebookId: owner(path), path }), takenIds: [...listed.flatMap(entry => typeof entry.metadata.id === 'string' ? [entry.metadata.id] : []), ...draftedIds()] });
  } catch (error) {
    throw error instanceof FocusConversionError ? new Error(error.message) : error;
  }
  const file = await readFocusFile(repository.id);
  const staged: NoteRef[] = [];
  try {
    for (const converted of conversion.files) {
      const notebookId = notebookOf.get(converted.focusId)!;
      // The listing fields go with the draft, so the Focus menu lists it as a named Focus before it is committed.
      await create(notebookId, converted.path, converted.text, listedCompilationMetadata(converted.path, converted.text, { title: converted.file.title, tags: [] }));
      staged.push({ notebookId, path: converted.path });
    }
  } catch (error) {
    for (const ref of staged) await discard(ref);
    throw error;
  }
  // Focuses kept only on this device leave no file in the repository to delete (a deletion of nothing could never be committed).
  // The deletion names the drafts it goes with: Changes commits and discards them together (`conversionSelectionRefusal`).
  // It keeps this device's copy, which the conversion removes, so discarding the group gives this device its Focuses back.
  const deviceKey = deviceDocumentKey(focusDocumentClient, repository.id);
  const device = localStorage.getItem(deviceKey);
  if (file.page.focuses.length) writeDocumentDraft(focusDeletionClient, repository, { page: null, base: file.page, revision: file.revision, id: crypto.randomUUID(), ancestors: [], group: staged, ...(device === null ? {} : { device }) });
  // Without one, a record keeps them, so this device's copy is never lost while the files are uncommitted.
  else localStorage.setItem(conversionRecordKey(repository.id), JSON.stringify({ group: staged, ...(device === null ? {} : { device }) }));
  localStorage.removeItem(deviceKey);
  return conversion.files.map(converted => ({ focusId: converted.focusId, id: converted.file.id, path: converted.path }));
}

const CONVERTED_PAGE: FocusPage = Object.freeze({ version: 2, focuses: [] }) as FocusPage;
/**
 * The old Focus file as the app reads it once its online deletion waits in Changes: converted, so it lists no named
 * Focus (their files do) and takes no write, until the commit deletes it or the deletion is discarded.
 */
export function convertedFocusFile<T extends { page: FocusPage; latest: () => FocusPage; writable: boolean; change: (...args: never[]) => boolean; }>(controller: T): T {
  return { ...controller, page: CONVERTED_PAGE, latest: () => CONVERTED_PAGE, writable: false, change: () => false };
}
