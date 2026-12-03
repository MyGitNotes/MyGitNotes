import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ConfigValidationError, LEGACY_WORKSPACE_CONFIG_FILENAME, loadWorkspaceConfig, NotebookSourceError, parseWorkspaceConfig, resolveWorkspaceConfigPath, serializeWorkspaceConfig, WORKSPACE_CONFIG_FILENAME } from '../src/config.js';

describe('Workspace Config Parser', () => {
  it('parses a valid multi-notebook configuration', () => {
    const yaml = `
schema_version: 1
workspace:
  title: "My Research Notes"
  default_notebook: personal
notebooks:
  - id: personal
    title: "Personal Notes"
    root: notes/personal
    assets: assets
    default_view: card
  - id: work
    title: "Work Notes"
    root: notes/work
    assets: media
    default_view: kanban
files:
  hide_dotfiles: true
`;
    const config = parseWorkspaceConfig(yaml);
    expect(config.schema_version).toBe(1);
    expect(config.workspace.title).toBe('My Research Notes');
    expect(config.workspace.default_notebook).toBe('personal');
    expect(config.notebooks).toHaveLength(2);
    expect(config.notebooks[0].id).toBe('personal');
    expect(config.notebooks[1].id).toBe('work');
    expect(config.notebooks[1].default_view).toBe('kanban');
    expect(config.files?.hide_dotfiles).toBe(true);
    expect(config.preferences).toEqual({ defaultYoutubeDisplayMode: 'thumbnail', defaultShowLineNumbers: false });
  });

  it('keeps the obsolete files.hide_dotfiles only where a manifest sets it, so saving never adds it', () => {
    const base = 'schema_version: 3\nworkspace:\n  title: T\n  default_notebook: a\nnotebooks:\n  - id: a\n    title: A\n    root: notes/a\n';
    const without = parseWorkspaceConfig(base);
    expect(without.files).toBeUndefined();
    expect(serializeWorkspaceConfig(without)).not.toContain('hide_dotfiles');
    const kept = parseWorkspaceConfig(`${base}files:\n  hide_dotfiles: false\n`);
    expect(kept.files).toEqual({ hide_dotfiles: false });
    expect(parseWorkspaceConfig(serializeWorkspaceConfig(kept)).files).toEqual({ hide_dotfiles: false });
  });

  it('rejects duplicate notebook IDs', () => {
    const yaml = `
schema_version: 1
workspace:
  title: "Dupes"
  default_notebook: nb1
notebooks:
  - id: nb1
    title: "NB 1"
    root: notes/nb1
  - id: nb1
    title: "Duplicate NB"
    root: notes/nb2
`;
    expect(() => parseWorkspaceConfig(yaml)).toThrow(ConfigValidationError);
  });

  it('rejects overlapping notebook roots', () => {
    const yaml = `
schema_version: 1
workspace:
  title: "Overlap"
  default_notebook: nb1
notebooks:
  - id: nb1
    title: "Parent"
    root: notes/parent
  - id: nb2
    title: "Nested Child"
    root: notes/parent/child
`;
    expect(() => parseWorkspaceConfig(yaml)).toThrow(ConfigValidationError);
  });

  it('rejects notebook roots escaping repository root', () => {
    const yaml = `
schema_version: 1
workspace:
  title: "Escape"
  default_notebook: nb1
notebooks:
  - id: nb1
    title: "Escape"
    root: ../escaped_notes
`;
    expect(() => parseWorkspaceConfig(yaml)).toThrow(ConfigValidationError);
  });

  it('rejects default_notebook not present in notebooks list', () => {
    const yaml = `
schema_version: 1
workspace:
  title: "Missing Default"
  default_notebook: non_existent
notebooks:
  - id: nb1
    title: "NB 1"
    root: notes/nb1
`;
    expect(() => parseWorkspaceConfig(yaml)).toThrow(ConfigValidationError);
  });

  it('parses notebook metadata field definitions', () => {
    const yaml = `
schema_version: 1
workspace:
  title: "With Metadata"
  default_notebook: nb1
notebooks:
  - id: nb1
    title: "NB 1"
    root: notes/nb1
    metadata:
      - draft
      - key: private
        type: boolean
        label: "私密文章"
      - key: order
        type: number
`;
    const config = parseWorkspaceConfig(yaml);
    expect(config.notebooks[0].metadata).toEqual([{ key: 'draft' }, { key: 'private', type: 'boolean', label: '私密文章' }, { key: 'order', type: 'number' }]);
  });

  it('rejects duplicate metadata field keys', () => {
    const yaml = `
schema_version: 1
workspace:
  title: "Dupes"
  default_notebook: nb1
notebooks:
  - id: nb1
    title: "NB 1"
    root: notes/nb1
    metadata:
      - draft
      - key: draft
        type: boolean
`;
    expect(() => parseWorkspaceConfig(yaml)).toThrow(ConfigValidationError);
  });

  it('parses notebook pathAliases when specified', () => {
    const yaml = `
schema_version: 1
workspace:
  title: "With Aliases"
  default_notebook: nb1
notebooks:
  - id: nb1
    title: "NB 1"
    root: notes/nb1
    path_aliases:
      "@/*": "src/*"
`;
    const config = parseWorkspaceConfig(yaml);
    expect(config.notebooks[0].pathAliases).toEqual({ '@/*': 'src/*' });
  });
});

describe('Workspace preferences', () => {
  const base = `
schema_version: 1
workspace:
  title: "Prefs"
  default_notebook: nb1
notebooks:
  - id: nb1
    title: "NB 1"
    root: notes/nb1
`;

  it('accepts configured preference values', () => {
    const yaml = `${base}preferences:\n  defaultYoutubeDisplayMode: theater\n  defaultShowLineNumbers: true\n`;
    const config = parseWorkspaceConfig(yaml);
    expect(config.preferences).toEqual({ defaultYoutubeDisplayMode: 'theater', defaultShowLineNumbers: true });
  });

  it('still loads a manifest that sets the retired defaultFocusMode, and drops it', () => {
    const yaml = `${base}preferences:\n  defaultShowLineNumbers: true\n  defaultFocusMode: false\n`;
    const config = parseWorkspaceConfig(yaml);
    expect(config.preferences).toEqual({ defaultYoutubeDisplayMode: 'thumbnail', defaultShowLineNumbers: true });
  });

  it('defaults preferences when the block is absent', () => {
    const config = parseWorkspaceConfig(base);
    expect(config.preferences).toEqual({ defaultYoutubeDisplayMode: 'thumbnail', defaultShowLineNumbers: false });
  });

  it('falls back to defaults for invalid preference values instead of throwing', () => {
    const yaml = `${base}preferences:\n  defaultYoutubeDisplayMode: music\n  defaultShowLineNumbers: "yes"\n`;
    const config = parseWorkspaceConfig(yaml);
    expect(config.preferences).toEqual({ defaultYoutubeDisplayMode: 'thumbnail', defaultShowLineNumbers: false });
  });

  it('does not require a schema_version bump', () => {
    const config = parseWorkspaceConfig(base);
    expect(config.schema_version).toBe(1);
  });
});

describe('Notebook source, removed in schema 4', () => {
  const manifest = (version: number, notebooks: string) => `schema_version: ${version}\nworkspace:\n  title: T\n  default_notebook: a\nnotebooks:\n${notebooks}`;
  const home = '  - id: a\n    title: A\n    root: notes\n';

  it('refuses a notebook that still names its repository by source, naming the notebook and the conversion command', () => {
    for (const version of [2, 3, 4]) {
      const parse = () => parseWorkspaceConfig(manifest(version, `${home}  - id: b\n    title: B\n    root: notes\n    source:\n      type: github\n      repository: owner/trpg\n`));
      expect(parse).toThrow(NotebookSourceError);
      expect(parse).toThrow('Notebook b uses source, which schema 4 removed. Run pnpm convert-sources in this repository.');
    }
    const refusal = (() => {
      try {
        parseWorkspaceConfig(manifest(4, `${home}  - id: b\n    title: B\n    root: b\n    source: { type: github, repository: owner/trpg }\n`));
      } catch (error) {
        return error;
      }
    })();
    expect(refusal).toMatchObject({ notebookId: 'b' });
  });
  it('lets no two roots of one manifest overlap', () => {
    expect(() => parseWorkspaceConfig(manifest(4, `${home}  - id: b\n    title: B\n    root: notes/b\n`))).toThrow(/overlap/);
  });
  it('reads schema 4 and refuses a schema_version newer than this Core', () => {
    expect(parseWorkspaceConfig(manifest(4, home)).schema_version).toBe(4);
    expect(() => parseWorkspaceConfig(manifest(5, home))).toThrow(/newer Core/);
  });
});

describe('Workspace manifest filename resolution', () => {
  let root: string;
  const manifest = (title: string) => `schema_version: 1\nworkspace:\n  title: ${title}\n  default_notebook: a\nnotebooks:\n  - id: a\n    title: A\n    root: notes/a\n`;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'mygitnotes-config-'));
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it('loads the standard filename from the repository root', () => {
    fs.writeFileSync(path.join(root, WORKSPACE_CONFIG_FILENAME), manifest('Standard'));
    expect(loadWorkspaceConfig(root)?.workspace.title).toBe('Standard');
    expect(resolveWorkspaceConfigPath(root)).toBe(WORKSPACE_CONFIG_FILENAME);
  });

  it('falls back to the legacy filename when only it exists', () => {
    fs.writeFileSync(path.join(root, LEGACY_WORKSPACE_CONFIG_FILENAME), manifest('Legacy'));
    expect(loadWorkspaceConfig(root)?.workspace.title).toBe('Legacy');
    expect(resolveWorkspaceConfigPath(root)).toBe(LEGACY_WORKSPACE_CONFIG_FILENAME);
  });

  it('prefers the standard filename over the legacy filename in the same directory', () => {
    fs.writeFileSync(path.join(root, WORKSPACE_CONFIG_FILENAME), manifest('Standard'));
    fs.writeFileSync(path.join(root, LEGACY_WORKSPACE_CONFIG_FILENAME), manifest('Legacy'));
    expect(loadWorkspaceConfig(root)?.workspace.title).toBe('Standard');
    expect(resolveWorkspaceConfigPath(root)).toBe(WORKSPACE_CONFIG_FILENAME);
  });

  it('accepts either filename at the legacy notes/ location, preferring the notes/ tier over root', () => {
    fs.mkdirSync(path.join(root, 'notes'), { recursive: true });
    fs.writeFileSync(path.join(root, 'notes', LEGACY_WORKSPACE_CONFIG_FILENAME), manifest('NotesLegacy'));
    fs.writeFileSync(path.join(root, WORKSPACE_CONFIG_FILENAME), manifest('Root'));
    expect(loadWorkspaceConfig(root)?.workspace.title).toBe('NotesLegacy');
    expect(resolveWorkspaceConfigPath(root)).toBe(path.posix.join('notes', LEGACY_WORKSPACE_CONFIG_FILENAME));
  });

  it('returns null when neither filename exists', () => {
    expect(loadWorkspaceConfig(root)).toBeNull();
    expect(resolveWorkspaceConfigPath(root)).toBeNull();
  });
});

describe('Notebook default_sort', () => {
  const withSort = (sort: string) => `schema_version: 4\nworkspace:\n  title: T\n  default_notebook: meetings\nnotebooks:\n  - id: meetings\n    title: Meetings\n    root: notes/meetings\n${sort}`;

  it('keeps a built-in field or a metadata.<key> field with its order, which defaults to desc', () => {
    expect(parseWorkspaceConfig(withSort('    default_sort:\n      field: metadata.date\n')).notebooks[0].default_sort).toEqual({ field: 'metadata.date', order: 'desc' });
    expect(parseWorkspaceConfig(withSort('    default_sort: { field: title, order: asc }\n')).notebooks[0].default_sort).toEqual({ field: 'title', order: 'asc' });
    expect(parseWorkspaceConfig(withSort('    default_sort: { field: status, order: desc }\n')).notebooks[0].default_sort).toEqual({ field: 'status', order: 'desc' });
  });

  it('leaves default_sort out where the manifest sets none, and writes it back on save', () => {
    expect(parseWorkspaceConfig(withSort('')).notebooks[0]).not.toHaveProperty('default_sort');
    const config = parseWorkspaceConfig(withSort('    default_sort: { field: metadata.date, order: asc }\n'));
    expect(parseWorkspaceConfig(serializeWorkspaceConfig(config)).notebooks[0].default_sort).toEqual({ field: 'metadata.date', order: 'asc' });
  });

  it.each([['a string', '    default_sort: updated\n'], ['a list', '    default_sort: [updated]\n'], ['no field', '    default_sort: { order: asc }\n'], ['an unknown field', '    default_sort: { field: modified }\n'], ['an empty metadata key', '    default_sort: { field: "metadata." }\n'], ['a metadata key with a space', '    default_sort: { field: "metadata.meeting date" }\n'], ['a field with another case', '    default_sort: { field: Title }\n'], ['an unknown order', '    default_sort: { field: title, order: up }\n'], ['a non-string order', '    default_sort: { field: title, order: 1 }\n'], ['an unknown key', '    default_sort: { field: title, direction: asc }\n']])('rejects %s', (_name, sort) => {
    expect(() => parseWorkspaceConfig(withSort(sort))).toThrow(ConfigValidationError);
    expect(() => parseWorkspaceConfig(withSort(sort))).toThrow(/default_sort/);
  });
});

describe('Notebook icon and color', () => {
  const withMark = (mark: string) => `schema_version: 4\nworkspace:\n  title: T\n  default_notebook: campaign\nnotebooks:\n  - id: campaign\n    title: Campaign\n    root: notes/campaign\n${mark}`;

  it('keeps a Lucide icon name, kebab-case or PascalCase, and a palette color', () => {
    expect(parseWorkspaceConfig(withMark('    icon: dice-5\n    color: red\n')).notebooks[0]).toMatchObject({ icon: 'dice-5', color: 'red' });
    expect(parseWorkspaceConfig(withMark('    icon: BookOpen\n')).notebooks[0]).toMatchObject({ icon: 'BookOpen' });
    expect(parseWorkspaceConfig(withMark('    color: gray\n')).notebooks[0]).toMatchObject({ color: 'gray' });
  });

  it('leaves both out where the manifest sets none, and writes them back on save', () => {
    const plain = parseWorkspaceConfig(withMark('')).notebooks[0];
    expect(plain).not.toHaveProperty('icon');
    expect(plain).not.toHaveProperty('color');
    const config = parseWorkspaceConfig(withMark('    icon: leaf\n    color: green\n'));
    expect(parseWorkspaceConfig(serializeWorkspaceConfig(config)).notebooks[0]).toMatchObject({ icon: 'leaf', color: 'green' });
  });

  it.each([['an unknown color', '    color: orange\n', /color/], ['a hex color', '    color: "#ff0000"\n', /color/], ['an empty color', '    color:\n', /color/], ['a color of another case', '    color: Red\n', /color/], ['a number icon', '    icon: 5\n', /icon/], ['an empty icon', '    icon: ""\n', /icon/], ['an icon with spaces', '    icon: book open\n', /icon/], ['an icon with a path', '    icon: ../x\n', /icon/], ['an icon too long', `    icon: ${'a'.repeat(65)}\n`, /icon/]])('rejects %s', (_name, mark, message) => {
    expect(() => parseWorkspaceConfig(withMark(mark))).toThrow(ConfigValidationError);
    expect(() => parseWorkspaceConfig(withMark(mark))).toThrow(message);
  });
});

describe('Notebook published_statuses', () => {
  const withPublished = (lines: string) => `schema_version: 4\nworkspace:\n  title: T\n  default_notebook: blog\nnotebooks:\n  - id: blog\n    title: Blog\n    root: blog/posts\n${lines}`;
  const statuses = '    statuses: [ draft, published, { name: restricted, color: red }, private, archived ]\n';

  it('keeps the published statuses, and writes them back on save', () => {
    const config = parseWorkspaceConfig(withPublished(`${statuses}    published_statuses: [ published, restricted, private ]\n`));
    expect(config.notebooks[0].published_statuses).toEqual(['published', 'restricted', 'private']);
    expect(parseWorkspaceConfig(serializeWorkspaceConfig(config)).notebooks[0].published_statuses).toEqual(['published', 'restricted', 'private']);
  });

  it('checks them against the default statuses of a notebook that lists none', () => {
    expect(parseWorkspaceConfig(withPublished('    published_statuses: [ done ]\n')).notebooks[0].published_statuses).toEqual(['done']);
  });

  it('leaves them out where the manifest sets none', () => {
    expect(parseWorkspaceConfig(withPublished(statuses)).notebooks[0]).not.toHaveProperty('published_statuses');
  });

  it.each([['a status the notebook does not list', `${statuses}    published_statuses: [ published, live ]\n`], ['a string', `${statuses}    published_statuses: published\n`], ['a repeated status', `${statuses}    published_statuses: [ published, published ]\n`], ['a non-string entry', `${statuses}    published_statuses: [ 1 ]\n`]])('rejects %s', (_name, lines) => {
    expect(() => parseWorkspaceConfig(withPublished(lines))).toThrow(ConfigValidationError);
    expect(() => parseWorkspaceConfig(withPublished(lines))).toThrow(/published_statuses/);
  });
});
