const BLOCK_START = /^ {0,3}(?:(?:`{3,}|~{3,})[ \t]*(?:mermaid|diff|cards|options|form|review|mindmap|suggest|checklist|table|steps|stats|tree)(?![^\s`])|> ?\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\])/gim;

/**
 * Whether Markdown may hold as many as `count` pi-better-show blocks, told by their first lines alone, so text without one never loads
 * the block library. A false yes (a block quoted inside another fence) only loads it; the library's own parser decides what is a block.
 */
export const hasBlocks = (text: string, count = 1): boolean => (text.match(BLOCK_START)?.length ?? 0) >= count;
