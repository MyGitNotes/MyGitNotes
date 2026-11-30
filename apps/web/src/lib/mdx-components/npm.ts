/**
 * npm packages in a component file. A bare specifier (`recharts`, `logic-atlas/ground`, `@scope/pkg/sub`) loads from esm.sh at the
 * version the nearest package.json gives it, from the component's folder up to the repository root, as the server reads it
 * (`/api/files/package-dependencies`, dependency maps only); a CSS import becomes a stylesheet the frame links. Loaded lazily with the
 * compiler.
 */
import { init, parse } from 'es-module-lexer';
import type { PackageJsonEntry } from '../files-api.js';
import { FRAME_REACT_IMPORTS } from './protocol.js';
import type { PackageDependencies } from './source.js';

export type { PackageJsonEntry };

/** Where esm.sh serves a package; React stays external, so the frame's one React serves the package too. */
const ESM_SH = 'https://esm.sh/';
const EXTERNAL = '?external=react,react-dom';
const DEPENDENCY_FIELDS = ['dependencies', 'peerDependencies', 'devDependencies'] as const;

/** Reads the package versions of the component being linked: the server's answer for its file. */
export type ReadDependencies = () => Promise<PackageDependencies>;

/** Why an npm import has no URL: no entry in the nearest package.json, no package.json up to the repository root, a version esm.sh cannot load, a nearest package.json that gave no maps, or no answer from the server. */
export type NpmFailure = { error: 'npm-missing'; package: string; packageJson: string; } | { error: 'npm-none'; package: string; searched: string[]; } | { error: 'npm-spec'; package: string; spec: string; packageJson: string; } | { error: 'package-json'; packageJson: string; } | { error: 'npm-read'; message: string; };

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

/**
 * The package and version a dependency spec names on npm: an `npm:` alias names another package, which must be a name `npmSpecifier`
 * reads with no subpath, so nothing but a package name reaches the URL; a path, a link, a workspace or a git spec names none.
 */
function registrySpec(name: string, spec: string): { name: string; version: string; } | null {
  let target = name, version = spec;
  const alias = /^npm:(@?[^@]+)@(.+)$/.exec(spec);
  if (alias) {
    const named = npmSpecifier(alias[1]);
    if (!named || named.subpath) return null;
    [target, version] = [named.name, alias[2]];
  }
  if (!version.trim() || /^[a-z+]+:/i.test(version) || version.includes('/')) return null;
  return { name: target, version };
}

/** The dependency spec `entry` gives `name`: `dependencies`, then `peerDependencies`, then `devDependencies`. */
function dependencySpec(entry: PackageJsonEntry, name: string): string | undefined {
  for (const field of DEPENDENCY_FIELDS) {
    const spec = (entry as Partial<Record<(typeof DEPENDENCY_FIELDS)[number], Record<string, unknown>>>)[field]?.[name];
    if (typeof spec === 'string') return spec;
  }
  return undefined;
}

/**
 * The esm.sh URL of the bare `specifier` imported by the component `file`, from `packages`, the package.json files the server found
 * above it: the nearest one decides, by its path, whatever order they come in. A range or tag passes through as written. A
 * stylesheet's URL is the raw file; a module's keeps React external.
 */
export function resolveNpm(specifier: string, file: string, packages: readonly PackageJsonEntry[]): { url: string; } | NpmFailure {
  const searched = packageJsonPaths(file);
  const parsed = npmSpecifier(specifier);
  if (!parsed) return { error: 'npm-none', package: specifier, searched };
  const nearest = searched.map(path => packages.find(entry => entry.path === path)).find(entry => entry !== undefined);
  if (!nearest) return { error: 'npm-none', package: parsed.name, searched };
  if ('error' in nearest) return { error: 'package-json', packageJson: nearest.path };
  const spec = dependencySpec(nearest, parsed.name);
  if (spec === undefined) return { error: 'npm-missing', package: parsed.name, packageJson: nearest.path };
  const target = registrySpec(parsed.name, spec);
  if (!target) return { error: 'npm-spec', package: parsed.name, spec, packageJson: nearest.path };
  const version = encodeURIComponent(target.version).replace(/%5E/gi, '^');
  return { url: `${ESM_SH}${target.name}@${version}${parsed.subpath}${isCss(parsed.subpath) ? '' : EXTERNAL}` };
}

/**
 * `code`, a compiled component module of `file`, linked for a frame: each npm import points at its esm.sh URL, and each side-effect CSS
 * import, bare or by URL, leaves the module as a stylesheet. React's own imports and other `https://` URLs stay. A relative, `http:` or
 * `node:` import, or a CSS import with bindings, is the `imports` failure listing each; otherwise the first npm failure is the answer.
 * The package versions are read once, and only when an npm package is imported.
 */
export async function linkComponent(code: string, file: string, read: ReadDependencies): Promise<LinkResult> {
  await init;
  const [imports] = parse(code);
  let answer: Promise<PackageDependencies> | undefined;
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
      const versions = await (answer ??= read());
      const resolved: { url: string; } | NpmFailure = 'error' in versions ? { error: 'npm-read', message: versions.message } : resolveNpm(specifier, file, versions.packages);
      if ('error' in resolved) {
        failure ??= resolved;
        continue;
      }
      target = resolved.url;
    }
    if (isCss(specifier)) {
      stylesheets.push(target);
      edits.push({ from: entry.ss, to: entry.se, text: '' });
    } else if (target !== specifier) {
      // The URL replaces the whole quoted specifier as a JSON string literal, so no character of it can end the string in the module.
      edits.push(dynamic ? { from: entry.s, to: entry.e, text: JSON.stringify(target) } : { from: entry.s - 1, to: entry.e + 1, text: JSON.stringify(target) });
    }
  }
  if (forbidden.length) return { error: 'imports', specifiers: [...new Set(forbidden)] };
  if (failure) return failure;
  let linked = code;
  for (const edit of edits.sort((a, b) => b.from - a.from)) linked = linked.slice(0, edit.from) + edit.text + linked.slice(edit.to);
  return { code: linked, stylesheets: [...new Set(stylesheets)] };
}
