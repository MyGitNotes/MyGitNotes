/**
 * npm packages in a component file. A bare specifier (`recharts`, `logic-atlas/ground`, `@scope/pkg/sub`) loads from esm.sh at the
 * version the nearest package.json gives it, read through the notebook-scoped route; a CSS import becomes a stylesheet the frame links.
 * Loaded lazily with the compiler.
 */
import { init, parse } from 'es-module-lexer';
import { FRAME_REACT_IMPORTS } from './protocol.js';
import type { ComponentSource } from './source.js';

/** Where esm.sh serves a package; React stays external, so the frame's one React serves the package too. */
const ESM_SH = 'https://esm.sh/';
const EXTERNAL = '?external=react,react-dom';
const DEPENDENCY_FIELDS = ['dependencies', 'peerDependencies', 'devDependencies'] as const;

/** Reads one package.json, by repository-relative path, through the notebook-scoped route. */
export type ReadPackageJson = (path: string) => Promise<ComponentSource>;

/** Why an npm import has no URL: no entry in the nearest package.json, no package.json up to where reading stopped, a version esm.sh cannot load, or a package.json that is not JSON. */
export type NpmFailure = { error: 'npm-missing'; package: string; packageJson: string; } | { error: 'npm-none'; package: string; searched: string[]; outside: boolean; } | { error: 'npm-spec'; package: string; spec: string; packageJson: string; } | { error: 'package-json'; packageJson: string; message: string; };

/** A component module ready for a frame: every import React or an `https://` URL, and the stylesheets its CSS imports name. */
export interface LinkedComponent {
  code: string;
  stylesheets: string[];
}

export type LinkResult = LinkedComponent | NpmFailure | { error: 'imports'; specifiers: string[]; };

const NAME_PART = /^[a-z0-9~-][\w.~-]*$/i;
const PATH_PART = /^[\w.@~+-]+$/;

/** The package name and subpath (`''` or `/…`) of a bare specifier; null for a relative path, a URL, `node:` or anything else npm cannot name. */
export function npmSpecifier(specifier: string): { name: string; subpath: string; } | null {
  const parts = specifier.split('/');
  const nameParts = parts[0]?.startsWith('@') ? 2 : 1;
  if (parts.length < nameParts) return null;
  const [scope, name] = nameParts === 2 ? [parts[0].slice(1), parts[1]] : ['', parts[0]];
  if ((nameParts === 2 && !NAME_PART.test(scope)) || !NAME_PART.test(name ?? '') || name.startsWith('.')) return null;
  const rest = parts.slice(nameParts);
  if (rest.some(part => part === '.' || part === '..' || !PATH_PART.test(part))) return null;
  return { name: parts.slice(0, nameParts).join('/'), subpath: rest.map(part => `/${part}`).join('') };
}

/** The package.json of each folder from `file`'s own up to the repository root, nearest first. */
export function packageJsonPaths(file: string): string[] {
  const folders = file.split('/').slice(0, -1);
  const paths: string[] = [];
  for (let depth = folders.length; depth >= 0; depth--) paths.push([...folders.slice(0, depth), 'package.json'].join('/'));
  return paths;
}

const isCss = (specifier: string) => /\.css(?:[?#].*)?$/i.test(specifier);

/** The package and version a dependency spec names on npm: an `npm:` alias names another package; a path, a link, a workspace or a git spec names none. */
function registrySpec(name: string, spec: string): { name: string; version: string; } | null {
  const alias = /^npm:((?:@[^/@]+\/)?[^/@]+)@(.+)$/.exec(spec);
  if (alias) return registrySpec(alias[1], alias[2]);
  if (!spec.trim() || /^[a-z+]+:/i.test(spec) || spec.includes('/')) return null;
  return { name, version: spec };
}

/** The dependency spec `json` gives `name`: `dependencies`, then `peerDependencies`, then `devDependencies`. */
function dependencySpec(json: unknown, name: string): string | undefined {
  for (const field of DEPENDENCY_FIELDS) {
    const map = (json as Record<string, unknown> | null)?.[field];
    const spec = map && typeof map === 'object' ? (map as Record<string, unknown>)[name] : undefined;
    if (typeof spec === 'string') return spec;
  }
  return undefined;
}

/**
 * The esm.sh URL of the bare `specifier` imported by the component `file`: the version comes from the nearest package.json that `read`
 * can read, walking up from the file's folder; one the notebook-scoped route refuses ends the walk. A range or tag passes through as
 * written. A stylesheet's URL is the raw file; a module's keeps React external.
 */
export async function resolveNpm(specifier: string, file: string, read: ReadPackageJson): Promise<{ url: string; } | NpmFailure> {
  const parsed = npmSpecifier(specifier);
  if (!parsed) return { error: 'npm-none', package: specifier, searched: [], outside: false };
  const searched: string[] = [];
  for (const packageJson of packageJsonPaths(file)) {
    const source = await read(packageJson);
    if ('error' in source) {
      if (source.error === 'outside-notebook') return { error: 'npm-none', package: parsed.name, searched, outside: true };
      searched.push(packageJson);
      if (source.error === 'unreadable') return { error: 'package-json', packageJson, message: source.message };
      continue;
    }
    let json: unknown;
    try {
      json = JSON.parse(source.content);
    } catch (error) {
      return { error: 'package-json', packageJson, message: error instanceof Error ? error.message : String(error) };
    }
    const spec = dependencySpec(json, parsed.name);
    if (spec === undefined) return { error: 'npm-missing', package: parsed.name, packageJson };
    const target = registrySpec(parsed.name, spec);
    if (!target) return { error: 'npm-spec', package: parsed.name, spec, packageJson };
    const version = encodeURIComponent(target.version).replace(/%5E/gi, '^');
    return { url: `${ESM_SH}${target.name}@${version}${parsed.subpath}${isCss(parsed.subpath) ? '' : EXTERNAL}` };
  }
  return { error: 'npm-none', package: parsed.name, searched, outside: false };
}

/**
 * `code`, a compiled component module of `file`, linked for a frame: each npm import points at its esm.sh URL, and each side-effect CSS
 * import, bare or by URL, leaves the module as a stylesheet. React's own imports and other `https://` URLs stay. A relative, `http:` or
 * `node:` import, or a CSS import with bindings, is the `imports` failure listing each; otherwise the first npm failure is the answer.
 * Each package.json is read once per link.
 */
export async function linkComponent(code: string, file: string, read: ReadPackageJson): Promise<LinkResult> {
  await init;
  const [imports] = parse(code);
  const reads = new Map<string, Promise<ComponentSource>>();
  const readOnce: ReadPackageJson = path => {
    let source = reads.get(path);
    if (!source) reads.set(path, source = read(path));
    return source;
  };
  const forbidden: string[] = [];
  const stylesheets: string[] = [];
  const edits: { from: number; to: number; text: string; }[] = [];
  let failure: NpmFailure | undefined;
  for (const entry of imports) {
    const specifier = entry.n;
    // `import.meta` (d -2) names no module; a dynamic import of a computed specifier (no `n`) is left to the frame's CSP.
    if (entry.d === -2 || specifier === undefined || FRAME_REACT_IMPORTS.includes(specifier)) continue;
    const url = specifier.startsWith('https://');
    if (!url && !npmSpecifier(specifier)) {
      forbidden.push(specifier);
      continue;
    }
    const dynamic = entry.d > -1;
    if (isCss(specifier)) {
      // Only `import 'x.css'` loads a stylesheet; a module cannot bind a stylesheet's exports.
      if (dynamic || !/^import\s*$/.test(code.slice(entry.ss, entry.s - 1))) {
        forbidden.push(specifier);
        continue;
      }
    }
    let target = specifier;
    if (!url) {
      const resolved = await resolveNpm(specifier, file, readOnce);
      if ('error' in resolved) {
        failure ??= resolved;
        continue;
      }
      target = resolved.url;
    }
    if (isCss(specifier)) {
      stylesheets.push(target);
      edits.push({ from: entry.ss, to: entry.se, text: '' });
    } else if (target !== specifier) edits.push({ from: entry.s, to: entry.e, text: dynamic ? JSON.stringify(target) : target });
  }
  if (forbidden.length) return { error: 'imports', specifiers: [...new Set(forbidden)] };
  if (failure) return failure;
  let linked = code;
  for (const edit of edits.sort((a, b) => b.from - a.from)) linked = linked.slice(0, edit.from) + edit.text + linked.slice(edit.to);
  return { code: linked, stylesheets: [...new Set(stylesheets)] };
}
