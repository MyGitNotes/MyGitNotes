import { describe, expect, it } from 'vitest';
import { compilationFile, type CompilationRow, compilationRow, parseCompilation, serializeCompilation } from './compilation.js';
import { type FocusLayout, focusPanes } from './focus-page.js';
import { compilationToFocus, fitFocusItems, focusFromPanes, focusToCompilation, isNamedFocus, NamedFocusError, namedFocusPanes, toFocusRefusal, withFocusPanes } from './named-focus.js';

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

describe('the panes the Notes page edits', () => {
  const tabs = (...paths: string[]) => paths.map(path => ({ kind: 'note' as const, path }));
  const notebookOf = (path: string) => path.startsWith('notes/other/') ? 'r~other' : nb;

  it('name each tab by its note’s path: an item tab its item’s, a hand-written path tab as written, node ids and sizes kept', () => {
    const row = named([heading, note('n1'), note('n2')], { root: { kind: 'split', id: 's1', orientation: 'horizontal', children: [{ ...pane('p1', { item: 'n2' }, { path: 'notes/nb/loose.md' }), size: 40 }, { ...pane('p2', { item: 'n1' }), size: 60 }] } });
    expect(namedFocusPanes(row)).toEqual({ root: { kind: 'split', id: 's1', orientation: 'horizontal', children: [{ kind: 'pane', id: 'p1', size: 40, tabs: tabs('notes/nb/n2.md', 'notes/nb/loose.md') }, { kind: 'pane', id: 'p2', size: 60, tabs: tabs('notes/nb/n1.md') }] } });
  });
  it('show a file without a stored tree as one pane of its note items, as 轉成 Focus would, so the first write keeps them', () => {
    expect(namedFocusPanes(named([heading, note('n1'), inner, folder]))).toEqual({ root: { kind: 'pane', id: 'p1', tabs: tabs('notes/nb/n1.md', 'notes/nb/inner.compilation.yml') } });
  });
  it('turn a hand-written path tab into an item tab on the next write: the note item at its path, or a new one', () => {
    const row = named([heading, note('n1'), note('n2')], { root: pane('p1', { item: 'n1' }, { path: 'notes/nb/n2.md' }, { path: 'notes/nb/loose.md' }) });
    const next = withFocusPanes(row, namedFocusPanes(row), notebookOf);
    expect(next.focus).toEqual({ root: pane('p1', { item: 'n1' }, { item: 'n2' }, { item: 'n3' }) });
    expect(next.items).toEqual([heading, note('n1'), note('n2'), note('n3', 'notes/nb/loose.md')]);
    expect(serializeCompilation(compilationFile(next))).toContain('tabs: [{ item: n1 }, { item: n2 }, { item: n3 }]');
  });
  it('add a note opened into it as its last item with an item tab, from any notebook, and drop the note item whose last tab closed', () => {
    const row = named([note('n1'), heading, note('n2')], { root: pane('p1', { item: 'n1' }, { item: 'n2' }) });
    const opened = withFocusPanes(row, { root: { kind: 'pane', id: 'p1', tabs: tabs('notes/nb/n1.md', 'notes/nb/n2.md', 'notes/other/far.md') } }, notebookOf);
    expect(opened.items.at(-1)).toEqual({ id: 'n3', kind: 'note', notebookId: 'r~other', path: 'notes/other/far.md' });
    expect(opened.focus).toEqual({ root: pane('p1', { item: 'n1' }, { item: 'n2' }, { item: 'n3' }) });
    const closed = withFocusPanes(opened, { root: { kind: 'pane', id: 'p1', tabs: tabs('notes/nb/n2.md', 'notes/other/far.md') } }, notebookOf);
    expect(compilationFile(closed).items?.map(item => item.id)).toEqual(['h1', 'n2', 'n3']);
  });
  it('give a note open in two panes one item, and a new item the first free n<k> id', () => {
    const row = named([note('n1'), note('n3')], { root: pane('p1', { item: 'n1' }, { item: 'n3' }) });
    const next = withFocusPanes(row, { root: { kind: 'split', id: 's1', orientation: 'vertical', children: [{ kind: 'pane', id: 'p1', tabs: tabs('notes/nb/new.md', 'notes/nb/n1.md') }, { kind: 'pane', id: 'p2', tabs: tabs('notes/nb/new.md', 'notes/nb/n3.md') }] } }, notebookOf);
    expect(next.items.map(item => item.id)).toEqual(['n1', 'n3', 'n2']);
    expect(next.focus).toEqual({ root: { kind: 'split', id: 's1', orientation: 'vertical', children: [pane('p1', { item: 'n2' }, { item: 'n1' }), pane('p2', { item: 'n2' }, { item: 'n3' })] } });
  });
  it('show a note item no stored tab names in the first pane, as 轉成 Focus would, so the next write keeps it', () => {
    const row = named([note('n1'), heading, note('n2')], { root: { kind: 'split', id: 's1', orientation: 'horizontal', children: [pane('p1', { item: 'n1' }), pane('p2')] } });
    expect(namedFocusPanes(row)).toEqual({ root: { kind: 'split', id: 's1', orientation: 'horizontal', children: [{ kind: 'pane', id: 'p1', tabs: tabs('notes/nb/n1.md', 'notes/nb/n2.md') }, { kind: 'pane', id: 'p2', tabs: [] }] } });
    expect(compilationFile(withFocusPanes(row, namedFocusPanes(row), notebookOf)).items?.map(item => item.id)).toEqual(['n1', 'h1', 'n2']);
  });
  it('refuse to write a file whose stored tabs and untabbed note items pass the tab limit, rather than drop the untabbed ones', () => {
    // 50 notes open in two panes (100 tabs) and one more note item no tab names: 101 tabs would be needed.
    const many = Array.from({ length: 51 }, (_, index) => note(`n${index + 1}`));
    const both = many.slice(0, 50).map(item => ({ item: item.id }));
    const row = named([heading, ...many], { root: { kind: 'split', id: 's1', orientation: 'horizontal', children: [pane('p1', ...both), pane('p2', ...both)] } });
    expect(toFocusRefusal(row)).toBe('tab-limit');
    expect(focusPanes(namedFocusPanes(row)).flatMap(current => current.tabs)).toHaveLength(100);
    expect(() => withFocusPanes(row, namedFocusPanes(row), notebookOf)).toThrow(NamedFocusError);
  });
  it('keep the same row when the panes name what the file names', () => {
    const row = named([note('n1'), heading], { root: pane('p1', { item: 'n1' }) });
    expect(withFocusPanes(row, namedFocusPanes(row), notebookOf)).toEqual(row);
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

describe('note items that share a path', () => {
  it('survive a Focus write and the round trip back while a tab names their path', () => {
    const intro = { ...note('n1', 'notes/nb/a.md'), anchor: 'Intro' };
    const method = { ...note('n2', 'notes/nb/a.md'), anchor: 'Method' };
    const plain = note('n4', 'notes/nb/a.md');
    const book: Custom = { ...base, kind: 'custom', view: 'book', items: [intro, method, note('n3'), plain] };
    const focus = compilationToFocus(book);
    const written = withFocusPanes(focus, namedFocusPanes(focus), () => nb);
    expect(compilationFile(written).items?.map(item => item.id)).toEqual(['n1', 'n2', 'n3', 'n4']);
    const back = compilationFile(focusToCompilation(written, 'book'));
    expect(back.items?.map(item => item.id)).toEqual(['n1', 'n2', 'n3', 'n4']);
    // Closing the note's last tab drops all of them.
    const closed = withFocusPanes(written, { root: { kind: 'pane', id: 'p1', tabs: [{ path: 'notes/nb/n3.md' }] } }, () => nb);
    expect(compilationFile(closed).items?.map(item => item.id)).toEqual(['n3']);
  });
});

describe('a pane with two tabs of one path', () => {
  it('writes one item tab for them', () => {
    const intro = { ...note('n1', 'notes/nb/a.md'), anchor: 'Intro' };
    const method = { ...note('n2', 'notes/nb/a.md'), anchor: 'Method' };
    const focus = compilationToFocus({ ...base, kind: 'custom', view: 'book', items: [intro, method, note('n3')] });
    const written = withFocusPanes(focus, namedFocusPanes(focus), () => nb);
    expect(written.focus).toEqual({ root: pane('p1', { item: 'n1' }, { item: 'n3' }) });
    expect(written.items.map(item => item.id)).toEqual(['n1', 'n2', 'n3']);
  });
});
