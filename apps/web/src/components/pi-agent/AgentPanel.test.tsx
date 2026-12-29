// @vitest-environment jsdom
import { tooltipText } from '../tooltip-test-helpers.js';
import { createElement } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { allInBlock, stubBlockDom } from '../blocks/block-test-dom.js';
import { type AgentDockControls, AgentPanel } from './AgentPanel.js';
import { createCaretStore } from '../../lib/pi-agent/caret-store.js';
import { type AgentTarget, PiAgentContext, type PiAgentValue } from '../../lib/pi-agent/session.js';
import type { NotebookConfig } from '../../lib/types.js';
import { emptyTranscript, type TranscriptState } from '../../lib/pi-agent/transcript.js';
import { type WebFeature, WebFeaturesProvider } from '../../lib/web-features.js';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
});

const notebooks: NotebookConfig[] = [{ id: 'nb', title: 'Notes', root: 'notes' }, { id: 'blog', title: 'Blog', root: 'blog/posts' }];
const home = 'local:home';
const repositories = [{ id: home, notebooks: ['nb', 'blog'], title: 'Knowledge Base' }];
const workspaces = [{ repository: home, folder: '', hasInstructions: true, parents: [] }, { repository: home, folder: 'blog', hasInstructions: true, parents: [''] }];

function agent(overrides: Partial<PiAgentValue> = {}): PiAgentValue {
  return { available: true, session: { id: 's1', cwd: '/home/me/workspace', location: { repository: home, folder: '' }, trusted: true, status: 'ready', startedAt: '' }, target: null, notebooks, repositories, defaultRepository: home, workspaces, loadWorkspaces: vi.fn(async () => {}), connected: true, historyLoaded: true, transcript: emptyTranscript, modelState: { models: [], levels: [] }, checkModels: vi.fn(), setModel: vi.fn(), setThinking: vi.fn(), error: '', starting: false, start: vi.fn(async () => {}), wake: vi.fn(), send: vi.fn(() => true), held: null, commands: [], loadCommands: vi.fn(), editorText: null, takeEditorText: vi.fn(), abort: vi.fn(), takeBack: vi.fn(), sendFeedback: vi.fn(async () => undefined), askDocuments: vi.fn(async () => undefined), documentsRevision: 0, answerBlock: vi.fn(), answer: vi.fn(), newConversation: vi.fn(), end: vi.fn(async () => {}), switchWorkspace: vi.fn(async () => {}), locate: vi.fn(async (path: string) => `/home/me/workspace/${path}`), noteTools: false, editable: [], setEditable: vi.fn(), ...overrides };
}

function noteTarget(caret = createCaretStore()): AgentTarget {
  return { notebookId: 'nb', path: 'notes/plan.md', caret, content: () => 'one\ntwo three', lineNumberOffset: 3 };
}

function panel(value: PiAgentValue, dock?: AgentDockControls) {
  render(createElement(PiAgentContext.Provider, { value }, createElement(AgentPanel, { dock })));
}

/** The chip naming what each message carries; it opens the menu of Line, Path only and None. */
const contextChip = () => screen.getByRole('button', { name: /^Context sent with each message/ });
async function chooseContext(name: string) {
  contextChip().focus();
  await act(async () => {
    fireEvent.keyDown(contextChip(), { key: 'Enter' });
  });
  await act(async () => {
    fireEvent.click(screen.getByRole('menuitemradio', { name }));
  });
}

/** Opens the header's 「⋯」 menu, which holds what is needed now and then. */
async function openMenu() {
  screen.getByRole('button', { name: 'More' }).focus();
  await act(async () => {
    fireEvent.keyDown(screen.getByRole('button', { name: 'More' }), { key: 'Enter' });
  });
  return within(screen.getByRole('menu')).getAllByRole('menuitem');
}
const menuItem = async (name: RegExp) => (await openMenu()).find(item => name.test(item.textContent!))!;
const choose = async (name: RegExp) => {
  const item = await menuItem(name);
  await act(async () => {
    fireEvent.click(item);
  });
};

const write = (text: string) => fireEvent.change(screen.getByRole('textbox', { name: 'Message to Pi' }), { target: { value: text } });

it('sends a message with the note path from the folder Pi runs in and the live caret line, and names its workspace', async () => {
  const target = noteTarget();
  const value = agent({ target });
  panel(value);
  expect(screen.getByText('Knowledge Base')).toBeTruthy();
  await waitFor(() => expect(value.locate).toHaveBeenCalledWith('notes/plan.md', 'nb'));
  act(() => target.caret!.set(8));
  expect(tooltipText((await screen.findByText('plan.md:5:5')).closest('button'))).toBe('/home/me/workspace/notes/plan.md');
  write('Explain this');
  fireEvent.keyDown(screen.getByRole('textbox', { name: 'Message to Pi' }), { key: 'Enter' });
  expect(value.send).toHaveBeenCalledWith('Explain this', { file: 'notes/plan.md', line: 5, column: 5 });
});

it("names the note by its path and notebook, without locating a file, when Pi reaches notes through the page's note tools", async () => {
  const target = noteTarget();
  const value = agent({
    target,
    noteTools: true,
    locate: vi.fn(async () => {
      throw new Error('Forbidden');
    }),
  });
  panel(value);
  act(() => target.caret!.set(8));
  await waitFor(() => expect(screen.getByText('plan.md:5:5')).toBeTruthy());
  write('Explain this');
  fireEvent.keyDown(screen.getByRole('textbox', { name: 'Message to Pi' }), { key: 'Enter' });
  expect(value.locate).not.toHaveBeenCalled();
  expect(value.send).toHaveBeenCalledWith('Explain this', { file: 'notes/plan.md', notebookId: 'nb', line: 5, column: 5 });
});

// Owner report (0.53.0): in a book the context named only the .compilation.yml, so "line 28" was read as the YAML's line.
it("names the book's section being read as the file, with its caret in the note's lines, and the compilation apart, in the chip's tooltip and menu too", async () => {
  const target = { ...noteTarget(), compilation: 'notes/reading.compilation.yml', rank: 'section' as const };
  const value = agent({ target });
  panel(value);
  await waitFor(() => expect(value.locate).toHaveBeenCalledWith('notes/reading.compilation.yml', 'nb'));
  act(() => target.caret!.set(8));
  const chip = (await screen.findByText('plan.md:5:5')).closest('button');
  await waitFor(() => expect(tooltipText(chip)).toBe('/home/me/workspace/notes/plan.md\nRead in the compilation reading.compilation.yml'));
  contextChip().focus();
  await act(async () => {
    fireEvent.keyDown(contextChip(), { key: 'Enter' });
  });
  expect(within(screen.getByRole('menu')).getByText('Read in the compilation reading.compilation.yml')).toBeTruthy();
  await act(async () => {
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  });
  write('Fix line 5');
  fireEvent.keyDown(screen.getByRole('textbox', { name: 'Message to Pi' }), { key: 'Enter' });
  expect(value.send).toHaveBeenCalledWith('Fix line 5', { file: 'notes/plan.md', compilation: 'notes/reading.compilation.yml', line: 5, column: 5 });
  cleanup();

  const tools = agent({ target, noteTools: true });
  panel(tools);
  await waitFor(() => expect(screen.getByText('plan.md:5:5')).toBeTruthy());
  write('Fix');
  fireEvent.keyDown(screen.getByRole('textbox', { name: 'Message to Pi' }), { key: 'Enter' });
  expect(tools.send).toHaveBeenCalledWith('Fix', { file: 'notes/plan.md', notebookId: 'nb', compilation: 'notes/reading.compilation.yml', line: 5, column: 5 });
});

// A book's sections can take turns in view while they lay out; a note found once must not wait for another answer each time it comes back.
it('names a note it found before at once when it comes back, without waiting for the server again', async () => {
  let answer = true;
  const locate = vi.fn((path: string) => answer ? Promise.resolve(`/home/me/workspace/${path}`) : new Promise<string>(() => {}));
  const at = (path: string) => ({ notebookId: 'nb', path, compilation: 'notes/book.compilation.yml', rank: 'section' as const });
  const view = render(createElement(PiAgentContext.Provider, { value: agent({ target: at('notes/a.md'), locate }) }, createElement(AgentPanel)));
  await waitFor(() => expect(tooltipText(contextChip())).toContain('/home/me/workspace/notes/a.md'));
  view.rerender(createElement(PiAgentContext.Provider, { value: agent({ target: at('notes/b.md'), locate }) }, createElement(AgentPanel)));
  await waitFor(() => expect(tooltipText(contextChip())).toContain('/home/me/workspace/notes/b.md'));
  answer = false;
  const value = agent({ target: at('notes/a.md'), locate });
  view.rerender(createElement(PiAgentContext.Provider, { value }, createElement(AgentPanel)));
  write('Fix');
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(value.send).toHaveBeenCalledWith('Fix', { file: 'notes/a.md', compilation: 'notes/book.compilation.yml' });
});

it('names a lane or board as both the file and the compilation, while no note is open', async () => {
  const value = agent({ target: { notebookId: 'nb', path: 'notes/reading.compilation.yml', compilation: 'notes/reading.compilation.yml', rank: 'container' }, noteTools: true });
  panel(value);
  await waitFor(() => expect(screen.getByText('reading.compilation.yml')).toBeTruthy());
  write('Summarize');
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(value.send).toHaveBeenCalledWith('Summarize', { file: 'notes/reading.compilation.yml', notebookId: 'nb', compilation: 'notes/reading.compilation.yml' });
});

it('lists, in the context menu, the open note and the notes kept editable, and keeps or drops a note on a click', async () => {
  const setEditable = vi.fn();
  panel(agent({ target: noteTarget(), noteTools: true, editable: [{ notebookId: 'nb', path: 'notes/kept.md' }], setEditable }));
  contextChip().focus();
  await act(async () => {
    fireEvent.keyDown(contextChip(), { key: 'Enter' });
  });
  const open = screen.getByRole('menuitemcheckbox', { name: 'plan.md (open)' });
  const kept = screen.getByRole('menuitemcheckbox', { name: 'kept.md' });
  expect(open.getAttribute('aria-checked')).toBe('false');
  expect(kept.getAttribute('aria-checked')).toBe('true');
  await act(async () => {
    fireEvent.click(open);
  });
  expect(setEditable).toHaveBeenCalledWith({ notebookId: 'nb', path: 'notes/plan.md' }, true);
  await act(async () => {
    fireEvent.click(kept);
  });
  expect(setEditable).toHaveBeenCalledWith({ notebookId: 'nb', path: 'notes/kept.md' }, false);
});

it('offers no edit permission when Pi edits its own files instead of the page notes', async () => {
  panel(agent({ target: noteTarget(), noteTools: false }));
  contextChip().focus();
  await act(async () => {
    fireEvent.keyDown(contextChip(), { key: 'Enter' });
  });
  expect(screen.queryByRole('menuitemcheckbox')).toBeNull();
});

it('asks once for the file of a note the server refuses to locate, however the agent value and target change meanwhile', async () => {
  const locate = vi.fn(async () => {
    throw new Error('Forbidden');
  });
  const view = render(createElement(PiAgentContext.Provider, { value: agent({ target: noteTarget(), locate }) }, createElement(AgentPanel)));
  await waitFor(() => expect(locate).toHaveBeenCalledTimes(1));
  for (const running of [true, false, true]) {
    // Each streamed record gives the panel a new value and the editor a new target object for the same note.
    view.rerender(createElement(PiAgentContext.Provider, { value: agent({ target: noteTarget(), locate, transcript: { ...emptyTranscript, running } }) }, createElement(AgentPanel)));
    await act(async () => {});
  }
  expect(locate).toHaveBeenCalledTimes(1);
  view.rerender(createElement(PiAgentContext.Provider, { value: agent({ target: { ...noteTarget(), path: 'notes/other.md' }, locate }) }, createElement(AgentPanel)));
  await waitFor(() => expect(locate).toHaveBeenCalledTimes(2));
});

it('sends the selected lines when text is selected, in either direction', async () => {
  const target = noteTarget();
  const value = agent({ target });
  panel(value);
  // Dragged upwards: the caret ends at the start of the selection.
  act(() => target.caret!.set(13, 2));
  await waitFor(() => expect(screen.getByText('plan.md:4-5')).toBeTruthy());
  write('Rewrite this');
  fireEvent.keyDown(screen.getByRole('textbox', { name: 'Message to Pi' }), { key: 'Enter' });
  expect(value.send).toHaveBeenCalledWith('Rewrite this', { file: 'notes/plan.md', line: 4, column: 3, endLine: 5, endColumn: 10 });
});

it('offers Line, Path only and None in the context chip menu, sends what the choice says, and remembers it', async () => {
  const value = agent({ target: noteTarget() });
  panel(value);
  await waitFor(() => expect(screen.getByText('plan.md:4:1')).toBeTruthy());
  // The chip is a menu button, not a three-button switch.
  expect(contextChip().getAttribute('aria-haspopup')).toBe('menu');
  expect(screen.queryByRole('radiogroup')).toBeNull();
  contextChip().focus();
  await act(async () => {
    fireEvent.keyDown(contextChip(), { key: 'Enter' });
  });
  expect(screen.getAllByRole('menuitemradio').map(item => [item.textContent, item.getAttribute('aria-checked')])).toEqual([['Line', 'true'], ['Path only', 'false'], ['None', 'false']]);
  await act(async () => {
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Path only' }));
  });
  expect(screen.getByText('plan.md')).toBeTruthy();
  write('What is this?');
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(value.send).toHaveBeenLastCalledWith('What is this?', { file: 'notes/plan.md' });
  await chooseContext('None');
  expect(screen.getByText('No file')).toBeTruthy();
  write('General question');
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(value.send).toHaveBeenLastCalledWith('General question', undefined);
  expect(localStorage.getItem('mygitnotes.piAgent.context')).toBe('none');
});

it('names a compilation by path, since it has no caret, and offers no context on the notebook list', async () => {
  const value = agent({ target: { notebookId: 'nb', path: 'notes/reading.compilation.yml' } });
  panel(value);
  await waitFor(() => expect(screen.getByText('reading.compilation.yml')).toBeTruthy());
  // Without a caret, Line is disabled and the path is what each message names.
  contextChip().focus();
  await act(async () => {
    fireEvent.keyDown(contextChip(), { key: 'Enter' });
  });
  expect(screen.getByRole('menuitemradio', { name: 'Line' }).hasAttribute('data-disabled')).toBe(true);
  expect(screen.getByRole('menuitemradio', { name: 'Path only' }).getAttribute('aria-checked')).toBe('true');
  await act(async () => {
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  });
  write('Summarize');
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(value.send).toHaveBeenCalledWith('Summarize', { file: 'notes/reading.compilation.yml' });
  cleanup();

  const list = agent();
  panel(list);
  expect(screen.queryByRole('button', { name: /^Context sent with each message/ })).toBeNull();
  write('Hello');
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(list.send).toHaveBeenCalledWith('Hello', undefined);
});

it('answers ask_user dialogs, which Pi sends as select and input requests', () => {
  const transcript: TranscriptState = { ...emptyTranscript, dialogs: [{ id: 'd1', method: 'select', title: 'Which layout?', options: ['Grid', 'List'] }, { id: 'd2', method: 'input', title: 'Name it' }] };
  const value = agent({ transcript });
  panel(value);
  fireEvent.click(screen.getByRole('button', { name: 'List' }));
  expect(value.answer).toHaveBeenCalledWith(transcript.dialogs[0], { value: 'List' });
  fireEvent.change(screen.getByRole('textbox', { name: 'Name it' }), { target: { value: 'Draft' } });
  fireEvent.click(screen.getAllByRole('button', { name: 'Submit' })[0]);
  expect(value.answer).toHaveBeenCalledWith(transcript.dialogs[1], { value: 'Draft' });
  fireEvent.click(screen.getAllByRole('button', { name: 'Cancel' })[0]);
  expect(value.answer).toHaveBeenCalledWith(transcript.dialogs[0], { cancelled: true });
});

it('shows a several-line dialog title as a heading over its remaining lines, which ask_user uses for option lists and previews', () => {
  const title = '[Layout] Which layouts?\n\n1. Grid — tiles\n2. List — rows\n\nEnter the numbers of all that apply';
  const transcript: TranscriptState = { ...emptyTranscript, dialogs: [{ id: 'd1', method: 'input', title }] };
  const value = agent({ transcript });
  panel(value);
  expect(screen.getByRole('heading', { name: '[Layout] Which layouts?' })).toBeTruthy();
  expect(screen.getByRole('group', { name: '[Layout] Which layouts?' }).querySelector('.pi-agent-dialog-detail')?.textContent).toBe('1. Grid — tiles\n2. List — rows\n\nEnter the numbers of all that apply');
  fireEvent.change(screen.getByRole('textbox', { name: '[Layout] Which layouts?' }), { target: { value: '1,2' } });
  fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
  expect(value.answer).toHaveBeenCalledWith(transcript.dialogs[0], { value: '1,2' });
});

const status = () => screen.queryByRole('region', { name: 'Pi status' });
const liveSession = { id: 's1', cwd: '/w', location: { repository: home, folder: '' }, status: 'ready' as const, startedAt: '' };

it("opens Pi's status from the menu above the message box, moves the keyboard there and back, and remembers it open", async () => {
  panel(agent({ contextUsage: { tokens: 68_400, contextWindow: 200_000, percent: 34.2 } }));
  expect(status()).toBeNull();
  await choose(/^Pi status/);
  await waitFor(() => expect(document.activeElement).toBe(status()));
  expect(status()!.compareDocumentPosition(screen.getByRole('textbox', { name: 'Message to Pi' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(status()!.querySelector('.pi-agent-info-usage')!.textContent).toBe('68.4k of 200k tokens34%');
  expect(status()!.textContent).toContain('This folder is trusted');
  // How to change the trust stays there, folded.
  expect(status()!.querySelector('details')!.open).toBe(false);
  expect(status()!.textContent).toContain('/trust');
  cleanup();
  panel(agent({ session: { ...liveSession, trusted: false } }));
  expect(status()!.querySelector('details')!.open).toBe(true);
  fireEvent.keyDown(status()!, { key: 'Escape' });
  expect(status()).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'More' }));
  cleanup();
  panel(agent());
  expect(status()).toBeNull();
});

it('warns beside the context usage, and in the menu, only when something needs a look; each opens the status', async () => {
  const mcpServers = [{ name: 'trello', status: 'disabled', toolCount: 0 }, { name: 'linear', status: 'connected', toolCount: 12 }, { name: 'figma', status: 'needs-auth', toolCount: 1 }];
  panel(agent({ session: { ...liveSession, trusted: true, mcpServers }, contextUsage: { tokens: 10, contextWindow: 200_000, percent: 1 } }));
  const usage = screen.getByRole('button', { name: 'Context: 10 of 200k tokens' });
  expect((await menuItem(/^Pi status/)).textContent).toBe('Pi status figma needs sign-in');
  await act(async () => {
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  });
  fireEvent.click(screen.getByRole('button', { name: 'Needs a look: figma needs sign-in' }));
  // Those switched off come last.
  expect([...status()!.querySelectorAll('li')].map(row => row.textContent)).toEqual(['linearconnected12 tools', 'figmaneeds sign-in1 tool', 'trellodisabled']);
  expect(usage.getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(usage);
  expect(status()).toBeNull();
  cleanup();
  panel(agent({ session: { ...liveSession, trusted: true, mcpServers: mcpServers.slice(0, 2) } }));
  expect(screen.queryByRole('button', { name: /^Needs a look/ })).toBeNull();
  expect((await menuItem(/^Pi status/)).textContent).toBe('Pi status');
});

it('names each extension report in the status and clamps a long one until clicked', async () => {
  panel(agent({ transcript: { ...emptyTranscript, statuses: { 'usage-status': 'usage unavailable' }, widgets: { lsp: ['ts: ready'] } } }));
  await choose(/^Pi status/);
  const report = await screen.findByRole('button', { name: 'usage unavailable' });
  expect(report.closest('li')!.textContent).toBe('usage-statususage unavailable');
  fireEvent.click(report);
  expect(report.getAttribute('aria-expanded')).toBe('true');
  expect(status()!.querySelector('.pi-agent-info-widget')!.textContent).toBe('lspts: ready');
});

it('switches to another agent workspace picked in the header dialog, after warning that the conversation ends', async () => {
  const value = agent();
  panel(value);
  // The workspace name in the header is the way into the workspace picker.
  fireEvent.click(screen.getByRole('button', { name: 'Knowledge Base' }));
  expect(value.loadWorkspaces).toHaveBeenCalled();
  expect(screen.getByText(/ends the current conversation with Pi/)).toBeTruthy();
  expect(screen.getAllByRole('button', { name: 'Knowledge Base' }).some(button => button.getAttribute('aria-pressed') === 'true')).toBe(true);
  expect((screen.getByRole('button', { name: 'End conversation and switch' }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: /^blog/ }));
  fireEvent.click(screen.getByRole('button', { name: 'End conversation and switch' }));
  expect(screen.queryByRole('checkbox')).toBeNull();
  await waitFor(() => expect(value.switchWorkspace).toHaveBeenCalledWith({ repository: home, folder: 'blog' }));

  cleanup();
  panel(agent({ session: { ...value.session!, cwd: '/home/me/workspace/blog', location: { repository: home, folder: 'blog' } } }));
  expect(screen.getByRole('button', { name: 'blog' })).toBeTruthy();
});

it('shows the session model and thinking level, offering only levels the model supports', () => {
  panel(agent({ modelState: { model: 'anthropic/claude-opus', thinking: 'high', models: [{ value: 'anthropic/claude-opus', label: 'Claude Opus (anthropic)' }], levels: ['low', 'high'] } }));
  expect(screen.getByRole('combobox', { name: 'Model' }).textContent).toContain('Claude Opus (anthropic)');
  expect(screen.getByRole('combobox', { name: 'Thinking level' }).textContent).toContain('high');
  cleanup();
  panel(agent({ modelState: { model: 'anthropic/claude-opus', models: [{ value: 'anthropic/claude-opus', label: 'Claude Opus (anthropic)' }], levels: ['off'] } }));
  expect(screen.queryByRole('combobox', { name: 'Thinking level' })).toBeNull();
});

it('offers a manual start when no session runs, showing why the last one ended', () => {
  const value = agent({ session: { id: 's1', cwd: '/w', location: { repository: home, folder: '' }, status: 'exited', startedAt: '', exit: { code: 1, signal: null, stderr: 'No API key' } }, connected: false });
  panel(value);
  expect(screen.getByText('No API key')).toBeTruthy();
  expect(screen.queryByRole('textbox', { name: 'Message to Pi' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Start Pi' }));
  expect(value.start).toHaveBeenCalled();
});

it('says calmly that a session ended because its repository was hidden, offering a new start', () => {
  const value = agent({ session: { id: 's1', cwd: '/w', location: { repository: home, folder: '' }, status: 'exited', startedAt: '', exit: { code: 0, signal: null, stderr: 'stopping' }, endedBecause: 'repository-hidden' }, connected: false });
  panel(value);
  expect(screen.getByText(/no longer shown in this workspace, so it was closed/)).toBeTruthy();
  expect(screen.queryByText('The Pi session has ended.')).toBeNull();
  expect(screen.queryByText('stopping')).toBeNull();
  expect(screen.queryByRole('alert')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Start Pi' }));
  expect(value.start).toHaveBeenCalled();
});

const sessionControls = () => ['New conversation'].filter(name => screen.queryByRole('button', { name }));

it('shows a start under way as loading, not as a button, until the session answers', () => {
  panel(agent({ session: null, connected: false, historyLoaded: false, starting: true }));
  expect(screen.getByRole('status').textContent).toBe('Starting Pi…');
  expect(tooltipText(screen.getByRole('img', { name: 'Starting' }))).toBe('Starting');
  expect(screen.queryByRole('button', { name: 'Start Pi' })).toBeNull();
  expect(screen.queryByRole('textbox', { name: 'Message to Pi' })).toBeNull();
  expect(sessionControls()).toEqual([]);
});

it('rests without a session, offering only its workspace and a start, with no message box or session controls', () => {
  const value = agent({ session: null, connected: false, historyLoaded: false });
  panel(value);
  expect(screen.getByRole('img', { name: 'Standby' }).getAttribute('data-status')).toBe('none');
  expect(screen.getByRole('heading', { name: 'Pi is not running' })).toBeTruthy();
  expect(screen.getByText('Start it to begin a conversation.')).toBeTruthy();
  // The header names the workspace the start uses.
  expect(screen.getByRole('button', { name: 'Knowledge Base' })).toBeTruthy();
  expect(screen.queryByRole('textbox', { name: 'Message to Pi' })).toBeNull();
  expect(sessionControls()).toEqual([]);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(value.wake).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Start Pi' }));
  expect(value.start).toHaveBeenCalled();
});

it('joins a running session behind a loading notice until its history arrives, then shows the conversation and its controls', () => {
  const value = agent({ connected: true, historyLoaded: false, modelState: { model: 'anthropic/claude-opus', models: [{ value: 'anthropic/claude-opus', label: 'Claude Opus (anthropic)' }], levels: ['off', 'high'] } });
  panel(value);
  expect(screen.getByRole('status').textContent).toBe('Connecting to Pi…');
  expect(screen.getByRole('img', { name: 'Starting' })).toBeTruthy();
  expect(screen.queryByRole('textbox', { name: 'Message to Pi' })).toBeNull();
  expect(screen.queryByRole('combobox', { name: 'Model' })).toBeNull();
  expect(sessionControls()).toEqual([]);
  cleanup();
  panel({ ...value, historyLoaded: true });
  expect(screen.getByRole('textbox', { name: 'Message to Pi' })).toBeTruthy();
  expect(screen.getByRole('combobox', { name: 'Model' })).toBeTruthy();
  expect(sessionControls()).toEqual(['New conversation']);
});

it('keeps the conversation while reconnecting to the same session, holding what is sent until Pi is back', () => {
  const value = agent({ connected: false, held: 'summarize this folder' });
  panel(value);
  const queue = screen.getByRole('list', { name: 'Queued messages' });
  expect([...queue.querySelectorAll('li')].map(item => item.textContent)).toEqual(['Waitingsummarize this folder']);
  expect(screen.getByRole('textbox', { name: 'Message to Pi' }).getAttribute('placeholder')).toBe('Connecting to Pi…');
  write('and list its links');
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(value.send).toHaveBeenCalledWith('and list its links', undefined);
  expect(sessionControls()).toEqual(['New conversation']);
});

it('shows messages Pi has queued while it works, with one way to take all of them back while it goes on', () => {
  const value = agent({ transcript: { ...emptyTranscript, running: true, queued: [{ kind: 'steer', text: 'also check the intro' }, { kind: 'followUp', text: 'then summarize' }] } });
  panel(value);
  const queue = screen.getByRole('list', { name: 'Queued messages' });
  expect([...queue.querySelectorAll('li')].map(item => item.textContent)).toEqual(['Queuedalso check the intro', 'Afterthen summarize']);
  fireEvent.click(screen.getByRole('button', { name: 'Take all back to edit' }));
  expect(value.takeBack).toHaveBeenCalledTimes(1);
  expect(value.abort).not.toHaveBeenCalled();
  cleanup();
  panel(agent({ transcript: { ...emptyTranscript, running: true, queued: [{ kind: 'steer', text: 'one' }] } }));
  expect(screen.getByRole('button', { name: 'Take back to edit' })).toBeTruthy();
});

it('puts messages taken back above what was typed since, with their files, and focuses the message box', async () => {
  const view = render(createElement(PiAgentContext.Provider, { value: agent() }, createElement(AgentPanel)));
  write('draft in progress');
  const editorText = { text: 'also check the intro\n\nthen summarize', serial: 1, above: true, files: [{ name: 'plan.md', text: '# Plan' }] };
  view.rerender(createElement(PiAgentContext.Provider, { value: agent({ editorText }) }, createElement(AgentPanel)));
  expect(box().value).toBe('also check the intro\n\nthen summarize\n\ndraft in progress');
  expect(attachedFiles()).toEqual(['plan.md']);
  expect(document.activeElement).toBe(box());
});

const running = (entries: TranscriptState['entries'] = [], tools: TranscriptState['tools'] = {}): TranscriptState => ({ ...emptyTranscript, running: true, entries, tools, nextKey: entries.length });

it('says above the message box what Pi is doing and for how long, with Stop beside it, and shows it in the header dot', () => {
  vi.useFakeTimers();
  try {
    const value = agent({ transcript: running([{ kind: 'assistant', key: 0, blocks: [{ type: 'toolCall', id: 't1', name: 'bash', args: { command: 'sleep 90' } }] }], { t1: { text: '', isError: false, running: true } }), activitySince: Date.now() - 42_000 });
    panel(value);
    const strip = document.querySelector('.pi-agent-activity')!;
    expect(strip.nextElementSibling).toBe(document.querySelector('.pi-agent-composer'));
    expect(within(strip as HTMLElement).getByRole('status').textContent).toBe('Running a command');
    expect(strip.querySelector('.pi-agent-activity-time')!.textContent).toBe('42s');
    act(() => void vi.advanceTimersByTime(23_000));
    expect(strip.querySelector('.pi-agent-activity-time')!.textContent).toBe('1m 5s');
    expect(screen.getByRole('img', { name: 'Working' }).getAttribute('data-status')).toBe('working');
    expect(screen.queryByRole('img', { name: 'Ready' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(value.abort).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

it('says when Pi waits for the person, and shows nothing above the message box while Pi rests', () => {
  panel(agent({ transcript: { ...running(), dialogs: [{ id: 'd', method: 'confirm', title: 'Sure?' }] } }));
  expect(document.querySelector('.pi-agent-activity')!.textContent).toContain('Pi is waiting for your answer');
  expect(screen.getByRole('img', { name: 'Waiting for your answer' })).toBeTruthy();
  cleanup();
  panel(agent());
  expect(document.querySelector('.pi-agent-activity')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
});

it('names the conversation over its workspace: by its name, else its title, else how it began', () => {
  const heading = () => screen.getByRole('heading', { level: 2 }).textContent;
  const entries: TranscriptState['entries'] = [{ kind: 'user', key: 0, text: 'Plan the season\nwith dates' }];
  panel(agent({ transcript: { ...emptyTranscript, entries, name: 'Reading group', title: 'pi' } }));
  expect(heading()).toBe('Reading group');
  cleanup();
  panel(agent({ transcript: { ...emptyTranscript, entries } }));
  expect(heading()).toBe('Plan the season');
  cleanup();
  panel(agent());
  expect(heading()).toBe('New conversation');
});

it('offers three beginnings about the open note, and puts the chosen one in the message box without sending it', () => {
  const target = { ...noteTarget(), content: () => '# Season\n\nIntro\n\n## Candidate books\n\nList' };
  target.caret!.set(40);
  const value = agent({ target });
  panel(value);
  const starters = within(screen.getByRole('region', { name: 'Start from this note' }));
  expect(starters.getAllByRole('button').map(button => button.textContent)).toEqual(['Find what this note has not decided yet', 'Turn “Candidate books” into a schedule', 'Make it a one-page document for me']);
  fireEvent.click(starters.getAllByRole('button')[1]);
  expect(box().value).toBe('Turn “Candidate books” into a schedule');
  expect(document.activeElement).toBe(box());
  expect(value.send).not.toHaveBeenCalled();
  cleanup();
  localStorage.clear();
  // Without a note, they are about the workspace.
  panel(agent());
  expect(within(screen.getByRole('region', { name: 'Start from this workspace' })).getAllByRole('button')).toHaveLength(3);
});

it('sends a block answer through Pi, and says under the block why one could not go', async () => {
  stubBlockDom();
  const answerBlock = vi.fn<PiAgentValue['answerBlock']>(() => 'offline');
  const transcript: TranscriptState = { ...emptyTranscript, entries: [{ kind: 'assistant', key: 0, stamp: 7, blocks: [{ type: 'text', text: 'Hi' }, { type: 'text', text: '```options\n- title: Thursday\n- title: Saturday\n```' }] }] };
  panel(agent({ transcript, answerBlock }));
  await waitFor(() => expect(allInBlock('pbs-options', '[part="pick"]')).toHaveLength(2));
  await act(async () => {
    fireEvent.click(allInBlock('pbs-options', '[part="pick"]')[1]);
  });
  expect(answerBlock).toHaveBeenCalledWith({ id: '7.1.0', fields: [['picked', 'Saturday']] }, 'User picked "Saturday".');
  expect(screen.getByRole('alert').textContent).toBe('Pi is not connected, so the answer was not sent. Try again once it is back.');
  vi.unstubAllGlobals();
});

it('offers the matching slash commands while the name is typed, completing one with Enter and sending it with the next', () => {
  const value = agent({ commands: [{ name: 'reload', source: 'extension', description: 'Reload extensions' }, { name: 'skill:review', source: 'skill', description: 'Review code' }, { name: 'compact', source: 'extension' }] });
  panel(value);
  write('/re');
  expect(value.loadCommands).toHaveBeenCalled();
  const options = screen.getAllByRole('option').map(option => option.textContent);
  // Prefix matches first; a Pi command named like a built-in is left out, since the panel runs the built-in.
  expect(options).toEqual(['/reloadReload extensionsextension', '/skill:reviewReview codeskill']);
  const box = screen.getByRole('textbox', { name: 'Message to Pi' });
  fireEvent.keyDown(box, { key: 'Enter' });
  expect((box as HTMLTextAreaElement).value).toBe('/reload ');
  expect(screen.queryByRole('listbox')).toBeNull();
  fireEvent.keyDown(box, { key: 'Enter' });
  expect(value.send).toHaveBeenCalledWith('/reload', undefined);
});

it('lists the built-ins, moves through the menu with the arrows, and closes it with Esc', () => {
  const value = agent();
  panel(value);
  write('/');
  expect(screen.getAllByRole('option').map(option => option.querySelector('.pi-agent-command-name')?.textContent)).toEqual(['/compact [focus]', '/name <name>', '/new']);
  const box = screen.getByRole('textbox', { name: 'Message to Pi' });
  fireEvent.keyDown(box, { key: 'ArrowDown' });
  expect(screen.getAllByRole('option')[1].getAttribute('aria-selected')).toBe('true');
  fireEvent.keyDown(box, { key: 'Tab' });
  expect((box as HTMLTextAreaElement).value).toBe('/name ');
  write('/n');
  fireEvent.keyDown(box, { key: 'Escape' });
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(value.send).not.toHaveBeenCalled();
});

it('keeps /name waiting for its argument when the provider cannot send it yet', () => {
  const value = agent({ send: vi.fn(() => false) });
  panel(value);
  write('/name');
  const box = screen.getByRole('textbox', { name: 'Message to Pi' });
  // The typed-out name sends rather than completing.
  fireEvent.keyDown(box, { key: 'Enter' });
  expect(value.send).toHaveBeenCalledWith('/name', undefined);
  expect((box as HTMLTextAreaElement).value).toBe('/name ');
});

it('labels a shell command Run, fills the message box when an extension sets its text, and shows how full the context is', () => {
  const value = agent({ contextUsage: { tokens: 164_000, contextWindow: 200_000, percent: 82 } });
  panel(value);
  write('!ls -la');
  expect(screen.getByRole('button', { name: 'Run' })).toBeTruthy();
  const usage = screen.getByRole('button', { name: 'Context: 164k of 200k tokens' });
  expect(usage.textContent).toBe('82%');
  expect(usage.getAttribute('data-tone')).toBe('warning');
  cleanup();
  const editorText = { text: '! pnpm test', serial: 1 };
  const filled = agent({ editorText });
  panel(filled);
  expect((screen.getByRole('textbox', { name: 'Message to Pi' }) as HTMLTextAreaElement).value).toBe('! pnpm test');
  expect(filled.takeEditorText).toHaveBeenCalledWith(editorText);
});

it("shows an edition gate's reason in place of the panel, and the panel again once it allows", () => {
  const gated = (allowed: boolean): WebFeature => ({ id: 'plans', gate: id => id === 'agent' ? { allowed, reason: 'The agent is part of Pro.' } : { allowed: true } });
  const view = render(createElement(WebFeaturesProvider, { features: [gated(false)] }, createElement(PiAgentContext.Provider, { value: agent() }, createElement(AgentPanel))));
  expect(screen.getByRole('status').textContent).toBe('The agent is part of Pro.');
  expect(screen.queryByRole('textbox', { name: 'Message to Pi' })).toBeNull();
  view.rerender(createElement(WebFeaturesProvider, { features: [gated(true)] }, createElement(PiAgentContext.Provider, { value: agent() }, createElement(AgentPanel))));
  expect(screen.getByRole('textbox', { name: 'Message to Pi' })).toBeTruthy();
  expect(screen.queryByText('The agent is part of Pro.')).toBeNull();
});

it('keeps a header with the Agents page and Close in a gated dock, so it can still be left and closed', async () => {
  const dock = { expanded: false, onToggleExpanded: vi.fn(), onClose: vi.fn(), onOpenAgents: vi.fn() };
  render(createElement(WebFeaturesProvider, { features: [{ id: 'plans', gate: () => ({ allowed: false, reason: 'The agent is part of Pro.' }) }] }, createElement(PiAgentContext.Provider, { value: agent() }, createElement(AgentPanel, { dock }))));
  expect(screen.getByRole('status').textContent).toBe('The agent is part of Pro.');
  await choose(/^Manage agent workspaces/);
  fireEvent.click(screen.getByRole('button', { name: 'Close agent' }));
  expect(dock.onOpenAgents).toHaveBeenCalledTimes(1);
  expect(dock.onClose).toHaveBeenCalledTimes(1);
});

it('gives a denied agent panel a plain reason when the gate names none', () => {
  render(createElement(WebFeaturesProvider, { features: [{ id: 'plans', gate: () => ({ allowed: false }) }] }, createElement(PiAgentContext.Provider, { value: agent() }, createElement(AgentPanel))));
  expect(screen.getByRole('status').textContent).toBe('This feature is not available to you.');
});

it("puts Pi's setup in place of the message box when Pi answered with no model, and asks again on request", () => {
  const value = agent({ modelState: { models: [], levels: [], loaded: true } });
  panel(value);
  expect(screen.queryByRole('textbox', { name: 'Message to Pi' })).toBeNull();
  expect(screen.getByText('Pi has no model it can use yet.')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'How to set up a provider' }).getAttribute('href')).toContain('providers.md');
  fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
  expect(value.checkModels).toHaveBeenCalled();
});

it('keeps the message box while the model list has not arrived, and once it has models', () => {
  panel(agent());
  expect(screen.getByRole('textbox', { name: 'Message to Pi' })).toBeTruthy();
  cleanup();
  panel(agent({ modelState: { models: [{ value: 'openai/gpt', label: 'GPT (openai)' }], levels: [], loaded: true } }));
  expect(screen.getByRole('textbox', { name: 'Message to Pi' })).toBeTruthy();
  expect(screen.queryByText('Pi has no model it can use yet.')).toBeNull();
});

it("shows an edition's model setup instead of Pi's own, with the check-again button", () => {
  const value = agent({ modelState: { models: [], levels: [], loaded: true } });
  const feature: WebFeature = { id: 'pro', agentModelSetup: createElement('p', null, 'Add a key in Settings') };
  render(createElement(WebFeaturesProvider, { features: [feature] }, createElement(PiAgentContext.Provider, { value }, createElement(AgentPanel))));
  expect(screen.getByText('Add a key in Settings')).toBeTruthy();
  expect(screen.queryByText('Pi has no model it can use yet.')).toBeNull();
  expect(screen.getByRole('button', { name: 'Check again' })).toBeTruthy();
});

it('puts the model and thinking selects beside Send in the message box, and the context usage in its top row', () => {
  panel(agent({ contextUsage: { tokens: 10, contextWindow: 200_000, percent: 1 }, modelState: { model: 'anthropic/claude-opus', thinking: 'high', models: [{ value: 'anthropic/claude-opus', label: 'Claude Opus (anthropic)', name: 'Claude Opus' }], levels: ['low', 'high'] } }));
  const bar = screen.getByRole('button', { name: 'Send' }).closest('.pi-agent-composer-bar')!;
  const model = screen.getByRole('combobox', { name: 'Model' });
  expect(bar.contains(model)).toBe(true);
  expect(bar.contains(screen.getByRole('combobox', { name: 'Thinking level' }))).toBe(true);
  // The button names the model alone; its tooltip keeps the provider.
  expect(model.textContent).toBe('Claude Opus');
  expect(tooltipText(model)).toBe('Model: Claude Opus (anthropic)');
  expect(screen.getByRole('combobox', { name: 'Thinking level' }).textContent).toBe('Thinking: high');
  expect(screen.getByRole('button', { name: /^Context: / }).closest('.pi-agent-context')).toBeTruthy();
  expect(screen.getByRole('textbox', { name: 'Message to Pi' }).closest('.pi-agent-composer-card')).toBe(bar.closest('.pi-agent-composer-card'));
});

it('starts the message box at two rows with a short placeholder', () => {
  panel(agent());
  const box = screen.getByRole('textbox', { name: 'Message to Pi' }) as HTMLTextAreaElement;
  expect(box.rows).toBe(2);
  expect(box.placeholder).toBe('Ask Pi, / for commands');
});

it('grows the message box with its text, up to two fifths of the panel', () => {
  panel(agent());
  const box = screen.getByRole('textbox', { name: 'Message to Pi' }) as HTMLTextAreaElement;
  const panelElement = box.closest('.pi-agent-panel') as HTMLElement;
  Object.defineProperty(panelElement, 'clientHeight', { configurable: true, value: 500 });
  Object.defineProperty(box, 'scrollHeight', { configurable: true, value: 120 });
  write('a\nb\nc\nd');
  expect(box.style.height).toBe('120px');
  Object.defineProperty(box, 'scrollHeight', { configurable: true, value: 900 });
  write('a\nb\nc\nd\ne\nf');
  expect(box.style.height).toBe('200px');
});

const headerButtons = () => [...document.querySelectorAll('.pi-agent-header button')].map(button => button.getAttribute('aria-label') ?? button.textContent);

it('keeps New conversation, Expand, More and Close in the dock header, and shows the status as a labelled dot', () => {
  const dock = { expanded: false, onToggleExpanded: vi.fn(), onClose: vi.fn() };
  panel(agent(), dock);
  expect(screen.getByRole('img', { name: 'Ready' }).getAttribute('data-status')).toBe('ready');
  expect(headerButtons()).toEqual(['Knowledge Base', 'New conversation', 'Expand', 'More', 'Close agent']);
  fireEvent.click(screen.getByRole('button', { name: 'Expand' }));
  expect(dock.onToggleExpanded).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Close agent' }));
  expect(dock.onClose).toHaveBeenCalledTimes(1);
  cleanup();
  panel(agent(), { ...dock, expanded: true });
  expect(screen.getByRole('button', { name: 'Shrink' })).toBeTruthy();
  cleanup();
  // A phone's dock already fills the screen, so it offers no Expand.
  panel(agent(), { expanded: false, onClose: vi.fn(), onOpenAgents: vi.fn() });
  expect(headerButtons()).toEqual(['Knowledge Base', 'New conversation', 'More', 'Close agent']);
  cleanup();
  panel(agent());
  expect(headerButtons()).toEqual(['Knowledge Base', 'New conversation', 'More']);
});

it('offers the workspace, Expand, More and Close in the dock before Pi runs', async () => {
  panel(agent({ session: null, connected: false, historyLoaded: false }), { expanded: false, onToggleExpanded: vi.fn(), onClose: vi.fn(), onOpenAgents: vi.fn() });
  expect(headerButtons()).toEqual(['Knowledge Base', 'Expand', 'More', 'Close agent']);
  // There is no status to show and no conversation to end yet.
  expect((await openMenu()).map(item => item.textContent)).toEqual(['Change agent workspace Knowledge Base', 'Manage agent workspaces']);
});

it('holds the workspace picker, the Agents page and the end of the conversation in the menu', async () => {
  const dock = { expanded: false, onClose: vi.fn(), onOpenAgents: vi.fn() };
  const value = agent();
  panel(value, dock);
  await choose(/^Manage agent workspaces/);
  expect(dock.onOpenAgents).toHaveBeenCalledTimes(1);
  await choose(/^End conversation/);
  expect(value.end).toHaveBeenCalledTimes(1);
  await choose(/^Change agent workspace/);
  expect(screen.getByRole('dialog', { name: 'Change agent workspace' })).toBeTruthy();
  cleanup();
  panel(agent(), { ...dock, agentsDisabled: true });
  expect((await menuItem(/^Manage agent workspaces/)).hasAttribute('data-disabled')).toBe(true);
});

const imageModel = { model: 'anthropic/claude-opus', models: [], levels: [], images: true };
const picked = (name: string, type = 'image/png', content = 'abc') => new File([content], name, { type });
const filePicker = () => document.querySelector<HTMLInputElement>('input[type="file"]')!;
const attachedImages = () => [...document.querySelectorAll<HTMLImageElement>('.pi-agent-attachments img')];

it('attaches images from the paperclip with a thumbnail and a remove button, sends them with the message and clears them after it goes', async () => {
  const value = agent({ modelState: imageModel });
  panel(value);
  expect(filePicker().accept.split(',')).toEqual(expect.arrayContaining(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf', '.md']));
  expect(filePicker().multiple).toBe(true);
  fireEvent.change(filePicker(), { target: { files: [picked('one.png'), picked('two.jpg', 'image/jpeg', 'xyz')] } });
  await waitFor(() => expect(attachedImages()).toHaveLength(2));
  expect(attachedImages()[0].src).toBe('data:image/png;base64,YWJj');
  expect(attachedImages().map(image => image.alt)).toEqual(['one.png', 'two.jpg']);
  // Removing one leaves the other.
  fireEvent.click(screen.getByRole('button', { name: 'Remove one.png' }));
  expect(attachedImages().map(image => image.alt)).toEqual(['two.jpg']);
  write('What is in this?');
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(value.send).toHaveBeenCalledWith('What is in this?', undefined, [{ type: 'image', data: 'eHl6', mimeType: 'image/jpeg' }]);
  expect(attachedImages()).toHaveLength(0);
});

it('sends an image alone, and keeps the images when the message is not taken as sent', async () => {
  const send = vi.fn(() => false);
  panel(agent({ send, modelState: imageModel }));
  fireEvent.change(filePicker(), { target: { files: [picked('one.png')] } });
  await waitFor(() => expect(attachedImages()).toHaveLength(1));
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(send).toHaveBeenCalledWith('', undefined, [{ type: 'image', data: 'YWJj', mimeType: 'image/png' }]);
  expect(attachedImages()).toHaveLength(1);
});

it('adds a pasted image, but pastes text as text when the clipboard holds both', async () => {
  const value = agent({ modelState: imageModel });
  panel(value);
  const box = screen.getByRole('textbox', { name: 'Message to Pi' });
  fireEvent.paste(box, { clipboardData: { files: [picked('both.png')], getData: () => 'a copied cell' } });
  await new Promise(resolve => setTimeout(resolve, 20));
  expect(attachedImages()).toHaveLength(0);
  const notPrevented = fireEvent.paste(box, { clipboardData: { files: [picked('image.png')], getData: () => '' } });
  expect(notPrevented).toBe(false);
  await waitFor(() => expect(attachedImages()).toHaveLength(1));
});

it('adds images dropped on the message box and refuses other files with a visible message', async () => {
  panel(agent({ modelState: imageModel }));
  const card = document.querySelector('.pi-agent-composer-card')!;
  fireEvent.dragOver(card, { dataTransfer: { types: ['Files'] } });
  expect(card.getAttribute('data-dragging')).toBe('true');
  fireEvent.drop(card, { dataTransfer: { types: ['Files'], files: [picked('shot.webp', 'image/webp'), picked('archive.zip', 'application/zip')] } });
  await waitFor(() => expect(attachedImages()).toHaveLength(1));
  expect(card.hasAttribute('data-dragging')).toBe(false);
  expect(screen.getByRole('alert').textContent).toBe('archive.zip is not a PNG, JPEG, GIF or WebP image, a PDF or a UTF-8 text or code file, so it was not attached.');
});

const attachedFiles = () => [...document.querySelectorAll('.pi-agent-attachment-file')].map(item => item.textContent);

it('attaches a text file by name with a remove button, and sends its text as a file with the message', async () => {
  const value = agent({ modelState: imageModel });
  panel(value);
  fireEvent.change(filePicker(), { target: { files: [picked('plan.md', '', '# Plan'), picked('one.png')] } });
  await waitFor(() => expect(attachedFiles()).toEqual(['plan.md']));
  expect(screen.getByRole('button', { name: 'Remove plan.md' })).toBeTruthy();
  write('Compare');
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(value.send).toHaveBeenCalledWith('Compare', undefined, [{ type: 'image', data: 'YWJj', mimeType: 'image/png' }], [{ name: 'plan.md', text: '# Plan' }]);
  expect(attachedFiles()).toEqual([]);
});

it('shows the files a sent message carried as chips beside its text', () => {
  panel(agent({ transcript: { ...emptyTranscript, entries: [{ kind: 'user', key: 0, text: 'Compare', files: ['plan.md', 'report.pdf'] }], nextKey: 1 } }));
  const message = document.querySelector('.pi-agent-message[data-role="user"]')!;
  expect([...message.querySelectorAll('.pi-agent-focus-chip[data-kind="file"]')].map(chip => [chip.textContent, tooltipText(chip)])).toEqual([['plan.md', 'plan.md went with the message as text'], ['report.pdf', 'report.pdf went with the message as text']]);
  expect(message.querySelector('.pi-agent-text')!.textContent).toBe('Compare');
});

it('holds Send while a file is read, and does not bring back an attachment removed meanwhile', async () => {
  const value = agent({ modelState: imageModel });
  panel(value);
  fireEvent.change(filePicker(), { target: { files: [picked('one.png')] } });
  await waitFor(() => expect(attachedImages()).toHaveLength(1));
  let finish!: (buffer: ArrayBuffer) => void;
  const slow = picked('slow.md', '', '# Slow');
  slow.arrayBuffer = () => new Promise(resolve => (finish = resolve));
  fireEvent.change(filePicker(), { target: { files: [slow] } });
  write('Compare');
  await waitFor(() => expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(true));
  expect(screen.getByText('Reading attachments…')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Remove one.png' }));
  finish(new TextEncoder().encode('# Slow').buffer as ArrayBuffer);
  await waitFor(() => expect(attachedFiles()).toEqual(['slow.md']));
  expect(attachedImages()).toHaveLength(0);
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(value.send).toHaveBeenCalledWith('Compare', undefined, [], [{ name: 'slow.md', text: '# Slow' }]);
});

it('sends files with a skill, and keeps them for the next message after another command, saying why', async () => {
  const value = agent({ modelState: imageModel });
  panel(value);
  fireEvent.change(filePicker(), { target: { files: [picked('plan.md', '', '# Plan'), picked('one.png')] } });
  await waitFor(() => expect(attachedFiles()).toEqual(['plan.md']));
  write('/template go');
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(value.send).toHaveBeenLastCalledWith('/template go', undefined, [{ type: 'image', data: 'YWJj', mimeType: 'image/png' }]);
  expect(attachedFiles()).toEqual(['plan.md']);
  expect(attachedImages()).toHaveLength(0);
  expect(screen.getByRole('alert').textContent).toBe('Files go with a message or a /skill: command only, so they wait for the next message.');
  write('/skill:review');
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(value.send).toHaveBeenLastCalledWith('/skill:review', undefined, [], [{ name: 'plan.md', text: '# Plan' }]);
  expect(attachedFiles()).toEqual([]);
});

it('puts the files of a held message back in the tray when it returns to the message box', async () => {
  panel(agent({ editorText: { text: 'look', serial: 1, files: [{ name: 'plan.md', text: '# Plan' }] } }));
  await waitFor(() => expect(attachedFiles()).toEqual(['plan.md']));
});

it('does not take a drag of text as a file drop', () => {
  panel(agent({ modelState: imageModel }));
  const card = document.querySelector('.pi-agent-composer-card')!;
  expect(fireEvent.dragOver(card, { dataTransfer: { types: ['text/plain'] } })).toBe(true);
  expect(card.hasAttribute('data-dragging')).toBe(false);
});

it('keeps images out of a shell run or built-in and sends them with the next message', async () => {
  const value = agent({ modelState: imageModel });
  panel(value);
  fireEvent.change(filePicker(), { target: { files: [picked('one.png')] } });
  await waitFor(() => expect(attachedImages()).toHaveLength(1));
  write('!ls');
  fireEvent.click(screen.getByRole('button', { name: 'Run' }));
  expect(value.send).toHaveBeenCalledWith('!ls', undefined);
  expect(attachedImages()).toHaveLength(1);
});

it('puts the images of a held message back in the tray when it returns to the message box', async () => {
  const image = { type: 'image', data: 'YWJj', mimeType: 'image/png' } as const;
  panel(agent({ editorText: { text: 'look', serial: 1, images: [image] } }));
  await waitFor(() => expect(attachedImages()).toHaveLength(1));
  expect((screen.getByRole('textbox', { name: 'Message to Pi' }) as HTMLTextAreaElement).value).toBe('look');
});

it('offers PDFs and text files but no images to a model that cannot read images, and says so for an image it is given', async () => {
  const value = agent({ modelState: { model: 'pro/haiku', models: [], levels: [], images: false } });
  panel(value);
  expect(screen.getByRole('button', { name: 'Attach images, PDFs or text files' })).toBeTruthy();
  expect(filePicker().accept.split(',')).not.toContain('image/png');
  expect(filePicker().accept.split(',')).toContain('application/pdf');
  const card = document.querySelector('.pi-agent-composer-card')!;
  fireEvent.drop(card, { dataTransfer: { types: ['Files'], files: [picked('shot.png'), picked('notes.txt', 'text/plain', 'hello')] } });
  await waitFor(() => expect(attachedFiles()).toEqual(['notes.txt']));
  expect(attachedImages()).toHaveLength(0);
  expect(screen.getByRole('alert').textContent).toBe('shot.png was not attached: the current model cannot read images.');
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(value.send).toHaveBeenCalledWith('', undefined, [], [{ name: 'notes.txt', text: 'hello' }]);
});

it('keeps attached images when the model switches to one that cannot read them, but refuses to send them', async () => {
  const send = vi.fn(() => true);
  const view = render(createElement(PiAgentContext.Provider, { value: agent({ send, modelState: imageModel }) }, createElement(AgentPanel)));
  fireEvent.change(filePicker(), { target: { files: [picked('one.png')] } });
  await waitFor(() => expect(attachedImages()).toHaveLength(1));
  view.rerender(createElement(PiAgentContext.Provider, { value: agent({ send, modelState: { models: [], levels: [], images: false } }) }, createElement(AgentPanel)));
  expect(attachedImages()).toHaveLength(1);
  write('look');
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(send).not.toHaveBeenCalled();
  expect(screen.getByRole('alert').textContent).toContain('cannot read images');
  expect(box().value).toBe('look');
});

it('keeps the stored draft of a held message until it is written to the socket', async () => {
  const send = vi.fn(() => true);
  const view = render(createElement(PiAgentContext.Provider, { value: agent({ send, held: 'waiting' }) }, createElement(AgentPanel)));
  write('queued message');
  await waitFor(() => expect(savedDraft()).toBe('queued message'));
  fireEvent.keyDown(box(), { key: 'Enter' });
  expect(box().value).toBe('');
  expect(savedDraft()).toBe('queued message');
  view.rerender(createElement(PiAgentContext.Provider, { value: agent({ send, held: null }) }, createElement(AgentPanel)));
  expect(savedDraft()).toBeNull();
});

const savedDraft = (folder = '') => localStorage.getItem(`mygitnotes.piAgent.draft.${home}\n${folder}`);
const box = () => screen.getByRole('textbox', { name: 'Message to Pi' }) as HTMLTextAreaElement;

it('restores the typed draft after the panel closes and opens again, and keeps it when the panel only closes', async () => {
  const value = agent();
  panel(value);
  write('half written');
  await waitFor(() => expect(savedDraft()).toBe('half written'));
  cleanup();
  panel(value);
  expect(box().value).toBe('half written');
  // Closing again before another pause passes keeps what was typed since.
  write('half written, more');
  cleanup();
  expect(savedDraft()).toBe('half written, more');
});

it('clears the stored draft once the message goes, and keeps it when the send is refused', async () => {
  const send = vi.fn(() => false);
  panel(agent({ send }));
  write('hello Pi');
  fireEvent.keyDown(box(), { key: 'Enter' });
  expect(send).toHaveBeenCalledTimes(1);
  expect(box().value).toBe('hello Pi');
  await waitFor(() => expect(savedDraft()).toBe('hello Pi'));
  cleanup();
  const accepting = agent({ send: vi.fn(() => true) });
  panel(accepting);
  expect(box().value).toBe('hello Pi');
  fireEvent.keyDown(box(), { key: 'Enter' });
  expect(box().value).toBe('');
  expect(savedDraft()).toBeNull();
  cleanup();
  panel(accepting);
  expect(box().value).toBe('');
});

it('keeps a draft per agent workspace, and the one left behind when the workspace switches', async () => {
  const blogLocation = { repository: home, folder: 'blog' };
  const view = render(createElement(PiAgentContext.Provider, { value: agent() }, createElement(AgentPanel)));
  write('home draft');
  view.rerender(createElement(PiAgentContext.Provider, { value: agent({ session: { id: 's2', cwd: '/home/me/workspace/blog', location: blogLocation, trusted: true, status: 'ready', startedAt: '' } }) }, createElement(AgentPanel)));
  expect(box().value).toBe('');
  expect(savedDraft()).toBe('home draft');
  write('blog draft');
  await waitFor(() => expect(savedDraft('blog')).toBe('blog draft'));
  view.rerender(createElement(PiAgentContext.Provider, { value: agent() }, createElement(AgentPanel)));
  expect(box().value).toBe('home draft');
});

it('keeps the draft over a switch of conversation in the same workspace', async () => {
  const view = render(createElement(PiAgentContext.Provider, { value: agent() }, createElement(AgentPanel)));
  write('still mine');
  view.rerender(createElement(PiAgentContext.Provider, { value: agent({ session: { id: 's-new', cwd: '/home/me/workspace', location: { repository: home, folder: '' }, trusted: true, status: 'ready', startedAt: '' } }) }, createElement(AgentPanel)));
  expect(box().value).toBe('still mine');
});
