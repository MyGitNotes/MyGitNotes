import { describe, expect, it } from 'vitest';
import { compilationFields, compilationNotes, type CompilationRow, compilationRow, holdsCompilations, isCompilationItem, isCompilationPath, nestedDisplay, nestedItemShows, nestingRefusal, parseCompilation } from './compilation.js';

const custom = (id: string, paths: string[]) => `version: 1\nid: ${id}\ntitle: ${id}\narrangement: book\nitems:\n${paths.map((path, index) => `  - { id: i${index}, kind: note, path: ${path} }`).join('\n')}\n`;
const dynamic = (type: string) => `version: 1\nid: d\ntitle: D\narrangement: lane\nsource: { kind: filter, type: ${type} }\n`;
const metadata = (raw: string, path: string) => compilationFields(raw, path).metadata;

describe('compilation items', () => {
  it('are note items whose path is a compilation file, nothing else', () => {
    expect(isCompilationItem({ kind: 'note', path: 'notes/music.compilation.yml' })).toBe(true);
    expect(isCompilationItem({ kind: 'note', path: 'notes/music.md' })).toBe(false);
    expect(isCompilationItem({ kind: 'folder', path: 'notes/music.compilation.yml' })).toBe(false);
    expect(isCompilationItem({ kind: 'heading' })).toBe(false);
    // A Core that knows no nesting reads one as a note item, so the file keeps it as one.
    const file = parseCompilation(custom('outer', ['notes/a.md', 'notes/inner.compilation.yml']));
    expect(file.items![1]).toEqual({ id: 'i1', kind: 'note', path: 'notes/inner.compilation.yml' });
  });
});

describe('the nesting refusal', () => {
  const target = { path: 'notes/outer.compilation.yml', id: 'outer' };

  it('lets any note that is not a compilation in, whatever its metadata', () => {
    expect(nestingRefusal(target, { path: 'notes/a.md' }, { compilations: 3 })).toBeUndefined();
  });

  it('refuses a compilation added to itself, by path or by id', () => {
    expect(nestingRefusal(target, { path: target.path }, metadata(custom('outer', ['notes/a.md']), target.path))).toBe('self');
    // A copy kept elsewhere under the same id is the same compilation.
    expect(nestingRefusal(target, { path: 'notes/moved.compilation.yml' }, { id: 'outer' })).toBe('self');
  });

  it('refuses a compilation that holds compilation items, two levels, and takes one that holds none', () => {
    const inner = 'notes/inner.compilation.yml';
    expect(nestingRefusal(target, { path: inner }, metadata(custom('inner', ['notes/a.md', 'notes/deeper.compilation.yml']), inner))).toBe('nested');
    expect(nestingRefusal(target, { path: inner }, metadata(custom('inner', ['notes/a.md', 'notes/b.md']), inner))).toBeUndefined();
  });

  it('refuses a dynamic compilation whose filter takes compilations, and takes one of notes or outlines', () => {
    const path = 'notes/d.compilation.yml';
    expect(metadata(dynamic('compilation'), path)).toMatchObject({ sourceKind: 'filter', sourceType: 'compilation' });
    expect(nestingRefusal(target, { path }, metadata(dynamic('compilation'), path))).toBe('nested');
    expect(nestingRefusal(target, { path }, metadata(dynamic('all'), path))).toBe('nested');
    expect(nestingRefusal(target, { path }, metadata(dynamic('outline'), path))).toBeUndefined();
    expect(metadata(dynamic('note'), path)).not.toHaveProperty('sourceType');
    expect(holdsCompilations(metadata(dynamic('note'), path))).toBe(false);
  });
});

describe('showing nested compilations', () => {
  it('expands a compilation item of the open compilation only, so a cycle stops at one level', () => {
    // A holds B and B holds A: from A, B expands and the A inside B is a reference that never expands.
    const a = compilationRow(parseCompilation(custom('a', ['notes/b.compilation.yml'])), { notebookId: 'main', path: 'notes/a.compilation.yml' });
    const b = compilationRow(parseCompilation(custom('b', ['notes/a.compilation.yml'])), { notebookId: 'main', path: 'notes/b.compilation.yml' });
    const shown = (row: typeof a, level: number) => row.kind === 'custom' ? row.items.map(item => isCompilationItem(item) ? nestedItemShows(level) : 'item') : [];
    expect(shown(a, 0)).toEqual(['expanded']);
    expect(shown(b, 1)).toEqual(['reference']);
    expect(nestedItemShows(2)).toBe('reference');
  });

  it('shows a nested compilation in its default display, a Focus one as a book, never as panes', () => {
    expect(nestedDisplay('focus')).toBe('book');
    expect(nestedDisplay('graph')).toBe('board');
    expect(['book', 'board', 'thumbnail', 'small', 'medium'].map(view => nestedDisplay(view as never))).toEqual(['book', 'board', 'thumbnail', 'small', 'medium']);
  });
});

describe('a dynamic compilation that takes compilations', () => {
  const path = 'notes/everything.compilation.yml';
  const entry = (file: string, notebookId = 'main') => ({ notebookId, path: file, tags: [], metadata: {}, ...(isCompilationPath(file) ? { kind: 'compilation' as const } : {}) });
  const rowOf = (type: string) => compilationRow(parseCompilation(dynamic(type)), { notebookId: 'main', path }) as Extract<CompilationRow, { kind: 'dynamic'; }>;

  it('is never a member of itself, though its whole-notebook filter takes its own file', () => {
    const notes = [entry(path), entry('notes/other.compilation.yml'), entry('notes/a.md')];
    expect(compilationNotes(rowOf('all'), notes).map(note => note.path)).toEqual(['notes/other.compilation.yml', 'notes/a.md']);
    expect(compilationNotes(rowOf('compilation'), notes).map(note => note.path)).toEqual(['notes/other.compilation.yml']);
  });

  it('still takes a file at the same path in another notebook, which is another file', () => {
    const everywhere = rowOf('all');
    const row: CompilationRow = { ...everywhere, source: { ...everywhere.source, notebookId: 'all' } };
    expect(compilationNotes(row, [entry(path, 'other')])).toHaveLength(1);
  });
});
