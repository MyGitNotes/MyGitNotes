import type { NoteGraphData, NoteGraphNode } from '@mygitnotes/core/note-graph';

/**
 * 連到這裡: the notes of the graph with a link to the note `noteKey` names (its `noteRefKey`), one per source, without the
 * note itself, by title. Links join notes of one repository, so every one is of the note's repository; `graph` is read as
 * given, so the graph of `useNoteGraph`, drafts overlaid, counts a link a draft adds and drops one it takes out.
 */
export function backlinks(graph: NoteGraphData, noteKey: string): NoteGraphNode[] {
  const sources = new Set(graph.links.filter(link => link.target === noteKey && link.source !== noteKey).map(link => link.source));
  return graph.nodes.filter(node => sources.has(node.id)).sort((a, b) => a.title.localeCompare(b.title) || a.path.localeCompare(b.path));
}
