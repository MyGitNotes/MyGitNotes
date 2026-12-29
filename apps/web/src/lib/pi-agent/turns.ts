import type { ToolBlock } from './tools.js';
import type { AssistantBlock, TranscriptEntry, TranscriptState } from './transcript.js';

/** One stretch of what Pi did or said, in the order it did. */
export type TurnPart =
  | { type: 'text'; key: string; text: string; /** Names the text's blocks for their answers (see `blockAnswerId`); absent while the reply is being written. */ source?: { stamp: number; text: number; }; streaming?: boolean; }
  | { type: 'thinking'; key: string; text: string; }
  /** Tool calls that follow each other, with what Pi thought between them. */
  | { type: 'tools'; key: string; steps: Extract<AssistantBlock, { type: 'toolCall' | 'thinking'; }>[]; }
  /** A `show_doc` call, which stands on its own. */
  | { type: 'document'; key: string; block: ToolBlock; }
  | { type: 'error'; key: string; text: string; };

/** Pi's replies between two messages of the person, which read as one. */
export interface Turn {
  kind: 'turn';
  key: number;
  parts: TurnPart[];
  /** All its text, as Markdown. */
  markdown: string;
}

export type ConversationItem = Exclude<TranscriptEntry, { kind: 'assistant'; }> | Turn;

export const SHOWN_DOCUMENT_TOOL = 'show_doc';

type Reply = { key: number; blocks: AssistantBlock[]; error?: string; stamp?: number; streaming?: boolean; };

function turnOf(replies: readonly Reply[]): Turn {
  const parts: TurnPart[] = [];
  const texts: string[] = [];
  for (const reply of replies) {
    let text = 0;
    // A streaming reply can skip an index until its block starts.
    reply.blocks.forEach((block, index) => {
      const key = `${reply.key}-${index}`;
      const last = parts.at(-1);
      if (block.type === 'text') {
        const order = text++;
        if (!block.text.trim()) return;
        parts.push({ type: 'text', key, text: block.text, ...(reply.streaming ? { streaming: true } : reply.stamp === undefined ? {} : { source: { stamp: reply.stamp, text: order } }) });
        texts.push(block.text.trim());
      } else if (block.type === 'thinking') {
        if (last?.type === 'tools') last.steps.push(block);
        else parts.push({ type: 'thinking', key, text: block.text });
      } else if (block.name === SHOWN_DOCUMENT_TOOL) parts.push({ type: 'document', key, block });
      else if (last?.type === 'tools') last.steps.push(block);
      else parts.push({ type: 'tools', key, steps: [block] });
    });
    if (reply.error) parts.push({ type: 'error', key: `${reply.key}-error`, text: reply.error });
  }
  return { kind: 'turn', key: replies[0].key, parts, markdown: texts.join('\n\n') };
}

/**
 * The conversation as the panel lays it out: the person's messages, notices and shell runs, with the replies between them joined into
 * turns. An answer to a block is left out while that block's reply is there to show it.
 */
export function conversationItems(transcript: TranscriptState): ConversationItem[] {
  const items: ConversationItem[] = [];
  let replies: Reply[] = [];
  const flush = () => {
    if (replies.length) items.push(turnOf(replies));
    replies = [];
  };
  const stamps = new Set<string>();
  for (const entry of transcript.entries) {
    if (entry.kind === 'assistant') {
      replies.push(entry);
      if (entry.stamp !== undefined) stamps.add(String(entry.stamp));
      continue;
    }
    flush();
    if (entry.kind === 'user' && entry.answer && stamps.has(entry.answer.id.split('.')[0])) continue;
    items.push(entry);
  }
  // The finished reply takes this key, so what is on screen stays in place as the reply ends.
  if (transcript.streaming) replies.push({ key: transcript.nextKey, blocks: transcript.streaming, streaming: true });
  flush();
  return items;
}
