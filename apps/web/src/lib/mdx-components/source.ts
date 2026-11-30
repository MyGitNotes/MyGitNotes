import { ApiError } from '../api.js';
import { type PackageJsonEntry, readFile, readPackageDependencies } from '../files-api.js';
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

/** The package versions a component's npm imports read, or why they could not be read. */
export type PackageDependencies = { packages: PackageJsonEntry[]; } | { error: 'unreadable'; message: string; };

/** The dependency route's reader; a test passes its own. */
export type ReadPackageDependencies = typeof readPackageDependencies;

const dependencies = new Map<string, { revision: string; answer: Promise<PackageDependencies>; }>();

/**
 * The dependency maps of the package.json files from the component `file`'s folder up to the repository root, nearest first, as the
 * server reads them for a reader of `notebookId`. Only a component file path is asked about. Kept by `notebookId:file` until `revision`
 * changes; a failure is not kept.
 */
export function packageDependencies(notebookId: string, file: string, revision: string, read: ReadPackageDependencies = readPackageDependencies): Promise<PackageDependencies> {
  if (!notebookId || !componentFilePath(file)) return Promise.resolve({ error: 'unreadable', message: 'Not a component file.' });
  const key = `${notebookId}:${file}`;
  const kept = dependencies.get(key);
  if (kept && kept.revision === revision) return kept.answer;
  const answer = read(notebookId, file).then((body): PackageDependencies => Array.isArray(body?.packages) ? { packages: body.packages } : { error: 'unreadable', message: 'The server gave no package versions.' }, (error: unknown): PackageDependencies => ({ error: 'unreadable', message: error instanceof Error ? error.message : String(error) }));
  dependencies.set(key, { revision, answer });
  void answer.then(result => {
    if ('error' in result && dependencies.get(key)?.answer === answer) dependencies.delete(key);
  });
  return answer;
}

/** Forgets the kept package versions of one component file, so 「重新載入」 asks again. */
export function forgetPackageDependencies(notebookId: string, file: string): void {
  dependencies.delete(`${notebookId}:${file}`);
}

/** The text of `file` through the notebook-scoped route, kept by `notebookId:file` until `revision` changes; a failure is not kept. */
function keptText(notebookId: string, file: string, revision: string, read: ReadComponentFile): Promise<ComponentSource> {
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
    if ('error' in result && cache.get(key)?.source === source) cache.delete(key);
  });
  return source;
}

/** Forgets every kept source, so the next read fetches the file again. */
export function forgetComponentSources(): void {
  cache.clear();
  dependencies.clear();
}

/** Forgets one kept source, so 「重新載入」 reads the file again. */
export function forgetComponentSource(notebookId: string, file: string): void {
  cache.delete(`${notebookId}:${file}`);
}
