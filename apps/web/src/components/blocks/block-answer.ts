import { type Answer, type BlockSegment, inline, inlinePlain, type InlineToken, INTERACTIVE_KINDS, NOTE_FIELD, type OptionsData, reviewItemName } from 'pi-better-show';
import { visibleText } from '../../lib/pi-agent/document-feedback.js';
import type { BlockFields } from './BlockMarkdown.js';

const INTERACTIVE = new Set<string>(INTERACTIVE_KINDS);
/** Whether the person answers this kind of block; a display block (a table, a diagram) never sends anything. */
export const isInteractive = (kind: string): boolean => INTERACTIVE.has(kind);

export const fieldOf = (fields: BlockFields | undefined, name: string): string | undefined => fields?.find(([key]) => key === name)?.[1];

/** Markdown's punctuation made literal, so an element shows a text exactly as it is. */
const literal = (text: string) => text.replace(/[!-/:-@[-`{-~]/g, '\\$&');

const words = (tokens: readonly InlineToken[]): string => tokens.map(token => token.type === 'br' ? '\n' : 'children' in token ? words(token.children) : token.text).join('');
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();
/** What a text reads as on the page, in one line: unlike in an answer, a link is only its words. */
const shown = (text: string) => oneLine(words(inline(text)));

/** Hands out names in turn, telling a repeated one apart: the suffix that makes `name` one not given out before. */
function namesIn(taken: Set<string>): (name: string) => string {
  return name => {
    let suffix = '';
    for (let count = 2; taken.has(name + suffix); count++) suffix = ` (${count})`;
    taken.add(name + suffix);
    return suffix;
  };
}
/** Field names an answer uses for itself: a form's title, the kind older hosts add, and the free comment. */
const RESERVED = ['form', 'pi-kind', NOTE_FIELD];

const visibleData = (value: unknown): unknown => typeof value === 'string' ? visibleText(value) : Array.isArray(value) ? value.map(visibleData) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, part]) => [key, visibleData(part)])) : value;

/**
 * The block without the characters that show nothing, which an answer would take along, with a name of its own for everything the person can answer, and that name on show. An answer names what it is about, and a
 * locked block finds its answers by name, so a repeated one would give Pi and the person the wrong answer. A question or an item goes
 * by the label the person reads, never by the agent's own handle for it, which would put words they did not see under their name.
 */
export function withOwnNames(given: BlockSegment): BlockSegment {
  const segment = isInteractive(given.kind) ? { ...given, data: visibleData(given.data) } as BlockSegment : given;
  switch (segment.kind) {
    case 'form': {
      const next = namesIn(new Set(RESERVED));
      const questions = segment.data.questions.map(question => {
        const label = question.label ?? question.name, name = shown(label) || question.name, suffix = next(name);
        const nextChoice = namesIn(new Set());
        const choices = question.choices.map(choice => {
          const own = nextChoice(choice.value);
          return own ? { ...choice, value: choice.value + own, label: choice.label + own } : choice;
        });
        return { ...question, name: name + suffix, label: label + suffix, choices };
      });
      return { ...segment, data: { ...segment.data, questions } };
    }
    case 'checklist': {
      const next = namesIn(new Set(RESERVED));
      const items = segment.data.items.map(item => {
        const name = shown(item.label) || item.name, suffix = next(name);
        return { ...item, name: name + suffix, label: item.label + suffix };
      });
      return { ...segment, data: { ...segment.data, items } };
    }
    case 'options': {
      const next = namesIn(new Set());
      const options = segment.data.options.map((option, index) => {
        const suffix = next(optionName(option, index));
        return suffix ? { ...option, title: (option.title ?? String(index + 1)) + suffix } : option;
      });
      return { ...segment, data: { options } };
    }
    case 'review': {
      const taken = new Set<string>();
      const items = segment.data.items.map(item => {
        let own = item;
        for (let count = 2; taken.has(reviewItemName(own)); count++) own = { ...item, name: `${item.name} (${count})` };
        taken.add(reviewItemName(own));
        return own;
      });
      return { ...segment, data: { ...segment.data, items } };
    }
    default:
      return segment;
  }
}

/** An option's name in an answer: its title, else its number. */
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
  return { ...segment.data, items: segment.data.items.map(item => shown(item.label) === item.text ? item : { ...item, label: literal(item.text) }) };
}

/**
 * Whether the answer carries words the block did not show: a choice whose value is not its label, a name or title with an address behind
 * its words. The person then reads the exact text before it goes, so the agent cannot have them say something they did not see.
 */
export function carriesHiddenWords(segment: BlockSegment, fields: Answer['fields']): boolean {
  const differs = (sent: string, label: string) => shown(label) !== oneLine(sent);
  const hiddenTitle = 'title' in segment.data && segment.data.title !== undefined && differs(inlinePlain(segment.data.title), segment.data.title);
  switch (segment.kind) {
    case 'options':
      return segment.data.options.some((option, index) => option.title !== undefined && optionName(option, index) === fieldOf(fields, 'picked') && differs(optionName(option, index), option.title));
    case 'review':
      return hiddenTitle || segment.data.items.some(item => differs(reviewItemName(item), reviewItemName(item)));
    case 'checklist':
      return hiddenTitle || segment.data.items.some(item => differs(item.name, item.label));
    case 'form':
      return hiddenTitle || segment.data.questions.some(question => differs(question.name, question.label ?? question.name) || question.choices.some(choice => differs(choice.value, choice.label) && fields.some(([name, value]) => name === question.name && value.includes(choice.value))));
    default:
      return false;
  }
}

/** Whether a block's text ends with its closing fence; an alert, a run of quoted lines, needs none. */
export function isClosed(raw: string): boolean {
  const lines = raw.split('\n');
  const fence = /^ {0,3}(`{3,}|~{3,})/.exec(lines[0])?.[1];
  if (!fence) return true;
  const last = lines.length > 1 ? /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(lines[lines.length - 1])?.[1] : undefined;
  return last !== undefined && last[0] === fence[0] && last.length >= fence.length;
}
