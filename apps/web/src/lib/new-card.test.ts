import { describe, expect, it } from 'vitest';
import { cardCandidates, cardDirectory, cardStem, cardTitle, INBOX_FOLDER, inboxFolder } from './new-card.js';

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

describe('inboxFolder', () => {
  it('is the inbox folder under the notebook root', () => {
    expect(INBOX_FOLDER).toBe('inbox');
    expect(inboxFolder({ root: 'notes/a' })).toBe('notes/a/inbox');
    expect(inboxFolder({ root: 'notes/a/' })).toBe('notes/a/inbox');
  });

  it('is the repository’s inbox for a notebook at the repository root', () => {
    expect(inboxFolder({ root: '' })).toBe('inbox');
    expect(inboxFolder({ root: '.' })).toBe('inbox');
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
