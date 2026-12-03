import { describe, expect, it } from 'vitest';
import { outlineBookModel, outlineLinkCandidates, outlineSlugFolders } from './outline-book.js';
import type { NotebookConfig } from './types.js';
import { folderTree } from './workspace-links.js';

const notebooks = [{ id: 'thesis', root: 'notes/thesis' }, { id: 'life', root: 'notes/life' }] as unknown as NotebookConfig[];

describe('outlineBookModel', () => {
  it('names every notebook the book reads from, including those of its asset link rows', () => {
    const model = outlineBookModel({ notebookId: 'thesis', path: 'notes/thesis/plan.outline.md', title: 'Plan', content: '- 參考 [圖](../life/figure.png)\n- [A](a.md)\n' }, notebooks);
    expect([...model.notebookIds].sort()).toEqual(['life', 'thesis']);
  });

  it('asks about the notes a site URL may name, and makes the link that note once one is known', () => {
    const aliased = [{ id: 'thesis', root: 'notes/thesis', pathAliases: { '/posts/*': 'notes/thesis/*' } }] as unknown as NotebookConfig[];
    const outline = { notebookId: 'thesis', path: 'notes/thesis/plan.outline.md', title: 'Plan', content: '- [Zero](/posts/zero/)\n' };
    const first = outlineBookModel(outline, aliased);
    expect(first.row.items).toEqual([]);
    expect(outlineLinkCandidates(first).map(ref => ref.path)).toEqual(['notes/thesis/zero.md', 'notes/thesis/zero.mdx', 'notes/thesis/zero/index.md', 'notes/thesis/zero/index.mdx']);
    const named = outlineBookModel(outline, aliased, path => path === 'notes/thesis/zero.mdx');
    expect(named.row.items).toEqual([expect.objectContaining({ kind: 'note', notebookId: 'thesis', path: 'notes/thesis/zero.mdx' })]);
  });

  it('lists the folder of a site URL no candidate names, and makes the link the note its slug names', () => {
    const aliased = [{ id: 'thesis', root: 'notes/thesis', pathAliases: { '/posts/*': 'notes/thesis/*' } }] as unknown as NotebookConfig[];
    const outline = { notebookId: 'thesis', path: 'notes/thesis/plan.outline.md', title: 'Plan', content: '- [Ground](/posts/g/9meta-ground/)\n- [Zero](/posts/zero/)\n' };
    const first = outlineBookModel(outline, aliased);
    expect(outlineSlugFolders(first, new Set(['notes/thesis/zero.md']))).toEqual([{ notebookId: 'thesis', path: 'notes/thesis/g' }]);
    const named = outlineBookModel(outline, aliased, path => path === 'notes/thesis/zero.md', folder => folder === 'notes/thesis/g' ? ['notes/thesis/g/9.meta-ground.md'] : []);
    expect(named.row.items.map(item => item.kind === 'note' && item.path)).toEqual(['notes/thesis/g/9.meta-ground.md', 'notes/thesis/zero.md']);
  });

  it('lists the real folder of a link whose folder names are slugged, and makes the link its note', () => {
    const aliased = [{ id: 'thesis', root: 'notes/thesis', pathAliases: { '/posts/*': 'notes/thesis/*' } }] as unknown as NotebookConfig[];
    const outline = { notebookId: 'thesis', path: 'notes/thesis/plan.outline.md', title: 'Plan', content: '- [Tips](/posts/trpg/gm/tips/)\n' };
    const tree = folderTree(['notes/thesis/trpg/GM']);
    const first = outlineBookModel(outline, aliased);
    expect(outlineSlugFolders(first, new Set(), tree)).toEqual([{ notebookId: 'thesis', path: 'notes/thesis/trpg/GM' }]);
    const named = outlineBookModel(outline, aliased, () => false, folder => folder === 'notes/thesis/trpg/GM' ? ['notes/thesis/trpg/GM/Tips.md'] : [], tree);
    expect(named.row.items.map(item => item.kind === 'note' && item.path)).toEqual(['notes/thesis/trpg/GM/Tips.md']);
  });
});
