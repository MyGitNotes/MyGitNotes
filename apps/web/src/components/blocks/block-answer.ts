import { type Answer, type BlockSegment, inlinePlain, INTERACTIVE_KINDS, type OptionsData, reviewItemName } from 'pi-better-show';
import type { BlockFields } from './BlockMarkdown.js';

const INTERACTIVE = new Set<string>(INTERACTIVE_KINDS);
/** Whether the person answers this block; a display block (a table, a diagram) never sends anything. */
export const isInteractive = (segment: BlockSegment): boolean => INTERACTIVE.has(segment.kind);

export const fieldOf = (fields: BlockFields | undefined, name: string): string | undefined => fields?.find(([key]) => key === name)?.[1];

/** Markdown's punctuation made literal, so an element shows a text exactly as it is. */
const literal = (text: string) => text.replace(/[!-/:-@[-`{-~]/g, '\\$&');

/** An option's name in an answer: its title as shown, else its number. */
const optionName = (option: OptionsData['options'][number], index: number) => option.title ? inlinePlain(option.title) : String(index + 1);

/** The options split into the picked one and the others, each keeping the name it had in the whole list. */
export function splitOptions(data: OptionsData, fields: BlockFields): { picked: OptionsData; others: OptionsData; } {
  const name = fieldOf(fields, 'picked');
  const named = data.options.map((option, index) => ({ option: option.title ? option : { ...option, title: String(index + 1) }, name: optionName(option, index) }));
  const at = named.findIndex(option => option.name === name);
  return { picked: { options: named.filter((_, index) => index === at).map(entry => entry.option) }, others: { options: named.filter((_, index) => index !== at).map(entry => entry.option) } };
}

/** The block's data as its element gets it: a suggestion's chip shows the very text a click sends, since that goes out under the person's name. */
export function elementData(segment: BlockSegment): unknown {
  if (segment.kind !== 'suggest') return segment.data;
  return { ...segment.data, items: segment.data.items.map(item => inlinePlain(item.label) === item.text ? item : { ...item, label: literal(item.text) }) };
}

/** A question's `name` that is a plain identifier is the agent's own handle for the answer, not something the person says. */
const HANDLE = /^[A-Za-z0-9_.-]{1,40}$/;

/**
 * Whether the answer carries words the block did not show: a choice whose value is not its label, an item or question whose name is
 * not. The person then reads the exact text before it goes, so the agent cannot have them say something they did not see.
 */
export function carriesHiddenWords(segment: BlockSegment, fields: Answer['fields']): boolean {
  const differs = (name: string, label = name) => inlinePlain(label) !== name;
  if (segment.kind === 'review') return segment.data.items.some(item => differs(reviewItemName(item)));
  if (segment.kind === 'checklist') return segment.data.items.some(item => differs(item.name, item.label));
  if (segment.kind !== 'form') return false;
  return segment.data.questions.some(question => (differs(question.name, question.label) && !HANDLE.test(question.name)) || question.choices.some(choice => differs(choice.value, choice.label) && fields.some(([name, value]) => name === question.name && value.includes(choice.value))));
}

/** Whether a block's text ends with its closing fence; an alert, a run of quoted lines, needs none. */
export function isClosed(raw: string): boolean {
  const lines = raw.split('\n');
  const fence = /^ {0,3}(`{3,}|~{3,})/.exec(lines[0])?.[1];
  if (!fence) return true;
  const last = lines.length > 1 ? /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(lines[lines.length - 1])?.[1] : undefined;
  return last !== undefined && last[0] === fence[0] && last.length >= fence.length;
}
