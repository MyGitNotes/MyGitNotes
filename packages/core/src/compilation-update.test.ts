import { describe, expect, it } from 'vitest';
import { compilationFile, type CompilationRow, compilationRow, parseCompilation, relocateCompilation, serializeCompilation, updateCompilationText } from './compilation.js';
import { mergeCompilationText } from './compilation-merge.js';

// A hand-written file: quotes, comments, an external field among the known ones, and no `size`.
const stored = `# Reading list for the seminar
version: 1
id: "seminar"
title: 'Seminar: week 3'   # shown in the header
arrangement: lane
tags: ["reading", 'week-3']
translationKey: seminar-3
items:
  # first the overview
  - id: "a"
    kind: note
    path: "notes/nb1/a.md"
  # a video
  - {id: b, kind: youtube, videoId: dQw4w9WgXcQ}
  - id: c   # last one
    kind: note
    path: notes/nb1/c.md
# how it is studied
study: {filter: all, dueFirst: true}
`;
const owner = { notebookId: 'nb1', path: 'notes/nb1/seminar.compilation.yml' };
const row = compilationRow(parseCompilation(stored), owner) as Extract<CompilationRow, { kind: 'custom'; }>;
/** `text` with each `[from, to]` replaced once, checking that `from` is there. */
const edit = (text: string, ...changes: [string, string][]) =>
  changes.reduce((current, [from, to]) => {
    expect(current).toContain(from);
    return current.replace(from, to);
  }, text);
const entryA = '  # first the overview\n  - id: "a"\n    kind: note\n    path: "notes/nb1/a.md"\n';
const entryB = '  # a video\n  - {id: b, kind: youtube, videoId: dQw4w9WgXcQ}\n';
const entryC = '  - id: c   # last one\n    kind: note\n    path: notes/nb1/c.md\n';

describe('writing a compilation over its stored text', () => {
  it('switches the display by changing only the arrangement line, adding no size the file left out', () => {
    expect(updateCompilationText(stored, { ...row, view: 'book' })).toBe(edit(stored, ['arrangement: lane\n', 'arrangement: book\n']));
    expect(updateCompilationText(stored, { ...row, view: 'focus' })).toBe(edit(stored, ['arrangement: lane\n', 'arrangement: focus\n']));
    const book = updateCompilationText(stored, { ...row, view: 'book' });
    // Back to the lane's default size: the file reads as it did.
    expect(updateCompilationText(book, { ...compilationRow(parseCompilation(book), owner), view: 'small' })).toBe(stored);
    // A size the person picks is written, after the arrangement.
    expect(updateCompilationText(stored, { ...row, view: 'medium' })).toBe(edit(stored, ['arrangement: lane\n', 'arrangement: lane\nsize: medium\n']));
  });
  it('writes the unchanged row as the stored text, byte for byte', () => {
    expect(updateCompilationText(stored, row)).toBe(stored);
    expect(serializeCompilation(compilationFile(row))).not.toBe(stored);
  });
  it('renames by replacing only the title, keeping its quotes and comment', () => {
    expect(updateCompilationText(stored, { ...row, name: 'Seminar: week 4' })).toBe(edit(stored, ["'Seminar: week 3'", "'Seminar: week 4'"]));
  });
  it('reorders items by moving their lines, each with the comment above it', () => {
    const [a, b, c] = row.items;
    expect(updateCompilationText(stored, { ...row, items: [c, a, b] })).toBe(edit(stored, [entryA + entryB + entryC, entryC + entryA + entryB]));
  });
  it('adds an item at the list’s indentation and removes one by its lines alone', () => {
    const added = { id: 'd', kind: 'note' as const, notebookId: 'nb1', path: 'notes/nb1/d.md' };
    expect(updateCompilationText(stored, { ...row, items: [...row.items, added] })).toBe(edit(stored, [entryC, `${entryC}  - id: d\n    kind: note\n    path: notes/nb1/d.md\n`]));
    expect(updateCompilationText(stored, { ...row, items: row.items.filter(item => item.id !== 'b') })).toBe(edit(stored, [entryB, '']));
  });
  it('writes a new or changed entry of a list of one-line entries on one line', () => {
    const flat = 'version: 1\nid: f\ntitle: F\narrangement: book\nitems:\n- {id: a, kind: note, path: notes/nb1/a.md}\n- {id: b, kind: note, path: "notes/nb1/b.md"}\n';
    const flatRow = compilationRow(parseCompilation(flat), owner) as Extract<CompilationRow, { kind: 'custom'; }>;
    const items = [{ ...flatRow.items[0], path: 'notes/nb1/moved.md' } as typeof flatRow.items[number], flatRow.items[1], { id: 'h', kind: 'heading' as const, title: 'Part two' }];
    expect(updateCompilationText(flat, { ...flatRow, items })).toBe(edit(flat, ['- {id: a, kind: note, path: notes/nb1/a.md}\n', '- {id: a, kind: note, path: notes/nb1/moved.md}\n'], ['path: "notes/nb1/b.md"}\n', 'path: "notes/nb1/b.md"}\n- {id: h, kind: heading, title: Part two}\n']));
  });
  it('writes a changed nested field in place of the old one, leaving the rest', () => {
    expect(updateCompilationText(stored, { ...row, study: { filter: 'due', dueFirst: true } })).toBe(edit(stored, ['study: {filter: all, dueFirst: true}\n', 'study:\n  filter: due\n  dueFirst: true\n']));
  });
  it('writes an emptied list as an empty flow list in its place', () => {
    expect(updateCompilationText(stored, { ...row, items: [] })).toBe(edit(stored, [`items:\n${entryA}${entryB}${entryC}`, 'items: []\n']));
  });
  it('writes the whole file when an edit in place would not read back, as when it breaks an alias', () => {
    const aliased = 'version: 1\nid: a\ntitle: &name Reading\ndescription: *name\narrangement: book\nitems: []\n';
    const aliasedRow = compilationRow(parseCompilation(aliased), owner);
    const text = updateCompilationText(aliased, { ...aliasedRow, name: 'Later' });
    expect(text).toBe(serializeCompilation(compilationFile({ ...aliasedRow, name: 'Later' })));
    expect(parseCompilation(text)).toMatchObject({ title: 'Later', description: 'Reading' });
  });
  it('writes the whole file when there is no stored text, or it does not open', () => {
    const full = serializeCompilation(compilationFile(row));
    expect(updateCompilationText(undefined, row)).toBe(full);
    expect(updateCompilationText('version: 1\nid: [oops\n', row)).toBe(full);
  });
});

describe('a moved file’s path over the stored text', () => {
  it('rewrites only the entry that names the moved file, keeping its comment', () => {
    expect(relocateCompilation(stored, path => path.replace('/c.md', '/z.md'))).toBe(edit(stored, [entryC, '  - id: c # last one\n    kind: note\n    path: notes/nb1/z.md\n']));
  });
});

describe('a merged compilation over the stored text', () => {
  it('keeps the stored text of every field neither side changed', () => {
    const local = edit(stored, ['arrangement: lane\n', 'arrangement: book\n']);
    const remote = edit(stored, ["'Seminar: week 3'", "'Seminar: week 4'"]);
    expect(mergeCompilationText(stored, local, remote)).toEqual({ conflict: false, text: edit(remote, ['arrangement: lane\n', 'arrangement: book\n']) });
  });
});
