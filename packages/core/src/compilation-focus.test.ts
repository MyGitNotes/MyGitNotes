import { describe, expect, it } from 'vitest';
import { compilationFields, compilationFile, type CompilationRow, compilationRow, copyCompilation, parseCompilation, relocateCompilation, serializeCompilation } from './compilation.js';
import { mergeCompilationText } from './compilation-merge.js';

// The example of the focus-compilation spec's file format: the owner's named Focus 「當次團務」 after conversion.
const example = `version: 1
id: 261b9cae-5222-403d-a9bf-5bd691f55b39
title: 當次團務
arrangement: focus
items:
  - id: n1
    kind: note
    path: my-notes/notes/sos-02/prep/PREP-004.md
  - id: n2
    kind: note
    path: my-notes/notes/sos-02/sources/manuscript-notes/chapter-1.md
  - id: n3
    kind: note
    path: my-notes/notes/sos-02/音樂板.compilation.yml
  - id: n4
    kind: note
    path: my-notes/notes/sos-02/prep/reference-spirit-photography.md
  - id: n5
    kind: note
    path: my-notes/notes/sos-02/characters/roster.md
  - id: n6
    kind: note
    path: my-notes/notes/sos-02/角色.compilation.yml
focus:
  root:
    kind: split
    id: major-left
    orientation: horizontal
    children:
      - { kind: pane, id: p1, tabs: [{ item: n1 }, { item: n2 }] }
      - kind: split
        id: major-left-1
        orientation: vertical
        children:
          - { kind: pane, id: p2, tabs: [{ item: n3 }, { item: n4 }] }
          - { kind: pane, id: p3, tabs: [{ item: n5 }, { item: n6 }] }
`;
const owner = { notebookId: 'sos-02', path: 'my-notes/notes/sos-02/當次團務.compilation.yml' };
const written = (row: CompilationRow) => serializeCompilation(compilationFile(row));
const rowOf = (raw: string) => compilationRow(parseCompilation(raw), owner);
const dynamic = (focus: string) => `version: 1\nid: d\ntitle: D\narrangement: focus\nsource: { kind: tag, tag: clue }\nfocus:\n  root: ${focus}\n`;
const custom = (focus: string) => `version: 1\nid: c\ntitle: C\narrangement: book\nitems:\n  - { id: h1, kind: heading, title: One }\n  - { id: n1, kind: note, path: notes/a.md }\n  - { id: f1, kind: folder, path: notes/sub }\nfocus:\n  root: ${focus}\n`;
const refusal = (raw: string) => {
  try {
    parseCompilation(raw);
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error('The file opened');
};
const panes = (count: number) => `{ kind: split, id: s1, orientation: horizontal, children: [${Array.from({ length: count }, (_, index) => `{ kind: pane, id: p${index + 1}, tabs: [] }`).join(', ')}] }`;

describe('the focus block', () => {
  it('round-trips the format example byte for byte through the row the app edits', () => {
    const row = rowOf(example);
    expect(row).toMatchObject({ kind: 'custom', view: 'focus', focus: { root: { kind: 'split', id: 'major-left' } } });
    expect(written(row)).toBe(example);
    expect(parseCompilation(written(row))).toEqual(parseCompilation(example));
  });

  it('writes each tab list and leaf pane on one line and every split in block style', () => {
    const row = rowOf(custom('{ kind: pane, id: p1, tabs: [] }'));
    const next = written({ ...row, focus: { root: { kind: 'split', id: 's1', orientation: 'vertical', children: [{ kind: 'pane', id: 'p1', size: 40, tabs: [{ item: 'n1' }, { path: 'notes/odd, name: #1.md' }] }, { kind: 'pane', id: 'p2', size: 60, tabs: [] }] } } });
    expect(next).toContain(['focus:', '  root:', '    kind: split', '    id: s1', '    orientation: vertical', '    children:', '      - { kind: pane, id: p1, size: 40, tabs: [{ item: n1 }, { path: "notes/odd, name: #1.md" }] }', '      - { kind: pane, id: p2, size: 60, tabs: [] }', ''].join('\n'));
    expect(parseCompilation(next).focus).toEqual(compilationFile({ ...row, focus: parseCompilation(next).focus }).focus);
    expect(written({ ...row, focus: { root: { kind: 'pane', id: 'p1', tabs: [{ path: 'notes/thesis/syllabus.md' }] } } })).toContain('focus:\n  root: { kind: pane, id: p1, tabs: [{ path: notes/thesis/syllabus.md }] }\n');
  });

  it('round-trips a split whose panes carry sizes byte for byte, size between id and tabs', () => {
    // A book, as a named Focus would drop the note items its panes no longer name.
    const raw = example.replace('arrangement: focus', 'arrangement: book').replace(/focus:\n[\s\S]*$/, 'focus:\n  root:\n    kind: split\n    id: s1\n    orientation: horizontal\n    children:\n      - { kind: pane, id: p1, size: 40, tabs: [{ item: n1 }, { item: n2 }] }\n      - { kind: pane, id: p2, size: 60, tabs: [{ path: notes/b.md }] }\n');
    expect(rowOf(raw).focus?.root).toMatchObject({ children: [{ size: 40 }, { size: 60 }] });
    expect(written(rowOf(raw))).toBe(raw);
  });

  it('drops a later duplicate tab of a pane on read and keeps the same tab in another pane', () => {
    const file = parseCompilation(custom('{ kind: split, id: s1, orientation: horizontal, children: [{ kind: pane, id: p1, tabs: [{ item: n1 }, { path: notes/b.md }, { item: n1 }] }, { kind: pane, id: p2, tabs: [{ item: n1 }] }] }'));
    expect(file.focus).toEqual({ root: { kind: 'split', id: 's1', orientation: 'horizontal', children: [{ kind: 'pane', id: 'p1', tabs: [{ item: 'n1' }, { path: 'notes/b.md' }] }, { kind: 'pane', id: 'p2', tabs: [{ item: 'n1' }] }] } });
  });

  it('accepts path tabs of either kind of compilation, whatever they name', () => {
    expect(parseCompilation(dynamic('{ kind: pane, id: p1, tabs: [{ path: notes/elsewhere.md }] }')).focus).toEqual({ root: { kind: 'pane', id: 'p1', tabs: [{ path: 'notes/elsewhere.md' }] } });
    expect(parseCompilation(custom('{ kind: pane, id: p1, tabs: [{ path: other/notebook/loose.md }, { item: n1 }] }')).focus?.root).toMatchObject({ tabs: [{ path: 'other/notebook/loose.md' }, { item: 'n1' }] });
  });

  it('refuses each invalid focus naming its field', () => {
    expect(refusal(dynamic('{ kind: pane, id: p1, tabs: [{ item: n1 }] }'))).toBe('focus.root.tabs.0.item: A dynamic compilation names a tab by path');
    expect(refusal(custom('{ kind: split, id: s1, orientation: horizontal, children: [{ kind: pane, id: p1, tabs: [{ item: h1 }] }, { kind: pane, id: p2, tabs: [{ item: f1 }] }] }'))).toBe('focus.root.children.0.tabs.0.item: Tab names no note item: h1; focus.root.children.1.tabs.0.item: Tab names no note item: f1');
    expect(refusal(custom('{ kind: pane, id: p1, tabs: [{ item: gone }] }'))).toBe('focus.root.tabs.0.item: Tab names no note item: gone');
    expect(refusal(custom(panes(9)))).toBe('focus: Focus layout has too many panes');
    expect(parseCompilation(custom(panes(8))).focus?.root).toMatchObject({ kind: 'split' });
    const deep = (levels: number): string => levels === 0 ? '{ kind: pane, id: leaf, tabs: [] }' : `{ kind: split, id: s${levels}, orientation: ${levels % 2 ? 'horizontal' : 'vertical'}, children: [{ kind: pane, id: p${levels}, tabs: [] }, ${deep(levels - 1)}] }`;
    expect(parseCompilation(custom(deep(4))).focus).toBeDefined();
    expect(refusal(custom(deep(5)))).toBe('focus: Focus layout is nested too deeply');
    expect(refusal(custom(deep(12)))).toBe('focus: Focus layout is nested too deeply');
    const tabs = (count: number) => `{ kind: pane, id: p1, tabs: [${Array.from({ length: count }, (_, index) => `{ path: notes/t${index}.md }`).join(', ')}] }`;
    expect(parseCompilation(custom(tabs(100))).focus).toBeDefined();
    expect(refusal(custom(tabs(101)))).toBe('focus: Focus layout has too many tabs');
    expect(refusal(custom('{ kind: split, id: p1, orientation: horizontal, children: [{ kind: pane, id: p1, tabs: [] }, { kind: pane, id: p2, tabs: [] }] }'))).toBe('focus: Duplicate Focus node id');
    expect(refusal(custom('{ kind: split, id: s1, orientation: horizontal, children: [{ kind: pane, id: p1, size: 0, tabs: [] }, { kind: pane, id: p2, tabs: [] }] }'))).toMatch(/^focus\.root\.children\.0\.size: /);
    expect(refusal(custom('{ kind: pane, id: p1, size: 12.5, tabs: [] }'))).toMatch(/^focus\.root\.size: /);
    expect(refusal(custom('{ kind: pane, id: "p 1", tabs: [] }'))).toMatch(/^focus\.root\.id: /);
  });

  it('keeps focus through a book edit, a board edit and an arrangement switch', () => {
    const row = rowOf(example) as Extract<CompilationRow, { kind: 'custom'; }>;
    const focus = parseCompilation(example).focus;
    const reordered = { ...row, items: [...row.items].reverse() };
    expect(compilationFile(reordered).focus).toEqual(focus);
    expect(compilationFile({ ...row, board: { cards: [{ item: 'n1', x: 0, y: 0 }] } }).focus).toEqual(focus);
    const lane = compilationFile({ ...row, view: 'small' });
    expect(lane).toMatchObject({ arrangement: 'lane', size: 'small', focus });
    const back = compilationRow(parseCompilation(serializeCompilation(lane)), owner);
    expect(compilationFile({ ...back, view: 'focus' })).toMatchObject({ arrangement: 'focus', size: 'small', focus });
  });

  it('drops the tabs of a removed item and keeps the pane it emptied', () => {
    const row = rowOf(example) as Extract<CompilationRow, { kind: 'custom'; }>;
    const file = compilationFile({ ...row, items: row.items.filter(item => item.id !== 'n1' && item.id !== 'n2') });
    expect(file.focus?.root).toMatchObject({ kind: 'split', children: [{ kind: 'pane', id: 'p1', tabs: [] }, { kind: 'split', children: [{ id: 'p2', tabs: [{ item: 'n3' }, { item: 'n4' }] }, { id: 'p3' }] }] });
    expect(parseCompilation(serializeCompilation(file)).focus).toEqual(file.focus);
    // A compilation made dynamic keeps its path tabs only.
    const turned = compilationFile({ ...row, kind: 'dynamic', source: { kind: 'tag', tag: 'clue', notebookId: 'sos-02' }, focus: { root: { kind: 'pane', id: 'p1', tabs: [{ item: 'n1' }, { path: 'notes/a.md' }] } } } as CompilationRow);
    expect(turned.focus).toEqual({ root: { kind: 'pane', id: 'p1', tabs: [{ path: 'notes/a.md' }] } });
  });

  it('rewrites path tabs when files move, keeping each pane on its line', () => {
    const raw = custom('{ kind: split, id: s1, orientation: horizontal, children: [{ kind: pane, id: p1, tabs: [{ item: n1 }, { path: notes/b.md }] }, { kind: split, id: s2, orientation: vertical, children: [{ kind: pane, id: p2, tabs: [{ path: notes/c.md }] }, { kind: pane, id: p3, tabs: [{ path: notes/b.md }] }] }] }');
    const move = (path: string) => path === 'notes/b.md' ? 'archive/b.md' : path === 'notes/a.md' ? 'archive/a.md' : path;
    const next = relocateCompilation(raw, move)!;
    expect(next).toBe(raw.replaceAll('notes/b.md', 'archive/b.md').replace('path: notes/a.md', 'path: archive/a.md'));
    expect(parseCompilation(next).focus?.root).toMatchObject({ children: [{ tabs: [{ item: 'n1' }, { path: 'archive/b.md' }] }, { children: [{ tabs: [{ path: 'notes/c.md' }] }, { tabs: [{ path: 'archive/b.md' }] }] }] });
    expect(relocateCompilation(raw, path => path === 'notes/c.md' ? 'archive/c.md' : path)).toContain('{ path: archive/c.md }');
    expect(relocateCompilation(raw, path => path)).toBeNull();
    // A file as the app writes it changes only the moved paths.
    const loose = example.replace('{ item: n5 }, { item: n6 }', '{ item: n5 }, { path: my-notes/notes/sos-02/loose.md }');
    const moved = (path: string) => path.replace('sos-02/', 'sos-03/');
    expect(relocateCompilation(loose, moved)).toBe(loose.replaceAll('sos-02/', 'sos-03/'));
  });

  it('maps item tabs through the copy’s fresh item ids', () => {
    let counter = 0;
    const copy = copyCompilation(parseCompilation(custom('{ kind: pane, id: p1, tabs: [{ item: n1 }, { path: notes/b.md }] }')), [], () => `x${++counter}`);
    const n1 = copy.items!.find(item => item.kind === 'note')!.id;
    expect(copy.focus).toEqual({ root: { kind: 'pane', id: 'p1', tabs: [{ item: n1 }, { path: 'notes/b.md' }] } });
    expect(() => parseCompilation(serializeCompilation(copy))).not.toThrow();
  });

  it('merges by node id: each side’s node, both sides alike, and a conflict', () => {
    const tabs = (p1: string, p3: string) => example.replace('id: p1, tabs: [{ item: n1 }, { item: n2 }]', `id: p1, tabs: [${p1}]`).replace('id: p3, tabs: [{ item: n5 }, { item: n6 }]', `id: p3, tabs: [${p3}]`);
    const local = tabs('{ item: n2 }, { item: n1 }', '{ item: n5 }, { item: n6 }');
    const remote = tabs('{ item: n1 }, { item: n2 }', '{ item: n6 }');
    const merged = mergeCompilationText(example, local, remote);
    expect(merged).toMatchObject({ conflict: false });
    expect(parseCompilation((merged as { text: string; }).text).focus).toEqual(parseCompilation(tabs('{ item: n2 }, { item: n1 }', '{ item: n6 }')).focus);
    // Both sides closing the same tab agree, beside a split one side made.
    const both = tabs('{ item: n1 }', '{ item: n5 }, { item: n6 }');
    const split = both.replace('      - { kind: pane, id: p1, tabs: [{ item: n1 }] }\n', '      - kind: split\n        id: s1\n        orientation: vertical\n        children:\n          - { kind: pane, id: p1, tabs: [{ item: n1 }] }\n          - { kind: pane, id: p4, tabs: [{ item: n2 }] }\n');
    const agreed = mergeCompilationText(example, split, both);
    expect(agreed).toEqual({ conflict: false, text: split });
    expect(mergeCompilationText(example, both, both)).toEqual({ conflict: false, text: both });
    // Two different edits of one pane's tabs conflict, as do a removal and a change of one node.
    expect(mergeCompilationText(example, local, tabs('{ item: n1 }', '{ item: n5 }, { item: n6 }'))).toEqual({ conflict: true });
    const merged1 = example.replace(/focus:\n[\s\S]*$/, 'focus:\n  root: { kind: pane, id: p1, tabs: [{ item: n1 }, { item: n2 }, { item: n3 }, { item: n4 }, { item: n5 }, { item: n6 }] }\n');
    expect(mergeCompilationText(example, merged1, remote)).toEqual({ conflict: true });
  });

  it('lists the Focus counts and the arrangement', () => {
    expect(compilationFields(example, owner.path).metadata).toMatchObject({ arrangement: 'focus', itemCount: 6, focus: { panes: 3, tabs: 6 } });
    expect(compilationFields(custom('{ kind: pane, id: p1, tabs: [] }'), 'notes/c.compilation.yml').metadata.focus).toEqual({ panes: 1, tabs: 0 });
    expect(compilationFields(dynamic('{ kind: pane, id: p1, tabs: [{ item: n1 }] }'), 'notes/d.compilation.yml').invalid).toBe('focus.root.tabs.0.item: A dynamic compilation names a tab by path');
  });
});
