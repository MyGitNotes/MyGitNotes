import { hasBlocks } from './has-blocks.js';
import type { ToolBlock } from './tools.js';
import type { BlockAnswer } from './block-answers.js';
import type { AssistantBlock, TranscriptEntry, TranscriptState } from './transcript.js';

export type Notice = Extract<TranscriptEntry, { kind: 'notice'; }>;

/** One stretch of what Pi did or said, in the order it did. */
export type TurnPart =
  | { type: 'text'; key: string; text: string; /** Names the text's blocks for their answers (see `blockAnswerId`); absent while the reply is being written. */ source?: { stamp: number; text: number; }; streaming?: boolean; }
  | { type: 'thinking'; key: string; text: string; }
  /** Tool calls that follow each other, with what Pi thought between them. */
  | { type: 'tools'; key: string; steps: Extract<AssistantBlock, { type: 'toolCall' | 'thinking'; }>[]; }
  /** A `show_doc` call, which stands on its own. */
  | { type: 'document'; key: string; block: ToolBlock; }
  | { type: 'error'; key: string; text: string; }
  /** A notice that came between two replies. */
  | { type: 'notice'; key: string; entry: Notice; };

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

type Reply = { kind: 'assistant'; key: number; blocks: AssistantBlock[]; error?: string; stamp?: number; streaming?: boolean; };

function turnOf(replies: readonly (Reply | Notice)[]): Turn {
  const parts: TurnPart[] = [];
  const texts: string[] = [];
  for (const reply of replies) {
    if (reply.kind === 'notice') {
      parts.push({ type: 'notice', key: `${reply.key}`, entry: reply });
      continue;
    }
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
 * turns. A notice between two replies stands in their turn rather than splitting it: a rebuilt conversation has no notices, and what is on
 * screen must stay in place over that. An answer to a block is left out while that block's reply is there to show it.
 */
export function conversationItems(transcript: TranscriptState): ConversationItem[] {
  const items: ConversationItem[] = [];
  let replies: (Reply | Notice)[] = [];
  /** Notices after the last reply, which belong to its turn once another reply follows. */
  let notices: Notice[] = [];
  const add = (reply: Reply) => {
    replies.push(...notices, reply);
    notices = [];
  };
  const flush = () => {
    if (replies.length) items.push(turnOf(replies));
    items.push(...notices);
    replies = [];
    notices = [];
  };
  const texts = new Map<string, string>();
  /** Whether the block `answer` names is there to show it: a message that only looks like an answer is shown as what the person wrote. */
  const isShown = ({ id }: BlockAnswer) => {
    const [stamp, text, block] = id.split('.');
    return hasBlocks(texts.get(`${stamp}.${text}`) ?? '', Number(block) + 1);
  };
  for (const entry of transcript.entries) {
    if (entry.kind === 'assistant') {
      add(entry);
      entry.blocks.filter(block => block.type === 'text').forEach((block, index) => texts.set(`${entry.stamp}.${index}`, block.text));
      continue;
    }
    if (entry.kind === 'notice' && replies.length) {
      notices.push(entry);
      continue;
    }
    flush();
    if (entry.kind === 'user' && entry.answer && isShown(entry.answer)) continue;
    items.push(entry);
  }
  // The finished reply takes this key, so what is on screen stays in place as the reply ends.
  if (transcript.streaming) add({ kind: 'assistant', key: transcript.nextKey, blocks: transcript.streaming, streaming: true });
  flush();
  return items;
}
