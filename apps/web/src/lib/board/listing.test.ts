import { describe, expect, it } from 'vitest';
import { compilationFields } from '@mygitnotes/core/compilation';
import type { NoteListItem } from '@mygitnotes/core/note-query';
import { listedCompilations } from '../use-named-focus-files.js';
import { compilationIndex, compilationTiles, isListedBoard, showsTile } from './listing.js';

const items = 'items:\n  - id: h1\n    kind: heading\n    title: 一、問題\n  - id: n1\n    kind: note\n    path: notes/thesis/a.md\n  - id: n2\n    kind: note\n    path: notes/thesis/b.md\n';
const files: Record<string, string> = {
  board: `version: 1\nid: board\ntitle: 第三章\ndescription: 口試前定稿\narrangement: board\n${items}board:\n  cards:\n    - { item: n1, x: 0, y: 0 }\n`,
  // A lane and a book that hold board data: a board switched to another arrangement stays in the list.
  lane: `version: 1\nid: lane\ntitle: 曾是白板的卡片盒\narrangement: lane\nsize: small\n${items}board:\n  cards:\n    - { item: n1, x: 0, y: 0 }\n`,
  book: `version: 1\nid: book\ntitle: 曾是白板的書\narrangement: book\n${items}board: {}\n`,
  // The graph arrangement a board replaces is read as a board.
  graph: `version: 1\nid: graph\ntitle: 舊關聯圖\narrangement: graph\n${items}`,
  dynamic: 'version: 1\nid: dynamic\ntitle: 標籤白板\narrangement: board\nsource: { kind: tag, tag: thesis }\n',
  plain: `version: 1\nid: plain\ntitle: 只是卡片盒\narrangement: lane\nsize: small\n${items}`,
};
const entry = (id: string, updated: string, raw = files[id]!): NoteListItem => {
  const path = `notes/thesis/${id}.compilation.yml`;
  const fields = compilationFields(raw, path, ['notes/thesis']);
  return { id: path, path, notebookId: 'thesis', title: fields.title, tags: fields.tags, kind: 'compilation', metadata: { ...fields.metadata, updated }, ...(fields.invalid ? { invalid: fields.invalid } : {}) } as NoteListItem;
};
const entries = [entry('plain', '2026-11-25T09:00:00Z'), entry('lane', '2026-11-20T09:00:00Z'), entry('board', '2026-11-24T09:00:00Z'), entry('book', '2026-11-22T09:00:00Z'), entry('graph', '2026-11-01T09:00:00Z'), entry('dynamic', '2026-11-23T09:00:00Z'), entry('broken', '2026-11-25T10:00:00Z', 'version: 1\nid: broken\ntitle: 壞掉的\narrangement: board\nitems: nope\n'), { ...entry('board', '2026-11-25T11:00:00Z'), kind: undefined, path: 'notes/thesis/board.md' }];

describe('the 合輯 page list', () => {
  const titles = (show: Parameters<typeof showsTile>[1]) => compilationTiles(entries).filter(tile => showsTile(tile, show)).map(tile => tile.title);
  it('lists every compilation that opens, newest edit first', () => {
    expect(titles(null)).toEqual(['只是卡片盒', '第三章', '標籤白板', '曾是白板的書', '曾是白板的卡片盒', '舊關聯圖']);
  });

  it('lists a compilation this page has not committed yet, whose draft names no kind', () => {
    const { kind: _kind, ...draft } = entry('plain', '2026-11-26T09:00:00Z');
    expect(compilationTiles([draft as NoteListItem]).map(tile => tile.title)).toEqual(['只是卡片盒']);
    expect(compilationIndex([draft as NoteListItem])).toHaveLength(1);
    const { kind: _focusKind, ...focus } = entry('focus', '2026-11-26T09:00:00Z', 'version: 1\nid: focus\ntitle: 本週\narrangement: focus\nitems:\n  - id: n1\n    kind: note\n    path: notes/thesis/a.md\nfocus:\n  root: { kind: pane, id: p1, tabs: [{ item: n1 }] }\n');
    expect(listedCompilations([focus as NoteListItem])).toEqual([{ id: 'focus', path: 'notes/thesis/focus.compilation.yml', namedFocus: true }]);
  });

  it('keeps for 白板 every compilation arranged as a board or holding board data, as the former 白板 page listed them', () => {
    expect(titles('board')).toEqual(['第三章', '標籤白板', '曾是白板的書', '曾是白板的卡片盒', '舊關聯圖']);
    expect(isListedBoard(entry('plain', '').metadata)).toBe(false);
  });

  it('keeps for 書本 and 卡片盒 the compilations that open in that display', () => {
    expect(titles('book')).toEqual(['曾是白板的書']);
    expect(titles('lane')).toEqual(['只是卡片盒', '曾是白板的卡片盒']);
  });

  it('gives a tile its display, description, item and chapter counts and last edit; a dynamic one says where its members come from', () => {
    const [plain, board, dynamic] = compilationTiles(entries);
    expect(plain).toMatchObject({ title: '只是卡片盒', display: 'small', board: false });
    expect(board).toEqual({ path: 'notes/thesis/board.compilation.yml', notebookId: 'thesis', title: '第三章', description: '口試前定稿', display: 'board', board: true, items: 2, chapters: 1, updated: Date.parse('2026-11-24T09:00:00Z') });
    expect(dynamic).toEqual({ path: 'notes/thesis/dynamic.compilation.yml', notebookId: 'thesis', title: '標籤白板', display: 'board', board: true, source: 'tag', updated: Date.parse('2026-11-23T09:00:00Z') });
    const filtered = entry('filtered', '2026-11-23T09:00:00Z', 'version: 1\nid: filtered\ntitle: 篩選書\narrangement: focus\nsource: { kind: filter, tags: [thesis, draft], match: all }\n');
    // A dynamic compilation arranged as Focus reads as a book.
    expect(compilationTiles([filtered])).toEqual([{ path: 'notes/thesis/filtered.compilation.yml', notebookId: 'thesis', title: '篩選書', display: 'book', board: false, source: 'filter', updated: Date.parse('2026-11-23T09:00:00Z') }]);
  });

  it('indexes every compilation that opens by id, saying which the list holds, for the former graph addresses', () => {
    expect(compilationIndex(entries)).toEqual(expect.arrayContaining([{ id: 'plain', path: 'notes/thesis/plain.compilation.yml', board: false }, { id: 'lane', path: 'notes/thesis/lane.compilation.yml', board: true }, { id: 'graph', path: 'notes/thesis/graph.compilation.yml', board: true }]));
    expect(compilationIndex(entries).map(row => row.id)).not.toContain('broken');
  });
});
