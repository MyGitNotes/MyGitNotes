/** An answer the person sent to a block of one of Pi's replies, or of a document Pi showed: which block, and its fields as `pi-better-show` names them. */
export interface BlockAnswer {
  /** See {@link blockAnswerId}, and `documentAnswerId` for a document's. */
  id: string;
  fields: [string, string][];
}

/**
 * Names a block in a way that survives a reload and a compaction: the time Pi stamped its reply with, which text of that reply holds
 * the block, and the block's index in that text.
 */
export const blockAnswerId = (stamp: number, text: number, block: number): string => `${stamp}.${text}.${block}`;

const OPEN = '<block-answer id="';
const PATTERN = /^<block-answer id="([\w-]+\.[\w-]+\.\d+)">\n(\[.*\])\n<\/block-answer>\n\n/;

/**
 * An answer as Pi gets it: the plain text Pi reads, under a marker with the fields. The conversation keeps the marker, so after a
 * reload the block still shows what was sent. Leading with it also keeps an answer that starts with `/` from running as a command.
 */
export function withBlockAnswer(text: string, answer: BlockAnswer): string {
  // No value can close the marker early.
  return `${OPEN}${answer.id}">\n${JSON.stringify(answer.fields).replaceAll('<', '\\u003c')}\n</block-answer>\n\n${text}`;
}

const isField = (field: unknown): field is [string, string] => Array.isArray(field) && field.length === 2 && field.every(part => typeof part === 'string');

/** Splits the marker {@link withBlockAnswer} wrote back off a message; a message without a sound one is returned as it is. */
export function splitBlockAnswer(message: string): { text: string; answer?: BlockAnswer; } {
  const match = PATTERN.exec(message);
  if (!match) return { text: message };
  try {
    const fields: unknown = JSON.parse(match[2]);
    if (Array.isArray(fields) && fields.every(isField)) return { text: message.slice(match[0].length), answer: { id: match[1], fields } };
  } catch { /* Not a marker this app wrote. */ }
  return { text: message };
}
