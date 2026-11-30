import { describe, expect, it } from 'vitest';
import { COMPILATION_MAX_ITEMS, compilationFields, type CompilationRow, compilationRow, parseCompilation } from './compilation.js';
import { cardFolder, compilationsContaining, filingPlan, INBOX_FOLDER, inboxFolder, isCardBoxRow, suggestCompilations } from './compilation-filing.js';

const scope = ['notes/one', 'notes/two'];
const notebookOf = (path: string) => path.startsWith('notes/two/') ? 'two' : path.startsWith('notes/one/') ? 'one' : undefined;
/** A row read from a file, as the app holds it; `id` names it and its file `notes/<notebook>/<id>.compilation.yml`. */
const make = (id: string, body: string, notebook = 'one'): CompilationRow => compilationRow(parseCompilation(`version: 1\nid: ${id}\ntitle: ${id}\n${body}`, scope), { notebookId: notebook, path: `notes/${notebook}/${id}.compilation.yml` }, notebookOf);
const items = (...lines: string[]) => `items:\n${lines.map(line => `  - ${line}`).join('\n')}\n`;
const note = (path: string, extra: { tags?: string[]; status?: string; metadata?: Record<string, unknown>; notebookId?: string; } = {}) => ({ notebookId: extra.notebookId ?? notebookOf(path) ?? 'one', path, tags: extra.tags ?? [], metadata: extra.metadata ?? {}, ...(extra.status ? { status: extra.status } : {}) });
let counter = 0;
const makeId = () => `new${++counter}`;
const ids = (row: CompilationRow) => row.kind === 'custom' ? row.items.map(item => item.id) : [];

const card = note('notes/one/zettel/card.md', { tags: ['method'] });
const pinned = make('pinned', `arrangement: lane\n${items('{ id: a, kind: note, path: notes/one/zettel/card.md }')}`);
const otherCustom = make('other', `arrangement: book\n${items('{ id: b, kind: note, path: notes/one/other.md }')}`);
const tagged = make('tagged', 'arrangement: book\nsource: { kind: tag, tag: method }\n');
const otherTag = make('other-tag', 'arrangement: book\nsource: { kind: tag, tag: physics }\n');
const foldered = make('foldered', 'arrangement: board\nsource: { kind: folder, path: notes/one/zettel }\n');
const otherFolder = make('other-folder', 'arrangement: book\nsource: { kind: folder, path: notes/one/drafts }\n');
const filter = make('filter', 'arrangement: lane\nsource: { kind: filter, tags: [method], status: done }\n');

describe('compilationsContaining', () => {
  it('finds a note in a custom compilation, a tag one by its tag and a folder one by its folder, and in none other', () => {
    const rows = [pinned, otherCustom, tagged, otherTag, foldered, otherFolder, filter];
    expect(compilationsContaining(card, rows, [card]).map(row => row.id)).toEqual(['pinned', 'tagged', 'foldered']);
  });
  it('keeps a note missing from the catalogue in the custom compilations that pin it only', () => {
    expect(compilationsContaining(card, [pinned, tagged, foldered], []).map(row => row.id)).toEqual(['pinned']);
  });
  it('ignores a study status filter, which narrows what is studied, not what is held', () => {
    const studied = { ...pinned, study: { filter: 'all' as const, dueFirst: false, status: 'done' } };
    expect(compilationsContaining(card, [studied], [card]).map(row => row.id)).toEqual(['pinned']);
  });
});

describe('filingPlan into a custom compilation', () => {
  const chapters = make('chapters', `arrangement: lane\n${items('{ id: h1, kind: heading, title: One }', '{ id: x, kind: note, path: notes/one/x.md }', '{ id: h2, kind: heading, title: Two }', '{ id: y, kind: note, path: notes/one/y.md }')}`);
  const fresh = note('notes/one/fresh.md');

  it('appends the note as the last item when no place is chosen', () => {
    const plan = filingPlan(chapters, [fresh], { makeId });
    expect(plan.kind).toBe('items');
    if (plan.kind !== 'items') return;
    expect(plan.row.items.at(-1)).toEqual({ id: expect.any(String), kind: 'note', path: 'notes/one/fresh.md', notebookId: 'one' });
    expect(ids(plan.row).slice(0, 4)).toEqual(['h1', 'x', 'h2', 'y']);
    expect(plan.added).toEqual([fresh]);
    expect(plan.skipped).toEqual([]);
  });
  it('inserts right after a chosen item, several notes in selection order', () => {
    const second = note('notes/two/second.md');
    const plan = filingPlan(chapters, [fresh, second], { at: { after: 'x' }, makeId: () => `id-${++counter}` });
    if (plan.kind !== 'items') throw new Error(`expected items, got ${plan.kind}`);
    const paths = plan.row.items.map(item => item.kind === 'note' ? item.path : item.id);
    expect(paths).toEqual(['h1', 'notes/one/x.md', 'notes/one/fresh.md', 'notes/two/second.md', 'h2', 'notes/one/y.md']);
    // An item of another notebook of the repository carries its own notebook.
    expect(plan.row.items[3]).toMatchObject({ notebookId: 'two' });
  });
  it('lands at the end of a chosen chapter, before the next heading', () => {
    const plan = filingPlan(chapters, [fresh], { at: { chapter: 'h1' }, makeId });
    if (plan.kind !== 'items') throw new Error(`expected items, got ${plan.kind}`);
    expect(plan.row.items.map(item => item.kind === 'note' ? item.path : item.id)).toEqual(['h1', 'notes/one/x.md', 'notes/one/fresh.md', 'h2', 'notes/one/y.md']);
  });
  it('appends when the chosen item or chapter is gone, as a chapter insertion does', () => {
    for (const at of [{ after: 'missing' }, { chapter: 'missing' }]) {
      const plan = filingPlan(chapters, [fresh], { at, makeId });
      if (plan.kind !== 'items') throw new Error(`expected items, got ${plan.kind}`);
      expect(plan.row.items.at(-1)).toMatchObject({ path: 'notes/one/fresh.md' });
    }
  });
  it('skips a note it already holds and counts it, and adds nothing for a note chosen twice', () => {
    const x = note('notes/one/x.md');
    const plan = filingPlan(chapters, [x, fresh, fresh], { makeId });
    if (plan.kind !== 'items') throw new Error(`expected items, got ${plan.kind}`);
    expect(plan.added).toEqual([fresh]);
    expect(plan.skipped).toEqual([x]);
    expect(plan.row.items).toHaveLength(5);
    const none = filingPlan(chapters, [x], { makeId });
    if (none.kind !== 'items') throw new Error(`expected items, got ${none.kind}`);
    expect(none.added).toEqual([]);
    expect(none.row.items).toEqual(chapters.kind === 'custom' ? chapters.items : []);
  });
  it('gives every new item a fresh id', () => {
    const plan = filingPlan(chapters, [fresh, note('notes/one/other.md')]);
    if (plan.kind !== 'items') throw new Error(`expected items, got ${plan.kind}`);
    const added = plan.row.items.slice(-2).map(item => item.id);
    expect(new Set([...ids(chapters), ...added]).size).toBe(6);
  });
  it('refuses a compilation it cannot write', () => {
    expect(filingPlan(chapters, [fresh], { readOnly: true })).toEqual({ kind: 'refused', reason: 'readOnly' });
  });
  it('refuses a full compilation, chapter headings aside, unless every note is already in it', () => {
    const many = Array.from({ length: COMPILATION_MAX_ITEMS }, (_, index) => `{ id: n${index}, kind: note, path: notes/one/n${index}.md }`);
    const full = make('full', `arrangement: book\n${items('{ id: h, kind: heading, title: H }', ...many)}`);
    expect(filingPlan(full, [fresh], { makeId })).toEqual({ kind: 'refused', reason: 'full' });
    expect(filingPlan(full, [note('notes/one/n0.md')], { makeId })).toMatchObject({ kind: 'items', added: [] });
    const almost = make('almost', `arrangement: book\n${items(...many.slice(1))}`);
    expect(filingPlan(almost, [fresh], { makeId }).kind).toBe('items');
    expect(filingPlan(almost, [fresh, note('notes/one/more.md')], { makeId })).toEqual({ kind: 'refused', reason: 'full' });
  });
  it('refuses a compilation that holds compilation items, and the compilation itself', () => {
    const innerRaw = `version: 1\nid: inner\ntitle: Inner\narrangement: book\n${items('{ id: c, kind: note, path: notes/one/deep.compilation.yml }')}`;
    const inner = note('notes/one/inner.compilation.yml', { metadata: compilationFields(innerRaw, 'notes/one/inner.compilation.yml').metadata });
    expect(filingPlan(chapters, [fresh, inner], { makeId })).toEqual({ kind: 'refused', reason: 'nested', note: inner });
    const self = note(chapters.path, { metadata: { id: chapters.id, compilations: 0 } });
    expect(filingPlan(chapters, [self], { makeId })).toEqual({ kind: 'refused', reason: 'self', note: self });
    // A compilation without compilation items may be filed: one level of nesting.
    const flat = note('notes/one/flat.compilation.yml', { metadata: { id: 'flat', compilations: 0 } });
    expect(filingPlan(chapters, [flat], { makeId })).toMatchObject({ kind: 'items', added: [flat] });
  });
});

describe('filingPlan into a dynamic compilation', () => {
  it('names the tag to add for a tag compilation, skipping notes that have it', () => {
    const plain = note('notes/one/plain.md');
    expect(filingPlan(tagged, [plain, card])).toEqual({ kind: 'tag', tag: 'method', added: [plain], skipped: [card] });
  });
  it("names the folder to move to for a folder compilation of the notes' notebook, skipping notes already inside", () => {
    const loose = note('notes/one/drafts/loose.md');
    const nested = note('notes/one/zettel/deeper/kept.md');
    expect(filingPlan(foldered, [loose, nested, card])).toEqual({ kind: 'move', folder: 'notes/one/zettel', added: [loose], skipped: [nested, card] });
  });
  it('refuses a folder or tag compilation of another notebook, since the note cannot join it', () => {
    const elsewhere = make('elsewhere', 'arrangement: book\nsource: { kind: folder, path: notes/two/cards }\n');
    expect(filingPlan(elsewhere, [card])).toEqual({ kind: 'refused', reason: 'otherNotebook', note: card });
    const tagTwo = make('tag-two', 'arrangement: book\nsource: { kind: tag, tag: method }\n', 'two');
    expect(filingPlan(tagTwo, [note('notes/one/plain.md')])).toMatchObject({ kind: 'refused', reason: 'otherNotebook' });
  });
  it('refuses a note the compilation would not take even then: hidden, or not an ordinary note', () => {
    const archived = note('notes/one/old.md', { status: 'archived' });
    expect(filingPlan(tagged, [archived])).toEqual({ kind: 'refused', reason: 'notTaken', note: archived });
    const outline = note('notes/one/plan.outline.md');
    expect(filingPlan(foldered, [outline])).toEqual({ kind: 'refused', reason: 'notTaken', note: outline });
  });
  it('refuses a general filter, whose notes the filter decides', () => {
    expect(filingPlan(filter, [card])).toEqual({ kind: 'refused', reason: 'filter' });
  });
  it('refuses a read-only compilation first', () => {
    expect(filingPlan(tagged, [card], { readOnly: true })).toEqual({ kind: 'refused', reason: 'readOnly' });
  });
});

describe('suggestCompilations', () => {
  const key = (path: string, notebook = 'one') => `${notebook}:${path}`;
  const linkedA = note('notes/one/linked-a.md');
  const linkedB = note('notes/one/linked-b.md');
  const links = [
    { source: key(card.path), target: key(linkedA.path) },
    // A link to the card counts as much as one from it.
    { source: key(linkedB.path), target: key(card.path) },
    { source: key('notes/one/far.md'), target: key('notes/one/other.md') },
  ];
  const book = (id: string, ...paths: string[]) => make(id, `arrangement: book\n${items(...paths.map((path, index) => `{ id: i${index}, kind: note, path: ${path} }`))}`);

  it('ranks a compilation with two linked members above one with one, with the counts as the reason', () => {
    const one = book('one-link', linkedA.path, 'notes/one/other.md');
    const two = book('two-links', linkedA.path, linkedB.path);
    const none = book('no-link', 'notes/one/other.md');
    const suggestions = suggestCompilations(card, [none, one, two], links, []);
    expect(suggestions.map(({ row, linked, score }) => [row.id, linked, score])).toEqual([['two-links', 2, 2], ['one-link', 1, 1], ['no-link', 0, 0]]);
  });
  it("counts the tags the note shares with the compilation's own tags, in the note's order", () => {
    const tagged = make('own-tags', `arrangement: book\ntags: [zettel, method, other]\n${items('{ id: a, kind: note, path: notes/one/other.md }')}`);
    const multi = { ...card, tags: ['method', 'zettel', 'loose'] };
    expect(suggestCompilations(multi, [tagged], links, [])).toEqual([{ row: tagged, box: false, linked: 0, tags: ['method', 'zettel'], score: 2 }]);
  });
  it("reads a dynamic compilation's members from the notes given", () => {
    const dynamic = make('linked-tag', 'arrangement: book\nsource: { kind: tag, tag: reading }\n');
    const members = [{ ...linkedA, tags: ['reading'] }, { ...linkedB, tags: ['reading'] }];
    expect(suggestCompilations(card, [dynamic], links, members)[0]).toMatchObject({ linked: 2, score: 2 });
    expect(suggestCompilations(card, [dynamic], links, [])[0]).toMatchObject({ linked: 0, score: 0 });
  });
  it('puts a compilation shown as 卡片盒 with no score above a book with two', () => {
    const box = make('box', `arrangement: lane\nsize: small\n${items('{ id: a, kind: note, path: notes/one/other.md }')}`);
    const two = book('two-links', linkedA.path, linkedB.path);
    const suggestions = suggestCompilations(card, [two, box], links, []);
    expect(suggestions.map(({ row, box, score }) => [row.id, box, score])).toEqual([['box', true, 0], ['two-links', false, 2]]);
  });
  it('keeps the given order (the last edit) for ties and zero scores', () => {
    const rows = [book('c', 'notes/one/other.md'), book('a', linkedA.path), book('b', 'notes/one/other.md'), book('d', linkedB.path)];
    expect(suggestCompilations(card, rows, links, []).map(({ row }) => row.id)).toEqual(['a', 'd', 'c', 'b']);
  });
  it('does not count the note itself, nor a member listed twice', () => {
    const twice = book('twice', card.path, linkedA.path, linkedA.path);
    const selfLink = [...links, { source: key(card.path), target: key(card.path) }];
    expect(suggestCompilations(card, [twice], selfLink, [])[0]).toMatchObject({ linked: 1 });
  });
});

describe('isCardBoxRow', () => {
  it('is a compilation shown as 卡片盒, the lane in any card size', () => {
    expect(['thumbnail', 'small', 'medium', 'book', 'board', 'graph', 'focus'].map(view => isCardBoxRow({ ...pinned, view } as CompilationRow))).toEqual([true, true, true, false, false, false, false]);
  });
});

describe('cardFolder', () => {
  const notebook = { root: 'notes/one' };
  const cards = 'cards: { folder: notes/one/zettel/cards }\n';
  it("is the compilation's cards folder for a custom or tag compilation that names one, else the notebook's inbox", () => {
    expect(cardFolder(make('boxed', `arrangement: lane\n${cards}${items('{ id: a, kind: note, path: notes/one/a.md }')}`), notebook)).toBe('notes/one/zettel/cards');
    expect(cardFolder(pinned, notebook)).toBe('notes/one/inbox');
    expect(cardFolder(make('tag-boxed', `arrangement: book\nsource: { kind: tag, tag: method }\n${cards}`), notebook)).toBe('notes/one/zettel/cards');
    expect(cardFolder(tagged, notebook)).toBe('notes/one/inbox');
  });
  it("is a folder compilation's own folder, whatever its cards field says", () => {
    expect(cardFolder(foldered, notebook)).toBe('notes/one/zettel');
    expect(cardFolder(make('folder-boxed', `arrangement: lane\nsource: { kind: folder, path: notes/one/drafts }\n${cards}`), notebook)).toBe('notes/one/drafts');
  });
  it('is the inbox for a general filter, which ignores cards', () => {
    expect(cardFolder(filter, notebook)).toBe('notes/one/inbox');
    expect(cardFolder(make('filter-boxed', `arrangement: lane\nsource: { kind: filter, tags: [method] }\n${cards}`), notebook)).toBe('notes/one/inbox');
  });
  it("names the inbox folder of a notebook at its root, at the repository's root or with a trailing slash", () => {
    expect(INBOX_FOLDER).toBe('inbox');
    expect(inboxFolder({ root: 'notes/two' })).toBe('notes/two/inbox');
    expect(inboxFolder({ root: 'notes/two/' })).toBe('notes/two/inbox');
    expect(inboxFolder({ root: '' })).toBe('inbox');
    expect(inboxFolder({ root: '.' })).toBe('inbox');
  });
});
