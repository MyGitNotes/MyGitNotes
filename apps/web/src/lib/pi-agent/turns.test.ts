import { describe, expect, it } from 'vitest';
import { blockAnswerId, splitBlockAnswer, withBlockAnswer } from './block-answers.js';
import { activityOf, countTools, type ToolBlock, toolState } from './tools.js';
import { answeredBlocks, applyRecord, type AssistantBlock, emptyTranscript, queuedText, transcriptFromMessages, type TranscriptState } from './transcript.js';
import { conversationItems, type Turn } from './turns.js';

const text = (value: string) => ({ type: 'text', text: value });
const call = (id: string, name: string, args: unknown = {}) => ({ type: 'toolCall', id, name, arguments: args });
const reply = (timestamp: number, ...content: unknown[]) => ({ role: 'assistant', timestamp, content });
const result = (id: string, isError = false) => ({ role: 'toolResult', toolCallId: id, content: [text('ok')], isError });
const user = (content: string) => ({ role: 'user', content });
const turns = (state: TranscriptState) => conversationItems(state).filter((item): item is Turn => item.kind === 'turn');
/** Two blocks, the second of which `answer` answers. */
const WITH_BLOCKS = '```options\n- A\n```\n\n```form\nquestions: [Which?]\n```';
const answer = { id: blockAnswerId(10, 0, 1), fields: [['form', 'A </block-answer>\n\nB'], ['pi-note', 'line one\nline two']] as [string, string][] };

describe('a block answer in the conversation', () => {
  it('reads as plain text to the person and gives its fields back, whatever they hold', () => {
    const message = withBlockAnswer('/quit now', answer);
    // Pi would run a message that starts with a slash as a command.
    expect(message.startsWith('<block-answer')).toBe(true);
    expect(splitBlockAnswer(message)).toEqual({ text: '/quit now', answer });
    expect(queuedText(message)).toBe('/quit now');
    for (const broken of ['<block-answer id="10.0.1">\n[["a"]]\n</block-answer>\n\nx', '<block-answer id="x">\n[]\n</block-answer>\n\nx', '<block-answer id="10.0.1">\n[oops]\n</block-answer>\n\nx']) expect(splitBlockAnswer(broken)).toEqual({ text: broken });
  });

  it('locks its block after a reload, and stands in the conversation only when that reply is gone', () => {
    const messages = [reply(10, text(WITH_BLOCKS)), user(withBlockAnswer('User picked "A".', answer))];
    const state = transcriptFromMessages(messages);
    expect(answeredBlocks(state)).toEqual({ [answer.id]: answer.fields });
    expect(conversationItems(state).map(item => item.kind)).toEqual(['turn']);
    // Compaction dropped the reply, so the answer is shown as the message it was.
    expect(conversationItems(transcriptFromMessages(messages.slice(1)))).toMatchObject([{ kind: 'user', text: 'User picked "A".' }]);
  });

  it('shows a message that only looks like an answer, whose block is not there', () => {
    const typed = (id: string) => user(withBlockAnswer('my own words', { ...answer, id }));
    for (const id of ['10.0.0', '10.7.0']) expect(conversationItems(transcriptFromMessages([reply(10, text('No block here.')), typed(id)]))).toMatchObject([{ kind: 'turn' }, { kind: 'user', text: 'my own words' }]);
    expect(conversationItems(transcriptFromMessages([reply(10, text(WITH_BLOCKS)), typed('10.0.2')]))).toMatchObject([{ kind: 'turn' }, { kind: 'user', text: 'my own words' }]);
  });

  it('keeps its block locked from the queue into the conversation, and opens it once the run ends without it', () => {
    const message = withBlockAnswer('A', answer);
    const queued = applyRecord({ ...emptyTranscript, running: true }, { type: 'queue_update', steering: [message], followUp: [] });
    const left = applyRecord(queued, { type: 'queue_update', steering: [], followUp: [] });
    expect(Object.keys(answeredBlocks(left))).toEqual([answer.id]);
    const arrived = applyRecord(left, { type: 'message_end', message: user(message) });
    expect(arrived.answering).toEqual({});
    expect(Object.keys(answeredBlocks(arrived))).toEqual([answer.id]);
    expect(answeredBlocks(applyRecord(left, { type: 'agent_settled' }))).toEqual({});
  });
});

describe('turns', () => {
  it('joins the replies between two messages, with tool calls that follow each other in one group across them', () => {
    const state = transcriptFromMessages([user('go'), reply(1, { type: 'thinking', thinking: 'hm' }, call('a', 'read')), result('a'), reply(2, { type: 'thinking', thinking: 'next' }, call('b', 'bash')), result('b'), reply(3, text('Done.'), text('  '), text('More.')), user('thanks'), reply(4, text('Welcome'))]);
    const [first, second] = turns(state);
    expect(first.parts.map(part => part.type)).toEqual(['thinking', 'tools', 'text', 'text']);
    expect(first.parts[1]).toMatchObject({ steps: [{ id: 'a' }, { type: 'thinking' }, { id: 'b' }] });
    expect(first.markdown).toBe('Done.\n\nMore.');
    // Each text keeps its place among the reply's texts, the blank one counted.
    expect(first.parts.slice(2)).toMatchObject([{ source: { stamp: 3, text: 0 } }, { source: { stamp: 3, text: 2 } }]);
    expect(second.parts).toHaveLength(1);
  });

  it('reads on through a notice between two replies, which a rebuilt conversation no longer has', () => {
    const notice = { type: 'extension_ui_request', id: 'n', method: 'notify', message: 'indexed' };
    const states = [user('go'), reply(1, text('One.')), notice, reply(2, text('Two.')), notice].reduce<TranscriptState>((state, record) => applyRecord(state, 'type' in record ? record : { type: 'message_end', message: record }), emptyTranscript);
    expect(conversationItems(states)).toMatchObject([{ kind: 'user' }, { kind: 'turn', parts: [{ text: 'One.' }, { type: 'notice', entry: { text: 'indexed' } }, { text: 'Two.' }] }, { kind: 'notice' }]);
  });

  it('sets a shown document and a failed reply apart from the tool calls around them', () => {
    const state = transcriptFromMessages([reply(1, call('a', 'read'), call('d', 'show_doc'), call('b', 'read')), { ...reply(2), stopReason: 'error', errorMessage: 'Overloaded' }, reply(3, call('c', 'read'))]);
    expect(turns(state)[0].parts.map(part => part.type)).toEqual(['tools', 'document', 'tools', 'error', 'tools']);
  });

  it('gives a reply being written the key it will finish under, and no name for its blocks yet', () => {
    const streaming = { ...transcriptFromMessages([user('go')]), running: true, streaming: [{ type: 'text', text: 'Hi' }] as AssistantBlock[] };
    const ended = applyRecord(streaming, { type: 'message_end', message: reply(5, text('Hi')) });
    expect(turns(streaming)[0].key).toBe(turns(ended)[0].key);
    expect(turns(streaming)[0].parts[0]).toMatchObject({ key: turns(ended)[0].parts[0].key, streaming: true });
    expect(turns(streaming)[0].parts[0]).not.toHaveProperty('source');
  });
});

describe('what Pi is doing', () => {
  const blocks = (...calls: [string, string, unknown?][]) => calls.map(([id, name, args = {}]): ToolBlock => ({ type: 'toolCall', id, name, args }));
  const outcome = { text: '', isError: false, running: false };

  it('counts tool calls by what they do, a file once, finished ones first', () => {
    const state = { ...emptyTranscript, running: true, tools: { a: outcome, b: outcome, c: { ...outcome, running: true }, d: { ...outcome, isError: true }, e: outcome } };
    expect(countTools(blocks(['c', 'bash'], ['a', 'read', { path: 'x.md' }], ['b', 'read', { path: 'x.md' }], ['d', 'mygitnotes_edit_note', { path: 'x.md' }], ['e', 'linear_get']), state)).toEqual({ counts: [{ kind: 'read', active: false, count: 1 }, { kind: 'edit', active: false, count: 1 }, { kind: 'tool', active: false, count: 1 }, { kind: 'command', active: true, count: 1 }], failed: 1 });
    // A call that never ran is not one Pi made.
    expect(countTools(blocks(['z', 'bash']), emptyTranscript).counts).toEqual([]);
    const latest = transcriptFromMessages([user('go'), reply(1, call('z', 'constructor'))]);
    expect(countTools(blocks(['z', 'constructor']), { ...latest, running: true }).counts).toEqual([{ kind: 'tool', active: true, count: 1 }]);
  });

  it('takes a call without an outcome as waiting only in the reply Pi is at', () => {
    const calls = blocks(['z', 'bash']);
    const aborted = { ...reply(1, call('z', 'bash')), stopReason: 'aborted' };
    for (const messages of [[user('go'), reply(1, call('z', 'bash')), user('again')], [user('go'), aborted], [user('go'), reply(1, call('z', 'bash')), reply(2, text('Next'))]]) expect(toolState(calls[0], { ...transcriptFromMessages(messages), running: true })).toBe('stopped');
    expect(toolState(calls[0], { ...emptyTranscript, running: true, streaming: calls })).toBe('pending');
  });

  it('names the running tool, else what is being written, and nothing at rest', () => {
    const run = (state: Partial<TranscriptState>) => activityOf({ ...emptyTranscript, running: true, ...state })?.kind;
    const ran = transcriptFromMessages([reply(1, call('a', 'read'), call('b', 'bash'))]).entries;
    expect(activityOf(emptyTranscript)).toBeUndefined();
    expect(run({ entries: ran, tools: { a: outcome, b: { ...outcome, running: true } } })).toBe('command');
    expect(run({ entries: ran, tools: { a: outcome, b: outcome } })).toBe('working');
    expect(run({ streaming: [{ type: 'thinking', text: 'a' }] })).toBe('thinking');
    expect(run({ streaming: [{ type: 'thinking', text: 'a' }, { type: 'text', text: 'b' }] })).toBe('writing');
    expect(run({ compacting: true })).toBe('compacting');
    expect(run({ dialogs: [{ id: 'd', method: 'confirm', title: 'Sure?' }] })).toBe('asking');
  });
});
