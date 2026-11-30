import { describe, expect, it, vi } from 'vitest';
import type { CompilationItem, CompilationRow } from '@mygitnotes/core/compilation';
import type { NoteListItem } from '@mygitnotes/core/note-query';
import { createLaneNoteContext } from '../components/CompilationLane.js';
import { compilationRowItems } from './compilation-content.js';
import type { BoardNoteReceipt } from './compilation-actions.js';
import type { EditingSlot } from './compilation-editing.js';
import { chapterItem, INSERT_END, type InsertAt, insertIntoRow, insertionIndex, insertItemAt, insertNewCard, insertNewNote, type NewCardInsert, type NewNoteInsert } from './compilation-insert.js';
import type { NotebookConfig } from './types.js';

const notebooks: NotebookConfig[] = [{ id: 'nb1', title: 'NB1', root: 'notes/nb1' }];
const note = (id: string, path: string): CompilationItem => ({ id, kind: 'note', notebookId: 'nb1', path });
const items: CompilationItem[] = [{ id: 'h1', kind: 'heading', title: 'One' }, note('a', 'notes/nb1/a.md'), note('b', 'notes/nb1/b.md'), { id: 'h2', kind: 'heading', title: 'Two' }, note('c', 'notes/nb1/c.md')];
const custom: Extract<CompilationRow, { kind: 'custom'; }> = { id: 'row', path: 'notes/nb1/book.compilation.yml', notebookId: 'nb1', name: 'Book', view: 'book', kind: 'custom', items };
const dynamic: CompilationRow = { id: 'dyn', path: 'notes/nb1/dyn.compilation.yml', notebookId: 'nb1', name: 'Dyn', view: 'book', kind: 'dynamic', source: { kind: 'folder', notebookId: 'nb1', path: 'notes/nb1/drafts', recursive: true } };
const ids = (row: CompilationRow) => row.kind === 'custom' ? row.items.map(item => item.id) : [];

describe('insertion places', () => {
  it('names an index before an item, after one, or at the end; a place whose item is gone is the end', () => {
    expect(insertionIndex(items, { before: 'b' })).toBe(2);
    expect(insertionIndex(items, { before: 'a' })).toBe(1);
    expect(insertionIndex(items, { after: 'h2' })).toBe(4);
    expect(insertionIndex(items, INSERT_END)).toBe(5);
    expect(insertionIndex(items, { before: 'gone' })).toBe(5);
  });

  it('puts the item at the index, clamped to the list', () => {
    expect(insertItemAt([1, 2, 3], 9, 1)).toEqual([1, 9, 2, 3]);
    expect(insertItemAt([1, 2, 3], 9, 99)).toEqual([1, 2, 3, 9]);
    expect(insertItemAt([1, 2, 3], 9, -1)).toEqual([9, 1, 2, 3]);
  });

  it('inserts into the custom order file where the reader pointed: between sections, under a heading, before the next chapter', () => {
    expect(ids(insertIntoRow(custom, note('n', 'notes/nb1/n.md'), { before: 'b' }))).toEqual(['h1', 'a', 'n', 'b', 'h2', 'c']);
    expect(ids(insertIntoRow(custom, note('n', 'notes/nb1/n.md'), { before: 'a' }))).toEqual(['h1', 'n', 'a', 'b', 'h2', 'c']);
    // Before the next chapter's heading is the end of the chapter above.
    expect(ids(insertIntoRow(custom, note('n', 'notes/nb1/n.md'), { before: 'h2' }))).toEqual(['h1', 'a', 'b', 'n', 'h2', 'c']);
    expect(ids(insertIntoRow(custom, note('n', 'notes/nb1/n.md'), INSERT_END))).toEqual(['h1', 'a', 'b', 'h2', 'c', 'n']);
  });

  it('inserts a chapter heading item, its title trimmed, and none for a blank title', () => {
    const heading = chapterItem('  Middle  ', 'h3')!;
    expect(heading).toEqual({ id: 'h3', kind: 'heading', title: 'Middle' });
    expect(ids(insertIntoRow(custom, heading, { before: 'b' }))).toEqual(['h1', 'a', 'h3', 'b', 'h2', 'c']);
    expect(chapterItem('   ')).toBeUndefined();
  });
});

describe('insertNewNote', () => {
  const created = { id: 'untitled', path: 'notes/nb1/untitled.md', notebookId: 'nb1', title: 'Untitled', content: '# Untitled\n\nWrite your note here.\n', metadata: {}, tags: [] };
  const setup = (row: CompilationRow, overrides: Partial<NewNoteInsert> = {}) => {
    const rollback = vi.fn(async () => {});
    const base = { row, at: { before: 'b' } as InsertAt, context: { notebookId: 'nb1', folder: '' } as NewNoteInsert['context'], capture: (): (() => boolean) | undefined => () => true, finish: vi.fn(async () => true), create: vi.fn(async (_context: NewNoteInsert['context']): Promise<BoardNoteReceipt> => ({ note: created, rollback })), current: (): CompilationRow | undefined => row, change: vi.fn((_row: CompilationRow) => true), save: vi.fn(async () => true), start: vi.fn(async (_slot: EditingSlot) => true), select: 'Write your note here.', onError: vi.fn((_message: string) => {}), newId: () => 'new-item' };
    // An override replaces a mock with another mock, so the deps keep the mocks' types.
    const deps = { ...base, ...overrides } as typeof base;
    return { deps, rollback };
  };

  it('creates the note, pins it at the place, saves, and edits it in place with its placeholder selected', async () => {
    const { deps, rollback } = setup(custom);
    const slot = await insertNewNote(deps);
    expect(deps.finish).toHaveBeenCalledBefore(deps.create);
    expect(deps.create).toHaveBeenCalledWith({ notebookId: 'nb1', folder: '' });
    expect(ids(deps.change.mock.calls[0][0])).toEqual(['h1', 'a', 'new-item', 'b', 'h2', 'c']);
    expect(deps.change.mock.calls[0][0]).toMatchObject({ items: expect.arrayContaining([{ id: 'new-item', kind: 'note', notebookId: 'nb1', path: created.path }]) });
    expect(deps.save).toHaveBeenCalled();
    expect(slot).toEqual({ slot: 'new-item', key: 'nb1:notes/nb1/untitled.md', select: 'Write your note here.' });
    expect(deps.start).toHaveBeenCalledWith(slot);
    expect(rollback).not.toHaveBeenCalled();
  });

  it('inserts into the compilation as it is once the note exists, not as it was when asked', async () => {
    const moved = { ...custom, items: [items[1], items[0], items[2], items[3], items[4]] };
    const { deps } = setup(custom, { current: () => moved });
    await insertNewNote(deps);
    expect(ids(deps.change.mock.calls[0][0])).toEqual(['a', 'h1', 'new-item', 'b', 'h2', 'c']);
  });

  it('takes the note away again when the compilation refuses it, and edits nothing', async () => {
    const { deps, rollback } = setup(custom, { change: vi.fn(() => false) });
    expect(await insertNewNote(deps)).toBeUndefined();
    expect(rollback).toHaveBeenCalled();
    expect(deps.start).not.toHaveBeenCalled();
  });

  it('creates nothing while the slot that edits cannot be saved, or while another write is held', async () => {
    const failed = setup(custom, { finish: vi.fn(async () => false) });
    expect(await insertNewNote(failed.deps)).toBeUndefined();
    expect(failed.deps.create).not.toHaveBeenCalled();
    const held = setup(custom, { capture: () => undefined });
    expect(await insertNewNote(held.deps)).toBeUndefined();
    expect(held.deps.create).not.toHaveBeenCalled();
  });

  it('reports a note that could not be created', async () => {
    const { deps } = setup(custom, { create: vi.fn(async () => Promise.reject(new Error('read-only'))) });
    expect(await insertNewNote(deps)).toBeUndefined();
    expect(deps.onError).toHaveBeenCalledWith('read-only');
    expect(deps.change).not.toHaveBeenCalled();
  });

  it('creates a dynamic compilation’s note in its source folder, writes no order, and edits the member the compilation picks up', async () => {
    const context = createLaneNoteContext(dynamic, notebooks)!;
    expect(context).toEqual({ notebookId: 'nb1', folder: 'drafts' });
    const inFolder = { ...created, id: 'drafts/untitled', path: 'notes/nb1/drafts/untitled.md' };
    const { deps } = setup(dynamic, { at: INSERT_END, context: { notebookId: 'nb1', ...context }, create: vi.fn(async () => ({ note: inFolder, rollback: async () => {} })) });
    const slot = await insertNewNote(deps);
    expect(deps.create).toHaveBeenCalledWith({ notebookId: 'nb1', folder: 'drafts' });
    expect(deps.change).not.toHaveBeenCalled();
    // The note the context created is one of the compilation's members, under the slot the editor starts.
    const members = compilationRowItems(dynamic, [inFolder as NoteListItem], [], notebooks);
    expect(members.map(member => member.id)).toEqual([slot!.slot]);
  });

  it('creates a tag compilation’s note with its tag, which makes it a member', async () => {
    const tagged: CompilationRow = { ...dynamic, source: { kind: 'tag', tag: 'reading', notebookId: 'nb1' } };
    const context = createLaneNoteContext(tagged, notebooks)!;
    expect(context).toEqual({ notebookId: 'nb1', tag: 'reading' });
    const note = { ...created, tags: ['reading'] };
    const { deps } = setup(tagged, { at: INSERT_END, context: { notebookId: 'nb1', ...context }, create: vi.fn(async () => ({ note, rollback: async () => {} })) });
    const slot = await insertNewNote(deps);
    expect(compilationRowItems(tagged, [note as NoteListItem], [], notebooks).map(member => member.id)).toEqual([slot!.slot]);
  });
});

describe('insertNewCard', () => {
  const card = { notebookId: 'nb1', folder: 'notes/nb1/inbox', tags: [], title: 'Habits', body: 'Slowly.' };
  const made = { id: '20261130153012', path: 'notes/nb1/inbox/20261130153012.md', notebookId: 'nb1', title: 'Habits', content: '# Habits\n\nSlowly.\n', metadata: {}, tags: [] };
  const setup = (row: CompilationRow, overrides: Partial<NewCardInsert> = {}) => {
    const rollback = vi.fn(async () => {});
    const base = { row, at: INSERT_END as InsertAt, card, capture: (): (() => boolean) | undefined => () => true, finish: vi.fn(async () => true), create: vi.fn(async (_card: NewCardInsert['card']): Promise<BoardNoteReceipt> => ({ note: made, rollback })), current: (): CompilationRow | undefined => row, change: vi.fn((_row: CompilationRow) => true), save: vi.fn(async () => true), onError: vi.fn((_message: string) => {}), newId: () => 'card-item' };
    const deps = { ...base, ...overrides } as typeof base;
    return { deps, rollback };
  };

  it('writes the card, then its note item where the composer adds (the end, then after the card before), and saves', async () => {
    const { deps, rollback } = setup(custom);
    const placed = await insertNewCard(deps);
    expect(deps.create).toHaveBeenCalledWith(card);
    expect(ids(deps.change.mock.calls[0][0])).toEqual(['h1', 'a', 'b', 'h2', 'c', 'card-item']);
    expect(deps.change.mock.calls[0][0]).toMatchObject({ items: expect.arrayContaining([{ id: 'card-item', kind: 'note', notebookId: 'nb1', path: made.path }]) });
    expect(deps.save).toHaveBeenCalled();
    expect(placed).toEqual({ note: made, item: 'card-item' });
    expect(rollback).not.toHaveBeenCalled();
    const next = setup(custom, { at: { after: 'a' }, newId: () => 'second' });
    await insertNewCard(next.deps);
    expect(ids(next.deps.change.mock.calls[0][0])).toEqual(['h1', 'a', 'second', 'b', 'h2', 'c']);
  });

  it('takes the card away again when its item cannot be placed: the compilation refused it, changed file or was taken by another write', async () => {
    const refused = setup(custom, { change: vi.fn(() => false) });
    expect(await insertNewCard(refused.deps)).toBeUndefined();
    expect(refused.rollback).toHaveBeenCalled();
    const elsewhere = setup(custom, { current: () => ({ ...custom, path: 'notes/nb1/other.compilation.yml' }) });
    expect(await insertNewCard(elsewhere.deps)).toBeUndefined();
    expect(elsewhere.rollback).toHaveBeenCalled();
    expect(elsewhere.deps.change).not.toHaveBeenCalled();
    let fresh = true;
    const stale = setup(custom, {
      capture: () => () => fresh,
      create: vi.fn(async () => {
        fresh = false;
        return { note: made, rollback: stale.rollback };
      }),
    });
    expect(await insertNewCard(stale.deps)).toBeUndefined();
    expect(stale.rollback).toHaveBeenCalled();
  });

  it('writes no item for a dynamic compilation, which takes the card through its tag or folder', async () => {
    const tagged: CompilationRow = { ...dynamic, source: { kind: 'tag', tag: 'reading', notebookId: 'nb1' } };
    const { deps, rollback } = setup(tagged, { card: { ...card, tags: ['reading'] } });
    expect(await insertNewCard(deps)).toEqual({ note: made });
    expect(deps.change).not.toHaveBeenCalled();
    expect(deps.save).not.toHaveBeenCalled();
    expect(rollback).not.toHaveBeenCalled();
  });

  it('reports a card that could not be written, and writes nothing while another write is held', async () => {
    const failed = setup(custom, { create: vi.fn(async () => Promise.reject(new Error('read-only'))) });
    expect(await insertNewCard(failed.deps)).toBeUndefined();
    expect(failed.deps.onError).toHaveBeenCalledWith('read-only');
    const held = setup(custom, { capture: () => undefined });
    expect(await insertNewCard(held.deps)).toBeUndefined();
    expect(held.deps.create).not.toHaveBeenCalled();
  });
});
