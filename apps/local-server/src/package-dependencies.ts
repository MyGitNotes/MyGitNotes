import { type Response, Router } from 'express';
import fs from 'node:fs';
import { managedNotebook, type RemoteSource, SourceError } from '@mygitnotes/core';
import { notebookRepository } from './request-workspace.js';
import { regularPath } from './workspace-files.js';

/** The maps a component's npm imports read their versions from; every other field of a package.json stays on the server. */
const DEPENDENCY_FIELDS = ['dependencies', 'peerDependencies', 'devDependencies'] as const;
/** The largest package.json read; a larger one is answered as `too-large`. */
const MAX_PACKAGE_JSON_BYTES = 1024 * 1024;

type DependencyMaps = Partial<Record<(typeof DEPENDENCY_FIELDS)[number], Record<string, string>>>;
/** One package.json on the way up: its dependency maps, or why it gave none. Its text is never answered. */
export type PackageJsonEntry = ({ path: string; } & DependencyMaps) | { path: string; error: 'invalid-json' | 'too-large'; };

/** A component file a notebook may name: repository-relative, no empty, `.` or `..` segment, no backslash or control character, ending in `.tsx` or `.jsx`. */
function componentPath(file: string): boolean {
  // eslint-disable-next-line no-control-regex -- Control characters never name a component file.
  return /\.[jt]sx$/.test(file) && !/[\\\x00-\x1f\x7f]/.test(file) && file.split('/').every(part => part !== '' && part !== '.' && part !== '..');
}

/** The package.json of each folder from `file`'s own up to the repository root, nearest first. */
function packageJsonPaths(file: string): string[] {
  const folders = file.split('/').slice(0, -1);
  const paths: string[] = [];
  for (let depth = folders.length; depth >= 0; depth--) paths.push([...folders.slice(0, depth), 'package.json'].join('/'));
  return paths;
}

/** The dependency maps of a package.json's bytes: string specs under those three fields only. */
function dependencyEntry(path: string, bytes: Buffer): PackageJsonEntry {
  if (bytes.length > MAX_PACKAGE_JSON_BYTES) return { path, error: 'too-large' };
  let json: unknown;
  try {
    json = JSON.parse(bytes.toString('utf8'));
  } catch {
    return { path, error: 'invalid-json' };
  }
  const entry: { path: string; } & DependencyMaps = { path };
  if (!json || typeof json !== 'object' || Array.isArray(json)) return entry;
  for (const field of DEPENDENCY_FIELDS) {
    const map = (json as Record<string, unknown>)[field];
    if (!map || typeof map !== 'object' || Array.isArray(map)) continue;
    const specs = Object.entries(map as Record<string, unknown>).filter((pair): pair is [string, string] => typeof pair[1] === 'string');
    if (specs.length) entry[field] = Object.fromEntries(specs);
  }
  return entry;
}

/** A local package.json's bytes; none when it is missing, not a regular file, or reached through a symlink. */
function localPackageJson(root: string, file: string): Buffer | undefined {
  let full: string;
  try {
    full = regularPath(root, file);
  } catch {
    // A symlink on the way (refused, or pointing out of the repository) is not followed.
    return undefined;
  }
  const stat = fs.lstatSync(full, { throwIfNoEntry: false });
  if (!stat?.isFile()) return undefined;
  return stat.size > MAX_PACKAGE_JSON_BYTES ? Buffer.alloc(MAX_PACKAGE_JSON_BYTES + 1) : fs.readFileSync(full);
}

/** A hosted package.json's bytes at the branch head; none when the head has no such regular file. */
async function remotePackageJson(reader: RemoteSource, entries: Map<string, { mode?: string; size?: number; }>, file: string): Promise<Buffer | undefined> {
  const entry = entries.get(file);
  if (!entry || entry.mode === '120000') return undefined;
  if ((entry.size ?? 0) > MAX_PACKAGE_JSON_BYTES) return Buffer.alloc(MAX_PACKAGE_JSON_BYTES + 1);
  return reader.readFile(file);
}

/**
 * `GET /api/files/package-dependencies?notebookId&path`: for a component file inside the notebook, the dependency maps of each
 * package.json from the file's folder up to the repository root, nearest first, above the notebook root too. Only where the deployment
 * runs MDX components; a request opens the notebook as `/api/files/read` does, so only a reader of the notebook gets an answer.
 */
export function createPackageDependenciesRouter({ mdxComponents }: { mdxComponents: boolean; }): Router {
  const router = Router();
  router.get('/api/files/package-dependencies', async (req, res: Response) => {
    if (!mdxComponents) return res.status(404).json({ error: 'This deployment does not run MDX components.' });
    try {
      const { handle, config, notebook } = await notebookRepository(res, req.query.notebookId);
      const file = typeof req.query.path === 'string' ? req.query.path : '';
      if (!componentPath(file) || managedNotebook(file, config.notebooks)?.id !== notebook.id) throw new SourceError('Path is not a component file in this notebook.', 403);
      let read: (path: string) => Promise<Buffer | undefined>;
      if (handle.kind === 'local') read = async path => localPackageJson(handle.root, path);
      else {
        const snapshot = await handle.reader.getSnapshot();
        const entries = new Map(snapshot.entries.filter(entry => entry.type === 'blob').map(entry => [entry.path, entry]));
        read = path => remotePackageJson(handle.reader, entries, path);
      }
      const packages: PackageJsonEntry[] = [];
      for (const path of packageJsonPaths(file)) {
        const bytes = await read(path);
        if (bytes) packages.push(dependencyEntry(path, bytes));
      }
      res.json({ packages });
    } catch (error) {
      res.status(error instanceof SourceError ? error.status : 400).json({ error: error instanceof Error ? error.message : 'Package versions could not be read.' });
    }
  });
  return router;
}
