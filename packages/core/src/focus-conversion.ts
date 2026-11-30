import { type CompilationFile, CompilationFileSchema, serializeCompilation } from './compilation-format.js';
import { compilationSlug, uniqueCompilationPath } from './compilation.js';
import { FOCUS_PAGE_FILE, type FocusPage } from './focus-page.js';
import { focusFromPanes } from './named-focus.js';

/**
 * The one-time conversion of the old Focus file (`.github-notes-focus.yaml`) into named Focuses: one custom compilation
 * with `arrangement: focus` per named Focus, and the Focus file's deletion. Pure, so the same input always gives the same files.
 */

export interface FocusConversionInput {
  /** The Focus file as read (`readFocusPage`), of any stored version. */
  page: FocusPage;
  /** The repository's notebooks, by the id the page names them with. */
  notebooks: readonly { id: string; root: string; }[];
  /** Whether a repository path already holds a file. */
  pathTaken: (path: string) => boolean;
  /** The ids the repository's compilations already use. */
  takenIds: Iterable<string>;
}

export interface ConvertedFocus {
  /** The id the Focus had in the old file; the file's `id` differs only when a compilation already used it. */
  focusId: string;
  path: string;
  file: CompilationFile;
  /** The file's text, as `serializeCompilation` writes it. */
  text: string;
}

export interface FocusConversion {
  files: ConvertedFocus[];
  /** The Focus file, deleted with the writes. */
  remove: typeof FOCUS_PAGE_FILE;
}

export class FocusConversionError extends Error {
  constructor(public readonly code: 'unknown-notebook', message: string) {
    super(message);
    this.name = 'FocusConversionError';
  }
}

const ID_MAX = 64;

/** `id`, or the first `<id>-<n>` from 2 that `used` does not hold. */
function freshId(id: string, used: ReadonlySet<string>): string {
  let next = id;
  for (let n = 2; used.has(next); n++) next = `${id.slice(0, ID_MAX - String(n).length - 1)}-${n}`;
  return next;
}

/**
 * Every named Focus of `page` as a named Focus file, all or nothing: `<its notebook root>/<compilationSlug(name)>.compilation.yml`,
 * unique among taken and new paths; the Focus's id, or a fresh one when a compilation (or another converted Focus) already has it;
 * the name as title; its tree with node ids and sizes kept. A tab that is a compilation becomes a compilation item.
 * Throws `FocusConversionError` when a Focus names a notebook not in `notebooks`.
 */
export function convertFocusPage({ page, notebooks, pathTaken, takenIds }: FocusConversionInput): FocusConversion {
  const roots = new Map(notebooks.map(notebook => [notebook.id, notebook.root]));
  const stray = page.focuses.find(focus => !roots.has(focus.notebookId));
  if (stray) throw new FocusConversionError('unknown-notebook', `Focus 「${stray.name}」 names notebook ${stray.notebookId}, which this repository does not have`);
  const repositoryIds = new Set(takenIds);
  const used = new Set([...repositoryIds, ...page.focuses.map(focus => focus.id)]);
  const written = new Set<string>();
  const files = page.focuses.map((focus): ConvertedFocus => {
    const path = uniqueCompilationPath(roots.get(focus.notebookId)!, compilationSlug(focus.name), candidate => written.has(candidate) || pathTaken(candidate));
    written.add(path);
    const id = repositoryIds.has(focus.id) ? freshId(focus.id, used) : focus.id;
    used.add(id);
    // One note item per distinct tab path in tree order, `n1`, `n2` …, each tab naming its item: as 命名 makes a named Focus.
    const { items, focus: tree } = focusFromPanes(focus);
    const file: CompilationFile = { version: 1, id, title: focus.name, arrangement: 'focus', items, focus: tree };
    // Checked, so a file the format would refuse fails here rather than on its first read; the parse's own copy would reorder item keys.
    CompilationFileSchema.parse(file);
    return { focusId: focus.id, path, file, text: serializeCompilation(file) };
  });
  return { files, remove: FOCUS_PAGE_FILE };
}
