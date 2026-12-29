// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { documentDrafts } from '../../../lib/pi-agent/document-drafts.js';
import { splitDocumentFeedback, withDocumentFeedback } from '../../../lib/pi-agent/document-feedback.js';
import { type AgentDocument, AgentDocumentsProvider } from '../../../lib/pi-agent/documents.js';
import { PiAgentProvider, type PiSessionInfo, usePiAgent } from '../../../lib/pi-agent/session.js';
import type { ToolBlock } from '../../../lib/pi-agent/tools.js';
import { allInBlock, inBlock, stubBlockDom } from '../../blocks/block-test-dom.js';
import { BrowseColumns } from '../../BrowseColumns.js';
import { AgentPanel } from '../AgentPanel.js';
import { AgentDocumentSurface } from './AgentDocumentSurface.js';
import { DocumentCards } from './DocumentCards.js';
import { FeedbackMessage } from './FeedbackMessage.js';
import { PastDocuments } from './PastDocuments.js';

const home = 'local:home';
const session: PiSessionInfo = { id: 's1', cwd: '/home/me/notes', location: { repository: home, folder: '' }, status: 'ready', startedAt: '', documents: true };
const plan: AgentDocument = { id: 'plan', title: 'Plan', display: 'docs/plan.md', kind: 'markdown', state: 'ok', shows: [{ call: 'c1', index: 0, at: 1_000, reason: 'Check the dates' }] };
let listed: AgentDocument[];
/** What the bridge reads for each document, or the problem it names. */
let files: Record<string, object | string>;
let history: unknown[];
/** Leaves prompts unanswered, as while Pi is busy or the socket is about to drop. */
let silent: boolean;

class BridgeSocket {
  static readonly OPEN = 1;
  static last: BridgeSocket;
  readyState = 1;
  onopen?: () => void;
  onmessage?: (event: { data: string; }) => void;
  onclose?: () => void;
  sent: Record<string, any>[] = [];
  constructor() {
    BridgeSocket.last = this;
    setTimeout(() => this.onopen?.());
  }
  receive(record: unknown) {
    this.onmessage?.({ data: JSON.stringify(record) });
  }
  send(text: string) {
    const record = JSON.parse(text);
    this.sent.push(record);
    const answer = (body: object) => setTimeout(() => act(() => this.receive({ id: record.id, ...body })));
    if (record.type === 'get_messages') answer({ type: 'response', command: 'get_messages', success: true, data: { messages: history } });
    if (record.type === 'document_list') answer({ type: 'document_response', result: { documents: listed } });
    if (record.type === 'document_read') {
      const file = files[record.document];
      answer({ type: 'document_response', ...typeof file === 'object' ? { result: file } : { error: file ?? 'unknown' } });
    }
    if (record.type === 'document_asset') answer({ type: 'document_response', result: { mime: 'image/png', data: btoa(record.path) } });
    if (record.type === 'clear_queue') answer({ type: 'response', command: 'clear_queue', success: true, data: { steering: ['plain words', prompts()[0]], followUp: [] } });
    if (record.type === 'prompt' && !silent) {
      answer({ type: 'response', command: 'prompt', success: true });
      answer({ type: 'message_end', message: { role: 'user', content: record.message } });
    }
  }
  close() {}
}

const markdown = (text: string, rev = '1') => ({ id: 'plan', title: 'Plan', display: 'docs/plan.md', kind: 'markdown', rev, text });
const prompts = () => BridgeSocket.last.sent.filter(record => record.type === 'prompt').map(record => record.message as string);

beforeEach(() => {
  listed = [plan];
  files = { plan: markdown('# Plan\n\nRead for *50 minutes*.\n\nPost three questions.') };
  history = [];
  silent = false;
  stubBlockDom();
  vi.stubGlobal('WebSocket', BridgeSocket);
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ session, piAvailable: true }))));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  documentDrafts.reload();
});

function Conversation() {
  const { transcript, takeBack, editorText } = usePiAgent();
  const block = (id: string): ToolBlock => ({ type: 'toolCall', id, name: 'show_doc', args: {} });
  const calls = [...new Set(listed.flatMap(document => document.shows.flatMap(show => show.call ?? [])))];
  return (
    <div data-testid='conversation'>
      <button onClick={takeBack}>take back</button>
      <output>{editorText?.text}</output>
      {calls.map(call => (
        <DocumentCards key={call} block={block(call)} transcript={transcript}>
          <p>plain row</p>
        </DocumentCards>
      ))}
      {transcript.entries.map(entry => entry.kind === 'user' && (entry.feedback ? <FeedbackMessage key={entry.key} feedback={entry.feedback} /> : <p key={entry.key}>{entry.text}</p>))}
    </div>
  );
}
function Elsewhere() {
  const navigate = useNavigate();
  return <button onClick={() => navigate('/notes/other')}>other note</button>;
}
function mount(past = false, conversation = <Conversation />, under = <textarea aria-label='note' defaultValue='unsaved words' />) {
  return render(
    <MemoryRouter>
      <PiAgentProvider enabled defaultRepository={home} notebooks={[{ id: 'nb', title: 'Notes', root: 'notes' }]} repositories={[{ id: home, notebooks: ['nb'], title: 'Notes' }]}>
        <AgentDocumentsProvider>
          <div className='workspace-main-column'>
            {under}
            <AgentDocumentSurface />
          </div>
          <Elsewhere />
          {conversation}
          {past && <PastDocuments onClose={() => {}} />}
        </AgentDocumentsProvider>
      </PiAgentProvider>
    </MemoryRouter>,
  );
}
const surface = () => screen.getByRole('region', { name: 'Plan' });
async function openPlan() {
  fireEvent.click(await screen.findByRole('button', { name: 'Open Plan' }));
  await screen.findByText('Post three questions.');
}
/** Selects `text` in the document and presses the button that comments on it. */
async function comment(text: string, words: string) {
  const node = screen.getByText(text).firstChild!;
  const range = document.createRange();
  range.selectNodeContents(node);
  range.getBoundingClientRect = () => new DOMRect(10, 10, 40, 20);
  (document.activeElement as HTMLElement).blur();
  document.getSelection()!.removeAllRanges();
  document.getSelection()!.addRange(range);
  fireEvent(document, new Event('selectionchange'));
  fireEvent.click(await within(surface()).findByRole('button', { name: 'Comment' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Your comment' }), { target: { value: words } });
}

describe('the card', () => {
  it('opens the document over the note, and gives the note back untouched', async () => {
    mount();
    const note = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'note' });
    fireEvent.change(note, { target: { value: 'still unsaved' } });
    await openPlan();
    expect(note).toHaveAttribute('inert');
    expect(within(surface()).getByText('Check the dates')).toBeInTheDocument();
    expect(screen.getByTestId('conversation')).toHaveTextContent('Reading');
    fireEvent.click(screen.getByRole('button', { name: 'Back to the note' }));
    expect(screen.queryByRole('region', { name: 'Plan' })).toBeNull();
    expect(screen.getByRole('textbox', { name: 'note' })).toBe(note);
    expect(note).not.toHaveAttribute('inert');
    expect(note.value).toBe('still unsaved');
    expect(screen.getByRole('button', { name: 'Read Plan again' })).toBeInTheDocument();
  });

  it("covers the note of the Notes page and leaves its sidebar's folders and notes in reach", async () => {
    const pane = (name: string) => <div data-testid={name}>{name}</div>;
    const columns = (collapsed: boolean) => (
      <main className='notes-main'>
        <BrowseColumns collapsed={collapsed} available stage='notes' peeking={false} presentation='list' focusOpen sidebar={pane('folders')} list={pane('list')} note={pane('note')} />
      </main>
    );
    mount(false, <Conversation />, columns(false));
    await openPlan();
    const covered = (name: string) => screen.getByTestId(name).closest('[inert]') !== null;
    expect(['folders', 'list', 'note'].map(covered)).toEqual([false, false, true]);
    // The stylesheet leaves the sidebar's width free by the same nesting.
    const selector = /^(\.workspace-main-column.*?) \{ left: 296px; \}/m.exec(readFileSync(path.resolve(__dirname, 'documents.css'), 'utf8'))![1];
    expect(surface().matches(selector)).toBe(true);
  });

  it('leaves the plain row where the bridge offers no documents, as without pi-better-show', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ session: { ...session, documents: undefined }, piAvailable: true }))));
    mount();
    await waitFor(() => expect(BridgeSocket.last.sent.length).toBeGreaterThan(0));
    await act(() => new Promise(resolve => setTimeout(resolve, 20)));
    expect(screen.getByText('plain row')).toBeInTheDocument();
    expect(BridgeSocket.last.sent.some(record => String(record.type).startsWith('document_'))).toBe(false);
  });

  it('says a file is gone, and offers no button for it', async () => {
    listed = [{ ...plan, state: 'gone' }];
    mount();
    expect(await screen.findByText('The file no longer exists')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Plan/ })).toBeNull();
  });

  it('is fresh again when Pi shows the document again, with its version', async () => {
    mount();
    await openPlan();
    fireEvent.click(screen.getByRole('button', { name: 'Back to the note' }));
    listed = [{ ...plan, shows: [...plan.shows, { call: 'c2', index: 0, at: 2_000, reason: 'Changed as asked' }] }];
    act(() => BridgeSocket.last.receive({ type: 'documents_changed' }));
    expect(await screen.findByText('Changed as asked, version 2')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open Plan' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Read Plan again' })).toBeInTheDocument();
  });
});

describe('the past documents', () => {
  it('lists every document, opens one, and names the ones whose file is gone', async () => {
    listed = [plan, { ...plan, id: 'old', title: 'old.md', state: 'gone', shows: [{ index: 0, at: 500, reason: '' }] }];
    mount(true);
    const panel = screen.getByRole('region', { name: 'Documents Pi showed you' });
    const rows = await waitFor(() => {
      const found = within(panel).getAllByRole('listitem');
      expect(found).toHaveLength(2);
      return found;
    });
    expect(rows.map(row => row.textContent)).toEqual([expect.stringContaining('docs/plan.md'), expect.stringContaining('The file no longer exists')]);
    expect(within(rows[1]).getByRole('button')).toBeDisabled();
    fireEvent.click(within(rows[0]).getByRole('button'));
    expect(await screen.findByText('Post three questions.')).toBeInTheDocument();
  });
});

describe('a document on screen', () => {
  it('says why it cannot be shown', async () => {
    files = { plan: 'moved' };
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Open Plan' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('another file than the one Pi showed');
  });

  it('follows the file, and keeps the last text when the file goes', async () => {
    mount();
    await openPlan();
    files = { plan: markdown('# Plan\n\nPost five questions.', '2') };
    act(() => BridgeSocket.last.receive({ type: 'documents_changed' }));
    expect(await screen.findByText('Post five questions.')).toBeInTheDocument();
    expect(BridgeSocket.last.sent.filter(record => record.type === 'document_read').map(record => record.rev)).toEqual([undefined, '1']);
    files = { plan: 'gone' };
    act(() => BridgeSocket.last.receive({ type: 'documents_changed' }));
    expect(await within(surface()).findByRole('alert')).toHaveTextContent('no longer exists');
    expect(screen.getByText('Post five questions.')).toBeInTheDocument();
  });

  it("asks the bridge for the prose's images and loads none itself", async () => {
    files = { plan: markdown('Post three questions.\n\n![chart](img/c.png)\n\n![far](https://x.example/c.png)') };
    mount();
    await openPlan();
    const image = await screen.findByRole<HTMLImageElement>('img', { name: 'chart' });
    await waitFor(() => expect(image.src).toBe(`data:image/png;base64,${btoa('img/c.png')}`));
    expect(BridgeSocket.last.sent.find(record => record.type === 'document_asset')).toMatchObject({ document: 'plan', path: 'img/c.png' });
    expect(surface().querySelector('img[src^="http"]')).toBeNull();
  });

  it('runs an HTML page in a frame without the origin of the app, and sends its answer only once the person agrees', async () => {
    files = { plan: { ...markdown(''), kind: 'html', text: '<p>page</p>' } };
    listed = [{ ...plan, kind: 'html' }];
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Open Plan' }));
    const frame = await waitFor(() => {
      const found = document.querySelector('iframe');
      expect(found).not.toBeNull();
      return found!;
    });
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts allow-forms');
    const answer = { source: 'pbs-frame', type: 'answer', answerId: '1', answer: { kind: 'form', fields: [['day', 'Thursday']] } };
    fireEvent(window, new MessageEvent('message', { source: frame.contentWindow, origin: 'null', data: answer }));
    const ask = await screen.findByRole('group', { name: /This page wants to send/ });
    expect(ask).toHaveTextContent('day: Thursday');
    expect(prompts()).toEqual([]);
    fireEvent.click(within(ask).getByRole('button', { name: 'Send to Pi' }));
    expect(prompts()).toEqual([expect.stringContaining('In the document docs/plan.md:')]);
  });

  it('closes when the person opens something else, and Escape closes it too', async () => {
    mount();
    await openPlan();
    fireEvent.click(screen.getByRole('button', { name: 'other note' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Plan' })).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Read Plan again' }));
    await screen.findByText('Post three questions.');
    fireEvent.keyDown(surface(), { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'Plan' })).toBeNull();
  });
});

describe('comments', () => {
  it('go in one message with the passages, and the conversation shows them', async () => {
    mount();
    await openPlan();
    await comment('Post three questions.', 'make it five');
    fireEvent.click(screen.getByRole('button', { name: 'Add comment' }));
    await comment('50 minutes', 'too long');
    fireEvent.click(screen.getByRole('button', { name: 'Add comment' }));
    fireEvent.change(screen.getByRole('textbox', { name: /Overall/ }), { target: { value: 'Good otherwise' } });
    expect(screen.getByText('2 comments not sent')).toBeInTheDocument();
    expect(prompts()).toEqual([]);
    const send = screen.getByRole('button', { name: 'Send to Pi' });
    fireEvent.click(send);
    fireEvent.click(send);
    expect(prompts()).toHaveLength(1);
    expect(splitDocumentFeedback(prompts()[0])!.text).toBe('User feedback on the page "Plan" (docs/plan.md):\n\n> Post three questions.\nmake it five\n\n> 50 minutes\ntoo long\n\nOverall: Good otherwise');
    expect(await screen.findByText('2 comments on “Plan”')).toBeInTheDocument();
    expect(await screen.findByText('Select text to comment')).toBeInTheDocument();
    expect(localStorage.getItem('mygitnotes.piAgent.document:plan')).toBeNull();
  });

  it('survive closing the document, another note and a reload, the one being typed included', async () => {
    const page = mount();
    await openPlan();
    await comment('Post three questions.', 'make it five');
    fireEvent.click(screen.getByRole('button', { name: 'Add comment' }));
    await comment('50 minutes', 'half typed');
    fireEvent.click(screen.getByRole('button', { name: 'other note' }));
    page.unmount();
    documentDrafts.reload();
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Read Plan again' }));
    expect(await screen.findByRole('textbox', { name: 'Your comment' })).toHaveValue('half typed');
    fireEvent.click(screen.getByRole('button', { name: /1 comment not sent/ }));
    expect(screen.getByRole('group', { name: 'Unsent comments' })).toHaveTextContent('make it five');
  });

  it('stay when Pi refuses them or is not connected', async () => {
    silent = true;
    mount();
    await openPlan();
    await comment('Post three questions.', 'make it five');
    fireEvent.click(screen.getByRole('button', { name: 'Add comment' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send to Pi' }));
    const { id } = BridgeSocket.last.sent.at(-1)!;
    act(() => BridgeSocket.last.receive({ id, type: 'response', command: 'prompt', success: false, error: 'no model' }));
    expect(await screen.findByText('Not sent: no model')).toBeInTheDocument();
    expect(screen.getByText('1 comment not sent')).toBeInTheDocument();
    BridgeSocket.last.readyState = 3;
    fireEvent.click(screen.getByRole('button', { name: 'Send to Pi' }));
    expect(await screen.findByText(/Pi is not connected/)).toBeInTheDocument();
    expect(prompts()).toHaveLength(1);
  });

  it.each([[true, 'Select text to comment'], [false, '1 comment not sent']])('sent as the socket dropped ask the conversation whether they went (%s)', async (went, said) => {
    silent = true;
    mount();
    await openPlan();
    await comment('Post three questions.', 'make it five');
    fireEvent.click(screen.getByRole('button', { name: 'Add comment' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send to Pi' }));
    const [message] = prompts(), first = BridgeSocket.last;
    if (went) history = [{ role: 'user', content: message }];
    act(() => first.onclose?.());
    expect(screen.getByText('Sending…')).toBeInTheDocument();
    await waitFor(() => expect(BridgeSocket.last).not.toBe(first), { timeout: 5000 });
    expect(await screen.findByText(said)).toBeInTheDocument();
    expect(prompts()).toEqual([]);
  });

  it('return to the document when they are taken back out of the queue', async () => {
    mount();
    await openPlan();
    await comment('Post three questions.', 'make it five');
    fireEvent.click(screen.getByRole('button', { name: 'Add comment' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send to Pi' }));
    await screen.findByText('Select text to comment');
    fireEvent.click(screen.getByRole('button', { name: 'take back' }));
    expect(await screen.findByText('1 comment not sent')).toBeInTheDocument();
    expect(document.querySelector('output')).toHaveTextContent('plain words');
    expect(document.querySelector('output')).not.toHaveTextContent('make it five');
  });

  it('can be changed and deleted before they go', async () => {
    mount();
    await openPlan();
    await comment('Post three questions.', 'make it five');
    fireEvent.click(screen.getByRole('button', { name: 'Add comment' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Comment 1: make it five' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Your comment' }), { target: { value: 'make it six' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.click(screen.getByRole('button', { name: /1 comment not sent/ }));
    expect(screen.getByRole('group', { name: 'Unsent comments' })).toHaveTextContent('make it six');
    fireEvent.click(screen.getByRole('button', { name: 'Delete comment 1' }));
    expect(screen.getByText('Select text to comment')).toBeInTheDocument();
  });
});

it("sends an answer to one of the document's blocks and keeps it answered over a reload, until the block changes", async () => {
  const block = (first: string) => `Post three questions.\n\n\`\`\`suggest\n- ${first}\n- Another day\n\`\`\`\n`;
  files = { plan: markdown(block('Dates are fine')) };
  const page = mount();
  await openPlan();
  await waitFor(() => expect(allInBlock('pbs-suggest', 'button')).toHaveLength(2));
  act(() => inBlock('pbs-suggest', 'button')!.click());
  expect(prompts()).toEqual([expect.stringMatching(/<block-answer id="plan\.\w+\.0">[\s\S]*In the document docs\/plan\.md:\n\nDates are fine$/)]);
  history = [{ role: 'user', content: prompts()[0] }];
  page.unmount();
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Read Plan again' }));
  await waitFor(() => expect(document.querySelector('.agent-block')).toHaveAttribute('data-answered'));
  files = { plan: markdown(block('Dates changed'), '2') };
  act(() => BridgeSocket.last.receive({ type: 'documents_changed' }));
  await waitFor(() => expect(document.querySelector('.agent-block')).not.toHaveAttribute('data-answered'));
});

describe('in the panel', () => {
  const call = { role: 'assistant', content: [{ type: 'text', text: 'Written.' }, { type: 'toolCall', id: 'c1', name: 'show_doc', arguments: { paths: ['docs/plan.md'] } }], timestamp: 1 };
  const result = { role: 'toolResult', toolCallId: 'c1', toolName: 'show_doc', content: [{ type: 'text', text: 'Opened' }], isError: false };
  const sent = withDocumentFeedback({ id: 'm1', document: 'plan', title: 'Plan', display: 'docs/plan.md', comments: [{ id: 'k1', quote: 'three questions', text: 'make it five' }], overall: '' });
  const panel = <AgentPanel dock={{ expanded: false, onClose: () => {} }} />;
  const openMenu = () => {
    const more = screen.getByRole('button', { name: 'More' });
    more.focus();
    fireEvent.keyDown(more, { key: 'Enter' });
  };

  it('stands as a card in the conversation, with what the person said of it, and is listed in the menu', async () => {
    history = [call, result, { role: 'user', content: sent }];
    mount(false, panel);
    const log = await screen.findByRole('log');
    expect(await within(log).findByRole('button', { name: 'Read Plan again' })).toBeInTheDocument();
    expect(log).toHaveTextContent('You left 1 comment');
    expect(log).toHaveTextContent(/1 comment on “Plan”\s*three questions\s*make it five/);
    expect(log).not.toHaveTextContent('document-feedback');
    openMenu();
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Documents Pi showed you' }));
    const list = await screen.findByRole('region', { name: 'Documents Pi showed you' });
    fireEvent.click(within(list).getByRole('button', { name: /Plan/ }));
    expect(await screen.findByText('Post three questions.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Documents Pi showed you' })).toBeNull();
    expect(log).toHaveTextContent('Reading');
  });

  it('names comments still in the queue by their document', async () => {
    mount(false, panel);
    await screen.findByRole('log');
    act(() => BridgeSocket.last.receive({ type: 'queue_update', steering: [sent], followUp: [] }));
    expect(await screen.findByText('1 comment on “Plan”')).toBeInTheDocument();
  });

  it('has the tool row and no menu entry where Pi cannot show documents', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ session: { ...session, documents: undefined }, piAvailable: true }))));
    history = [call, result];
    mount(false, panel);
    expect(await within(await screen.findByRole('log')).findByText('show_doc')).toBeInTheDocument();
    openMenu();
    await screen.findAllByRole('menuitem');
    expect(screen.queryByRole('menuitem', { name: 'Documents Pi showed you' })).toBeNull();
  });
});
