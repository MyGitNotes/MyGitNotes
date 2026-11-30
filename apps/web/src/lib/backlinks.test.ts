import { describe, expect, it } from 'vitest';
import type { NoteGraphData, NoteGraphNode } from '@mygitnotes/core/note-graph';
import { backlinks, findUnlinkedMention, linkMention } from './backlinks.js';
import { overlayGraphDrafts } from './draft-overlay.js';

const node = (notebookId: string, path: string, title: string): NoteGraphNode => ({ id: `${notebookId}:${path}`, path, title, notebookId, tags: [], inDegree: 0, outDegree: 0, val: 3 });
const link = (source: NoteGraphNode, target: NoteGraphNode) => ({ source: source.id, target: target.id });

describe('backlinks', () => {
  const target = node('life', 'notes/life/target.md', 'Target');
  const beta = node('life', 'notes/life/beta.md', 'Beta');
  const alpha = node('work', 'notes/work/alpha.md', 'Alpha');
  const away = node('life', 'notes/life/away.md', 'Away');

  it('lists the notes with a link to the note, one row per source, without itself, by title', () => {
    const graph: NoteGraphData = { nodes: [target, beta, alpha, away], links: [link(beta, target), link(alpha, target), link(beta, target), link(target, target), link(target, away), link(away, beta)] };
    expect(backlinks(graph, target.id).map(row => [row.title, row.notebookId, row.path])).toEqual([['Alpha', 'work', 'notes/work/alpha.md'], ['Beta', 'life', 'notes/life/beta.md']]);
  });

  it('lists none for a note nothing links to, or one the graph does not hold', () => {
    const graph: NoteGraphData = { nodes: [target, beta], links: [link(target, beta)] };
    expect(backlinks(graph, target.id)).toEqual([]);
    expect(backlinks(graph, 'life:notes/life/missing.md')).toEqual([]);
  });

  it("counts a draft's new link, and drops a link its draft took out (the graph with drafts overlaid)", () => {
    const graph: NoteGraphData = { nodes: [target, beta, away], links: [link(beta, target)] };
    const drafted = overlayGraphDrafts(graph, [{ path: away.path, notebookId: 'life', title: 'Away', tags: [], content: 'See [the target](target.md).' }, { path: beta.path, notebookId: 'life', title: 'Beta', tags: [], content: 'No link any more.' }, { path: 'notes/life/new.md', notebookId: 'life', title: 'New card', tags: [], content: '[t](target.md)' }]);
    expect(backlinks(drafted, target.id).map(row => row.title)).toEqual(['Away', 'New card']);
  });
});

describe('findUnlinkedMention', () => {
  const title = '卡片盒筆記法';
  const at = (content: string, needle = title) => ({ from: content.indexOf(needle), to: content.indexOf(needle) + needle.length });

  it('finds a mention in plain text, CJK included, with no word boundary around it', () => {
    const content = '我在讀卡片盒筆記法的書。';
    expect(findUnlinkedMention(content, title)).toEqual(at(content));
    expect(findUnlinkedMention('Read about Zettelkasten today.', 'zettelkasten')).toEqual({ from: 11, to: 23 });
  });

  it('skips a mention inside a link, a wikilink, inline or fenced code, an indented code block or frontmatter', () => {
    for (const content of ['見 [卡片盒筆記法](card.md)。', '見 [書](卡片盒筆記法.md)。', '見 [[卡片盒筆記法]]。', '見 [[card|卡片盒筆記法]]。', '見 `卡片盒筆記法`。', '```\n卡片盒筆記法\n```\n', 'intro\n\n    卡片盒筆記法\n', '---\ntitle: 卡片盒筆記法\n---\n正文', '<https://example.com/卡片盒筆記法>', '![卡片盒筆記法](a.png)']) expect(findUnlinkedMention(content, title), content).toBeNull();
  });

  // GFM autolinks: a bare URL, a www. address and an email are links as the reader renders them (zk-F001).
  it('skips a mention inside a bare URL, a www. address or an email', () => {
    expect(findUnlinkedMention('See https://react.dev/learn', 'react')).toBeNull();
    expect(findUnlinkedMention('See www.react.dev today', 'react')).toBeNull();
    expect(findUnlinkedMention('Mail team@react.dev', 'react')).toBeNull();
    expect(findUnlinkedMention('See https://react.dev/learn about React', 'react')).toEqual({ from: 34, to: 39 });
    expect(linkMention('See https://react.dev/learn', 'react', text => `[${text}](react.md)`)).toBeNull();
  });

  it('finds the first mention outside them', () => {
    const content = '見 [卡片盒筆記法](card.md) 與 `卡片盒筆記法`，再談卡片盒筆記法。';
    expect(findUnlinkedMention(content, title)).toEqual({ from: content.lastIndexOf(title), to: content.lastIndexOf(title) + title.length });
  });

  it('finds none for a title shorter than 2 characters, or an empty one', () => {
    expect(findUnlinkedMention('一個字：卡', '卡')).toBeNull();
    expect(findUnlinkedMention('anything', ' ')).toBeNull();
    expect(findUnlinkedMention('a b', 'a')).toBeNull();
  });
});

describe('linkMention', () => {
  it('replaces only the first unlinked occurrence with the link, keeping the text as written', () => {
    const content = '見 [卡片盒筆記法](card.md)。卡片盒筆記法很好，卡片盒筆記法也難。';
    const change = linkMention(content, '卡片盒筆記法', text => `[${text}](card.md)`);
    expect(change?.content).toBe('見 [卡片盒筆記法](card.md)。[卡片盒筆記法](card.md)很好，卡片盒筆記法也難。');
    expect(change && content.slice(0, change.from) + change.text + content.slice(change.to)).toBe(change?.content);
    expect(linkMention('About ZETTELKASTEN.', 'Zettelkasten', text => `[${text}](z.md)`)?.content).toBe('About [ZETTELKASTEN](z.md).');
  });

  it('gives nothing when every occurrence is linked', () => {
    expect(linkMention('[[卡片盒筆記法]]', '卡片盒筆記法', text => text)).toBeNull();
  });
});
