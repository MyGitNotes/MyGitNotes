export type WorkspaceLink = { kind: 'external'; url: string; } | { kind: 'anchor'; anchor: string; } | { kind: 'path'; path: string; anchor: string; } | { kind: 'route'; url: string; } | { kind: 'asset-hash'; hash: string; };

/** What a note link needs of a notebook: where it sits and the aliases its links are read through. */
export type LinkNotebook = Pick<NotebookConfig, 'id' | 'root' | 'pathAliases'>;

const encodeLinkSegment = (part: string) => encodeURIComponent(part).replace(/[!'()*]/g, value => '%' + value.charCodeAt(0).toString(16).toUpperCase());

function relativeNoteLinkHref(sourcePath: string, targetPath: string): string {
  const source = sourcePath.split('/').slice(0, -1), target = targetPath.split('/');
  while (source.length && target.length && source[0] === target[0]) {
    source.shift();
    target.shift();
  }
  return [...source.map(() => '..'), ...target.map(encodeLinkSegment)].join('/');
}

/** The site path aliases of a notebook: a pattern that is a site path (`/posts/*`) mapping onto its root or a folder above it. */
function siteAliasPrefixes(notebook: Pick<NotebookConfig, 'root' | 'pathAliases'>): { site: string; target: string; }[] {
  return Object.entries(notebook.pathAliases ?? {}).flatMap(([pattern, target]) => {
    if (!pattern.startsWith('/') || !pattern.endsWith('/*')) return [];
    const folder = target.replace(/\/\*$/, '').replace(/\/$/, '');
    return target.includes('*') && !target.endsWith('/*') || folder && notebook.root !== folder && !notebook.root.startsWith(`${folder}/`) ? [] : [{ site: pattern.slice(0, -2), target: folder }];
  });
}

/**
 * The site URL prefix a notebook is published under: of its site path aliases, the one with the shortest pattern, so `/posts/*`
 * rather than `/posts/private/*` or `/en/posts/*`. None when it has none, or when two share that shortest length.
 */
export function notebookSitePrefix(notebook: Pick<NotebookConfig, 'root' | 'pathAliases'>): { site: string; target: string; } | undefined {
  const prefixes = siteAliasPrefixes(notebook);
  const shortest = Math.min(...prefixes.map(prefix => prefix.site.length));
  const found = prefixes.filter(prefix => prefix.site.length === shortest);
  return found.length === 1 ? found[0] : undefined;
}

/**
 * The site URL a note of a notebook published as a site is reached at (`notebookSitePrefix`), as the site builds it: its path under
 * the alias target, each folder by its `folderSlug` and the file name without `.md`/`.mdx` by its `siteSlug` (none for `index`), with
 * a trailing slash. None when the notebook has no site prefix, the note is not Markdown, is an outline (an app document the site
 * does not publish as a page) or lies under a folder whose name starts with `_` (which the site does not publish), or the URL would
 * not resolve back to the note's slugged path through the notebook's aliases (an alias listed earlier catches it). `prefix` is one
 * of the notebook's site aliases to write it under instead.
 */
function noteSiteUrl(targetPath: string, notebook: LinkNotebook, prefix = notebookSitePrefix(notebook)): string | undefined {
  if (!prefix || !/\.mdx?$/i.test(targetPath) || isOutlinePath(targetPath) || prefix.target && !targetPath.startsWith(`${prefix.target}/`)) return undefined;
  const parts = targetPath.slice(prefix.target ? prefix.target.length + 1 : 0).replace(/\.mdx?$/i, '').split('/');
  // The site publishes no note under a folder whose name starts with `_`.
  if (parts.slice(0, -1).some(part => part.startsWith('_'))) return undefined;
  const name = parts.pop()!;
  const page = [...parts.map(folderSlug), ...(name === 'index' ? [] : [siteSlug(name)])];
  if (page.some(part => !part)) return undefined;
  const url = `${prefix.site}/${page.length ? `${page.map(encodeLinkSegment).join('/')}/` : ''}`;
  // An alias listed earlier may catch the URL and read it as another path.
  const back = resolveRelativeWorkspaceHref(url, targetPath, notebook.pathAliases);
  return back?.kind === 'path' && back.path === [prefix.target, ...page].filter(Boolean).join('/') ? url : undefined;
}

/**
 * The href a link from one note to another is written with. Within a notebook published as a site (`notebookSitePrefix`) it is the
 * target's site URL, as the site's own links are, since the site does not rewrite relative file links; otherwise the relative path.
 * `notebooks` are the browser registry's when omitted.
 */
export function noteLinkHref(sourcePath: string, targetPath: string, notebooks: readonly LinkNotebook[] = workspaceNotebooksRegistry): string {
  const notebook = notebookOfPath(sourcePath, notebooks);
  const site = notebook && notebookOfPath(targetPath, notebooks) === notebook ? noteSiteUrl(targetPath, notebook) : undefined;
  return site ?? relativeNoteLinkHref(sourcePath, targetPath);
}

/**
 * The href a site URL (`href`, written in `sourceFile`) takes once the note it names has moved to `moved` and its own note to
 * `newFile`: the moved note's URL under the same site alias the href was written under (`/en/posts/…` stays `/en/posts/…`), with
 * its query and fragment, when that URL resolves back to the moved note from `newFile`. None when it does not, or `href` is under
 * no site alias of `sourceFile`'s notebook; the caller keeps `href` then.
 */
export function relocatedSiteHref(href: string, sourceFile: string, newFile: string, moved: string, notebooks: readonly LinkNotebook[]): string | undefined {
  const notebook = notebookOfPath(sourceFile, notebooks);
  const [, path, rest] = /^([^?#]*)(.*)$/.exec(href)!;
  const prefix = notebook && siteAliasPrefixes(notebook).find(candidate => path.startsWith(`${candidate.site}/`));
  const url = prefix && noteSiteUrl(moved, notebook, prefix);
  if (!url) return undefined;
  // Read from `newFile`, the URL must lead where it leads in the notebook it was built for.
  const back = resolveRelativeWorkspaceHref(url, newFile, notebookOfPath(newFile, notebooks)?.pathAliases);
  const built = resolveRelativeWorkspaceHref(url, moved, notebook.pathAliases);
  return back?.kind === 'path' && built?.kind === 'path' && back.path === built.path ? url + rest : undefined;
}

/** The web app route of a note, relative to the app origin. */
export function noteWebPath(notebookId: string, relativePath: string): string {
  return `/notebooks/${encodeURIComponent(notebookId)}/notes/${relativePath.split('/').map(encodeURIComponent).join('/')}`;
}

/**
 * Why a link will not work once its notebook is published as a site: its target's status is not published, the target is not on
 * the site, the link is written as a MyGitNotes app address (`/notebooks/…`), which the site does not serve, or as a relative file
 * link (`../x.md`), which the site does not convert.
 */
export type PublishedLinkProblem = { kind: 'status'; status: string; } | { kind: 'notebook'; } | { kind: 'app-route'; } | { kind: 'relative'; };

/** Whether a notebook is published as a site: it has site path aliases (`/posts/*` onto its root or a folder above it). */
function publishedAsSite(source: Pick<NotebookConfig, 'root' | 'pathAliases'> | undefined): source is Pick<NotebookConfig, 'root' | 'pathAliases'> {
  return Boolean(source && siteAliasPrefixes(source).length);
}

/**
 * Whether the way a link of a note of `source` is written breaks it once `source` is published as a site (`publishedAsSite`),
 * whatever it names: a link resolved (`resolveWorkspaceHref`) to an app route is an address only the app serves, and a path written
 * as `href` relative to its note (`../x.md`) is a file the site does not convert to a URL, unless it is an outline, which the site
 * publishes no page for.
 */
export function publishedHrefProblem(source: Pick<NotebookConfig, 'root' | 'pathAliases'> | undefined, link: WorkspaceLink, href: string): PublishedLinkProblem | undefined {
  if (!publishedAsSite(source)) return undefined;
  if (link.kind === 'route') return { kind: 'app-route' };
  return link.kind === 'path' && !isOutlinePath(link.path) && !/^(?:[a-z][a-z\d+.-]*:|\/|#)/i.test(href.trim()) ? { kind: 'relative' } : undefined;
}

/**
 * Whether a link from a note of `source` to a note of `target` with `status` breaks once `source` is published as a site
 * (`publishedAsSite`): a target in another notebook is not on the site, and, where `source` lists `published_statuses`, a target
 * whose status is not listed is not published.
 */
export function publishedLinkProblem(source: Pick<NotebookConfig, 'id' | 'root' | 'pathAliases' | 'published_statuses'> | undefined, target: Pick<NotebookConfig, 'id'> | undefined, status: string | null | undefined): PublishedLinkProblem | undefined {
  if (!publishedAsSite(source)) return undefined;
  if (target?.id !== source.id) return { kind: 'notebook' };
  if (!source.published_statuses) return undefined;
  const name = status?.trim() ?? '';
  return source.published_statuses.includes(name) ? undefined : { kind: 'status', status: name };
}

export function noteMarkdownLink(sourcePath: string, targetPath: string, title: string, notebooks?: readonly LinkNotebook[]): string {
  return `[${title.replace(/[\\[\]]/g, '\\$&').replace(/[\r\n]+/g, ' ')}](${noteLinkHref(sourcePath, targetPath, notebooks)})`;
}

export function headingSlug(text: string): string {
  return text.replace(/^#{1,6}\s*/, '').replace(/[*_`]/g, '').trim().toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s+/g, '-');
}

import type { NotebookConfig } from './types.js';
import { isOutlinePath } from './outline.js';
import { folderSlug } from './site-slug.js';

/**
 * The paths a path link may name a note by, in the order they are tried: the path itself, then, unless it already names a Markdown or
 * MDX note, its `.md` and `.mdx` files and its folder's `index.md` and `index.mdx`. A site URL (`/posts/a/b/`) and a dotted name (a
 * date such as `2024.01.15`, `foo.v2`) both reach their note that way.
 */
export function noteLinkCandidates(path: string): string[] {
  const name = path.slice(path.lastIndexOf('/') + 1);
  if (!name || /\.mdx?$/i.test(name)) return [path];
  return [path, `${path}.md`, `${path}.mdx`, `${path}/index.md`, `${path}/index.mdx`];
}

/**
 * The slug a static-site generator publishes a file name under, by github-slugger 2.0.0's rule (Astro's content entry ids):
 * lowercase, without characters other than alphabetic ones (letters, and symbols such as circled letters), marks, decimal digits,
 * connector punctuation (`_`), `-` and spaces, each space a `-`. Other numbers, such as superscripts (`²`), are dropped.
 */
export function siteSlug(name: string): string {
  return name.toLowerCase().replace(/[^\p{Alphabetic}\p{M}\p{Nd}\p{Pc} -]/gu, '').replace(/ /g, '-');
}

/**
 * The folder whose notes a path link may name by their site slug (`/posts/a/9meta-ground/` for `9.meta-ground.md`): its parent, when
 * its last segment could be a slug (no dot, as a slug has none); else none.
 */
export function noteLinkSlugFolder(path: string): string | undefined {
  const slash = path.lastIndexOf('/');
  const name = path.slice(slash + 1);
  return slash > 0 && name && !name.includes('.') ? path.slice(0, slash) : undefined;
}

/** The folders of a repository by their parent (`''` for the top), each by its name: what `slugFolderPath` walks. */
export type FolderTree = ReadonlyMap<string, readonly string[]>;

/** The `FolderTree` of repository folder paths, with every folder above them. */
export function folderTree(folders: Iterable<string>): FolderTree {
  const tree = new Map<string, Set<string>>();
  for (const folder of folders) {
    const parts = folder.split('/').filter(Boolean);
    parts.forEach((name, index) => {
      const parent = parts.slice(0, index).join('/');
      const names = tree.get(parent) ?? new Set<string>();
      names.add(name);
      tree.set(parent, names);
    });
  }
  return new Map([...tree].map(([parent, names]) => [parent, [...names]]));
}

/**
 * The real folder a site URL's folder path names, as the site slugs each folder name too (`trpg/GM` is served as `trpg/gm`, by
 * `folderSlug`): segment by segment, the folder of that exact name, else the one folder whose name slugs to the segment. None when a
 * segment has no such folder or several.
 */
export function slugFolderPath(folder: string, tree: FolderTree): string | undefined {
  let current = '';
  for (const segment of folder.split('/')) {
    const names = tree.get(current) ?? [];
    const slugged = names.filter(name => folderSlug(name) === segment);
    const name = names.includes(segment) ? segment : slugged.length === 1 ? slugged[0] : undefined;
    if (name === undefined) return undefined;
    current = current ? `${current}/${name}` : name;
  }
  return current;
}

/**
 * The real paths a path link may name its note through when its folders are slugged (`slugFolderPath`): its last segment in its
 * folder's real folder, and the path itself as a real folder (for its `index` note). Only those that differ from the link's path.
 */
function slugFolderPaths(path: string, tree: FolderTree): { file?: string; folder?: string; } {
  const slash = path.lastIndexOf('/');
  const dir = slash > 0 ? slugFolderPath(path.slice(0, slash), tree) : undefined;
  const file = dir === undefined ? undefined : `${dir}${path.slice(slash)}`;
  const folder = slugFolderPath(path, tree);
  return { ...(file !== undefined && file !== path ? { file } : {}), ...(folder !== undefined && folder !== path ? { folder } : {}) };
}

/**
 * The folders whose listing may hold the note a path link names by slugs: its last segment's folder, read through its real folder
 * (`slugFolderPath`) when `tree` is given and has it, and the path itself as a real folder when that differs. None when the link's
 * last segment could not be a slug and no folder of it is slugged.
 */
export function noteLinkListedFolders(path: string, tree?: FolderTree): string[] {
  const mapped = tree ? slugFolderPaths(path, tree) : {};
  const named = noteLinkSlugFolder(mapped.file ?? path);
  const folders = named !== undefined ? [named] : mapped.file !== undefined ? [mapped.file.slice(0, mapped.file.lastIndexOf('/'))] : [];
  return mapped.folder !== undefined ? [...folders, mapped.folder] : folders;
}

/**
 * The note a path link names: the first of its `noteLinkCandidates` that `isNote` accepts; failing that, given the repository's
 * `folders`, the same in the real folders its slugged folder names stand for (`slugFolderPath`); failing that, the one note of its
 * (real) `noteLinkSlugFolder` (as `folderNotes` lists it) whose file name, without `.md`/`.mdx`, slugs to the link's last segment.
 * `folderNotes` is given that slug too, so it may list only the notes it indexes under it.
 */
export function resolveNoteLinkPath(path: string, isNote: (candidate: string) => boolean, folderNotes?: (folder: string, slug: string) => Iterable<string>, folders?: FolderTree): string | undefined {
  const exact = noteLinkCandidates(path).find(isNote);
  if (exact !== undefined) return exact;
  const mapped = folders ? slugFolderPaths(path, folders) : {};
  const real = mapped.file ?? path;
  const named = (mapped.file === undefined ? [] : noteLinkCandidates(mapped.file)).concat(mapped.folder === undefined ? [] : [`${mapped.folder}/index.md`, `${mapped.folder}/index.mdx`]).find(isNote);
  if (named !== undefined || !folderNotes) return named;
  const folder = noteLinkSlugFolder(real);
  if (folder === undefined) return undefined;
  const slug = real.slice(folder.length + 1);
  const found = new Set<string>();
  for (const note of folderNotes(folder, slug)) {
    const match = note.slice(folder.length + 1).match(/^([^/]+)\.mdx?$/i);
    if (note.startsWith(`${folder}/`) && match && siteSlug(match[1]) === slug) found.add(note);
  }
  return found.size === 1 ? [...found][0] : undefined;
}

let workspaceNotebooksRegistry: NotebookConfig[] = [];

/** The notebook whose root holds a path; the longest root wins, as nested roots allow. */
export function notebookOfPath<T extends Pick<NotebookConfig, 'root'>>(file: string, notebooks: readonly T[]): T | undefined {
  return [...notebooks].sort((a, b) => b.root.length - a.root.length).find(notebook => file === notebook.root || file.startsWith(`${notebook.root}/`));
}

export function setWorkspaceNotebooks(notebooks: NotebookConfig[]): void {
  workspaceNotebooksRegistry = notebooks;
}

export function getWorkspaceNotebooks(): NotebookConfig[] {
  return workspaceNotebooksRegistry;
}

export function resolveWorkspaceHref(value: string, sourcePath: string, aliasesOrNotebooks?: Record<string, string> | NotebookConfig[], currentOrigin?: string): WorkspaceLink | null {
  const href = value.trim();
  /* eslint-disable no-control-regex -- Reject control characters in persisted paths, identifiers or filenames. */
  if (!href || /[\\\x00-\x1f\x7f]/.test(href)) return null;
  /* eslint-enable no-control-regex */
  try {
    if (/^(https?:|mailto:)/i.test(href) || href.startsWith('//')) {
      const url = new URL(href.startsWith('//') ? `https:${href}` : href);
      if (url.username || url.password) return null;
      if (currentOrigin && url.origin === currentOrigin) {
        // The stripped pathname can itself start with `//`; resolve it as a path directly
        // instead of re-running the protocol/`//` check, which would reinterpret it as
        // protocol-relative and hand navigation to whatever host follows the `//`.
        return resolveRelativeWorkspaceHref(`${url.pathname}${url.search}${url.hash}`, sourcePath, aliasesOrNotebooks);
      }
      return { kind: 'external', url: url.href };
    }
    return resolveRelativeWorkspaceHref(href, sourcePath, aliasesOrNotebooks);
  } catch {
    return null;
  }
}

function resolveRelativeWorkspaceHref(href: string, sourcePath: string, aliasesOrNotebooks?: Record<string, string> | NotebookConfig[]): WorkspaceLink | null {
  try {
    if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return null;
    if (href.startsWith('#')) return { kind: 'anchor', anchor: decodeURIComponent(href.slice(1)) };
    if (/^\/(?:notebooks\/|notes(?:[?#]|$)|assets(?:[?#]|$)|screen(?:[?#]|$)|graph(?:[?#]|$)|boards(?:[?#]|$))/.test(href)) {
      return { kind: 'route', url: href };
    }
    const hashed = href.match(/^\/raw-assets\/by-hash\/([a-f0-9]{40})$/);
    if (hashed) return { kind: 'asset-hash', hash: hashed[1] };
    const [withoutHash, hash = ''] = href.split('#', 2);
    let raw = withoutHash.split('?', 1)[0].replace(/^\/raw-assets\//, '/');

    // Path alias resolution (e.g. from tsconfig compilerOptions.paths)
    let isAliased = false;
    let aliases: Record<string, string> | undefined;
    if (aliasesOrNotebooks && !Array.isArray(aliasesOrNotebooks)) {
      aliases = aliasesOrNotebooks;
    } else {
      const nbs = Array.isArray(aliasesOrNotebooks) ? aliasesOrNotebooks : workspaceNotebooksRegistry;
      const matchedNb = [...nbs].sort((a, b) => b.root.length - a.root.length).find(nb => sourcePath === nb.root || sourcePath.startsWith(`${nb.root}/`));
      aliases = matchedNb?.pathAliases;
    }

    if (aliases) {
      for (const [pattern, target] of Object.entries(aliases)) {
        if (pattern.endsWith('/*') && target.endsWith('/*')) {
          const prefix = pattern.slice(0, -2);
          if (raw.startsWith(prefix + '/')) {
            const suffix = raw.slice(prefix.length + 1);
            const targetPrefix = target.slice(0, -2);
            raw = targetPrefix ? `${targetPrefix}/${suffix}` : suffix;
            isAliased = true;
            break;
          }
        } else if (pattern.endsWith('/*')) {
          const prefix = pattern.slice(0, -2);
          if (raw.startsWith(prefix + '/')) {
            const suffix = raw.slice(prefix.length + 1);
            const targetPrefix = target.replace(/\/$/, '');
            raw = targetPrefix ? `${targetPrefix}/${suffix}` : suffix;
            isAliased = true;
            break;
          }
        } else if (raw === pattern) {
          raw = target;
          isAliased = true;
          break;
        }
      }
    }

    const absolute = isAliased || raw.startsWith('/') || raw.startsWith('notes/');
    const stack = absolute ? [] : sourcePath.split('/').slice(0, -1);
    for (const encoded of raw.replace(/^\//, '').split('/')) {
      const part = decodeURIComponent(encoded);
      /* eslint-disable no-control-regex -- Reject control characters in persisted paths, identifiers or filenames. */
      if (/[/\\\x00-\x1f\x7f]/.test(part)) return null;
      /* eslint-enable no-control-regex */
      if (!part || part === '.') continue;
      if (part === '..') {
        if (!stack.length) return null;
        stack.pop();
      } else {
        stack.push(part);
      }
    }
    return stack.length ? { kind: 'path', path: stack.join('/'), anchor: decodeURIComponent(hash) } : null;
  } catch {
    return null;
  }
}
