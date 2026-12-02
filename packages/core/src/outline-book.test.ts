import { describe, expect, it } from 'vitest';
import { outlineBook, type OutlineBookEntry } from './outline-book.js';

const OUTLINE = 'notes/thesis/plan.outline.md';
/** The tree without ids, which only have to be unique. */
const shape = (entries: readonly OutlineBookEntry[]): unknown[] => entries.map(({ id: _id, children, ...entry }) => ({ ...entry, ...(children.length ? { children: shape(children) } : {}) }));
const ids = (entries: readonly OutlineBookEntry[]): string[] => entries.flatMap(entry => [entry.id, ...ids(entry.children)]);

describe('outlineBook', () => {
  it('reads top-level items as chapters, their children as book sections and theirs as subsections', () => {
    const book = outlineBook('- 第一章\n  - 第一節\n    - 第一小節\n- 第二章\n', OUTLINE);
    expect(shape(book)).toEqual([{ title: '第一章', links: [], children: [{ title: '第一節', links: [], children: [{ title: '第一小節', links: [] }] }] }, { title: '第二章', links: [] }]);
  });

  it('flattens items deeper than a subsection into subsections, in document order', () => {
    const book = outlineBook('- 章\n  - 節\n    - 小節\n      - 更深\n        - 再深\n    - 下一小節\n', OUTLINE);
    expect(shape(book)[0]).toEqual({ title: '章', links: [], children: [{ title: '節', links: [], children: [{ title: '小節', links: [] }, { title: '更深', links: [] }, { title: '再深', links: [] }, { title: '下一小節', links: [] }] }] });
  });

  it('makes an item with one note link that note, titled with the text beside the link, else the note’s own title', () => {
    const book = outlineBook('- 導論 [intro](intro.md)\n- [第二篇](sub/second.md)\n', OUTLINE);
    expect(shape(book)).toEqual([{ title: '導論', note: { path: 'notes/thesis/intro.md' }, links: [] }, { note: { path: 'notes/thesis/sub/second.md' }, links: [] }]);
  });

  it('resolves links relative to the outline, across notebooks of the repository, and names a heading link’s part', () => {
    const book = outlineBook('- [A](../life/a.md#Second%20heading)\n- [B](/notes/thesis/b.md)\n', OUTLINE);
    expect(shape(book)).toEqual([{ note: { path: 'notes/life/a.md', anchor: 'Second heading' }, links: [] }, { note: { path: 'notes/thesis/b.md' }, links: [] }]);
  });

  it('makes an item with several note links a heading with its text, each linked note a section under it in link order, before its children', () => {
    const book = outlineBook('- 延伸閱讀：[B](b.md)、[A](a.md)\n  - 子項\n', OUTLINE);
    expect(shape(book)).toEqual([{ title: '延伸閱讀：B、A', links: [], children: [{ note: { path: 'notes/thesis/b.md' }, links: [] }, { note: { path: 'notes/thesis/a.md' }, links: [] }, { title: '子項', links: [] }] }]);
  });

  it('keeps several note links of a subsection at the subsection level', () => {
    const book = outlineBook('- 章\n  - 節\n    - 兩篇 [A](a.md) [B](b.md)\n', OUTLINE);
    expect(shape(book)[0]).toEqual({ title: '章', links: [], children: [{ title: '節', links: [], children: [{ title: '兩篇 A B', links: [] }, { note: { path: 'notes/thesis/a.md' }, links: [] }, { note: { path: 'notes/thesis/b.md' }, links: [] }] }] });
  });

  it('makes an item without a note link a heading with its plain text', () => {
    expect(shape(outlineBook('- 只有 **文字** 與 `code`\n', OUTLINE))).toEqual([{ title: '只有 文字 與 code', links: [] }]);
  });

  it('shows an item’s continuation text (註記) as its annotation, not part of its title', () => {
    const book = outlineBook('- 第一章 [導論](intro.md)\n  這章先談問題，\n  再談方法。\n  - 第一節\n', OUTLINE);
    expect(shape(book)).toEqual([{ title: '第一章', note: { path: 'notes/thesis/intro.md' }, annotation: '這章先談問題，\n再談方法。', links: [], children: [{ title: '第一節', links: [] }] }]);
  });

  it('links a compilation as a note item, which the book nests at level 0', () => {
    expect(shape(outlineBook('- [讀書會](reading.compilation.yml)\n', OUTLINE))).toEqual([{ note: { path: 'notes/thesis/reading.compilation.yml' }, links: [] }]);
  });

  it('makes a site URL or dotted name the note it names, where that note is known, and a link row where it is not', () => {
    const notebooks = [{ id: 'thesis', title: 'Thesis', root: 'notes/thesis', pathAliases: { '/posts/*': 'notes/thesis/*' } }];
    const known = new Set(['notes/thesis/zero.md', 'notes/thesis/guide/index.mdx', 'notes/thesis/2024.01.15.md']);
    const markdown = '- [Zero](/posts/zero/#part)\n- [Guide](/posts/guide/)\n- [Day](2024.01.15)\n- [Missing](/posts/missing/)\n';
    expect(shape(outlineBook(markdown, OUTLINE, notebooks, path => known.has(path)))).toEqual([{ note: { path: 'notes/thesis/zero.md', anchor: 'part' }, links: [] }, { note: { path: 'notes/thesis/guide/index.mdx' }, links: [] }, { note: { path: 'notes/thesis/2024.01.15.md' }, links: [] }, { title: 'Missing', links: [{ kind: 'asset', label: 'Missing', target: 'notes/thesis/missing' }] }]);
    // Without knowing the notes, such a link stays a link row.
    expect(shape(outlineBook('- [Zero](/posts/zero/)\n', OUTLINE, notebooks))).toEqual([{ title: 'Zero', links: [{ kind: 'asset', label: 'Zero', target: 'notes/thesis/zero' }] }]);
  });

  it('shows asset and HTTP(S) links as link rows, never as sections, and leaves them out of the title unless nothing else is there', () => {
    const book = outlineBook('- 參考 [圖](assets/figure.png) [網站](https://example.com/page)\n- [只有網站](http://example.org)\n', OUTLINE);
    expect(shape(book)).toEqual([{ title: '參考', links: [{ kind: 'asset', label: '圖', target: 'notes/thesis/assets/figure.png' }, { kind: 'external', label: '網站', target: 'https://example.com/page' }] }, { title: '只有網站', links: [{ kind: 'external', label: '只有網站', target: 'http://example.org/' }] }]);
  });

  it('keeps the link row of an item that is a note', () => {
    expect(shape(outlineBook('- [A](a.md) 見 [原文](https://example.com)\n', OUTLINE))).toEqual([{ title: '見', note: { path: 'notes/thesis/a.md' }, links: [{ kind: 'external', label: '原文', target: 'https://example.com/' }] }]);
    expect(shape(outlineBook('- [A](a.md) [原文](https://example.com)\n', OUTLINE))).toEqual([{ note: { path: 'notes/thesis/a.md' }, links: [{ kind: 'external', label: '原文', target: 'https://example.com/' }] }]);
  });

  it('reads past the front matter, ignores text outside lists and reads every list in order', () => {
    const book = outlineBook('---\ntitle: 計畫\n---\n\n# 計畫\n\n前言。\n\n- 一\n\n段落\n\n1. 二\n2. 三\n', OUTLINE);
    expect(shape(book)).toEqual([{ title: '一', links: [] }, { title: '二', links: [] }, { title: '三', links: [] }]);
  });

  it('gives every entry an id of its own that a later reading of the same text repeats', () => {
    const text = '- 章 [A](a.md) [B](b.md)\n  - 節\n    - 小節\n      - 更深\n- 章二\n';
    const book = outlineBook(text, OUTLINE);
    const all = ids(book);
    expect(new Set(all).size).toBe(all.length);
    expect(all.every(id => /^[A-Za-z0-9_-]+$/.test(id))).toBe(true);
    expect(ids(outlineBook(text, OUTLINE))).toEqual(all);
  });

  it('gives an empty outline no chapters', () => {
    expect(outlineBook('---\ntitle: 空\n---\n', OUTLINE)).toEqual([]);
  });
});
