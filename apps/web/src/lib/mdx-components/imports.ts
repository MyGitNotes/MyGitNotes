import { fencedCodeLines, indentedCodeLines } from '../directives.js';

/** A component a `.mdx` note imports: the name the note uses, the export it names, and the file, repository-relative like the note's path. */
export interface ComponentImport {
  local: string;
  /** `default`, or the named export. */
  exported: string;
  file: string;
}

/** A component import whose specifier leaves the repository root: it names no file the note may load. */
export interface ComponentImportError {
  local: string;
  exported: string;
  error: 'outside-repository';
  specifier: string;
}

export type ComponentImportEntry = ComponentImport | ComponentImportError;

/** An import line, as `stripMdxImports` drops it: a clause, then a quoted specifier. */
const IMPORT_LINE = /^[ \t]*import\s+(.+?)\s+from\s+(['"])([^'"]+)\2;?[ \t]*\r?$/;
/** A component specifier: relative or absolute, ending in `.tsx` or `.jsx`; bare names, `@/` aliases and other extensions stay ignored. */
const COMPONENT_SPECIFIER = /^(?:\.{1,2}\/|\/).*\.[jt]sx$/;
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

/** `specifier` resolved against `folder` as `path.posix` would, or null when it climbs past the repository root or is absolute. */
function resolveSpecifier(folder: string, specifier: string): string | null {
  if (specifier.startsWith('/')) return null;
  const parts = folder ? folder.split('/') : [];
  for (const part of specifier.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      if (parts.length === 0) return null;
      parts.pop();
    } else parts.push(part);
  }
  return parts.join('/');
}

/** The local names and exports of an import clause (`A`, `{ B, C as D }`, `A, { B }`); a namespace or type import gives none. */
function clauseBindings(clause: string): { local: string; exported: string; }[] | null {
  const match = /^(?:([A-Za-z_$][\w$]*)\s*(?:,\s*)?)?(?:\{([^}]*)\})?$/.exec(clause.trim());
  if (!match || (!match[1] && match[2] === undefined) || match[1] === 'type') return null;
  const bindings: { local: string; exported: string; }[] = [];
  if (match[1]) bindings.push({ local: match[1], exported: 'default' });
  for (const item of (match[2] ?? '').split(',')) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    const [exported, local = exported] = trimmed.split(/\s+as\s+/).map(part => part.trim());
    if (exported.startsWith('type ') || !IDENTIFIER.test(exported) || !IDENTIFIER.test(local)) continue;
    bindings.push({ local, exported });
  }
  return bindings;
}

/**
 * The component imports of a `.mdx` note: default, named and `as` imports of a relative `.tsx` or `.jsx` specifier, each resolved
 * against the note's folder. A specifier that leaves the repository root is an error entry. Import lines inside code are text.
 */
export function componentImports(source: string, notePath: string): ComponentImportEntry[] {
  const folder = notePath.includes('/') ? notePath.slice(0, notePath.lastIndexOf('/')) : '';
  const inCode = fencedCodeLines();
  const indentedCode = indentedCodeLines();
  const entries: ComponentImportEntry[] = [];
  for (const line of source.split('\n')) {
    if (inCode(line)) {
      indentedCode.interrupt();
      continue;
    }
    if (indentedCode.line(line)) continue;
    const match = IMPORT_LINE.exec(line);
    if (!match || !COMPONENT_SPECIFIER.test(match[3])) continue;
    const bindings = clauseBindings(match[1]);
    if (!bindings) continue;
    const specifier = match[3];
    const file = resolveSpecifier(folder, specifier);
    for (const binding of bindings) entries.push(file === null ? { ...binding, error: 'outside-repository', specifier } : { ...binding, file });
  }
  return entries;
}

/**
 * `body`, a part of the `.mdx` note `source` (a heading's section), with the note's component import lines before it, so its
 * component blocks name the files they name in the whole note; the rendering drops the lines again. Any other note's part is as it is.
 */
export function withComponentImports(source: string, body: string, notePath: string): string {
  if (!/\.mdx$/i.test(notePath)) return body;
  const inCode = fencedCodeLines();
  const indentedCode = indentedCodeLines();
  const lines: string[] = [];
  for (const line of source.split('\n')) {
    if (inCode(line)) {
      indentedCode.interrupt();
      continue;
    }
    if (indentedCode.line(line)) continue;
    const match = IMPORT_LINE.exec(line);
    if (match && COMPONENT_SPECIFIER.test(match[3]) && clauseBindings(match[1])) lines.push(line.replace(/\r$/, ''));
  }
  return lines.length ? `${lines.join('\n')}\n\n${body}` : body;
}
