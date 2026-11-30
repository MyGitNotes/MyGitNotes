import { type CompilationFile, type CompilationFileItem, CompilationFileSchema, serializeCompilation } from './compilation-format.js';
import type { CompilationFocusNode } from './compilation-focus.js';
import { compilationSlug, uniqueCompilationPath } from './compilation.js';
import { FOCUS_PAGE_FILE, type FocusNode, type FocusPage, focusPanes } from './focus-page.js';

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

/** One note item per distinct tab path in tree order (panes depth first, tabs in order), ids `n1`, `n2` …, and the tree with each tab naming its item. */
function itemsAndTree(root: FocusNode): { items: CompilationFileItem[]; root: CompilationFocusNode; } {
  const ids = new Map<string, string>();
  for (const pane of focusPanes({ root })) for (const tab of pane.tabs) if (!ids.has(tab.path)) ids.set(tab.path, `n${ids.size + 1}`);
  const node = (value: FocusNode): CompilationFocusNode => {
    const size = value.size === undefined ? {} : { size: value.size };
    return value.kind === 'pane' ? { kind: 'pane', id: value.id, ...size, tabs: value.tabs.map(tab => ({ item: ids.get(tab.path)! })) } : { kind: 'split', id: value.id, ...size, orientation: value.orientation, children: value.children.map(node) };
  };
  return { items: [...ids].map(([path, id]) => ({ id, kind: 'note' as const, path })), root: node(root) };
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
    const { items, root } = itemsAndTree(focus.root);
    const file: CompilationFile = { version: 1, id, title: focus.name, arrangement: 'focus', items, focus: { root } };
    // Checked, so a file the format would refuse fails here rather than on its first read; the parse's own copy would reorder item keys.
    CompilationFileSchema.parse(file);
    return { focusId: focus.id, path, file, text: serializeCompilation(file) };
  });
  return { files, remove: FOCUS_PAGE_FILE };
}
