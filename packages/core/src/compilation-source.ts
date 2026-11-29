import { z } from 'zod';
import { compilationRepoPath as repoPath } from './compilation-primitives.js';

/** The source of a dynamic compilation: which notes it holds, as the file stores it and as the app holds it. */

/** The stored source; it never names the notebook, which the compilation's path or the source's folder decides. */
export const FileSourceSchema = z.discriminatedUnion('kind', [z.object({ kind: z.literal('tag'), tag: z.string().min(1).max(200) }).strict(), z.object({ kind: z.literal('folder'), path: repoPath, recursive: z.boolean().default(true) }).strict()]);
export type CompilationFileSource = z.infer<typeof FileSourceSchema>;

export type CompilationTagSource = { kind: 'tag'; tag: string; notebookId: string; };
export type CompilationFolderSource = { kind: 'folder'; path: string; recursive: boolean; notebookId: string; };
export type CompilationSource = CompilationTagSource | CompilationFolderSource;

/**
 * The source as the app holds it, tied to its notebook: a folder source to the notebook of the repository that holds
 * its folder, any other to the compilation's own notebook. `notebookAt` names the notebook holding a path.
 */
export function sourceRow(source: CompilationFileSource, ownNotebookId: string, notebookAt: (path: string) => string): CompilationSource {
  return source.kind === 'tag' ? { ...source, notebookId: ownNotebookId } : { ...source, notebookId: notebookAt(source.path) };
}

/** The stored form of a source; the inverse of `sourceRow`. */
export function sourceFile(source: CompilationSource): CompilationFileSource {
  return source.kind === 'tag' ? { kind: 'tag', tag: source.tag } : { kind: 'folder', path: source.path, recursive: source.recursive };
}

const within = (file: string, root: string) => file === root || file.startsWith(root + '/');
const stripSlash = (value: string) => value.replace(/\/+$/, '');

/** Why a source cannot open in a repository whose notebooks have these roots: a folder outside every notebook. */
export function sourceScopeError(source: CompilationFileSource | undefined, scope: readonly string[]): string | undefined {
  if (source?.kind !== 'folder') return;
  const roots = scope.map(stripSlash);
  if (!roots.some(root => within(source.path, root))) return `${source.path} is outside every notebook of the repository`;
}

/** What membership reads of a note. */
export interface SourceNote {
  notebookId: string;
  path: string;
  tags: string[];
}

/** Whether a source takes a note that is in its notebook and not hidden. */
export function sourceTakes(source: CompilationSource, note: SourceNote): boolean {
  if (source.kind === 'tag') return note.tags.includes(source.tag);
  return note.path.startsWith(source.path + '/') && (source.recursive || !note.path.slice(source.path.length + 1).includes('/'));
}
