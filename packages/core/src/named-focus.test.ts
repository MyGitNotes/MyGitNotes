import { describe, expect, it } from 'vitest';
import { compilationFile, type CompilationRow, compilationRow, parseCompilation, serializeCompilation } from './compilation.js';
import type { FocusLayout } from './focus-page.js';
import { compilationToFocus, fitFocusItems, focusFromPanes, focusToCompilation, isNamedFocus, NamedFocusError, toFocusRefusal } from './named-focus.js';

type Custom = Extract<CompilationRow, { kind: 'custom'; }>;
const nb = 'r~nb';
const note = (id: string, path = `notes/nb/${id}.md`) => ({ id, kind: 'note' as const, notebookId: nb, path });
const heading = { id: 'h1', kind: 'heading' as const, title: 'Part one' };
const folder = { id: 'f1', kind: 'folder' as const, notebookId: nb, path: 'notes/nb/sub' };
const asset = { id: 'a1', kind: 'asset' as const, notebookId: nb, path: 'notes/nb/assets/one.png' };
const video = { id: 'v1', kind: 'youtube' as const, videoId: 'dQw4w9WgXcQ', start: 0 };
const inner = note('c1', 'notes/nb/inner.compilation.yml');
const base = { id: 'desk', name: 'Desk', notebookId: nb, path: 'notes/nb/desk.compilation.yml' };
const named = (items: Custom['items'], focus?: Custom['focus'], extra: Partial<Custom> = {}): Custom => ({ ...base, kind: 'custom', view: 'focus', items, ...(focus ? { focus } : {}), ...extra });
const pane = (id: string, ...tabs: ({ item: string; } | { path: string; })[]) => ({ kind: 'pane' as const, id, tabs });

describe('isNamedFocus', () => {
  it('is a custom compilation arranged as Focus; a dynamic one never is', () => {
    expect(isNamedFocus(named([note('n1')]))).toBe(true);
    expect(isNamedFocus({ ...named([note('n1')]), view: 'book' })).toBe(false);
    expect(isNamedFocus({ ...base, kind: 'dynamic', view: 'focus', source: { kind: 'tag', tag: 'clue', notebookId: nb } })).toBe(false);
  });
});

describe('fitFocusItems', () => {
  it('drops a note or compilation item no tab names and keeps headings, folders, assets and videos', () => {
    const items = [heading, note('n1'), note('n2'), folder, asset, video, inner];
    const focus = { root: pane('p1', { item: 'n1' }) };
    expect(fitFocusItems(items, focus)).toEqual([heading, note('n1'), folder, asset, video]);
  });
  it('counts a path tab as naming the note item at its path', () => {
    const items = [note('n1'), note('n2')];
    expect(fitFocusItems(items, { root: pane('p1', { path: 'notes/nb/n2.md' }) })).toEqual([note('n2')]);
  });
  it('returns the same list when every note item has a tab, or when there is no focus block', () => {
    const items = [note('n1'), heading];
    expect(fitFocusItems(items, { root: pane('p1', { item: 'n1' }) })).toBe(items);
    expect(fitFocusItems(items, undefined)).toBe(items);
  });
  it('applies in compilationFile to a named Focus only, with the removed item’s board cards', () => {
    const items = [heading, note('n1'), note('n2'), folder];
    const focus = { root: pane('p1', { item: 'n1' }) };
    const board = { cards: [{ item: 'n1', x: 0, y: 0 }, { item: 'n2', x: 300, y: 0 }] };
    const file = compilationFile(named(items, focus, { board }));
    expect(file.items?.map(item => item.id)).toEqual(['h1', 'n1', 'f1']);
    expect(file.board?.cards?.map(card => 'item' in card ? card.item : undefined)).toEqual(['n1']);
    expect(compilationFile({ ...named(items, focus), view: 'book' }).items?.map(item => item.id)).toEqual(['h1', 'n1', 'n2', 'f1']);
    // Without a focus block nothing is dropped: a hand-written arrangement: focus file keeps its notes.
    expect(compilationFile(named(items)).items).toHaveLength(4);
  });
});

describe('focusFromPanes', () => {
  it('gives one note item per distinct path in tree order and item tabs in the same tree', () => {
    const tree: FocusLayout = { root: { kind: 'split', id: 'major-left', orientation: 'horizontal', children: [{ kind: 'pane', id: 'p1', size: 40, tabs: [{ kind: 'note', path: 'notes/nb/a.md' }, { kind: 'note', path: 'notes/nb/b.md' }] }, { kind: 'split', id: 's2', size: 60, orientation: 'vertical', children: [{ kind: 'pane', id: 'p2', tabs: [{ kind: 'note', path: 'notes/nb/inner.compilation.yml' }, { kind: 'note', path: 'notes/nb/a.md' }] }, { kind: 'pane', id: 'p3', tabs: [] }] }] } };
    const { items, focus } = focusFromPanes(tree);
    expect(items).toEqual([{ id: 'n1', kind: 'note', path: 'notes/nb/a.md' }, { id: 'n2', kind: 'note', path: 'notes/nb/b.md' }, { id: 'n3', kind: 'note', path: 'notes/nb/inner.compilation.yml' }]);
    expect(focus).toEqual({ root: { kind: 'split', id: 'major-left', orientation: 'horizontal', children: [{ kind: 'pane', id: 'p1', size: 40, tabs: [{ item: 'n1' }, { item: 'n2' }] }, { kind: 'split', id: 's2', size: 60, orientation: 'vertical', children: [{ kind: 'pane', id: 'p2', tabs: [{ item: 'n3' }, { item: 'n1' }] }, { kind: 'pane', id: 'p3', tabs: [] }] }] } });
  });
  it('writes a file that opens, and an empty Focus as one empty pane with no items', () => {
    const { items, focus } = focusFromPanes({ root: { kind: 'pane', id: 'p1', tabs: [{ kind: 'note', path: 'notes/nb/a.md' }] } });
    const raw = serializeCompilation({ version: 1, id: 'desk', title: 'Desk', arrangement: 'focus', items, focus });
    expect(raw).toContain('focus:\n  root: { kind: pane, id: p1, tabs: [{ item: n1 }] }\n');
    expect(parseCompilation(raw)).toMatchObject({ items, focus });
    expect(focusFromPanes({ root: { kind: 'pane', id: 'p1', tabs: [] } })).toEqual({ items: [], focus: { root: { kind: 'pane', id: 'p1', tabs: [] } } });
  });
});

describe('focusToCompilation', () => {
  it('changes only the display (arrangement and, for a lane, size)', () => {
    const row = named([heading, note('n1')], { root: pane('p1', { item: 'n1' }) }, { size: 'medium', board: { cards: [{ item: 'n1', x: 0, y: 0 }] } });
    expect(focusToCompilation(row, 'book')).toEqual({ ...row, view: 'book' });
    expect(focusToCompilation(row, 'thumbnail')).toEqual({ ...row, view: 'thumbnail' });
    expect(compilationFile(focusToCompilation(row, 'thumbnail'))).toEqual({ ...compilationFile(row), arrangement: 'lane', size: 'thumbnail' });
    expect(compilationFile(focusToCompilation(row, 'board'))).toEqual({ ...compilationFile(row), arrangement: 'board' });
  });
  it('refuses what is not a named Focus', () => {
    expect(() => focusToCompilation({ ...named([note('n1')]), view: 'book' }, 'board')).toThrow(NamedFocusError);
  });
});

describe('compilationToFocus', () => {
  const book = (items: Custom['items'], focus?: Custom['focus'], extra: Partial<Custom> = {}): Custom => named(items, focus, { view: 'book', ...extra });

  it('keeps a stored tree and adds untabbed note and compilation items to the first pane in item order', () => {
    const stored = { root: { kind: 'split' as const, id: 's1', orientation: 'horizontal' as const, children: [pane('p1', { item: 'n2' }), pane('p2', { item: 'n1' })] } };
    const row = book([heading, note('n1'), note('n2'), folder, note('n3'), inner, asset], stored);
    const next = compilationToFocus(row);
    expect(next).toEqual({ ...row, view: 'focus', focus: { root: { ...stored.root, children: [pane('p1', { item: 'n2' }, { item: 'n3' }, { item: 'c1' }), pane('p2', { item: 'n1' })] } } });
    expect(compilationFile(next).items).toEqual(compilationFile(row).items);
  });
  it('drops tabs naming items the row no longer has before adding the rest', () => {
    const next = compilationToFocus(book([note('n1')], { root: pane('p1', { item: 'gone' }) }));
    expect(next.focus).toEqual({ root: pane('p1', { item: 'n1' }) });
  });
  it('treats a path tab as the tab of the item at its path', () => {
    const next = compilationToFocus(book([note('n1'), note('n2')], { root: pane('p1', { path: 'notes/nb/n1.md' }) }));
    expect(next.focus).toEqual({ root: pane('p1', { path: 'notes/nb/n1.md' }, { item: 'n2' }) });
  });
  it('builds one pane of every note and compilation item without a stored tree, keeping the other items', () => {
    const items = [heading, note('n1'), folder, inner, video, note('n2')];
    const next = compilationToFocus(book(items));
    expect(next).toEqual({ ...book(items), view: 'focus', focus: { root: pane('p1', { item: 'n1' }, { item: 'c1' }, { item: 'n2' }) } });
    expect(parseCompilation(serializeCompilation(compilationFile(next))).items?.map(item => item.id)).toEqual(['h1', 'n1', 'f1', 'c1', 'v1', 'n2']);
  });
  it('keeps the lane size the file stores, adding none it left out', () => {
    expect(compilationFile(compilationToFocus(book([note('n1')], undefined, { view: 'medium', size: 'medium' })))).toMatchObject({ arrangement: 'focus', size: 'medium' });
    expect(compilationFile(compilationToFocus(book([note('n1')], undefined, { view: 'medium' })))).toMatchObject({ arrangement: 'focus', size: 'medium' });
    expect(compilationFile(compilationToFocus(book([note('n1')], undefined, { view: 'small' })))).not.toHaveProperty('size');
    expect(compilationFile(compilationToFocus(book([note('n1')], undefined, { size: 'thumbnail' })))).toMatchObject({ size: 'thumbnail' });
  });
  it('refuses a dynamic compilation and one with more than 100 tabbable items', () => {
    const dynamic: CompilationRow = { ...base, kind: 'dynamic', view: 'book', source: { kind: 'tag', tag: 'clue', notebookId: nb } };
    expect(toFocusRefusal(dynamic)).toBe('dynamic');
    expect(() => compilationToFocus(dynamic)).toThrow(expect.objectContaining({ code: 'dynamic' }));
    const many = (count: number) => book([heading, ...Array.from({ length: count }, (_, index) => note(`n${index}`))]);
    expect(toFocusRefusal(many(100))).toBeUndefined();
    expect(compilationToFocus(many(100)).focus?.root).toMatchObject({ kind: 'pane', tabs: { length: 100 } });
    expect(toFocusRefusal(many(101))).toBe('tab-limit');
    expect(() => compilationToFocus(many(101))).toThrow(expect.objectContaining({ code: 'tab-limit' }));
    // A stored tree holding an item twice counts its tabs.
    const twice = book(many(99).items, { root: { kind: 'split', id: 's1', orientation: 'horizontal', children: [pane('p1', { item: 'n0' }), pane('p2', { item: 'n0' })] } });
    expect(toFocusRefusal(twice)).toBeUndefined();
    expect(toFocusRefusal({ ...twice, items: [...twice.items, note('n99')] })).toBe('tab-limit');
  });
});

describe('a round trip', () => {
  it('gives back the same row both ways', () => {
    const file = parseCompilation(`version: 1
id: desk
title: Desk
arrangement: focus
items:
  - { id: h1, kind: heading, title: Part one }
  - { id: n1, kind: note, path: notes/nb/a.md }
  - { id: f1, kind: folder, path: notes/nb/sub }
  - { id: n2, kind: note, path: notes/nb/inner.compilation.yml }
focus:
  root:
    kind: split
    id: s1
    orientation: horizontal
    children:
      - { kind: pane, id: p1, size: 30, tabs: [{ item: n2 }] }
      - { kind: pane, id: p2, size: 70, tabs: [{ item: n1 }] }
`);
    const row = compilationRow(file, { notebookId: nb, path: base.path });
    for (const display of ['book', 'board', 'small'] as const) {
      const compilation = focusToCompilation(row, display);
      expect(isNamedFocus(compilation)).toBe(false);
      expect(compilationToFocus(compilation)).toEqual(row);
      expect(compilationFile(compilationToFocus(compilation))).toEqual(file);
    }
    // A lane of another size stores it, and the Focus keeps it.
    expect(compilationToFocus(focusToCompilation(row, 'medium'))).toEqual({ ...row, size: 'medium' });
    const asBook = focusToCompilation(row, 'book');
    expect(focusToCompilation(compilationToFocus(asBook), 'book')).toEqual(asBook);
  });
});
