import { describe, expect, it } from 'vitest';
import { compilationFields, compilationFile, type CompilationFilterSource, compilationNotes, type CompilationRow, compilationRow, parseCompilation, relocateCompilation, serializeCompilation, sourceFile } from './compilation.js';
import { mergeCompilationText } from './compilation-merge.js';

// The dynamic example of the focus-compilation spec's file format.
const example = `version: 1
id: seminar-reading
title: 讀書會：進行中
arrangement: book
source:
  kind: filter
  tags: [seminar, reading]
  match: all
  folders: [notes/thesis]
  status: 進行中
sort: { field: metadata.week, order: asc }
focus:
  root: { kind: pane, id: p1, tabs: [{ path: notes/thesis/syllabus.md }] }
`;
const scope = ['notes', 'other'];
const owner = { notebookId: 'main', path: 'notes/seminar.compilation.yml' };
const notebookOf = (path: string) => path.startsWith('other/') ? 'other' : path.startsWith('notes/') ? 'main' : undefined;
const withSource = (source: string, rest = '') => `version: 1\nid: d\ntitle: D\narrangement: lane\nsize: small\nsource:${source.startsWith('\n') ? '' : ' '}${source}\n${rest}`;
const rowOf = (raw: string) => compilationRow(parseCompilation(raw, scope), owner, notebookOf) as Extract<CompilationRow, { kind: 'dynamic'; }>;
const written = (row: CompilationRow) => serializeCompilation(compilationFile(row));
const refusal = (raw: string, within = scope) => {
  try {
    parseCompilation(raw, within);
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error('The file opened');
};
const filter = (fields: Partial<CompilationFilterSource>): CompilationFilterSource => ({ kind: 'filter', tags: [], match: 'any', folders: [], recursive: true, type: 'note', hidden: false, notebookId: 'main', ...fields });

describe('the filter source', () => {
  it('reads each field with its default, and an empty filter as every note of its notebook', () => {
    expect(parseCompilation(withSource('{ kind: filter }')).source).toEqual({ kind: 'filter', match: 'any', recursive: true, type: 'note', hidden: false });
    expect(rowOf(withSource('{ kind: filter }')).source).toEqual(filter({}));
    const full = rowOf(withSource('{ kind: filter, tags: [a, b], match: all, folders: [other/x, other/y], recursive: false, status: done, type: outline, hidden: true }'));
    expect(full.source).toEqual({ kind: 'filter', tags: ['a', 'b'], match: 'all', folders: ['other/x', 'other/y'], recursive: false, status: 'done', type: 'outline', hidden: true, notebookId: 'other' });
    for (const type of ['note', 'outline', 'compilation', 'all']) expect(rowOf(withSource(`{ kind: filter, type: ${type} }`)).source).toMatchObject({ type });
  });

  it('refuses a filter outside its limits, and the search text, which a source never stores', () => {
    expect(refusal(withSource('{ kind: filter, tags: [] }'))).toMatch(/^source\.tags: /);
    expect(refusal(withSource(`{ kind: filter, tags: [${Array.from({ length: 21 }, (_, index) => `t${index}`).join(', ')}] }`))).toMatch(/^source\.tags: /);
    expect(parseCompilation(withSource(`{ kind: filter, tags: [${Array.from({ length: 20 }, (_, index) => `t${index}`).join(', ')}] }`)).source).toMatchObject({ kind: 'filter' });
    expect(refusal(withSource(`{ kind: filter, folders: [${Array.from({ length: 21 }, (_, index) => `notes/f${index}`).join(', ')}] }`))).toMatch(/^source\.folders: /);
    expect(refusal(withSource('{ kind: filter, folders: [notes/../x] }'))).toMatch(/^source\.folders\.0: /);
    expect(refusal(withSource('{ kind: filter, match: some }'))).toMatch(/^source\.match: /);
    expect(refusal(withSource('{ kind: filter, type: kanban }'))).toMatch(/^source\.type: /);
    expect(refusal(withSource('{ kind: filter, q: thesis }'))).toMatch(/^source: Unrecognized key/);
  });

  it('refuses folders in two notebooks or outside every notebook, and ties the filter to the notebook of its folders', () => {
    expect(refusal(withSource('{ kind: filter, folders: [notes/a, other/b] }'))).toBe('source.folders: notes/a and other/b lie in different notebooks');
    expect(refusal(withSource('{ kind: filter, folders: [notes/a, elsewhere/b] }'))).toBe('elsewhere/b is outside every notebook of the repository');
    // Of nested notebook roots the deepest holds a folder.
    expect(refusal(withSource('{ kind: filter, folders: [notes/a, notes/inner/b] }'), ['notes', 'notes/inner'])).toBe('source.folders: notes/a and notes/inner/b lie in different notebooks');
    expect(rowOf(withSource('{ kind: filter, folders: [other/a, other/b/c] }')).source.notebookId).toBe('other');
    expect(rowOf(withSource('{ kind: filter, tags: [a] }')).source.notebookId).toBe('main');
    expect(compilationFields(withSource('{ kind: filter, folders: [notes/a, other/b] }'), owner.path, scope).invalid).toBe('source.folders: notes/a and other/b lie in different notebooks');
  });

  it('writes the oldest shape that expresses the filter', () => {
    const tagged = withSource('\n  kind: tag\n  tag: clue');
    const foldered = withSource('\n  kind: folder\n  path: other/sub\n  recursive: false');
    const as = (fields: Partial<CompilationFilterSource>) => written({ ...rowOf(tagged), source: filter(fields) });
    expect(as({ tags: ['clue'] })).toBe(tagged);
    expect(as({ tags: ['clue'], match: 'all' })).toBe(tagged);
    expect(as({ folders: ['other/sub'], recursive: false, notebookId: 'other' })).toBe(foldered);
    expect(sourceFile(filter({ folders: ['notes/a'], match: 'all' }))).toEqual({ kind: 'folder', path: 'notes/a', recursive: true });
    for (const fields of [{ tags: ['a', 'b'] }, { tags: ['a'], status: 'done' }, { tags: ['a'], type: 'all' as const }, { tags: ['a'], hidden: true }, { tags: ['a'], folders: ['notes/a'] }, { folders: ['notes/a', 'notes/b'] }, { folders: ['notes/a'], type: 'compilation' as const }, {}]) {
      expect(sourceFile(filter(fields)).kind).toBe('filter');
    }
    // A filter's defaults are left out, its lists written on one line.
    expect(as({ tags: ['a', 'b'] })).toBe(withSource('\n  kind: filter\n  tags: [a, b]'));
    expect(as({})).toBe(withSource('\n  kind: filter'));
    expect(as({ folders: ['notes/a'], recursive: false, status: 'done', type: 'all', hidden: true })).toBe(withSource('\n  kind: filter\n  folders: [notes/a]\n  recursive: false\n  status: done\n  type: all\n  hidden: true'));
  });

  it('round-trips the format example through the row the app edits', () => {
    const row = rowOf(example);
    expect(row).toMatchObject({ kind: 'dynamic', view: 'book', source: { kind: 'filter', tags: ['seminar', 'reading'], match: 'all', folders: ['notes/thesis'], status: '進行中', notebookId: 'main' }, sort: { field: 'metadata.week', order: 'asc' } });
    const text = written(row);
    expect(text).toContain('source:\n  kind: filter\n  tags: [seminar, reading]\n  match: all\n  folders: [notes/thesis]\n  status: 進行中\nsort:\n');
    expect(parseCompilation(text, scope)).toEqual(parseCompilation(example, scope));
    expect(compilationFile(compilationRow(parseCompilation(text, scope), owner, notebookOf))).toEqual(parseCompilation(example, scope));
  });

  it('sorts by a frontmatter key as the Notes list does, and refuses any other field', () => {
    expect(rowOf(withSource('{ kind: tag, tag: a }', 'sort: { field: metadata.due-date, order: desc }\n')).sort).toEqual({ field: 'metadata.due-date', order: 'desc' });
    expect(refusal(withSource('{ kind: tag, tag: a }', 'sort: { field: metadata., order: asc }\n'))).toMatch(/^sort\.field: Invalid sort field/);
    expect(refusal(withSource('{ kind: tag, tag: a }', 'sort: { field: "metadata.a b", order: asc }\n'))).toMatch(/^sort\.field: /);
    expect(refusal(withSource('{ kind: tag, tag: a }', 'sort: { field: size, order: asc }\n'))).toMatch(/^sort\.field: /);
  });

  it('rewrites filter folders when they move, every other byte kept', () => {
    const raw = example.replace('folders: [notes/thesis]', 'folders: [notes/thesis, notes/drafts]');
    expect(relocateCompilation(raw, path => path.replace(/^notes\/thesis/, 'notes/archive/thesis'))).toBe(raw.replace('[notes/thesis, ', '[notes/archive/thesis, ').replace('path: notes/thesis/', 'path: notes/archive/thesis/'));
    expect(relocateCompilation(raw, path => path === 'notes/drafts' ? 'notes/old-drafts' : path)).toBe(raw.replace('notes/drafts]', 'notes/old-drafts]'));
    expect(relocateCompilation(raw, path => path)).toBeNull();
  });

  it('merges the source as one value', () => {
    const local = example.replace('status: 進行中', 'status: 完成');
    expect(mergeCompilationText(example, local, example)).toEqual({ conflict: false, text: local });
    expect(mergeCompilationText(example, local, example.replace('match: all', 'match: any'))).toEqual({ conflict: true });
  });
});

describe('membership of a filter', () => {
  const note = (path: string, tags: string[], fields: { status?: string; notebookId?: string; metadata?: Record<string, unknown>; kind?: 'outline' | 'compilation'; } = {}) => ({ notebookId: 'main', path, tags, metadata: {}, ...fields });
  const notes = [note('notes/thesis/a.md', ['seminar', 'reading'], { status: '進行中' }), note('notes/thesis/b.md', ['seminar']), note('notes/thesis/deep/c.md', ['reading', 'seminar']), note('notes/thesis/hidden.md', ['seminar'], { metadata: { hiden: true } }), note('notes/thesis/plan.outline.md', ['seminar'], { kind: 'outline' }), note('notes/thesis/set.compilation.yml', ['seminar'], { kind: 'compilation' }), note('notes/other/d.md', ['reading']), note('notes/thesis/e.md', ['seminar'], { notebookId: 'elsewhere' })];
  const members = (fields: Partial<CompilationFilterSource>, row: Partial<CompilationRow> = {}) => compilationNotes({ id: 'f', name: 'F', notebookId: 'main', path: owner.path, view: 'book', kind: 'dynamic', source: filter(fields), ...row } as CompilationRow, notes).map(item => item.path);

  it('takes any or all of its tags', () => {
    expect(members({ tags: ['seminar', 'reading'] })).toEqual(['notes/thesis/a.md', 'notes/thesis/b.md', 'notes/thesis/deep/c.md', 'notes/other/d.md']);
    expect(members({ tags: ['seminar', 'reading'], match: 'all' })).toEqual(['notes/thesis/a.md', 'notes/thesis/deep/c.md']);
  });
  it('keeps its folders, below them unless not recursive, in its own notebook', () => {
    expect(members({ folders: ['notes/thesis'] })).toEqual(['notes/thesis/a.md', 'notes/thesis/b.md', 'notes/thesis/deep/c.md']);
    expect(members({ folders: ['notes/thesis'], recursive: false })).toEqual(['notes/thesis/a.md', 'notes/thesis/b.md']);
    expect(members({ folders: ['notes/thesis/deep', 'notes/other'] })).toEqual(['notes/thesis/deep/c.md', 'notes/other/d.md']);
    expect(members({ folders: ['notes/thesis'], notebookId: 'elsewhere' })).toEqual(['notes/thesis/e.md']);
  });
  it('keeps one status, and narrows it by the study status', () => {
    expect(members({ status: '進行中' })).toEqual(['notes/thesis/a.md']);
    expect(members({ status: '進行中' }, { study: { filter: 'all', dueFirst: false, status: 'done' } })).toEqual([]);
  });
  it('keeps one kind of entry, ordinary notes by default', () => {
    expect(members({ folders: ['notes/thesis'], type: 'outline' })).toEqual(['notes/thesis/plan.outline.md']);
    expect(members({ folders: ['notes/thesis'], type: 'compilation' })).toEqual(['notes/thesis/set.compilation.yml']);
    expect(members({ tags: ['seminar'], type: 'all' })).toEqual(['notes/thesis/a.md', 'notes/thesis/b.md', 'notes/thesis/deep/c.md', 'notes/thesis/plan.outline.md', 'notes/thesis/set.compilation.yml']);
  });
  it('takes hidden notes only when asked', () => {
    expect(members({ tags: ['seminar'], match: 'all' })).not.toContain('notes/thesis/hidden.md');
    expect(members({ tags: ['seminar'], hidden: true })).toContain('notes/thesis/hidden.md');
  });
  it('reads a tag or folder source as the filter it stands for: ordinary, visible notes', () => {
    const row = (source: Extract<CompilationRow, { kind: 'dynamic'; }>['source']) => compilationNotes({ id: 's', name: 'S', notebookId: 'main', path: owner.path, view: 'book', kind: 'dynamic', source }, notes).map(item => item.path);
    expect(row({ kind: 'tag', tag: 'seminar', notebookId: 'main' })).toEqual(['notes/thesis/a.md', 'notes/thesis/b.md', 'notes/thesis/deep/c.md']);
    expect(row({ kind: 'folder', path: 'notes/thesis', recursive: false, notebookId: 'main' })).toEqual(['notes/thesis/a.md', 'notes/thesis/b.md']);
  });
});

describe('compilation items in the listing', () => {
  it('counts the items that are compilations, and lists no count without any', () => {
    const custom = (paths: string[]) => `version: 1\nid: c\ntitle: C\narrangement: book\nitems:\n${paths.map((path, index) => `  - { id: i${index}, kind: note, path: ${path} }\n`).join('')}`;
    expect(compilationFields(custom(['notes/a.md', 'notes/b.compilation.yml', 'notes/c.compilation.yml']), owner.path).metadata).toMatchObject({ itemCount: 3, compilations: 2 });
    expect(compilationFields(custom(['notes/a.md']), owner.path).metadata).not.toHaveProperty('compilations');
    expect(compilationFields(withSource('{ kind: tag, tag: a }'), owner.path).metadata).not.toHaveProperty('compilations');
  });
});
