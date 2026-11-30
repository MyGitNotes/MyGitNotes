import { describe, expect, it } from 'vitest';
import type { NoteGraphData, NoteGraphNode } from '@mygitnotes/core/note-graph';
import { backlinks } from './backlinks.js';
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
