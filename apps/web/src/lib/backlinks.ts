import type { NoteGraphData, NoteGraphNode } from '@mygitnotes/core/note-graph';
import { GFM, parser as commonMark } from '@lezer/markdown';

/**
 * 連到這裡: the notes of the graph with a link to the note `noteKey` names (its `noteRefKey`), one per source, without the
 * note itself, by title. Links join notes of one repository, so every one is of the note's repository; `graph` is read as
 * given, so the graph of `useNoteGraph`, drafts overlaid, counts a link a draft adds and drops one it takes out.
 */
export function backlinks(graph: NoteGraphData, noteKey: string): NoteGraphNode[] {
  const sources = new Set(graph.links.filter(link => link.target === noteKey && link.source !== noteKey).map(link => link.source));
  return graph.nodes.filter(node => sources.has(node.id)).sort((a, b) => a.title.localeCompare(b.title) || a.path.localeCompare(b.path));
}

/** A note's mention of a title: its offsets in the text, end exclusive. */
export interface Mention {
  from: number;
  to: number;
}

/** A title this short names no mention: one character occurs everywhere. */
export const MENTION_MIN_TITLE = 2;
const FRONTMATTER = /^---[ \t]*\r?\n[^]*?\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;
/** GFM, so a bare URL, a `www.` address and an email are `URL` nodes, links as the reader renders them. */
const parser = commonMark.configure(GFM);
const WIKILINK = /\[\[[^\]\r\n]*\]\]/g;
/** Markdown that is no running text: code, raw HTML, a link definition, and links and images (shortcut `[text]` excepted, as it is a link only where a definition names it). */
const SKIPPED = new Set(['InlineCode', 'FencedCode', 'CodeBlock', 'HTMLBlock', 'HTMLTag', 'CommentBlock', 'Comment', 'ProcessingInstructionBlock', 'LinkReference', 'Autolink', 'URL']);

function linkedRanges(content: string): Mention[] {
  const ranges: Mention[] = [];
  const frontmatter = FRONTMATTER.exec(content);
  if (frontmatter) ranges.push({ from: 0, to: frontmatter[0].length });
  for (const match of content.matchAll(WIKILINK)) ranges.push({ from: match.index, to: match.index + match[0].length });
  parser.parse(content).iterate({
    enter: node => {
      const link = (node.name === 'Link' || node.name === 'Image') && (node.node.getChild('URL') || node.node.getChild('LinkLabel'));
      if (!link && !SKIPPED.has(node.name)) return;
      ranges.push({ from: node.from, to: node.to });
      return false;
    },
  });
  return ranges;
}

/**
 * 提到但沒連: the first place `content` holds `title` (letter case aside) as running text, outside links, wikilinks, code
 * and frontmatter, or null. A title of fewer than two characters names none. No word boundary is asked for, so a CJK
 * title inside a sentence counts.
 */
export function findUnlinkedMention(content: string, title: string): Mention | null {
  const wanted = title.trim();
  if ([...wanted].length < MENTION_MIN_TITLE) return null;
  const pattern = new RegExp(wanted.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');
  let skipped: Mention[] | undefined;
  for (const match of content.matchAll(pattern)) {
    const mention = { from: match.index, to: match.index + match[0].length };
    skipped ??= linkedRanges(content);
    if (!skipped.some(range => range.from < mention.to && mention.from < range.to)) return mention;
  }
  return null;
}

/** 加連結: `content` with its first unlinked mention of `title` replaced by `link` of the text as written there, and the edit that does it; null when there is none. */
export function linkMention(content: string, title: string, link: (text: string) => string): Mention & { text: string; content: string; } | null {
  const mention = findUnlinkedMention(content, title);
  if (!mention) return null;
  const text = link(content.slice(mention.from, mention.to));
  return { ...mention, text, content: content.slice(0, mention.from) + text + content.slice(mention.to) };
}
