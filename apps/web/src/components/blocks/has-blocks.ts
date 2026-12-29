const BLOCK_START = /^ {0,3}(?:(?:`{3,}|~{3,})[ \t]*(?:mermaid|diff|cards|options|form|review|mindmap|suggest|checklist|table|steps|stats|tree)(?![^\s`])|> ?\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\])/im;

/**
 * Whether Markdown may hold a pi-better-show block, told by its first line alone, so text without one never loads the block
 * library. A false yes (a block quoted inside another fence) only loads it; the library's own parser decides what is a block.
 */
export const hasBlocks = (text: string): boolean => BLOCK_START.test(text);
