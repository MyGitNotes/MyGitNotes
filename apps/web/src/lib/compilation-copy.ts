import { compilationCopyPath, compilationFile, type CompilationRow, copyCompilation, serializeCompilation } from '@mygitnotes/core/compilation';
import { compilationMetadata, openableCompilationText } from './compilation-rows.js';
import { listCompilations } from './compilation-lookup.js';
import { firstFreePath } from './compilation-paths.js';

export interface CompilationCopy {
  path: string;
  content: string;
  metadata: Record<string, unknown>;
  title: string;
}

/** The copy of a compilation: `<title> copy` in `<name>-copy.compilation.yml` beside it, with a new id and new item ids. It keeps the status; a source without one gives the copy `initialStatus`; `drafted` as in {@link firstFreePath}. */
export async function planCompilationCopy(row: CompilationRow, initialStatus?: string, drafted?: (path: string) => boolean): Promise<CompilationCopy> {
  const path = await firstFreePath(row.notebookId, taken => compilationCopyPath(row.path, taken), drafted);
  const source = compilationFile(row);
  const file = copyCompilation(!source.status && initialStatus ? { ...source, status: initialStatus } : source, (await listCompilations()).flatMap(note => typeof note.metadata.id === 'string' ? [note.metadata.id] : []));
  return { path, content: openableCompilationText(serializeCompilation(file), file.title), metadata: compilationMetadata({ ...row, name: file.title, ...(file.status ? { status: file.status } : {}) }), title: file.title };
}
