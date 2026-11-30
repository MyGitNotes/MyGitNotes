import { describe, expect, it } from 'vitest';
import type { CompilationRow } from '@mygitnotes/core/compilation';
import { cardCandidates, cardDirectory, cardStem, cardTarget, cardTitle, isCardPath, titledPath } from './new-card.js';

describe('isCardPath', () => {
  it('is a Markdown note named by a card stamp, with or without its -N suffix', () => {
    expect(isCardPath('notes/inbox/20261130153012.md')).toBe(true);
    expect(isCardPath('notes/inbox/20261130153012-2.md')).toBe(true);
    expect(isCardPath('20261130153012-12.md')).toBe(true);
  });

  it('is not an untitled note, another name, a stamp of another length or kind, or a -1 suffix', () => {
    for (const path of ['notes/untitled.md', 'notes/untitled-2.md', 'notes/2026113015301.md', 'notes/202611301530120.md', 'notes/20261130153012.outline.md', 'notes/20261130153012.compilation.yml', 'notes/20261130153012-1.md', 'notes/20261130153012 idea.md']) {
      expect(isCardPath(path), path).toBe(false);
    }
  });
});

describe('titledPath', () => {
  it('keeps a card where it is, whatever its title', () => {
    expect(titledPath('notes/inbox/20261130153012-2.md', 'Habits form slowly')).toBe('notes/inbox/20261130153012-2.md');
  });

  it('names any other note after its title', () => {
    expect(titledPath('notes/untitled.md', 'Weekly plan')).toBe('notes/weekly-plan.md');
  });
});

describe('cardStem', () => {
  it('is the local time to the second, digits only', () => {
    expect(cardStem(new Date(2026, 10, 30, 15, 30, 12))).toBe('20261130153012');
  });

  it('pads every field to its width', () => {
    expect(cardStem(new Date(2027, 0, 2, 3, 4, 5))).toBe('20270102030405');
  });
});

describe('cardCandidates', () => {
  it('is the stem, then the stem with -2, -3 …, in the directory', () => {
    const candidates = cardCandidates('notes/a/inbox', '20261130153012');
    expect(candidates.slice(0, 3)).toEqual(['notes/a/inbox/20261130153012.md', 'notes/a/inbox/20261130153012-2.md', 'notes/a/inbox/20261130153012-3.md']);
    expect(new Set(candidates).size).toBe(candidates.length);
  });

  it('names files at the repository root without a leading slash', () => {
    expect(cardCandidates('', '20261130153012')[0]).toBe('20261130153012.md');
  });
});

describe('cardTitle', () => {
  it('keeps a title typed', () => {
    expect(cardTitle('  Habits form slowly  ', 'Body', '未命名')).toBe('Habits form slowly');
  });

  it('takes the body’s first line when the title is empty', () => {
    expect(cardTitle('', '\n  First thought\nsecond line', '未命名')).toBe('First thought');
  });

  it('cuts the body’s first line at 60 characters', () => {
    const line = '習'.repeat(70);
    expect(cardTitle(' ', line, '未命名')).toBe('習'.repeat(60));
    expect(cardTitle('', 'x'.repeat(61), '未命名')).toHaveLength(60);
  });

  it('drops a heading mark the body’s first line starts with', () => {
    expect(cardTitle('', '## A heading', '未命名')).toBe('A heading');
  });

  it('is the untitled word when title and body are empty', () => {
    expect(cardTitle('', '', '未命名')).toBe('未命名');
    expect(cardTitle('  ', ' \n \n', '未命名')).toBe('未命名');
  });
});

describe('cardDirectory', () => {
  it('is the inbox folder when no folder is named', () => {
    expect(cardDirectory({ root: 'notes/a' })).toBe('notes/a/inbox');
    expect(cardDirectory({ root: 'notes/a' }, '  ')).toBe('notes/a/inbox');
    expect(cardDirectory({ root: '' })).toBe('inbox');
    expect(cardDirectory({ root: '.' })).toBe('inbox');
  });

  it('is a folder inside the notebook, as a repository path, whether or not it exists yet', () => {
    expect(cardDirectory({ root: 'notes/a' }, '/notes/a/zettel/cards/')).toBe('notes/a/zettel/cards');
    expect(cardDirectory({ root: 'notes/a' }, 'notes/a')).toBe('notes/a');
    expect(cardDirectory({ root: '' }, 'cards')).toBe('cards');
  });

  it('refuses a folder outside the notebook or with dot segments', () => {
    expect(cardDirectory({ root: 'notes/a' }, 'notes/ab/inbox')).toBeUndefined();
    expect(cardDirectory({ root: 'notes/a' }, 'notes/b')).toBeUndefined();
    expect(cardDirectory({ root: 'notes/a' }, 'notes/a/../b')).toBeUndefined();
    expect(cardDirectory({ root: 'notes/a' }, 'notes/a//x')).toBeUndefined();
  });
});

describe('cardTarget', () => {
  const notebooks = [{ id: 'r~a', title: 'A', root: 'notes/a' }, { id: 'r~b', title: 'B', root: 'notes/b' }];
  const base = { id: 'box', name: 'Box', view: 'small' as const, notebookId: 'r~a', path: 'notes/a/box.compilation.yml' };
  const custom: CompilationRow = { ...base, kind: 'custom', items: [] };

  it("is the compilation's notebook and inbox folder for a custom compilation without cards, with no tags", () => {
    expect(cardTarget(custom, notebooks)).toEqual({ notebookId: 'r~a', folder: 'notes/a/inbox', tags: [] });
  });

  it('is cards.folder, in the notebook that holds it, for a custom compilation that names one', () => {
    expect(cardTarget({ ...custom, cards: { folder: 'notes/a/zettel' } }, notebooks)).toEqual({ notebookId: 'r~a', folder: 'notes/a/zettel', tags: [] });
    expect(cardTarget({ ...custom, cards: { folder: 'notes/b/zettel' } }, notebooks)).toEqual({ notebookId: 'r~b', folder: 'notes/b/zettel', tags: [] });
  });

  it("gives a tag compilation's card its tag, in its notebook's inbox or its cards folder", () => {
    const tagged: CompilationRow = { ...base, kind: 'dynamic', source: { kind: 'tag', tag: 'habit', notebookId: 'r~b' } };
    expect(cardTarget(tagged, notebooks)).toEqual({ notebookId: 'r~b', folder: 'notes/b/inbox', tags: ['habit'] });
    expect(cardTarget({ ...tagged, cards: { folder: 'notes/b/cards' } }, notebooks)).toEqual({ notebookId: 'r~b', folder: 'notes/b/cards', tags: ['habit'] });
  });

  it("writes a folder compilation's card in its folder", () => {
    const foldered: CompilationRow = { ...base, kind: 'dynamic', source: { kind: 'folder', notebookId: 'r~b', path: 'notes/b/drafts', recursive: true } };
    expect(cardTarget(foldered, notebooks)).toEqual({ notebookId: 'r~b', folder: 'notes/b/drafts', tags: [] });
  });

  it('refuses a general filter, which decides its notes itself', () => {
    const filtered: CompilationRow = { ...base, kind: 'dynamic', source: { kind: 'filter', tags: ['habit'], match: 'all', folders: [], recursive: true, type: 'note', hidden: false, notebookId: 'r~a' } };
    expect(cardTarget(filtered, notebooks)).toEqual({ refusal: 'filter' });
  });
});
