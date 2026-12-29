// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useEffect, useMemo, useRef } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { inBlock, stubBlockDom } from '../../components/blocks/block-test-dom.js';
import { AgentPanel } from '../../components/pi-agent/AgentPanel.js';
import { AgentTranscript } from '../../components/pi-agent/AgentTranscript.js';
import type { NotebookConfig } from '../types.js';
import { type WebFeature, WebFeaturesProvider } from '../web-features.js';
import { agentSocketTarget, PiAgentProvider, type PiAgentValue, type PiSessionInfo, usePiAgent, usePublishAgentTarget, type WebToolHandler } from './session.js';
import { splitBlockAnswer, withBlockAnswer } from './block-answers.js';
import { answeredBlocks } from './transcript.js';
import type { ScopedNote, WriteScope } from './write-scope.js';

/** A socket that never reaches Pi; tests push bridge records into it. */
class FakeSocket {
  static last: FakeSocket | undefined;
  static readonly OPEN = 1;
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string; }) => void) | null = null;
  onclose: (() => void) | null = null;
  constructor(readonly url: string, readonly protocols?: string[]) {
    FakeSocket.last = this;
  }
  sent: { id?: string; type: string; [key: string]: unknown; }[] = [];
  send(text: string) {
    this.sent.push(JSON.parse(text));
  }
  close() {}
  receive(record: unknown) {
    this.onmessage?.({ data: JSON.stringify(record) });
  }
}

const notebooks: NotebookConfig[] = [{ id: 'nb', title: 'Notes', root: 'notes' }];
const home = 'local:home';
const live = (overrides: Partial<PiSessionInfo> = {}): PiSessionInfo => ({ id: 's1', cwd: '/home/me/workspace', location: { repository: home, folder: '' }, status: 'ready', startedAt: '', ...overrides });
let requests: { method: string; body?: unknown; }[] = [];
/** What the next started session carries beyond its defaults, such as a remote agent's `socket`. */
let sessionOverrides: Partial<PiSessionInfo> = {};
/** The session the server already runs when the page loads, which reading the session reports. */
let running: PiSessionInfo | null = null;

beforeEach(() => {
  requests = [];
  sessionOverrides = {};
  running = null;
  FakeSocket.last = undefined;
  vi.stubGlobal('WebSocket', FakeSocket);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      requests.push({ method, body });
      // A remembered workspace that lost its core instructions is refused.
      if (body?.folder === 'gone') return new Response(JSON.stringify({ error: 'That folder is not an agent workspace yet.' }), { status: 404 });
      if (body?.folder === 'flaky') return new Response(JSON.stringify({ error: 'Pi could not start.' }), { status: 500 });
      const session = method === 'DELETE' ? null : method === 'GET' ? running : live({ id: method === 'PUT' ? 's2' : 's1', ...sessionOverrides });
      return new Response(JSON.stringify({ session, piAvailable: true }), { status: 200 });
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

/** Reports the provider's value after each render, so a test acts on the latest one; unless told not to, it reaches for the agent once Pi is known to be there, as focusing the message box does. */
function Probe({ onValue, opened }: { onValue: (value: PiAgentValue) => void; opened: boolean; }) {
  const value = usePiAgent();
  useEffect(() => onValue(value));
  const woken = useRef(false);
  useEffect(() => {
    if (!opened || woken.current || !value.available) return;
    woken.current = true;
    value.wake();
  });
  return null;
}

function mount(features: WebFeature[] = [], webTools?: WebToolHandler, opened = true) {
  const seen: { current?: PiAgentValue; } = {};
  render(
    <WebFeaturesProvider features={features}>
      <PiAgentProvider enabled defaultRepository={home} notebooks={notebooks} repositories={[{ id: home, notebooks: ['nb'], title: 'Knowledge Base' }]} webTools={webTools}>
        <Probe
          opened={opened}
          onValue={value => {
            seen.current = value;
          }}
        />
      </PiAgentProvider>
    </WebFeaturesProvider>,
  );
  return seen;
}

it('starts nothing until woken, then once however often it is woken while starting or running', async () => {
  const agent = mount([], undefined, false);
  await waitFor(() => expect(agent.current?.available).toBe(true));
  await new Promise(resolve => setTimeout(resolve, 50));
  expect(requests.map(request => request.method)).toEqual(['GET']);
  expect(agent.current?.starting).toBe(false);
  act(() => {
    agent.current!.wake();
    agent.current!.wake();
  });
  await waitFor(() => expect(agent.current?.session?.id).toBe('s1'));
  act(() => agent.current!.wake());
  expect(requests.filter(request => request.method === 'POST')).toHaveLength(1);
});

it('joins a Pi already running when the page loads, starting nothing, and counts its history loaded once it arrives', async () => {
  running = live();
  const agent = mount([], undefined, false);
  await waitFor(() => expect(agent.current?.session?.id).toBe('s1'));
  expect(requests.map(request => request.method)).toEqual(['GET']);
  expect(agent.current?.historyLoaded).toBe(false);
  const socket = FakeSocket.last!;
  act(() => {
    socket.readyState = FakeSocket.OPEN;
    socket.onopen?.();
  });
  expect(agent.current?.historyLoaded).toBe(false);
  const load = socket.sent.find(record => record.type === 'get_messages')!;
  act(() => socket.receive({ type: 'response', id: load.id, command: 'get_messages', success: true, data: { messages: [] } }));
  expect(agent.current?.historyLoaded).toBe(true);
  // Losing the socket to the same session keeps the conversation on screen while it reconnects.
  act(() => socket.onclose?.());
  expect(agent.current?.connected).toBe(false);
  expect(agent.current?.historyLoaded).toBe(true);
});

it('answers a startup confirm in the panel before Pi can send its history', async () => {
  running = live({ status: 'starting' });
  render(
    <PiAgentProvider enabled defaultRepository={home} notebooks={notebooks} repositories={[]}>
      <AgentPanel />
    </PiAgentProvider>,
  );
  await waitFor(() => expect(FakeSocket.last).toBeDefined());
  const socket = FakeSocket.last!;
  act(() => {
    socket.readyState = FakeSocket.OPEN;
    socket.onopen?.();
    socket.receive({ type: 'extension_ui_request', method: 'confirm', id: 'consent', title: 'Use project memory?' });
  });
  expect(screen.queryByRole('textbox', { name: 'Message to Pi' })).toBeNull();
  const card = screen.getByRole('group', { name: 'Use project memory?' });
  fireEvent.click(within(card).getByRole('button', { name: 'Yes' }));
  expect(socket.sent.at(-1)).toEqual({ type: 'extension_ui_response', id: 'consent', confirmed: true });
  expect(screen.queryByRole('group', { name: 'Use project memory?' })).toBeNull();

  act(() => {
    socket.receive({ type: 'bridge_status', session: live() });
    socket.receive({ type: 'response', command: 'get_messages', id: socket.sent.find(command => command.type === 'get_messages')!.id, success: true, data: { messages: [] } });
  });
  expect(screen.getByRole('textbox', { name: 'Message to Pi' })).toBeTruthy();
});

it('joins nothing on load when the session there has ended, leaving it to a start', async () => {
  running = live({ status: 'exited' });
  const agent = mount([], undefined, false);
  await waitFor(() => expect(agent.current?.available).toBe(true));
  await new Promise(resolve => setTimeout(resolve, 50));
  expect(agent.current?.session).toBeNull();
  expect(FakeSocket.last).toBeUndefined();
});

it('holds a message sent before Pi is ready, starting Pi, and sends it once the socket opens', async () => {
  const agent = mount([], undefined, false);
  await waitFor(() => expect(agent.current?.available).toBe(true));
  let accepted = false;
  act(() => {
    accepted = agent.current!.send('summarize this folder');
    accepted = agent.current!.send('and list its links') && accepted;
  });
  expect(accepted).toBe(true);
  expect(agent.current?.held).toBe('summarize this folder\n\nand list its links');
  await waitFor(() => expect(FakeSocket.last).toBeDefined());
  expect(requests.filter(request => request.method === 'POST')).toHaveLength(1);
  const socket = FakeSocket.last!;
  act(() => {
    socket.readyState = FakeSocket.OPEN;
    socket.onopen?.();
  });
  expect(socket.sent.at(-1)).toMatchObject({ type: 'prompt', message: 'summarize this folder\n\nand list its links' });
  expect(agent.current?.held).toBeNull();
});

it('puts a held message back in the message box when Pi fails to start', async () => {
  localStorage.setItem('mygitnotes.piAgent.location', JSON.stringify({ repository: home, folder: 'flaky' }));
  const agent = mount([], undefined, false);
  await waitFor(() => expect(agent.current?.available).toBe(true));
  act(() => void agent.current!.send('summarize this folder'));
  await waitFor(() => expect(agent.current?.error).toBe('Pi could not start.'));
  expect(agent.current?.held).toBeNull();
  expect(agent.current?.editorText?.text).toBe('summarize this folder');
});

it('wakes again after a hosted sandbox stopped for idling, resuming the conversation, but not after Pi exited on its own', async () => {
  const agent = mount();
  await waitFor(() => expect(agent.current?.session?.id).toBe('s1'));
  act(() => FakeSocket.last!.receive({ type: 'bridge_status', session: live({ sessionFile: '/s/kept.jsonl' }) }));
  // The sandbox stopped: the socket closes and the session reads back as none.
  act(() => FakeSocket.last!.onclose!());
  await waitFor(() => expect(agent.current?.session).toBeNull(), { timeout: 3000 });
  expect(requests.filter(request => request.method === 'POST')).toHaveLength(1);
  act(() => agent.current!.wake());
  await waitFor(() => expect(requests.filter(request => request.method === 'POST')).toHaveLength(2));
  expect(requests.at(-1)?.body).toEqual({ repository: home, folder: '', sessionFile: '/s/kept.jsonl' });
  await waitFor(() => expect(agent.current?.session?.id).toBe('s1'));
  act(() => FakeSocket.last!.receive({ type: 'bridge_status', session: live({ status: 'exited' }) }));
  act(() => agent.current!.wake());
  await new Promise(resolve => setTimeout(resolve, 50));
  expect(requests.filter(request => request.method === 'POST')).toHaveLength(2);
});

it("starts at the home repository's root workspace by default, resuming no conversation yet", async () => {
  mount();
  await waitFor(() => expect(requests.find(request => request.method === 'POST')?.body).toEqual({ repository: home, folder: '' }));
});

it('counts as starting while a start is on its way, and no longer once it answers or fails', async () => {
  const answered = vi.mocked(fetch).getMockImplementation()!;
  let release!: () => void;
  let posted = false;
  const held = new Promise<void>(resolve => (release = resolve));
  vi.mocked(fetch).mockImplementation(async (url, init) => {
    if (init?.method === 'POST') {
      posted = true;
      await held;
    }
    return answered(url, init);
  });
  const agent = mount();
  await waitFor(() => expect(posted).toBe(true));
  expect(agent.current?.starting).toBe(true);
  expect(agent.current?.session).toBeNull();
  release();
  await waitFor(() => expect(agent.current?.session?.id).toBe('s1'));
  expect(agent.current?.starting).toBe(false);
  cleanup();
  localStorage.setItem('mygitnotes.piAgent.location', JSON.stringify({ repository: home, folder: 'flaky' }));
  const failed = mount();
  await waitFor(() => expect(failed.current?.error).toBe('Pi could not start.'));
  expect(failed.current?.starting).toBe(false);
});

it('falls back to the home root when the remembered workspace is gone, and forgets it', async () => {
  localStorage.setItem('mygitnotes.piAgent.location', JSON.stringify({ repository: home, folder: 'gone' }));
  const agent = mount();
  await waitFor(() => expect(agent.current?.session?.id).toBe('s1'));
  expect(requests.filter(request => request.method === 'POST').map(request => request.body)).toEqual([{ repository: home, folder: 'gone' }, { repository: home, folder: '' }]);
  expect(localStorage.getItem('mygitnotes.piAgent.location')).toBeNull();
});

it('keeps the remembered workspace when starting fails for another reason', async () => {
  const remembered = JSON.stringify({ repository: home, folder: 'flaky' });
  localStorage.setItem('mygitnotes.piAgent.location', remembered);
  const agent = mount();
  await waitFor(() => expect(agent.current?.error).toBe('Pi could not start.'));
  expect(requests.filter(request => request.method === 'POST').map(request => request.body)).toEqual([{ repository: home, folder: 'flaky' }]);
  expect(localStorage.getItem('mygitnotes.piAgent.location')).toBe(remembered);
});

it('remembers the live conversation and resumes it, with the remembered folder, on the next start', async () => {
  localStorage.setItem('mygitnotes.piAgent.location', JSON.stringify({ repository: home, folder: 'blog' }));
  localStorage.setItem('mygitnotes.piAgent.sessionFile', '/home/me/.pi/agent/sessions/old.jsonl');
  mount();
  await waitFor(() => expect(requests.find(request => request.method === 'POST')?.body).toEqual({ repository: home, folder: 'blog', sessionFile: '/home/me/.pi/agent/sessions/old.jsonl' }));
  await waitFor(() => expect(FakeSocket.last).toBeDefined());
  act(() => FakeSocket.last!.receive({ type: 'bridge_status', session: live({ sessionFile: '/home/me/.pi/agent/sessions/new.jsonl' }) }));
  expect(localStorage.getItem('mygitnotes.piAgent.sessionFile')).toBe('/home/me/.pi/agent/sessions/new.jsonl');
  // An ended session's file is not the one to resume.
  act(() => FakeSocket.last!.receive({ type: 'bridge_status', session: live({ sessionFile: '/home/me/.pi/agent/sessions/ended.jsonl', status: 'exited' }) }));
  expect(localStorage.getItem('mygitnotes.piAgent.sessionFile')).toBe('/home/me/.pi/agent/sessions/new.jsonl');
});

it('forgets the conversation when the session is ended or the workspace is switched, and remembers the workspace', async () => {
  localStorage.setItem('mygitnotes.piAgent.sessionFile', '/home/me/.pi/agent/sessions/old.jsonl');
  const agent = mount();
  await waitFor(() => expect(agent.current?.session?.id).toBe('s1'));
  await act(() => agent.current!.end());
  expect(localStorage.getItem('mygitnotes.piAgent.sessionFile')).toBeNull();

  localStorage.setItem('mygitnotes.piAgent.sessionFile', '/home/me/.pi/agent/sessions/old.jsonl');
  await act(() => agent.current!.switchWorkspace({ repository: home, folder: 'blog' }));
  expect(requests.at(-1)).toEqual({ method: 'PUT', body: { repository: home, folder: 'blog' } });
  expect(localStorage.getItem('mygitnotes.piAgent.sessionFile')).toBeNull();
  expect(JSON.parse(localStorage.getItem('mygitnotes.piAgent.location')!)).toEqual({ repository: home, folder: 'blog' });
});

it('keeps the open dialogs, status lines and widgets replayed on attach when the conversation history arrives after them', async () => {
  const agent = mount();
  await waitFor(() => expect(FakeSocket.last).toBeDefined());
  const socket = FakeSocket.last!;
  act(() => {
    socket.readyState = FakeSocket.OPEN;
    socket.onopen?.();
  });
  await waitFor(() => expect(socket.sent.some(command => command.type === 'get_messages')).toBe(true));
  act(() => {
    socket.receive({ type: 'extension_ui_request', id: 'd1', method: 'input', title: 'Name it' });
    socket.receive({ type: 'extension_ui_request', id: 'u1', method: 'setStatus', statusKey: 'usage-status', statusText: 'usage 12%' });
    socket.receive({ type: 'extension_ui_request', id: 'u2', method: 'setWidget', widgetKey: 'lsp', widgetLines: ['ts: ready'] });
    socket.receive({ type: 'response', id: socket.sent.find(command => command.type === 'get_messages')!.id, command: 'get_messages', success: true, data: { messages: [] } });
  });
  expect(agent.current?.transcript.dialogs).toMatchObject([{ id: 'd1', method: 'input', title: 'Name it' }]);
  expect(agent.current?.transcript.statuses).toEqual({ 'usage-status': 'usage 12%' });
  expect(agent.current?.transcript.widgets).toEqual({ lsp: ['ts: ready'] });
});

async function opened() {
  const agent = mount();
  await waitFor(() => expect(FakeSocket.last).toBeDefined());
  const socket = FakeSocket.last!;
  act(() => {
    socket.readyState = FakeSocket.OPEN;
    socket.onopen?.();
  });
  return { agent, socket };
}

const QUEUED = ['<editor-context>\nfile: notes/a.md\n</editor-context>\n\nlook here', 'then this\n\n<attached-file name="plan.md">\n# Plan\n</attached-file>'];
const queueUpdate = (steering: string[], followUp: string[] = []) => ({ type: 'queue_update', steering, followUp });

it('takes queued messages back before stopping the run, and returns their text and files to the message box', async () => {
  const { agent, socket } = await opened();
  act(() => agent.current!.abort());
  const clear = socket.sent.find(command => command.type === 'clear_queue')!;
  expect(socket.sent.indexOf(clear)).toBeLessThan(socket.sent.findIndex(command => command.type === 'abort'));
  act(() => socket.receive({ type: 'response', id: clear.id, command: 'clear_queue', success: true, data: { steering: [QUEUED[0]], followUp: [QUEUED[1]] } }));
  expect(agent.current!.editorText).toEqual({ text: 'look here\n\nthen this', serial: 1, above: true, files: [{ name: 'plan.md', text: '# Plan' }] });
});

it('takes every queued message back while the run goes on, with the images this page sent', async () => {
  const { agent, socket } = await opened();
  act(() => socket.receive({ type: 'agent_start' }));
  const image = { type: 'image', data: 'YWJj', mimeType: 'image/png' } as const;
  act(() => void agent.current!.send('look at this', undefined, [image]));
  act(() => socket.receive(queueUpdate(['look at this'], ['and then'])));
  act(() => agent.current!.takeBack());
  expect(socket.sent.some(command => command.type === 'abort')).toBe(false);
  const clear = socket.sent.at(-1)!;
  act(() => {
    socket.receive(queueUpdate([]));
    socket.receive({ type: 'response', id: clear.id, command: 'clear_queue', success: true, data: { steering: ['look at this'], followUp: ['and then'] } });
  });
  expect(agent.current!.editorText).toEqual({ text: 'look at this\n\nand then', serial: 1, above: true, images: [image] });
  expect(agent.current!.transcript.queued).toEqual([]);
});

it('loses no queued message when Pi refuses to give them back, or the connection drops before it answers', async () => {
  const { agent, socket } = await opened();
  act(() => socket.receive(queueUpdate([QUEUED[0]], [QUEUED[1]])));
  act(() => agent.current!.takeBack());
  act(() => socket.receive({ type: 'response', id: socket.sent.at(-1)!.id, command: 'clear_queue', success: false, error: 'busy' }));
  expect(agent.current!.error).toBe('busy');
  expect(agent.current!.editorText).toBeNull();
  expect(agent.current!.transcript.queued).toHaveLength(2);
  act(() => agent.current!.takeBack());
  act(() => {
    socket.receive(queueUpdate([]));
    socket.onclose?.();
  });
  expect(agent.current!.editorText).toMatchObject({ text: 'look here\n\nthen this', files: [{ name: 'plan.md', text: '# Plan' }] });
});

const picture = (data: string) => ({ type: 'image', data, mimeType: 'image/png' }) as const;
type Opened = Awaited<ReturnType<typeof opened>>;
/** Pi's side of a message sent while it works: it queues `text`, which it may have expanded, and says so. */
function queue({ agent, socket }: Opened, queued: string[], message: string, images: ReturnType<typeof picture>[], text = message) {
  act(() => void agent.current!.send(message, undefined, images));
  const { id } = socket.sent.at(-1)!;
  queued.push(text);
  act(() => {
    socket.receive(queueUpdate(queued));
    socket.receive({ type: 'response', id, command: 'prompt', success: true, data: { disposition: 'queued' } });
  });
}
/** Pi gives `queued` back to a take-back. */
function giveBack({ agent, socket }: Opened, queued: string[]) {
  act(() => agent.current!.takeBack());
  act(() => {
    socket.receive(queueUpdate([]));
    socket.receive({ type: 'response', id: socket.sent.at(-1)!.id, command: 'clear_queue', success: true, data: { steering: queued, followUp: [] } });
  });
  return agent.current!.editorText?.images?.map(image => image.data);
}
const SKILL_TEXT = '<skill name="review" location="/s/SKILL.md">\nbody\n</skill>\n\nlook';

it.each([['messages that hold only an image', [['', 'A'], ['', 'B']], ['A', 'B']], ['a skill, whose text Pi expands', [['/skill:review look', 'A', SKILL_TEXT]], ['A']], ['a prompt template after a plain message, whose text Pi expands', [['hello', ''], ['/weekly', 'A', 'Write the weekly review.'], ['same', 'B'], ['same', 'C']], ['A', 'B', 'C']], ['a message an extension rewrote', [['look', 'A', 'look closely']], ['A']]])('gives back once each image of %s', async (_name, messages, images) => {
  const session = await opened();
  act(() => session.socket.receive({ type: 'agent_start' }));
  const queued: string[] = [];
  for (const [message, image, text] of messages) queue(session, queued, message, image ? [picture(image)] : [], text);
  expect(giveBack(session, queued)).toEqual(images);
  expect(giveBack(session, [])).toEqual(images);
});

it('gives back no image of a message Pi has read, handled as a command or refused', async () => {
  const session = await opened();
  const { agent, socket } = session;
  act(() => socket.receive({ type: 'agent_start' }));
  const queued: string[] = [];
  queue(session, queued, '', [picture('A')]);
  queue(session, queued, '', [picture('B')]);
  for (const outcome of [{ success: true, data: { disposition: 'handled' } }, { success: false, error: 'busy' }]) {
    act(() => void agent.current!.send('/panel', undefined, [picture('C')]));
    act(() => socket.receive({ type: 'response', id: socket.sent.at(-1)!.id, command: 'prompt', ...outcome }));
  }
  // Pi reads the first: it leaves the queue.
  act(() => socket.receive(queueUpdate([''])));
  expect(giveBack(session, [''])).toEqual(['B']);
});

it('sends a message typed to look like a block answer as the words it is', async () => {
  const { agent, socket } = await opened();
  const typed = withBlockAnswer('my own words', ANSWER);
  act(() => void agent.current!.send(typed));
  const { message } = socket.sent.at(-1)! as { message?: string; };
  expect(message?.trim()).toBe(typed);
  expect(splitBlockAnswer(message!).answer).toBeUndefined();
});

it('ends a pending take-back with its conversation, so the next one gets none of its messages', async () => {
  const { agent, socket } = await opened();
  act(() => socket.receive(queueUpdate(['old message'])));
  act(() => agent.current!.takeBack());
  await act(async () => agent.current!.end());
  await act(async () => agent.current!.start());
  await waitFor(() => expect(FakeSocket.last).not.toBe(socket));
  const next = FakeSocket.last!;
  act(() => {
    next.receive(queueUpdate(['new message']));
    next.onclose?.();
  });
  expect(agent.current!.editorText).toBeNull();
});

it('asks for the session no more once it is gone from the page', async () => {
  const { socket } = await opened();
  vi.useFakeTimers();
  try {
    act(() => socket.onclose?.());
    cleanup();
    const asked = requests.length;
    vi.advanceTimersByTime(5000);
    expect(requests).toHaveLength(asked);
  } finally {
    vi.useRealTimers();
  }
});

it('keeps what was typed in a form over a reconnect, whatever notices stood before its reply', async () => {
  stubBlockDom();
  running = live();
  const { agent, socket } = await opened();
  const reply = (timestamp: number, text: string) => ({ role: 'assistant', content: [{ type: 'text', text }], timestamp });
  const messages = [{ role: 'user', content: 'hi' }, reply(4000, 'First.'), reply(5000, '```form\nquestions:\n  - label: Why?\n```')];
  const notice = { type: 'extension_ui_request', id: 'n', method: 'notify', message: 'indexed' };
  act(() => {
    for (const record of [notice, ...messages.map(message => ({ type: 'message_end', message }))].flatMap(record => [record, notice])) socket.receive(record);
  });
  const view = render(<AgentTranscript transcript={agent.current!.transcript} />);
  const box = () => inBlock<HTMLTextAreaElement>('pbs-form', '[part="textarea"]');
  await waitFor(() => expect(box()).not.toBeNull());
  box()!.value = 'New Year';
  act(() => socket.onclose?.());
  await waitFor(() => expect(FakeSocket.last).not.toBe(socket), { timeout: 4000 });
  const next = FakeSocket.last!;
  act(() => {
    next.readyState = FakeSocket.OPEN;
    next.onopen?.();
  });
  act(() => next.receive({ type: 'response', id: next.sent.find(command => command.type === 'get_messages')!.id, command: 'get_messages', success: true, data: { messages: [...messages, reply(6000, 'New.')] } }));
  expect(agent.current!.transcript.entries).toHaveLength(4);
  view.rerender(<AgentTranscript transcript={agent.current!.transcript} />);
  expect(box()!.value).toBe('New Year');
});

const ANSWER = { id: '1700000000000.0.0', fields: [['picked', '/Thursday']] as [string, string][] };
const answerText = 'User picked "/Thursday".';

it('sends a block answer as a plain message under its marker, locked until Pi refuses it, and steering while Pi works', async () => {
  const { agent, socket } = await opened();
  expect(agent.current!.answerBlock(ANSWER, answerText)).toBeUndefined();
  const sent = socket.sent.at(-1)!;
  expect(sent).toMatchObject({ type: 'prompt', message: `<block-answer id="1700000000000.0.0">\n[["picked","/Thursday"]]\n</block-answer>\n\n${answerText}` });
  expect(sent).not.toHaveProperty('streamingBehavior');
  await waitFor(() => expect(answeredBlocks(agent.current!.transcript)).toEqual({ [ANSWER.id]: ANSWER.fields }));
  act(() => socket.receive({ type: 'response', id: sent.id, command: 'prompt', success: false, error: 'No model' }));
  expect(answeredBlocks(agent.current!.transcript)).toEqual({});
  act(() => socket.receive({ type: 'agent_start' }));
  act(() => void agent.current!.answerBlock(ANSWER, answerText));
  expect(socket.sent.at(-1)).toMatchObject({ type: 'prompt', streamingBehavior: 'steer' });
});

it('opens a block again when its queued answer is taken back, and returns the answer as plain text', async () => {
  const { agent, socket } = await opened();
  act(() => socket.receive({ type: 'agent_start' }));
  act(() => void agent.current!.answerBlock(ANSWER, answerText));
  const message = String(socket.sent.at(-1)!.message);
  act(() => socket.receive(queueUpdate([message])));
  expect(agent.current!.transcript.queued).toEqual([{ kind: 'steer', text: answerText, answer: ANSWER }]);
  expect(Object.keys(answeredBlocks(agent.current!.transcript))).toEqual([ANSWER.id]);
  act(() => agent.current!.takeBack());
  act(() => {
    socket.receive(queueUpdate([]));
    socket.receive({ type: 'response', id: socket.sent.at(-1)!.id, command: 'clear_queue', success: true, data: { steering: [message], followUp: [] } });
  });
  expect(answeredBlocks(agent.current!.transcript)).toEqual({});
  expect(agent.current!.editorText?.text).toBe(answerText);
});

it('sends no block answer while Pi is not connected', async () => {
  const { agent, socket } = await opened();
  socket.readyState = 3;
  const before = socket.sent.length;
  expect(agent.current!.answerBlock(ANSWER, answerText)).toBe('offline');
  expect(socket.sent).toHaveLength(before);
  expect(answeredBlocks(agent.current!.transcript)).toEqual({});
});

it('times what Pi is doing from when it began, and starts again when it turns to something else', async () => {
  const { agent, socket } = await opened();
  expect(agent.current!.activitySince).toBeUndefined();
  const now = vi.spyOn(Date, 'now').mockReturnValue(1000);
  act(() => socket.receive({ type: 'agent_start' }));
  expect(agent.current!.activitySince).toBe(1000);
  now.mockReturnValue(5000);
  act(() => {
    socket.receive({ type: 'message_end', message: { role: 'assistant', content: [{ type: 'toolCall', id: 't1', name: 'bash', arguments: {} }], timestamp: 1 } });
    socket.receive({ type: 'tool_execution_start', toolCallId: 't1' });
  });
  expect(agent.current!.activitySince).toBe(5000);
  now.mockReturnValue(9000);
  act(() => socket.receive({ type: 'tool_execution_update', toolCallId: 't1', partialResult: { content: [] } }));
  expect(agent.current!.activitySince).toBe(5000);
  now.mockRestore();
});

it('routes ! to a shell run, the built-ins to their RPC commands, and a skill with the focus in its arguments', async () => {
  const { agent, socket } = await opened();
  const sent = () => socket.sent.at(-1) as Record<string, unknown>;
  act(() => void agent.current!.send('!!git status'));
  expect(sent()).toMatchObject({ type: 'bash', command: 'git status', excludeFromContext: true });
  expect(agent.current!.transcript.entries).toEqual([{ kind: 'shell', key: 0, id: sent().id, command: 'git status', output: '', excluded: true, running: true }]);
  act(() => void agent.current!.send('/compact keep decisions'));
  expect(sent()).toMatchObject({ type: 'compact', customInstructions: 'keep decisions' });
  act(() => void agent.current!.send('/name Plan'));
  expect(sent()).toMatchObject({ type: 'set_session_name', name: 'Plan' });
  const before = socket.sent.length;
  let accepted = true;
  act(() => {
    accepted = agent.current!.send('/name');
  });
  expect(accepted).toBe(false);
  expect(socket.sent.length).toBe(before);
  act(() => void agent.current!.send('/new'));
  expect(sent()).toMatchObject({ type: 'new_session' });
  act(() => void agent.current!.send('/skill:review tighten', { file: 'notes/a.md' }));
  expect(sent()).toMatchObject({ type: 'prompt', message: '/skill:review <editor-context>\nfile: notes/a.md\n</editor-context>\n\ntighten' });
  act(() => void agent.current!.send('/reload', { file: 'notes/a.md' }));
  expect(sent()).toMatchObject({ type: 'prompt', message: '/reload' });
});

it('reads the command list, the context usage after a run, and text an extension puts in the message box', async () => {
  const { agent, socket } = await opened();
  expect(socket.sent.some(command => command.type === 'get_session_stats')).toBe(true);
  act(() => agent.current!.loadCommands());
  expect(socket.sent.at(-1)).toMatchObject({ type: 'get_commands' });
  act(() => {
    socket.receive({ type: 'response', command: 'get_commands', success: true, data: { commands: [{ name: 'reload', source: 'extension', description: 'Reload' }] } });
    socket.receive({ type: 'response', command: 'get_session_stats', success: true, data: { contextUsage: { tokens: 50_000, contextWindow: 200_000, percent: 25 } } });
    socket.receive({ type: 'extension_ui_request', id: 'e1', method: 'set_editor_text', text: '! pnpm test' });
  });
  expect(agent.current!.commands).toEqual([{ name: 'reload', source: 'extension', description: 'Reload' }]);
  expect(agent.current!.contextUsage).toEqual({ tokens: 50_000, contextWindow: 200_000, percent: 25 });
  expect(agent.current!.editorText).toEqual({ text: '! pnpm test', serial: 1 });
  act(() => agent.current!.takeEditorText(agent.current!.editorText!));
  expect(agent.current!.editorText).toBeNull();
  const stats = socket.sent.filter(command => command.type === 'get_session_stats').length;
  act(() => socket.receive({ type: 'agent_settled' }));
  expect(socket.sent.filter(command => command.type === 'get_session_stats').length).toBe(stats + 1);
});

it("connects to the session's own socket when the agent names one, and keeps it through bridge status records", async () => {
  sessionOverrides = { socket: { url: 'wss://sandbox.example/rpc?ticket=abc', protocols: ['pi.v1'] } };
  const agent = mount();
  await waitFor(() => expect(FakeSocket.last).toBeDefined());
  expect(FakeSocket.last).toMatchObject({ url: 'wss://sandbox.example/rpc?ticket=abc', protocols: ['pi.v1'] });
  // The remote bridge does not know the address it was reached at.
  act(() => FakeSocket.last!.receive({ type: 'bridge_status', session: live() }));
  expect(agent.current?.session?.socket).toEqual({ url: 'wss://sandbox.example/rpc?ticket=abc', protocols: ['pi.v1'] });
});

it("opens the page's own /api/pi/ws when the session names no socket", async () => {
  mount();
  await waitFor(() => expect(FakeSocket.last).toBeDefined());
  expect(FakeSocket.last!.url).toBe(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/pi/ws`);
  expect(FakeSocket.last!.protocols).toBeUndefined();
});

it('picks the socket from the session, falling back to the page host over TLS or not', () => {
  expect(agentSocketTarget({ socket: { url: 'wss://a.example/x' } }, { protocol: 'http:', host: 'localhost:4321' })).toEqual({ url: 'wss://a.example/x' });
  expect(agentSocketTarget(null, { protocol: 'http:', host: 'localhost:4321' })).toEqual({ url: 'ws://localhost:4321/api/pi/ws' });
  expect(agentSocketTarget({}, { protocol: 'https:', host: 'notes.example' })).toEqual({ url: 'wss://notes.example/api/pi/ws' });
});

it('starts no session while an edition gates the agent off, and still offers the panel to show its reason', async () => {
  const agent = mount([{ id: 'plans', gate: id => ({ allowed: id !== 'agent', reason: 'Upgrade to Pro.' }) }]);
  await waitFor(() => expect(requests.some(request => request.method === 'GET')).toBe(true));
  await waitFor(() => expect(agent.current?.available).toBe(true));
  expect(requests.some(request => request.method === 'POST')).toBe(false);
  expect(FakeSocket.last).toBeUndefined();
});

it("carries a remote note's editor context, with its notebook, to a Pi that reads notes through the page's tools", async () => {
  const agent = mount([], vi.fn(async () => ({})));
  await waitFor(() => expect(FakeSocket.last).toBeDefined());
  const socket = FakeSocket.last!;
  act(() => {
    socket.readyState = FakeSocket.OPEN;
    socket.onopen?.();
  });
  expect(agent.current!.noteTools).toBe(true);
  act(() => void agent.current!.send('Tighten this', { file: 'notes/a.md', notebookId: 'nb', line: 2, column: 1 }));
  expect(socket.sent.at(-1)).toMatchObject({ type: 'prompt', message: '<editor-context>\nfile: notes/a.md\nnotebook: nb\ncursor: line 2, column 1\n</editor-context>\n\nTighten this' });
});

it('never asks the server to locate a file while Pi reads notes through the page, and keeps one locate across transcript changes', async () => {
  const agent = mount([], vi.fn(async () => ({})));
  await waitFor(() => expect(FakeSocket.last).toBeDefined());
  const locate = agent.current!.locate;
  const asked = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).startsWith('/api/pi/locate'));
  await expect(locate('notes/a.md', 'nb')).rejects.toThrow('no file to locate');
  expect(asked()).toHaveLength(0);
  const socket = FakeSocket.last!;
  act(() => {
    socket.readyState = FakeSocket.OPEN;
    socket.onopen?.();
    socket.receive({ type: 'message_update', message: { role: 'assistant', content: [{ type: 'text', text: 'Hi' }] } });
  });
  expect(agent.current!.locate).toBe(locate);
});

it('asks the server for the file of a note when Pi runs on this computer', async () => {
  const agent = mount();
  await waitFor(() => expect(agent.current?.available).toBe(true));
  vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ file: '/home/me/notes/a.md' }), { status: 200 }));
  await expect(agent.current!.locate('notes/a.md', 'nb')).resolves.toBe('/home/me/notes/a.md');
  expect(vi.mocked(fetch).mock.calls.at(-1)![0]).toBe('/api/pi/locate?path=notes%2Fa.md&notebookId=nb');
});

it("answers the agent's note tools with the page's handler, its errors included, and without one says the page cannot", async () => {
  const handler = vi.fn(async (tool: string, args: Record<string, unknown>) => {
    if (tool === 'delete_note') throw new Error('The person is editing notes/a.md; ask them to finish first.');
    return { tool, args };
  });
  mount([], handler);
  await waitFor(() => expect(FakeSocket.last).toBeDefined());
  const socket = FakeSocket.last!;
  act(() => {
    socket.readyState = FakeSocket.OPEN;
    socket.onopen?.();
    socket.receive({ type: 'web_tool_request', id: 'w1', tool: 'read_note', arguments: { path: 'notes/a.md' } });
    socket.receive({ type: 'web_tool_request', id: 'w2', tool: 'delete_note', arguments: { path: 'notes/a.md' } });
  });
  await waitFor(() => expect(socket.sent.filter(record => record.type === 'web_tool_response')).toHaveLength(2));
  expect(socket.sent).toContainEqual({ type: 'web_tool_response', id: 'w1', result: { tool: 'read_note', args: { path: 'notes/a.md' } } });
  expect(socket.sent).toContainEqual({ type: 'web_tool_response', id: 'w2', error: 'The person is editing notes/a.md; ask them to finish first.' });
  cleanup();
  mount();
  await waitFor(() => expect(FakeSocket.last).not.toBe(socket));
  const bare = FakeSocket.last!;
  act(() => {
    bare.readyState = FakeSocket.OPEN;
    bare.receive({ type: 'web_tool_request', id: 'w3', tool: 'read_note', arguments: {} });
  });
  expect(bare.sent).toContainEqual({ type: 'web_tool_response', id: 'w3', error: 'This page cannot edit notes for the agent.' });
});

/** Publishes `path` as the open note while mounted, as a note editor does. */
function OpenNote({ path }: { path: string; }) {
  usePublishAgentTarget({ notebookId: 'nb', path }, true);
  return null;
}

it('hands the page handler the scope at the moment a call arrives: the open note and the notes kept editable', async () => {
  const scopes: unknown[] = [];
  const handler = vi.fn(async (_tool: string, _args: Record<string, unknown>, scope: unknown) => {
    scopes.push(scope);
    return {};
  });
  const seen: { current?: PiAgentValue; } = {};
  const tree = (open: string | null) => (
    <WebFeaturesProvider features={[]}>
      <PiAgentProvider enabled defaultRepository={home} notebooks={notebooks} repositories={[{ id: home, notebooks: ['nb'], title: 'Knowledge Base' }]} webTools={handler}>
        <Probe opened onValue={value => void (seen.current = value)} />
        {open && <OpenNote path={open} />}
      </PiAgentProvider>
    </WebFeaturesProvider>
  );
  const view = render(tree('notes/a.md'));
  await waitFor(() => expect(FakeSocket.last).toBeDefined());
  const socket = FakeSocket.last!;
  const ask = (id: string) => socket.receive({ type: 'web_tool_request', id, tool: 'write_note', arguments: {} });
  act(() => {
    socket.readyState = FakeSocket.OPEN;
    socket.onopen?.();
  });
  await waitFor(() => expect(seen.current?.noteTools).toBe(true));
  act(() => ask('w1'));
  expect(scopes.at(-1)).toEqual({ open: { notebookId: 'nb', path: 'notes/a.md' }, allowed: [] });
  // Keeping the open note editable, then opening another: the first stays in scope beside the new open note.
  act(() => seen.current!.setEditable({ notebookId: 'nb', path: 'notes/a.md' }, true));
  view.rerender(tree('notes/b.md'));
  act(() => ask('w2'));
  expect(scopes.at(-1)).toEqual({ open: { notebookId: 'nb', path: 'notes/b.md' }, allowed: [{ notebookId: 'nb', path: 'notes/a.md' }] });
  // Closing the editor leaves no open note; stopping the permission leaves nothing.
  view.rerender(tree(null));
  act(() => seen.current!.setEditable({ notebookId: 'nb', path: 'notes/a.md' }, false));
  act(() => ask('w3'));
  expect(scopes.at(-1)).toEqual({ open: null, allowed: [] });
  // A kept note belongs to its session: a new session starts with none.
  act(() => seen.current!.setEditable({ notebookId: 'nb', path: 'notes/a.md' }, true));
  act(() => ask('w4'));
  expect(scopes.at(-1)).toMatchObject({ allowed: [{ path: 'notes/a.md' }] });
  await act(async () => {
    await seen.current!.switchWorkspace({ repository: home, folder: 'blog' });
  });
  await waitFor(() => expect(seen.current?.session?.id).toBe('s2'));
  expect(seen.current!.editable).toEqual([]);
  await waitFor(() => expect(FakeSocket.last).not.toBe(socket));
  const next = FakeSocket.last!;
  act(() => {
    next.readyState = FakeSocket.OPEN;
    next.onopen?.();
    next.receive({ type: 'web_tool_request', id: 'w5', tool: 'write_note', arguments: {} });
  });
  expect(scopes).toHaveLength(5);
  expect(scopes.at(-1)).toMatchObject({ allowed: [] });
});

/** Publishes a target of the given rank while mounted, as a compilation pane (`container`) or a book's section (`section`) does. */
function Ranked({ path, rank, compilation }: { path: string; rank?: 'section' | 'container'; compilation?: string; }) {
  const target = useMemo(() => ({ notebookId: 'nb', path, rank, compilation }), [path, rank, compilation]);
  usePublishAgentTarget(target, true);
  return null;
}

it("names a book's section over the compilation it is read in, whichever published first, and a zoomed note over both; the write scope's open note follows", async () => {
  const scopes: WriteScope[] = [];
  const handler: WebToolHandler = vi.fn(async (_tool, _args, scope) => {
    scopes.push(scope);
    return {};
  });
  const seen: { current?: PiAgentValue; } = {};
  const book = 'notes/book.compilation.yml';
  const tree = (zoomed: boolean) => (
    <WebFeaturesProvider features={[]}>
      <PiAgentProvider enabled defaultRepository={home} notebooks={notebooks} repositories={[{ id: home, notebooks: ['nb'], title: 'Knowledge Base' }]} webTools={handler}>
        <Probe opened onValue={value => void (seen.current = value)} />
        {/* The section publishes before the pane that holds it, as a child's effect runs before its parent's. */}
        <Ranked path='notes/guide.md' rank='section' compilation={book} />
        <Ranked path={book} rank='container' compilation={book} />
        {zoomed && <OpenNote path='notes/zoomed.md' />}
      </PiAgentProvider>
    </WebFeaturesProvider>
  );
  const view = render(tree(false));
  await waitFor(() => expect(FakeSocket.last).toBeDefined());
  const socket = FakeSocket.last!;
  act(() => {
    socket.readyState = FakeSocket.OPEN;
    socket.onopen?.();
  });
  await waitFor(() => expect(seen.current?.noteTools).toBe(true));
  expect(seen.current!.target).toMatchObject({ path: 'notes/guide.md', compilation: book });
  act(() => socket.receive({ type: 'web_tool_request', id: 'w1', tool: 'edit_note', arguments: {} }));
  expect(scopes.at(-1)!.open).toEqual({ notebookId: 'nb', path: 'notes/guide.md' });
  view.rerender(tree(true));
  expect(seen.current!.target).toMatchObject({ path: 'notes/zoomed.md' });
  act(() => socket.receive({ type: 'web_tool_request', id: 'w2', tool: 'edit_note', arguments: {} }));
  expect(scopes.at(-1)!.open).toEqual({ notebookId: 'nb', path: 'notes/zoomed.md' });
  view.rerender(tree(false));
  expect(seen.current!.target).toMatchObject({ path: 'notes/guide.md' });
});

/** One page of the workspace: its own provider and socket, an open note, and a handler that creates the note a call names. */
async function page(open: string) {
  const calls: { tool: string; scope: WriteScope; }[] = [];
  const keeps: ((note: ScopedNote) => void)[] = [];
  const handler: WebToolHandler = vi.fn(async (tool, args, scope, keep) => {
    calls.push({ tool, scope });
    if (typeof args.created === 'string') keep?.({ notebookId: 'nb', path: args.created });
    if (keep) keeps.push(keep);
    return {};
  });
  const seen: { current?: PiAgentValue; } = {};
  const before = FakeSocket.last;
  render(
    <WebFeaturesProvider features={[]}>
      <PiAgentProvider enabled defaultRepository={home} notebooks={notebooks} repositories={[{ id: home, notebooks: ['nb'], title: 'Knowledge Base' }]} webTools={handler}>
        <Probe opened onValue={value => void (seen.current = value)} />
        <OpenNote path={open} />
      </PiAgentProvider>
    </WebFeaturesProvider>,
  );
  await waitFor(() => expect(FakeSocket.last).not.toBe(before));
  const socket = FakeSocket.last!;
  act(() => {
    socket.readyState = FakeSocket.OPEN;
    socket.onopen?.();
  });
  await waitFor(() => expect(seen.current?.noteTools).toBe(true));
  return { seen, socket, calls, keeps, ask: (id: string, args: Record<string, unknown> = {}) => act(() => socket.receive({ type: 'web_tool_request', id, tool: 'write_note', arguments: args })) };
}

it("keeps a note a call creates among the notes kept editable on the page that answered it, with the next call's scope, and on no other page", async () => {
  const first = await page('notes/a.md');
  const second = await page('notes/b.md');
  // The page the person prompted from answers: the note it creates is kept there, and listed in that page's menu.
  await second.ask('w1', { created: 'notes/made-on-b.md' });
  await waitFor(() => expect(second.seen.current?.editable).toEqual([{ notebookId: 'nb', path: 'notes/made-on-b.md' }]));
  expect(first.seen.current?.editable).toEqual([]);
  expect(second.calls.at(-1)?.scope).toEqual({ open: { notebookId: 'nb', path: 'notes/b.md' }, allowed: [] });
  // Its next call has the created note in scope; the other page's scope is its own.
  await second.ask('w2');
  expect(second.calls.at(-1)?.scope).toEqual({ open: { notebookId: 'nb', path: 'notes/b.md' }, allowed: [{ notebookId: 'nb', path: 'notes/made-on-b.md' }] });
  await first.ask('w3');
  expect(first.calls.at(-1)?.scope).toEqual({ open: { notebookId: 'nb', path: 'notes/a.md' }, allowed: [] });
  // A note kept by creation is kept like any other: the person can stop it, and the same note again is kept once.
  await second.ask('w4', { created: 'notes/made-on-b.md' });
  expect(second.seen.current?.editable).toEqual([{ notebookId: 'nb', path: 'notes/made-on-b.md' }]);
  act(() => second.seen.current!.setEditable({ notebookId: 'nb', path: 'notes/made-on-b.md' }, false));
  await second.ask('w5');
  expect(second.calls.at(-1)?.scope.allowed).toEqual([]);
});

it('keeps nothing for a call that outlives its session', async () => {
  const only = await page('notes/a.md');
  await only.ask('w1');
  const keep = only.keeps.at(-1)!;
  await act(async () => {
    await only.seen.current!.switchWorkspace({ repository: home, folder: 'blog' });
  });
  await waitFor(() => expect(only.seen.current?.session?.id).toBe('s2'));
  act(() => keep({ notebookId: 'nb', path: 'notes/late.md' }));
  expect(only.seen.current?.editable).toEqual([]);
});

it('checks the models again by ending the session and starting a fresh one, since Pi reads keys only at start', async () => {
  const agent = mount();
  await waitFor(() => expect(agent.current?.session?.id).toBe('s1'));
  requests = [];
  act(() => agent.current!.checkModels());
  await waitFor(() => expect(requests.map(request => request.method)).toEqual(['DELETE', 'POST']));
  expect(requests[1].body).toEqual({ repository: home, folder: '' });
});

const png = { type: 'image', data: 'iVBORw0KGgo=', mimeType: 'image/png' } as const;
const jpeg = { type: 'image', data: '/9j/4AAQ', mimeType: 'image/jpeg' } as const;

it("sends a message's images in the prompt's images field, with the focus and a steer while Pi works, and none when there are none", async () => {
  const { agent, socket } = await opened();
  const sent = () => socket.sent.at(-1) as Record<string, unknown>;
  act(() => void agent.current!.send('what is this', undefined, [png, jpeg]));
  expect(sent()).toEqual({ id: expect.any(String), type: 'prompt', message: 'what is this', images: [png, jpeg] });
  act(() => void agent.current!.send('/skill:review look', { file: 'notes/a.md' }, [png]));
  expect(sent()).toMatchObject({ type: 'prompt', message: '/skill:review <editor-context>\nfile: notes/a.md\n</editor-context>\n\nlook', images: [png] });
  act(() => void agent.current!.send('no picture'));
  expect(sent()).not.toHaveProperty('images');
  // A message sent while Pi works steers the run; its images go along.
  act(() => socket.receive({ type: 'agent_start' }));
  act(() => void agent.current!.send('look at this instead', undefined, [jpeg]));
  expect(sent()).toMatchObject({ type: 'prompt', message: 'look at this instead', streamingBehavior: 'steer', images: [jpeg] });
});

it('sends no images with a shell run or a built-in, which have nowhere to put them', async () => {
  const { agent, socket } = await opened();
  act(() => void agent.current!.send('!ls', undefined, [png]));
  expect(socket.sent.at(-1)).not.toHaveProperty('images');
  act(() => void agent.current!.send('/compact', undefined, [png]));
  expect(socket.sent.at(-1)).not.toHaveProperty('images');
});

it('keeps the images of a held message and sends them with it once the socket opens', async () => {
  const agent = mount([], undefined, false);
  await waitFor(() => expect(agent.current?.available).toBe(true));
  act(() => {
    agent.current!.send('first', undefined, [png]);
    agent.current!.send('second', undefined, [jpeg]);
  });
  await waitFor(() => expect(FakeSocket.last).toBeDefined());
  const socket = FakeSocket.last!;
  act(() => {
    socket.readyState = FakeSocket.OPEN;
    socket.onopen?.();
  });
  expect(socket.sent.at(-1)).toMatchObject({ type: 'prompt', message: 'first\n\nsecond', streamingBehavior: 'steer', images: [png, jpeg] });
});

it('returns the images of a held message to the message box with its text when Pi fails to start', async () => {
  localStorage.setItem('mygitnotes.piAgent.location', JSON.stringify({ repository: home, folder: 'flaky' }));
  const agent = mount([], undefined, false);
  await waitFor(() => expect(agent.current?.available).toBe(true));
  act(() => void agent.current!.send('look', undefined, [png]));
  await waitFor(() => expect(agent.current?.editorText?.text).toBe('look'));
  expect(agent.current?.editorText?.images).toEqual([png]);
});

const notes = { name: 'notes.md', text: '# Notes' };

it("appends a message's files to its text after the focus, for a skill too, and none to another command or a shell run", async () => {
  const { agent, socket } = await opened();
  const sent = () => socket.sent.at(-1) as Record<string, unknown>;
  act(() => void agent.current!.send('read this', { file: 'notes/a.md' }, [], [notes]));
  expect(sent()).toEqual({ id: expect.any(String), type: 'prompt', message: '<editor-context>\nfile: notes/a.md\n</editor-context>\n\nread this\n\n<attached-file name="notes.md">\n# Notes\n</attached-file>' });
  act(() => void agent.current!.send('', undefined, [png], [notes]));
  expect(sent()).toEqual({ id: expect.any(String), type: 'prompt', message: '<attached-file name="notes.md">\n# Notes\n</attached-file>', images: [png] });
  act(() => void agent.current!.send('/skill:review look', undefined, [], [notes]));
  expect(sent()).toMatchObject({ type: 'prompt', message: '/skill:review look\n\n<attached-file name="notes.md">\n# Notes\n</attached-file>' });
  // Pi takes a skill's name up to the first space, so files without arguments still follow one.
  act(() => void agent.current!.send('/skill:review', undefined, [], [notes]));
  expect(sent()).toMatchObject({ type: 'prompt', message: '/skill:review <attached-file name="notes.md">\n# Notes\n</attached-file>' });
  // A prompt template would split a file into words, so another command takes none.
  act(() => void agent.current!.send('/template a', undefined, [], [notes]));
  expect(sent()).toMatchObject({ type: 'prompt', message: '/template a' });
  act(() => void agent.current!.send('!ls', undefined, [], [notes]));
  expect(sent()).toEqual({ id: expect.any(String), type: 'bash', command: 'ls' });
});

it('sends the files of a held message once the socket opens, and returns them with its text when Pi fails to start', async () => {
  const agent = mount([], undefined, false);
  await waitFor(() => expect(agent.current?.available).toBe(true));
  act(() => void agent.current!.send('first', undefined, [], [notes]));
  await waitFor(() => expect(FakeSocket.last).toBeDefined());
  const socket = FakeSocket.last!;
  act(() => {
    socket.readyState = FakeSocket.OPEN;
    socket.onopen?.();
  });
  expect(socket.sent.at(-1)).toMatchObject({ type: 'prompt', message: 'first\n\n<attached-file name="notes.md">\n# Notes\n</attached-file>' });
  cleanup();
  localStorage.setItem('mygitnotes.piAgent.location', JSON.stringify({ repository: home, folder: 'flaky' }));
  const failing = mount([], undefined, false);
  await waitFor(() => expect(failing.current?.available).toBe(true));
  act(() => void failing.current!.send('look', undefined, [], [notes]));
  await waitFor(() => expect(failing.current?.editorText?.text).toBe('look'));
  expect(failing.current?.editorText?.files).toEqual([notes]);
});

it('does not take a message as sent once the session has ended, so the message box keeps it', async () => {
  const { agent, socket } = await opened();
  act(() => socket.receive({ type: 'bridge_status', session: live({ status: 'exited' }) }));
  socket.readyState = 3;
  let accepted = true;
  act(() => {
    accepted = agent.current!.send('anyone there', undefined, [png]);
  });
  expect(accepted).toBe(false);
  expect(agent.current?.error).toBe('Pi is not connected.');
});

it('refuses a message that would push the held ones past the frame limit, keeping what is held', async () => {
  const agent = mount([], undefined, false);
  await waitFor(() => expect(agent.current?.available).toBe(true));
  let accepted = true;
  act(() => void agent.current!.send('first', undefined, [png]));
  act(() => {
    accepted = agent.current!.send('x'.repeat(16 * 1024 * 1024), undefined, []);
  });
  expect(accepted).toBe(false);
  expect(agent.current?.error).toContain('too large');
  expect(agent.current?.held).toBe('first');
  // Too many images in the held set are refused the same way.
  act(() => {
    accepted = agent.current!.send('more', undefined, [png, png, png, png, png]);
  });
  expect(accepted).toBe(false);
  expect(agent.current?.held).toBe('first');
  await waitFor(() => expect(FakeSocket.last).toBeDefined());
  const socket = FakeSocket.last!;
  act(() => {
    socket.readyState = FakeSocket.OPEN;
    socket.onopen?.();
  });
  expect(socket.sent.at(-1)).toMatchObject({ type: 'prompt', message: 'first', images: [png] });
});

it('does not take a built-in or a shell run as sent while Pi is not connected', async () => {
  const { agent, socket } = await opened();
  act(() => socket.receive({ type: 'bridge_status', session: live({ status: 'exited' }) }));
  socket.readyState = 3;
  let results: boolean[] = [];
  act(() => {
    results = [agent.current!.send('/compact'), agent.current!.send('/new'), agent.current!.send('/name draft'), agent.current!.send('!ls')];
  });
  expect(results).toEqual([false, false, false, false]);
});
