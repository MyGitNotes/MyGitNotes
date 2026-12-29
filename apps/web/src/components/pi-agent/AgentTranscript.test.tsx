// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { allInBlock, stubBlockDom } from '../blocks/block-test-dom.js';
import { tooltipText } from '../tooltip-test-helpers.js';
import { AgentTranscript, type AnswerBlock } from './AgentTranscript.js';
import { type AssistantBlock, emptyTranscript, type ToolOutcome, type TranscriptEntry, type TranscriptState } from '../../lib/pi-agent/transcript.js';

beforeEach(stubBlockDom);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const call = (id: string, name: string, args: unknown = {}): AssistantBlock => ({ type: 'toolCall', id, name, args });
const text = (value: string): AssistantBlock => ({ type: 'text', text: value });
const done: ToolOutcome = { text: 'file one\nfile two', isError: false, running: false };
const busy: ToolOutcome = { text: '', isError: false, running: true };
const reply = (key: number, ...blocks: AssistantBlock[]): TranscriptEntry => ({ kind: 'assistant', key, blocks, stamp: 100 + key });

const state = (entries: TranscriptEntry[], tools: Record<string, ToolOutcome> = {}, overrides: Partial<TranscriptState> = {}): TranscriptState => ({ ...emptyTranscript, entries, tools, nextKey: entries.length, ...overrides });
const show = (transcript: TranscriptState, onAnswer?: AnswerBlock) => {
  const view = render(<AgentTranscript transcript={transcript} onAnswer={onAnswer} />);
  return (next: TranscriptState) => view.rerender(<AgentTranscript transcript={next} onAnswer={onAnswer} />);
};
const groups = () => [...document.querySelectorAll<HTMLDetailsElement>('.pi-agent-tool-group')];
const summaries = () => groups().map(group => group.querySelector('summary')!.textContent);

it('folds tool calls that follow each other, across replies too, into one line of plain words', () => {
  show(state([reply(0, call('t1', 'read', { path: 'a.md' })), reply(1, call('t2', 'read', { path: 'b.md' }), call('t3', 'bash', { command: 'ls' })), reply(2, text('Then I looked again.'), call('t4', 'grep'))], { t1: done, t2: done, t3: done, t4: done }));
  expect(summaries()).toEqual(['Read 2 files, ran 1 command', 'Searched once']);
  const [group] = groups();
  // Done and fine, so it starts collapsed; each call is a row of its own with what it was given and answered.
  expect(group.open).toBe(false);
  expect([...group.querySelectorAll('.pi-agent-tool > summary')].map(row => row.textContent)).toEqual(['Reada.md', 'Readb.md', 'Commandls']);
  expect(tooltipText(group.querySelectorAll('.pi-agent-tool-name')[2])).toBe('bash');
  fireEvent.click(group.querySelector('summary')!);
  expect(group.open).toBe(true);
  expect(group.querySelector('.pi-agent-tool .pi-agent-pre')?.textContent).toContain('"path": "a.md"');
});

it('stays open while Pi is at it, between two calls too, and collapses once Pi goes on to something else', () => {
  const calls = reply(0, call('t1', 'read', { path: 'a.md' }), call('t2', 'bash'));
  const again = show(state([calls], { t1: done, t2: busy }, { running: true }));
  expect(summaries()).toEqual(['Read 1 file, running 1 command']);
  expect(groups()[0].dataset.state).toBe('running');
  expect(groups()[0].open).toBe(true);
  expect(groups()[0].querySelector(':scope > summary .pi-agent-tool-state')!.getAttribute('aria-label')).toBe('Running');
  again(state([calls], { t1: done, t2: done }, { running: true }));
  expect(groups()[0].dataset.state).toBe('done');
  expect(groups()[0].open).toBe(true);
  again(state([calls, reply(1, text('Found it.'))], { t1: done, t2: done }, { running: true }));
  expect(groups()[0].open).toBe(false);
});

it('shows a failed call in words and in the error colour, and keeps the group open', () => {
  show(state([reply(0, call('t1', 'bash'), call('t2', 'read'))], { t1: done, t2: { text: 'no such file', isError: true, running: false } }));
  const [group] = groups();
  expect(group.dataset.state).toBe('error');
  expect(group.open).toBe(true);
  expect(summaries()).toEqual(['Read 1 file, ran 1 command, 1 failed']);
  expect(group.querySelector(':scope > summary .pi-agent-tool-state')!.getAttribute('aria-label')).toBe('Failed');
  expect(group.querySelector('.pi-agent-tool[data-state="error"]')).toBeTruthy();
});

it('leaves a call that a stop kept from running at rest, instead of spinning on', () => {
  show(state([reply(0, call('t1', 'bash'))]));
  expect(summaries()).toEqual(['Stopped before any tool ran']);
  expect(groups()[0].dataset.state).toBe('stopped');
});

it('copies a whole reply as Markdown, once it is finished', async () => {
  const writeText = vi.fn(async () => {});
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  const entries: TranscriptEntry[] = [reply(0, text('**One**')), reply(1, call('t1', 'read'), text('- two'))];
  const again = show(state(entries, { t1: done }, { running: true }));
  expect(screen.queryByRole('button', { name: 'Copy' })).toBeNull();
  again(state(entries, { t1: done }));
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
  });
  expect(writeText).toHaveBeenCalledWith('**One**\n\n- two');
  expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy();
});

it('offers a way back to the latest once the reader scrolls up, and follows again from there', () => {
  const again = show(state([reply(0, text('One'))]));
  const list = screen.getByRole('log');
  Object.defineProperties(list, { scrollHeight: { configurable: true, value: 1000 }, clientHeight: { configurable: true, value: 300 } });
  expect(screen.queryByRole('button', { name: 'Back to latest' })).toBeNull();
  list.scrollTop = 200;
  fireEvent.scroll(list);
  again(state([reply(0, text('One')), reply(1, text('Two'))]));
  expect(list.scrollTop).toBe(200);
  fireEvent.click(screen.getByRole('button', { name: 'Back to latest' }));
  expect(list.scrollTop).toBe(1000);
  expect(document.activeElement).toBe(list);
  expect(screen.queryByRole('button', { name: 'Back to latest' })).toBeNull();
});

const OPTIONS = '```options\n- title: Thursday\n- title: Saturday\n```';

it('sends an answer under the name of its reply, text and block, and keeps the block locked from the conversation alone', async () => {
  const onAnswer = vi.fn<AnswerBlock>();
  const asked = reply(0, text('First.'), text(`> [!NOTE]\n> Mind the day.\n\n${OPTIONS}`));
  const again = show(state([asked]), onAnswer);
  await waitFor(() => expect(allInBlock('pbs-options', '[part="pick"]')).toHaveLength(2));
  await act(async () => {
    fireEvent.click(allInBlock('pbs-options', '[part="pick"]')[0]);
  });
  const answer = { id: '100.1.1', fields: [['picked', 'Thursday']] as [string, string][] };
  expect(onAnswer).toHaveBeenCalledWith(answer, 'User picked "Thursday".');
  // What the message in the conversation says is all a reload has.
  again(state([asked, { kind: 'user', key: 1, text: 'User picked "Thursday".', answer }]));
  expect(allInBlock('pbs-options', '[part="title"]').map(title => title.textContent)).toEqual(['Thursday']);
  expect(document.querySelector('[data-role="user"]')).toBeNull();
  fireEvent.click(allInBlock('pbs-options', '[part="pick"]')[0]);
  expect(onAnswer).toHaveBeenCalledTimes(1);
});

it('does not let a block be answered while its reply is still being written', async () => {
  const onAnswer = vi.fn<AnswerBlock>();
  show(state([], {}, { running: true, streaming: [text(OPTIONS)] }), onAnswer);
  await waitFor(() => expect(allInBlock('pbs-options', '[part="pick"]')).toHaveLength(2));
  expect(document.querySelector('pbs-options')!.hasAttribute('inert')).toBe(true);
  fireEvent.click(allInBlock('pbs-options', '[part="pick"]')[0]);
  expect(onAnswer).not.toHaveBeenCalled();
});
