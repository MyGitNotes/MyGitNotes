import { describe, expect, it } from 'vitest';
import { outlineBookModel } from './outline-book.js';
import type { NotebookConfig } from './types.js';

const notebooks = [{ id: 'thesis', root: 'notes/thesis' }, { id: 'life', root: 'notes/life' }] as unknown as NotebookConfig[];

describe('outlineBookModel', () => {
  it('names every notebook the book reads from, including those of its asset link rows', () => {
    const model = outlineBookModel({ notebookId: 'thesis', path: 'notes/thesis/plan.outline.md', title: 'Plan', content: '- 參考 [圖](../life/figure.png)\n- [A](a.md)\n' }, notebooks);
    expect([...model.notebookIds].sort()).toEqual(['life', 'thesis']);
  });
});
