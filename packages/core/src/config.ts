import YAML from 'yaml';
import path from 'node:path';
import fs from 'node:fs';
import { NotebookConfig, NotebookDefaultSort, NotebookMetadataField, NotebookStatus, NoteTemplate, StatusColorName, StatusLabel, WorkspaceConfig } from './types.js';
import { configuredNoteStatuses, STATUS_COLOR_NAMES } from './note-status.js';
import { isSortField } from './note-sort.js';
import { normalizePreferences } from './workspace-preferences.js';
import { NOTEBOOK_ID_PATTERN } from './notebook-key.js';
import { EXCLUDE_LIMIT, excludeGlobError, excludeListError } from './notebook-exclude.js';

export const WORKSPACE_CONFIG_FILENAME = '.mygitnotes.yaml';
export const LEGACY_WORKSPACE_CONFIG_FILENAME = '.github-notes.yaml';
/**
 * The workspace manifest schema this Core reads and writes. Version 2 added notebook `source`; version 3 replaced the
 * Screen file with compilation files; version 4 removes `source`, since each repository's own manifest names its notebooks.
 */
export const SUPPORTED_SCHEMA_VERSION = 4;

/** Returns whichever manifest filename exists in `dir` (new name preferred), or null if neither does. */
function existingConfigFilename(dir: string): string | null {
  if (fs.existsSync(path.join(dir, WORKSPACE_CONFIG_FILENAME))) return WORKSPACE_CONFIG_FILENAME;
  if (fs.existsSync(path.join(dir, LEGACY_WORKSPACE_CONFIG_FILENAME))) return LEGACY_WORKSPACE_CONFIG_FILENAME;
  return null;
}

export class ConfigValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigValidationError';
  }
}

/** Reads a notebook's `default_sort`: a `field` (built-in, or `metadata.<key>`) and an `order` (`asc` or `desc`, default `desc`). */
function validateDefaultSort(notebookId: string, raw: unknown): NotebookDefaultSort {
  const shape = `Notebook '${notebookId}' default_sort must be { field, order } with field updated, created, title, status or metadata.<key> and order asc or desc`;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new ConfigValidationError(shape);
  const sort = raw as Record<string, unknown>;
  const unknown = Object.keys(sort).find(key => key !== 'field' && key !== 'order');
  if (unknown !== undefined) throw new ConfigValidationError(`Notebook '${notebookId}' default_sort has an unknown key '${unknown}'`);
  if (!isSortField(sort.field)) throw new ConfigValidationError(`${shape}: field '${String(sort.field)}'`);
  if (sort.order !== undefined && sort.order !== 'asc' && sort.order !== 'desc') throw new ConfigValidationError(`${shape}: order '${String(sort.order)}'`);
  return { field: sort.field, order: sort.order ?? 'desc' };
}

/**
 * A notebook that still names the repository serving it by `source`, which schema 4 removed: each repository's own
 * manifest names its notebooks now. The manifest's repository is unavailable until `pnpm convert-sources` moves the
 * notebook into the manifest of the repository it names.
 */
export class NotebookSourceError extends ConfigValidationError {
  constructor(readonly notebookId: string, repository = 'this repository') {
    super(`Notebook ${notebookId} uses source, which schema 4 removed. Run pnpm convert-sources in ${repository}.`);
    this.name = 'NotebookSourceError';
  }
}

/** Validates an `exclude` list, written at the workspace or on a notebook; `owner` names where, for the message. */
function validateExclude(owner: string, raw: unknown): string[] {
  if (!Array.isArray(raw)) throw new ConfigValidationError(`${owner} exclude must be a list of globs`);
  if (raw.length > EXCLUDE_LIMIT) throw new ConfigValidationError(`${owner} exclude holds more than ${EXCLUDE_LIMIT} globs`);
  const globs = raw.map(entry => {
    if (typeof entry !== 'string') throw new ConfigValidationError(`${owner} exclude must be a list of globs; ${JSON.stringify(entry)} is not a string`);
    const problem = excludeGlobError(entry);
    if (problem !== undefined) throw new ConfigValidationError(`${owner} exclude glob '${entry}' is invalid: ${problem}`);
    return entry;
  });
  const problem = excludeListError(globs);
  if (problem !== undefined) throw new ConfigValidationError(`${owner} exclude is too large: ${problem}`);
  return globs;
}

/** `files.hide_dotfiles` no longer does anything; a manifest that sets it keeps it, so a save writes it back unchanged. */
function obsoleteFiles(files: unknown): Pick<WorkspaceConfig, 'files'> {
  return files && typeof files === 'object' && 'hide_dotfiles' in files ? { files: { hide_dotfiles: Boolean(files.hide_dotfiles) } } : {};
}

const isStatusName = (value: unknown): value is string => typeof value === 'string' && Boolean(value.trim()) && value === value.trim();

/** A BCP-47-like language tag with no surrounding whitespace, such as `en` or `zh-TW`. */
const LANGUAGE_TAG = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

const isLabelText = (value: unknown): value is string => typeof value === 'string' && Boolean(value.trim());

/** A label is one nonblank string, or a nonempty map from a language tag to a nonblank string. */
function isStatusLabel(value: unknown): value is StatusLabel {
  if (isLabelText(value)) return true;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const entries = Object.entries(value);
  return entries.length > 0 && entries.every(([language, text]) => LANGUAGE_TAG.test(language) && isLabelText(text));
}

/** Validates a notebook's `statuses`: names, or `{ name, color, label }` with a palette colour name and a display label; entries keep the form they were written in. */
function validateStatuses(notebookId: string, statuses: unknown): NotebookStatus[] {
  const shape = `Notebook '${notebookId}' statuses must be an array of distinct names (nonblank strings without surrounding whitespace) or objects with a name, an optional color and an optional label`;
  if (!Array.isArray(statuses)) throw new ConfigValidationError(shape);
  const validated = statuses.map((entry): NotebookStatus => {
    if (isStatusName(entry)) return entry;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry) || !isStatusName((entry as { name?: unknown; }).name)) throw new ConfigValidationError(shape);
    const { name, color, label, ...rest } = entry as { name: string; color?: unknown; label?: unknown; };
    const unknownKey = Object.keys(rest)[0];
    if (unknownKey !== undefined) throw new ConfigValidationError(`Notebook '${notebookId}' status '${name}' has an unknown key '${unknownKey}'; an entry takes only name, color and label`);
    if ('label' in entry && !isStatusLabel(label)) {
      throw new ConfigValidationError(`Notebook '${notebookId}' status '${name}' has an invalid label ${JSON.stringify(label)}; use a nonblank string, or a map of language tag (such as en or zh-TW, no surrounding spaces) to nonblank string such as { en: In progress, zh-TW: 進行中 }`);
    }
    if ('color' in entry && (typeof color !== 'string' || !(STATUS_COLOR_NAMES as readonly string[]).includes(color))) {
      throw new ConfigValidationError(`Notebook '${notebookId}' status '${name}' has an unknown color ${JSON.stringify(color)}; use one of ${STATUS_COLOR_NAMES.join(', ')}`);
    }
    return { name, ...('color' in entry ? { color: color as StatusColorName } : {}), ...('label' in entry ? { label: label as StatusLabel } : {}) };
  });
  if (new Set(validated.map(entry => typeof entry === 'string' ? entry : entry.name)).size !== validated.length) throw new ConfigValidationError(shape);
  return validated;
}

/** Validates a notebook's `published_statuses`: distinct names, each one of its `statuses` (the defaults when it lists none). */
function validatePublishedStatuses(notebookId: string, published: unknown, statuses: NotebookStatus[] | undefined): string[] {
  const names = configuredNoteStatuses({ statuses });
  if (!Array.isArray(published) || published.some(name => typeof name !== 'string') || new Set(published).size !== published.length) {
    throw new ConfigValidationError(`Notebook '${notebookId}' published_statuses must be an array of distinct status names`);
  }
  const unknown = published.find(name => !names.includes(name));
  if (unknown !== undefined) throw new ConfigValidationError(`Notebook '${notebookId}' published_statuses names '${unknown}', which is not one of its statuses: ${names.join(', ')}`);
  return published;
}

/** A Lucide icon name as Lucide spells it in kebab-case (`dice-5`) or PascalCase (`Dice5`): letters and digits, words joined by single hyphens. */
const ICON_NAME = /^[A-Za-z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)*$/;
const ICON_NAME_MAX_LENGTH = 64;

/** Validates a notebook's mark: `icon` names a Lucide icon, `color` is a palette name; each is optional. */
function validateMark(notebookId: string, item: Record<string, unknown>): Pick<NotebookConfig, 'icon' | 'color'> {
  const { icon, color } = item;
  if ('icon' in item && (typeof icon !== 'string' || icon.length > ICON_NAME_MAX_LENGTH || !ICON_NAME.test(icon))) {
    throw new ConfigValidationError(`Notebook '${notebookId}' has an invalid icon ${JSON.stringify(icon)}; use a Lucide icon name such as dice-5 or book-open`);
  }
  if ('color' in item && (typeof color !== 'string' || !(STATUS_COLOR_NAMES as readonly string[]).includes(color))) {
    throw new ConfigValidationError(`Notebook '${notebookId}' has an unknown color ${JSON.stringify(color)}; use one of ${STATUS_COLOR_NAMES.join(', ')}`);
  }
  return { ...('icon' in item ? { icon: icon as string } : {}), ...('color' in item ? { color: color as StatusColorName } : {}) };
}

/**
 * Validates a parsed WorkspaceConfig object according to project invariants.
 */
export function validateWorkspaceConfig(config: unknown): WorkspaceConfig {
  if (!config || typeof config !== 'object') {
    throw new ConfigValidationError('Configuration must be an object');
  }

  const raw = config as Record<string, unknown>;

  if (typeof raw.schema_version !== 'number' || raw.schema_version < 1) {
    throw new ConfigValidationError('schema_version must be a positive integer');
  }
  if (raw.schema_version > SUPPORTED_SCHEMA_VERSION) {
    throw new ConfigValidationError(`schema_version ${raw.schema_version} requires a newer Core than this one (${SUPPORTED_SCHEMA_VERSION}). Update Core with \`pnpm update-core\`.`);
  }

  if (!raw.workspace || typeof raw.workspace !== 'object') {
    throw new ConfigValidationError('Missing or invalid workspace block');
  }

  const ws = raw.workspace as Record<string, unknown>;
  if (typeof ws.title !== 'string' || !ws.title.trim()) {
    throw new ConfigValidationError('workspace.title is required');
  }
  if (typeof ws.default_notebook !== 'string' || !ws.default_notebook.trim()) {
    throw new ConfigValidationError('workspace.default_notebook is required');
  }

  if (!Array.isArray(raw.notebooks) || raw.notebooks.length === 0) {
    throw new ConfigValidationError('notebooks must be a non-empty array');
  }

  const workspaceExclude = raw.exclude === undefined ? undefined : validateExclude('Workspace', raw.exclude);
  const notebookIds = new Set<string>();
  const notebookRoots: string[] = [];

  const validatedNotebooks: NotebookConfig[] = [];

  for (const nb of raw.notebooks) {
    if (!nb || typeof nb !== 'object') {
      throw new ConfigValidationError('Each notebook entry must be an object');
    }
    const item = nb as Record<string, unknown>;

    // Validate notebook id: slug format
    if (typeof item.id !== 'string' || !NOTEBOOK_ID_PATTERN.test(item.id)) {
      throw new ConfigValidationError(`Notebook ID '${item.id}' must be an alphanumeric/slug string without special characters`);
    }
    if (notebookIds.has(item.id)) {
      throw new ConfigValidationError(`Duplicate notebook ID detected: '${item.id}'`);
    }
    notebookIds.add(item.id);
    if (item.source !== undefined) throw new NotebookSourceError(item.id);

    // Validate title: allow Unicode
    if (typeof item.title !== 'string' || !item.title.trim()) {
      throw new ConfigValidationError(`Notebook '${item.id}' must have a title`);
    }

    // Validate root: must be relative, inside repo, non-overlapping
    if (typeof item.root !== 'string' || !item.root.trim()) {
      throw new ConfigValidationError(`Notebook '${item.id}' must have a root directory`);
    }
    const normalizedRoot = path.posix.normalize(item.root.replace(/\\/g, '/'));
    if (path.isAbsolute(normalizedRoot) || normalizedRoot.startsWith('..') || normalizedRoot === '.') {
      throw new ConfigValidationError(`Notebook '${item.id}' root must be a relative subdirectory inside the repository: '${item.root}'`);
    }

    for (const existingRoot of notebookRoots) {
      const relA = path.posix.relative(existingRoot, normalizedRoot);
      const relB = path.posix.relative(normalizedRoot, existingRoot);
      if (!relA.startsWith('..') || !relB.startsWith('..')) {
        throw new ConfigValidationError(`Notebook roots overlap: '${existingRoot}' and '${normalizedRoot}'`);
      }
    }
    notebookRoots.push(normalizedRoot);

    const assetPath = typeof item.assets === 'string' ? item.assets.replace(/\\/g, '/') : 'assets';
    if (!assetPath || assetPath.startsWith('/') || assetPath.split('/').some(p => p === '..' || p === '.' || !p) || /^[A-Za-z]:/.test(assetPath)) {
      throw new ConfigValidationError(`Notebook '${item.id}' assets must be a relative directory within its notebook`);
    }

    let validatedStatuses: NotebookStatus[] | undefined;
    if (item.statuses !== undefined) {
      validatedStatuses = validateStatuses(item.id as string, item.statuses);
    }

    const validatedPublished = item.published_statuses === undefined ? undefined : validatePublishedStatuses(item.id as string, item.published_statuses, validatedStatuses);
    const validatedDefaultSort = item.default_sort === undefined ? undefined : validateDefaultSort(item.id, item.default_sort);
    const mark = validateMark(item.id, item);

    let validatedTemplates: NoteTemplate[] | undefined;
    if (item.templates !== undefined) {
      if (!Array.isArray(item.templates)) {
        throw new ConfigValidationError(`Notebook '${item.id}' templates must be an array`);
      }
      const templateIds = new Set<string>();
      validatedTemplates = item.templates.map((raw) => {
        if (!raw || typeof raw !== 'object') {
          throw new ConfigValidationError(`Notebook '${item.id}' has an invalid template entry`);
        }
        const tpl = raw as Record<string, unknown>;
        if (typeof tpl.id !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(tpl.id)) {
          throw new ConfigValidationError(`Notebook '${item.id}' template ID '${tpl.id}' must be an alphanumeric/slug string without special characters`);
        }
        if (templateIds.has(tpl.id)) {
          throw new ConfigValidationError(`Notebook '${item.id}' has a duplicate template ID: '${tpl.id}'`);
        }
        templateIds.add(tpl.id);
        if (typeof tpl.title !== 'string' || !tpl.title.trim()) {
          throw new ConfigValidationError(`Notebook '${item.id}' template '${tpl.id}' must have a title`);
        }
        if (typeof tpl.file !== 'string' || !tpl.file.trim()) {
          throw new ConfigValidationError(`Notebook '${item.id}' template '${tpl.id}' must have a file`);
        }
        const file = tpl.file.replace(/\\/g, '/');
        if (path.isAbsolute(file) || file.split('/').some(p => p === '..' || p === '' || p === '.') || !/\.(md|markdown)$/i.test(file)) {
          throw new ConfigValidationError(`Notebook '${item.id}' template '${tpl.id}' file must be a relative Markdown path inside the notebook: '${tpl.file}'`);
        }
        return { id: tpl.id, title: tpl.title, file };
      });
    }

    let validatedMetadata: NotebookMetadataField[] | undefined;
    if (item.metadata !== undefined) {
      if (!Array.isArray(item.metadata)) {
        throw new ConfigValidationError(`Notebook '${item.id}' metadata must be an array`);
      }
      const fieldKeys = new Set<string>();
      validatedMetadata = item.metadata.map((raw) => {
        if (typeof raw === 'string') {
          const key = raw.trim();
          if (!key || !/^[a-zA-Z0-9_-]+$/.test(key)) {
            throw new ConfigValidationError(`Notebook '${item.id}' metadata key '${raw}' must be an alphanumeric/slug string`);
          }
          if (fieldKeys.has(key)) {
            throw new ConfigValidationError(`Notebook '${item.id}' has duplicate metadata field '${key}'`);
          }
          fieldKeys.add(key);
          return { key };
        }
        if (!raw || typeof raw !== 'object') {
          throw new ConfigValidationError(`Notebook '${item.id}' has an invalid metadata field entry`);
        }
        const field = raw as Record<string, unknown>;
        if (typeof field.key !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(field.key)) {
          throw new ConfigValidationError(`Notebook '${item.id}' metadata field key must be an alphanumeric/slug string`);
        }
        if (fieldKeys.has(field.key)) {
          throw new ConfigValidationError(`Notebook '${item.id}' has duplicate metadata field '${field.key}'`);
        }
        fieldKeys.add(field.key);
        if (field.type !== undefined && !['string', 'boolean', 'number'].includes(field.type as string)) {
          throw new ConfigValidationError(`Notebook '${item.id}' metadata field '${field.key}' has invalid type: ${field.type}`);
        }
        if (field.label !== undefined && (typeof field.label !== 'string' || !field.label.trim())) {
          throw new ConfigValidationError(`Notebook '${item.id}' metadata field '${field.key}' has invalid label`);
        }
        return { key: field.key, ...(field.type ? { type: field.type as 'string' | 'boolean' | 'number' } : {}), ...(field.label ? { label: field.label as string } : {}) };
      });
    }

    let validatedPathAliases: Record<string, string> | undefined;
    const rawAliases = (item.pathAliases || item.path_aliases || item.paths) as Record<string, unknown> | undefined;
    if (rawAliases && typeof rawAliases === 'object') {
      validatedPathAliases = {};
      for (const [k, v] of Object.entries(rawAliases)) {
        if (typeof k === 'string' && typeof v === 'string') {
          validatedPathAliases[k] = v;
        } else if (typeof k === 'string' && Array.isArray(v) && typeof v[0] === 'string') {
          validatedPathAliases[k] = v[0];
        }
      }
    }

    const validatedExclude = item.exclude === undefined ? undefined : validateExclude(`Notebook '${item.id}'`, item.exclude);
    const applied = [...new Set([...workspaceExclude ?? [], ...validatedExclude ?? []])];
    // Every path of the notebook is matched against the workspace's globs and its own, so they are bounded together.
    const appliedProblem = excludeListError(applied);
    if (appliedProblem !== undefined) throw new ConfigValidationError(`Notebook '${item.id}' exclude, with the workspace exclude, is too large: ${appliedProblem}`);

    validatedNotebooks.push({ id: item.id, title: item.title, root: normalizedRoot, assets: assetPath, default_view: (item.default_view as 'list' | 'card' | 'kanban' | 'flat') || 'list', ...(validatedDefaultSort !== undefined ? { default_sort: validatedDefaultSort } : {}), ...(validatedStatuses !== undefined ? { statuses: validatedStatuses } : {}), ...(validatedPublished !== undefined ? { published_statuses: validatedPublished } : {}), ...mark, ...(validatedTemplates !== undefined ? { templates: validatedTemplates } : {}), ...(validatedMetadata !== undefined ? { metadata: validatedMetadata } : {}), ...(validatedPathAliases !== undefined ? { pathAliases: validatedPathAliases } : {}), ...(validatedExclude !== undefined ? { exclude: validatedExclude } : {}), ...(applied.length ? { excluded: applied } : {}) });
  }

  // Ensure default_notebook exists
  if (!notebookIds.has(ws.default_notebook as string)) {
    throw new ConfigValidationError(`default_notebook '${ws.default_notebook}' does not match any configured notebook ID`);
  }

  return { schema_version: raw.schema_version as number, workspace: { title: ws.title as string, default_notebook: ws.default_notebook as string }, notebooks: validatedNotebooks, ...(workspaceExclude !== undefined ? { exclude: workspaceExclude } : {}), ...obsoleteFiles(raw.files), preferences: normalizePreferences(raw.preferences) };
}

/**
 * Parses a YAML string into a validated WorkspaceConfig.
 */
export function parseWorkspaceConfig(yamlContent: string): WorkspaceConfig {
  const parsed = YAML.parse(yamlContent);
  return validateWorkspaceConfig(parsed);
}

/**
 * Serializes a WorkspaceConfig to YAML string.
 */
export function serializeWorkspaceConfig(config: WorkspaceConfig): string {
  // `excluded` is derived from the manifest's own `exclude` lists when it is read, so it is not written.
  return YAML.stringify({ ...config, notebooks: config.notebooks.map(({ excluded: _excluded, ...notebook }) => notebook) });
}

/**
 * Searches for tsconfig.json or jsconfig.json starting from notebook directory upwards to repository root,
 * and extracts compilerOptions.paths converted to repository-relative paths.
 */
export function discoverTsconfigPaths(repoRoot: string, notebookRoot: string): Record<string, string> {
  const aliases: Record<string, string> = {};
  if (!repoRoot || !notebookRoot) return aliases;
  try {
    const resolvedRepoRoot = path.resolve(repoRoot);
    let currentDir = path.resolve(repoRoot, notebookRoot);

    while (currentDir === resolvedRepoRoot || currentDir.startsWith(resolvedRepoRoot + path.sep)) {
      for (const configFile of ['tsconfig.json', 'jsconfig.json']) {
        const configPath = path.join(currentDir, configFile);
        if (fs.existsSync(configPath)) {
          try {
            const raw = fs.readFileSync(configPath, 'utf-8');
            const cleaned = raw.replace(/\/\*[\s\S]*?\*\/|([^\\:]|^)\/\/.*$/gm, '$1').replace(/,\s*([}\]])/g, '$1');
            const parsed = JSON.parse(cleaned);
            const compilerOptions = parsed?.compilerOptions;
            if (compilerOptions && typeof compilerOptions.paths === 'object') {
              const baseUrl = typeof compilerOptions.baseUrl === 'string' ? compilerOptions.baseUrl : '.';
              const relProjectDir = path.relative(resolvedRepoRoot, currentDir).replace(/\\/g, '/');
              for (const [pattern, targetList] of Object.entries(compilerOptions.paths)) {
                if (Array.isArray(targetList) && typeof targetList[0] === 'string') {
                  const targetFirst = targetList[0];
                  const resolvedTarget = path.posix.normalize(path.posix.join(relProjectDir, baseUrl, targetFirst));
                  aliases[pattern] = resolvedTarget;
                }
              }
            }
          } catch {
            // Ignore syntax errors in tsconfig
          }
          if (Object.keys(aliases).length > 0) return aliases;
        }
      }
      const parent = path.dirname(currentDir);
      if (parent === currentDir) break;
      currentDir = parent;
    }
  } catch {
    // Graceful fallback
  }
  return aliases;
}

/** Adds tsconfig path aliases found in `repoRoot` to the notebooks of its manifest. */
export function attachTsconfigPaths(parsed: WorkspaceConfig, repoRoot: string): WorkspaceConfig {
  parsed.notebooks = parsed.notebooks.map((nb) => {
    const discovered = discoverTsconfigPaths(repoRoot, nb.root);
    const pathAliases = { ...discovered, ...nb.pathAliases };
    return { ...nb, ...(Object.keys(pathAliases).length > 0 ? { pathAliases } : {}) };
  });
  return parsed;
}

/** Where a worktree keeps a manifest in the legacy example layout, whose notebook roots are relative to it. */
const EXAMPLE_WORKSPACE_DIR = 'examples/workspace';

/**
 * Parses the manifest text of the file `relativeFile` (repository-relative, as `loadedWorkspaceConfigFile` returns it)
 * the way `loadWorkspaceConfig` would load it from disk: notebook roots become repository-relative and tsconfig aliases attach.
 * Migration reads a manifest it has not written yet through this, so it sees the notebooks where the loaded manifest does.
 */
export function parseWorkspaceConfigAt(repoRoot: string, relativeFile: string, content: string): WorkspaceConfig {
  const parsed = parseWorkspaceConfig(content);
  if (relativeFile.startsWith('notes/')) {
    // Normalize notebook roots to repository-relative paths
    parsed.notebooks = parsed.notebooks.map((nb) => {
      let root = nb.root.replace(/\\/g, '/');
      if (!root.startsWith('notes/') && root !== 'notes') {
        if (fs.existsSync(path.join(repoRoot, 'notes', root))) {
          root = path.posix.join('notes', root);
        }
      }
      return { ...nb, root };
    });
  } else if (relativeFile.startsWith(`${EXAMPLE_WORKSPACE_DIR}/`)) {
    parsed.notebooks = parsed.notebooks.map((nb) => ({ ...nb, root: path.posix.join(EXAMPLE_WORKSPACE_DIR, nb.root) }));
  }
  return attachTsconfigPaths(parsed, repoRoot);
}

/**
 * The repository-relative manifest file `loadWorkspaceConfig` loads from a worktree, or null when it has none:
 * the notes root first, then the repository root, then the legacy example path; the standard name before the legacy one.
 */
export function loadedWorkspaceConfigFile(repoRoot: string): string | null {
  for (const dir of ['notes', '', EXAMPLE_WORKSPACE_DIR]) {
    const filename = existingConfigFilename(path.join(repoRoot, dir));
    if (filename) return dir ? path.posix.join(dir, filename) : filename;
  }
  return null;
}

/**
 * Loads and validates the workspace manifest from a repository notes root or root directory.
 * Accepts the standard `.mygitnotes.yaml` name and falls back to the legacy `.github-notes.yaml` name.
 */
export function loadWorkspaceConfig(repoRoot: string): WorkspaceConfig | null {
  const file = loadedWorkspaceConfigFile(repoRoot);
  return file ? parseWorkspaceConfigAt(repoRoot, file, fs.readFileSync(path.join(repoRoot, file), 'utf-8')) : null;
}

/**
 * Resolves the repository-relative path of the manifest that `loadWorkspaceConfig` would load
 * from the notes/ or root tier (the two tiers a workspace can be edited in), or null if neither
 * tier has a manifest yet. Used to write updates back to the file that was actually loaded.
 */
export function resolveWorkspaceConfigPath(repoRoot: string): string | null {
  const notesFilename = existingConfigFilename(path.join(repoRoot, 'notes'));
  if (notesFilename) return path.posix.join('notes', notesFilename);
  const rootFilename = existingConfigFilename(repoRoot);
  if (rootFilename) return rootFilename;
  return null;
}
