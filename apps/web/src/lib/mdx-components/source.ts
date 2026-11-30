import { ApiError } from '../api.js';
import { readFile } from '../files-api.js';
import { componentFilePath } from './placeholder.js';

/** A component file's text and the hash the server answered for it. */
export interface ComponentSourceText {
  content: string;
  hash: string;
}

/** Why a component file gave no text: missing, outside the note's notebook, not text, or any other failure (its message). */
export type ComponentSourceError = { error: 'missing'; } | { error: 'outside-notebook'; } | { error: 'unreadable'; message: string; };

export type ComponentSource = ComponentSourceText | ComponentSourceError;

/** The file reader, the notebook-scoped `/api/files/read` route; a test passes its own. */
export type ReadComponentFile = typeof readFile;

const cache = new Map<string, { revision: string; source: Promise<ComponentSource>; }>();

/**
 * The text of `file` (repository-relative) read through the notebook-scoped route of `notebookId`, which refuses a file outside that
 * notebook. A placeholder's attributes may have been written by hand, so nothing else is trusted: a path that is not a `.tsx` or `.jsx`
 * file without `.`/`..` segments is not read at all. Kept by `notebookId:file` until `revision` changes.
 */
export function componentSource(notebookId: string, file: string, revision: string, read: ReadComponentFile = readFile): Promise<ComponentSource> {
  if (!notebookId || !componentFilePath(file)) return Promise.resolve({ error: 'outside-notebook' });
  return keptText(notebookId, file, revision, read);
}

/**
 * The text of the package.json at `file` (repository-relative), read like a component file through the notebook-scoped route of
 * `notebookId`: a package.json outside that notebook is `outside-notebook`. Any other path is not read.
 */
export function packageJsonSource(notebookId: string, file: string, revision: string, read: ReadComponentFile = readFile): Promise<ComponentSource> {
  const safe = !/[\\\0]/.test(file) && file.split('/').every(part => part !== '' && part !== '.' && part !== '..');
  if (!notebookId || !safe || !/(?:^|\/)package\.json$/.test(file)) return Promise.resolve({ error: 'outside-notebook' });
  // A package.json that is not there, or outside the notebook, stays so until the revision changes: several frames walk the same folders.
  return keptText(notebookId, file, revision, read, true);
}

/** Forgets the kept package.json files of `notebookId`, so 「重新載入」 reads them again. */
export function forgetPackageJsonSources(notebookId: string): void {
  for (const key of cache.keys()) if (key.startsWith(`${notebookId}:`) && /(?:^|\/|:)package\.json$/.test(key)) cache.delete(key);
}

/**
 * The text of `file` through the notebook-scoped route, kept by `notebookId:file` until `revision` changes. A failure is not kept, but
 * with `keepAbsent` a missing file or one outside the notebook is.
 */
function keptText(notebookId: string, file: string, revision: string, read: ReadComponentFile, keepAbsent = false): Promise<ComponentSource> {
  const key = `${notebookId}:${file}`;
  const kept = cache.get(key);
  if (kept && kept.revision === revision) return kept.source;
  const source = read(notebookId, file).then((answer): ComponentSource => {
    if (answer.path !== file) return { error: 'unreadable', message: 'The server answered for another file.' };
    if (typeof answer.content !== 'string') return { error: 'unreadable', message: 'The file is not text.' };
    return { content: answer.content, hash: answer.hash ?? '' };
  }, (error: unknown): ComponentSource => {
    if (error instanceof ApiError && error.status === 404) return { error: 'missing' };
    if (error instanceof ApiError && error.status === 403) return { error: 'outside-notebook' };
    return { error: 'unreadable', message: error instanceof Error ? error.message : String(error) };
  });
  cache.set(key, { revision, source });
  // A failure is not kept: the next mount, or 「重新載入」, reads the file again.
  void source.then(result => {
    if ('error' in result && !(keepAbsent && result.error !== 'unreadable') && cache.get(key)?.source === source) cache.delete(key);
  });
  return source;
}

/** Forgets every kept source, so the next read fetches the file again. */
export function forgetComponentSources(): void {
  cache.clear();
}

/** Forgets one kept source, so 「重新載入」 reads the file again. */
export function forgetComponentSource(notebookId: string, file: string): void {
  cache.delete(`${notebookId}:${file}`);
}
