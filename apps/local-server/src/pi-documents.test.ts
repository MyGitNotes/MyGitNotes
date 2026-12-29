import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { BRIDGE_PROTOCOL_PREFIX, type PiBridge, startPiBridge } from './pi-bridge.js';
import { signBridgeToken } from './pi-bridge-token.js';
import { documentTitle, MAX_DOCUMENT_BYTES, pageServerAddress, PiDocuments } from './pi-documents.js';
import { DOCUMENTS_STATUS_KEY, DOCUMENTS_VIEWER_COMMAND, PiSession, TRUST_EXTENSION } from './pi-session.js';
import trustExtension, * as extension from './pi-trust-extension.mjs';

let root: string, home: string, cwd: string, sessions: string;

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mygitnotes-pi-documents-')));
  home = path.join(root, 'home');
  cwd = path.join(home, 'notes');
  sessions = path.join(root, 'sessions');
  for (const folder of [cwd, sessions]) fs.mkdirSync(folder, { recursive: true });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const write = (file: string, content: string | Buffer) => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), content);
  return path.join(root, file);
};

interface Shown {
  id: string;
  paths: string[];
  reason?: string;
  view?: string;
  opened?: string[];
  at?: string;
  isError?: boolean;
}

/** The lines Pi writes for a show_doc call: the assistant's call, then its result. */
const shownLines = ({ id, paths, reason = 'Please read', view = 'page', opened, at = '2026-12-01T10:00:00.000Z', isError = false }: Shown) => [{ type: 'message', id: `${id}-a`, timestamp: at, message: { role: 'assistant', content: [{ type: 'text', text: 'Here it is.' }, { type: 'toolCall', id, name: 'show_doc', arguments: { paths, reason, view } }] } }, { type: 'message', id: `${id}-r`, timestamp: at, message: { role: 'toolResult', toolCallId: id, toolName: 'show_doc', content: [{ type: 'text', text: 'Opened' }], isError, details: { opened } } }];

function session(name: string, shown: Shown[], folder = cwd) {
  const lines = [{ type: 'session', version: 3, id: name, cwd: folder }, { type: 'message', message: { role: 'user', content: 'hi' } }, ...shown.flatMap(shownLines)];
  fs.writeFileSync(path.join(sessions, `${name}.jsonl`), lines.map(line => `${JSON.stringify(line)}\n`).join(''));
}

const status = (documents: unknown[] = [], extra: object = {}) => JSON.stringify({ available: true, documents, ...extra });

function documents({ relay = status(), fetchPage }: { relay?: string; fetchPage?: typeof fetch; } = {}) {
  const made = new PiDocuments(cwd, () => path.join(sessions, 'current.jsonl'), home, fetchPage);
  made.relay(relay);
  return made;
}

/** Pi's events for a show_doc that ran in this process. */
function show(made: PiDocuments, id: string, paths: string[], { view = 'page', opened = paths, isError = false, reason = 'Look' } = {}) {
  made.observe({ type: 'tool_execution_start', toolCallId: id, toolName: 'show_doc', args: { paths, reason, view } });
  return made.observe({ type: 'tool_execution_end', toolCallId: id, toolName: 'show_doc', isError, result: { content: [], details: { opened } } });
}

const problem = (run: Promise<unknown>) => run.then(() => 'sent', (error: { problem?: string; }) => error.problem);

describe('the list of documents', () => {
  it('holds what every earlier conversation of this folder showed, newest first, with one entry per file', async () => {
    write('home/notes/plan.md', '# Reading plan\n');
    write('home/notes/page.html', '<title>Costs &amp; dates</title>');
    session('old', [{ id: 'c1', paths: ['plan.md'], opened: ['plan.md'], reason: 'First', at: '2026-11-01T10:00:00.000Z' }]);
    session('later', [{ id: 'c2', paths: ['page.html', 'plan.md'], opened: ['page.html', 'plan.md'], reason: 'Again', at: '2026-11-02T10:00:00.000Z' }]);
    const listed = await documents().list();
    expect(listed.map(({ title, display, kind, state, shows }) => ({ title, display, kind, state, calls: shows.map(({ call, index, reason }) => [call, index, reason]) }))).toEqual([{ title: 'Costs & dates', display: 'page.html', kind: 'html', state: 'ok', calls: [['c2', 0, 'Again']] }, { title: 'Reading plan', display: 'plan.md', kind: 'markdown', state: 'ok', calls: [['c1', 0, 'First'], ['c2', 1, 'Again']] }]);
  });

  it('leaves out a conversation of another folder, a call that failed, and a call without a result', async () => {
    write('home/notes/a.md', '# A');
    session('elsewhere', [{ id: 'x', paths: [path.join(cwd, 'a.md')], opened: ['a.md'] }], root);
    session('failed', [{ id: 'f', paths: ['a.md'], isError: true }]);
    fs.writeFileSync(path.join(sessions, 'unfinished.jsonl'), `${JSON.stringify({ type: 'session', cwd })}\n${JSON.stringify(shownLines({ id: 'u', paths: ['a.md'] })[0])}\n`);
    expect(await documents().list()).toEqual([]);
  });

  it('reads on in a session file that grew, and counts a call seen live and in its file once', async () => {
    write('home/notes/a.md', '# A');
    write('home/notes/b.md', '# B');
    session('current', [{ id: 'c1', paths: ['a.md'], opened: ['a.md'] }]);
    const made = documents();
    expect((await made.list()).map(entry => entry.title)).toEqual(['A']);
    show(made, 'c2', ['b.md']);
    fs.appendFileSync(path.join(sessions, 'current.jsonl'), shownLines({ id: 'c2', paths: ['b.md'], opened: ['b.md'] }).map(line => `${JSON.stringify(line)}\n`).join(''));
    const listed = await made.list();
    expect(listed.map(entry => [entry.title, entry.shows.length])).toEqual([['B', 1], ['A', 1]]);
  });

  it('says a file is gone instead of failing, and opens it again once it is back', async () => {
    const file = write('home/notes/a.md', '# A');
    session('old', [{ id: 'c1', paths: ['a.md'], opened: ['a.md'] }]);
    const made = documents();
    const [{ id }] = await made.list();
    fs.rmSync(file);
    expect(await made.list()).toMatchObject([{ id, state: 'gone', title: 'a.md' }]);
    expect(await problem(made.read(id))).toBe('gone');
    write('home/notes/a.md', '# A, once more');
    expect(await made.read(id)).toMatchObject({ title: 'A, once more', text: '# A, once more' });
  });

  it('names a proposed spec that opened by itself, but not a bare name that could be another file', async () => {
    write('home/notes/docs/specs/x/spec.md', '# Spec');
    write('home/notes/bare.md', '# Not shown');
    const made = documents({ relay: status([{ display: 'docs/specs/x/spec.md', reason: 'Proposed' }, { display: 'bare.md', reason: '' }, { display: '/etc/hosts', reason: '' }, { display: '../../outside.md', reason: '' }]) });
    const listed = await made.list();
    expect(listed.map(entry => [entry.title, entry.shows[0].call])).toEqual([['Spec', undefined]]);
  });
});

describe('who may read what', () => {
  it('refuses an id nobody was given and a path sent instead of one', async () => {
    const file = write('home/notes/secret.md', 'secret');
    write('home/notes/a.md', '# A');
    const made = documents();
    show(made, 'c1', ['a.md']);
    for (const id of ['nope', file, 'secret.md', '../secret.md', undefined, { path: file }, ['a.md']]) expect(await problem(made.read(id))).toBe('unknown');
    expect(await problem(made.asset('nope', 'a.png'))).toBe('unknown');
  });

  it('lists and reads nothing while Pi has no show_doc, whatever earlier conversations showed', async () => {
    write('home/notes/a.md', '# A');
    session('old', [{ id: 'c1', paths: ['a.md'], opened: ['a.md'] }]);
    const made = documents();
    const [{ id }] = await made.list();
    made.relay(JSON.stringify({ available: false, documents: [] }));
    expect(await made.list()).toEqual([]);
    expect(await problem(made.read(id))).toBe('unavailable');
    expect(show(made, 'c2', ['a.md'])).toBe(false);
  });

  it('does not follow a link swapped in after the document was shown', async () => {
    const secret = write('home/private/keys.md', 'secret');
    const file = write('home/notes/a.md', '# A');
    const made = documents();
    show(made, 'c1', ['a.md']);
    const [{ id }] = await made.list();
    fs.rmSync(file);
    fs.symlinkSync(secret, file);
    expect(await problem(made.read(id))).toBe('moved');
    expect(await made.list()).toMatchObject([{ state: 'moved', title: 'a.md' }]);
  });

  it('does not follow a link swapped in since an earlier conversation, neither the file nor a folder above it', async () => {
    write('home/private/a.md', 'secret');
    write('home/notes/sub/a.md', '# A');
    write('elsewhere/keep/b.md', '# B');
    write('elsewhere/other/b.md', 'secret');
    const outside = path.join(root, 'elsewhere/keep/b.md');
    session('old', [{ id: 'c1', paths: ['sub/a.md', outside], opened: ['sub/a.md', 'b.md'] }]);
    const made = documents();
    const ids = Object.fromEntries((await made.list()).map(entry => [entry.title, entry.id]));
    expect(await made.read(ids.B)).toMatchObject({ text: '# B' });
    fs.rmSync(path.join(cwd, 'sub'), { recursive: true });
    fs.symlinkSync(path.join(home, 'private'), path.join(cwd, 'sub'));
    fs.rmSync(path.join(root, 'elsewhere/keep'), { recursive: true });
    fs.symlinkSync(path.join(root, 'elsewhere/other'), path.join(root, 'elsewhere/keep'));
    expect(await problem(made.read(ids.A))).toBe('moved');
    expect(await problem(made.read(ids.B))).toBe('moved');
  });

  it('opens a document that was shown through a link which still leads to the same file', async () => {
    write('home/library/a.md', '# Linked');
    fs.symlinkSync(path.join(home, 'library'), path.join(cwd, 'lib'));
    session('old', [{ id: 'c1', paths: ['lib/a.md'], opened: ['~/library/a.md'] }]);
    const made = documents();
    const [entry] = await made.list();
    expect(entry).toMatchObject({ state: 'ok', display: '~/library/a.md' });
    expect(await made.read(entry.id)).toMatchObject({ text: '# Linked' });
  });

  it('refuses a document over the limit, a binary one and a folder', async () => {
    write('home/notes/big.md', Buffer.alloc(MAX_DOCUMENT_BYTES + 1, 97));
    write('home/notes/fits.md', Buffer.alloc(MAX_DOCUMENT_BYTES, 97));
    write('home/notes/bytes.txt', Buffer.from([65, 0, 66]));
    write('home/notes/folder.md/x', '');
    const made = documents();
    show(made, 'c1', ['big.md', 'fits.md', 'bytes.txt', 'folder.md']);
    const ids = Object.fromEntries((await made.list()).map(entry => [entry.display, entry.id]));
    expect(await problem(made.read(ids['big.md']))).toBe('too-large');
    expect(await problem(made.read(ids['fits.md']))).toBe('sent');
    expect(await problem(made.read(ids['bytes.txt']))).toBe('binary');
    expect(await problem(made.read(ids['folder.md']))).toBe('gone');
  });

  it("sends only a document's own kinds of files, from inside its own folder", async () => {
    write('home/notes/docs/a.md', '# A');
    write('home/notes/docs/p.html', '<p>');
    write('home/notes/docs/img/x.png', 'png');
    write('home/notes/docs/style.css', 'p{}');
    write('home/notes/docs/data.json', '{}');
    write('home/notes/docs/.hidden/x.png', 'png');
    write('home/notes/outside.png', 'png');
    fs.symlinkSync(path.join(cwd, 'outside.png'), path.join(cwd, 'docs/link.png'));
    const made = documents();
    show(made, 'c1', ['docs/a.md', 'docs/p.html']);
    const ids = Object.fromEntries((await made.list()).map(entry => [entry.kind, entry.id]));
    expect(await made.asset(ids.markdown, './img/x.png')).toEqual({ mime: 'image/png', data: Buffer.from('png').toString('base64') });
    expect(await made.asset(ids.html, 'style.css')).toMatchObject({ mime: 'text/css' });
    for (const reference of ['../outside.png', '.hidden/x.png', path.join(cwd, 'outside.png'), path.join(cwd, 'docs/img/x.png'), 'style.css', 'a.md', 'data.json', '', 7, 'img\\x.png', '../none.png', '/none/x.png', '.hidden/none.png', 'none.json']) expect([reference, await problem(made.asset(ids.markdown, reference))]).toEqual([reference, 'refused']);
    expect(await problem(made.asset(ids.html, 'data.json'))).toBe('refused');
    // Whether a file outside the folder exists shows nowhere: a link to one reads as a link to nothing.
    fs.symlinkSync(path.join(cwd, 'none.png'), path.join(cwd, 'docs/dead.png'));
    expect(await Promise.all(['img/none.png', 'link.png', 'dead.png'].map(reference => problem(made.asset(ids.markdown, reference))))).toEqual(['gone', 'gone', 'gone']);
  });
});

describe('a document read again', () => {
  it('sends the text only when it changed since the page read it', async () => {
    write('home/notes/a.md', '# A');
    const made = documents();
    show(made, 'c1', ['a.md']);
    const [{ id }] = await made.list();
    const first = await made.read(id);
    expect(await made.read(id, first.rev)).toMatchObject({ unchanged: true, rev: first.rev });
    expect((await made.read(id, first.rev)).text).toBeUndefined();
    write('home/notes/a.md', '# A2');
    expect(await made.read(id, first.rev)).toMatchObject({ text: '# A2' });
  });

  it('reads an image as its bytes, and a script file as text when it was opened in the editor', async () => {
    write('home/notes/i.png', 'png');
    write('home/notes/page.tsx', 'export default 1');
    const made = documents();
    show(made, 'c1', ['i.png', 'page.tsx'], { view: 'edit' });
    const ids = Object.fromEntries((await made.list()).map(entry => [entry.display, entry.id]));
    expect(await made.read(ids['i.png'])).toMatchObject({ kind: 'image', mime: 'image/png', data: Buffer.from('png').toString('base64') });
    expect(await made.read(ids['page.tsx'])).toMatchObject({ kind: 'text', text: 'export default 1' });
  });
});

describe('a React page', () => {
  const address = 'http://127.0.0.1:5123/token/doc/doc-1/page.tsx';
  const page = (fetched: string[]) =>
    vi.fn(async (url: string | URL | Request) => {
      fetched.push(String(url));
      return new Response('bundle()');
    }) as unknown as typeof fetch;

  it("comes as the bundle of pi-better-show's page server while that serves it, and as its source otherwise", async () => {
    write('home/notes/page.tsx', 'export default Page');
    const fetched: string[] = [];
    const made = documents({ fetchPage: page(fetched) });
    show(made, 'c1', ['page.tsx']);
    const [{ id }] = await made.list();
    expect(await made.read(id)).toMatchObject({ kind: 'text', text: 'export default Page' });
    made.relay(status([{ display: 'page.tsx', reason: '', capability: address }]));
    expect(await made.read(id)).toMatchObject({ kind: 'react', script: 'bundle()' });
    expect(fetched).toEqual([`${address}?bundle`]);
  });

  it('is not taken from an address that could serve another file of the same name', async () => {
    write('home/notes/page.tsx', 'mine');
    write('elsewhere/page.tsx', 'other');
    const fetched: string[] = [];
    const made = documents({ fetchPage: page(fetched) });
    show(made, 'c1', ['page.tsx', path.join(root, 'elsewhere/page.tsx')], { opened: ['page.tsx', 'page.tsx'] });
    made.relay(status([{ display: 'page.tsx', reason: '', capability: address }]));
    for (const { id } of await made.list()) expect(await made.read(id)).toMatchObject({ kind: 'text' });
    expect(fetched).toEqual([]);
  });

  it('is fetched only from the loopback page server', () => {
    expect(pageServerAddress(address)).toBe(address);
    for (const other of ['http://10.0.0.1:5123/t/doc/d/p.tsx', 'https://127.0.0.1:5123/t/doc/d/p.tsx', 'http://127.0.0.1/t/doc/d/p.tsx', 'http://u:p@127.0.0.1:5123/t/doc/d/p.tsx', 'http://127.0.0.1:5123/t/doc/d/p.tsx?x', 'http://127.0.0.1:5123/admin', 'nope', 7]) expect(pageServerAddress(other)).toBeUndefined();
  });
});

it('takes a title from the first heading outside a code block, or from the page title', () => {
  expect(documentTitle('/x/a.md', 'markdown', '```sh\n# not me\n```\n\n# The *plan* #\n')).toBe('The plan');
  expect(documentTitle('/x/a.md', 'markdown', 'no heading')).toBe('a.md');
  expect(documentTitle('/x/a.html', 'html', '<p>')).toBe('a.html');
});

describe('the extension that relays pi-better-show', () => {
  /** A Pi whose event bus calls its handlers at once, as Pi's does. */
  function load({ tools = ['show_doc'], answers }: { tools?: string[]; answers?: { version: number; documents: unknown[]; }; } = {}) {
    const bus = new Map<string, ((data: unknown) => void)[]>();
    const emitted: [string, unknown][] = [];
    const emit = (event: string, data: unknown) => {
      emitted.push([event, data]);
      for (const handler of bus.get(event) ?? []) handler(data);
    };
    const on = (event: string, handler: (data: unknown) => void) => bus.set(event, [...bus.get(event) ?? [], handler]);
    if (answers) on('better-show:documents-request', () => emit('better-show:documents', answers));
    const handlers = new Map<string, (event: unknown, ctx: unknown) => void>();
    const commands = new Map<string, { handler: (args?: string) => Promise<unknown>; }>();
    trustExtension({ events: { on, emit }, on: (event: string, handler: (event: unknown, ctx: unknown) => void) => handlers.set(event, handler), registerCommand: (name: string, command: { handler: (args?: string) => Promise<unknown>; }) => commands.set(name, command), getActiveTools: () => tools });
    const reports: Record<string, unknown>[] = [];
    const ui = { setStatus: (key: string, text: string) => key === DOCUMENTS_STATUS_KEY && reports.push(JSON.parse(text)), notify: () => {} };
    handlers.get('session_start')!({ reason: 'startup' }, { ui, isProjectTrusted: () => true });
    return { emit, emitted, commands, reports };
  }
  const entry = { id: 'd', kind: 'blocks', display: 'a.md', reason: 'Read', revision: 1, onScreen: true, capability: 'http://127.0.0.1:1/t/doc/d/a.md' };

  it('uses the keys the bridge reads', () => {
    expect([extension.DOCUMENTS_STATUS_KEY, extension.DOCUMENTS_VIEWER_COMMAND]).toEqual([DOCUMENTS_STATUS_KEY, DOCUMENTS_VIEWER_COMMAND]);
    expect(TRUST_EXTENSION).toContain('pi-trust-extension.mjs');
  });

  it('reports the documents, and marks the first report of its runtime', () => {
    const { emit, reports } = load({ answers: { version: 2, documents: [] } });
    emit('better-show:documents', { version: 2, documents: [entry] });
    expect(reports).toEqual([{ available: true, started: true, documents: [] }, { available: true, started: false, documents: [{ display: 'a.md', reason: 'Read', capability: entry.capability }] }]);
  });

  it.each([['without pi-better-show', {}], ['with another contract version', { answers: { version: 1, documents: [entry] } }], ['where Pi may not call show_doc', { tools: ['mygitnotes_read_note', 'mcp'], answers: { version: 2, documents: [entry] } }]])('offers nothing %s', (_name, options) => {
    expect(load(options).reports).toEqual([{ available: false, started: true, documents: [] }]);
  });

  it('tells pi-better-show that a page shows its documents, and that none does any more', async () => {
    const { commands, emitted } = load({ answers: { version: 2, documents: [] } });
    await commands.get(DOCUMENTS_VIEWER_COMMAND)!.handler();
    expect(emitted.at(-1)).toEqual(['better-show:viewer', { version: 2, present: true, images: true }]);
    await commands.get(DOCUMENTS_VIEWER_COMMAND)!.handler('absent');
    expect(emitted.at(-1)).toEqual(['better-show:viewer', { version: 2, present: false }]);
  });
});

// A stand-in for `pi --mode rpc` that reports documents, shows one on `show <path>`, and says which slash commands reached it.
const FAKE_PI = `
const out = record => process.stdout.write(JSON.stringify(record) + '\\n');
const report = (started, available = true) => out({ type: 'extension_ui_request', id: 'd', method: 'setStatus', statusKey: 'mygitnotes-documents', statusText: JSON.stringify({ available, started, documents: [] }) });
report(true, process.env.FAKE_NO_DOCUMENTS !== '1');
let buffer = '';
process.stdin.on('data', chunk => {
  buffer += chunk;
  let index;
  while ((index = buffer.indexOf('\\n')) >= 0) {
    const command = JSON.parse(buffer.slice(0, index));
    buffer = buffer.slice(index + 1);
    if (command.type === 'get_state') out({ id: command.id, type: 'response', command: 'get_state', success: true, data: { sessionFile: process.cwd() + '/s.jsonl' } });
    else if (command.type === 'get_commands') out({ id: command.id, type: 'response', command: 'get_commands', success: true, data: { commands: [{ name: 'reload' }, { name: 'mygitnotes-documents-viewer' }] } });
    else if (command.type === 'prompt' && command.message.startsWith('/')) {
      out({ id: command.id, type: 'response', command: 'prompt', success: true });
      out({ type: 'message_end', message: { role: 'assistant', content: [{ type: 'text', text: command.message }] } });
    } else if (command.type === 'prompt' && command.message === 'reload') report(true);
    else if (command.type === 'prompt' && command.message.startsWith('show ')) {
      const paths = [command.message.slice(5)];
      out({ type: 'tool_execution_start', toolCallId: 'c1', toolName: 'show_doc', args: { paths, reason: 'Look', view: 'page' } });
      out({ type: 'tool_execution_end', toolCallId: 'c1', toolName: 'show_doc', isError: false, result: { content: [], details: { opened: paths } } });
    } else if (command.type === 'document_read') out({ type: 'leaked' });
  }
});
process.stdin.on('end', () => process.exit(0));
`;

describe('over the socket of the conversation', () => {
  const secret = 'shared-secret-0123456789';
  let bridge: PiBridge | undefined;
  const sockets: WebSocket[] = [];
  afterEach(async () => {
    for (const socket of sockets.splice(0)) socket.terminate();
    await bridge?.close();
    bridge = undefined;
  });

  async function start(env: Record<string, string> = {}) {
    const script = write('fake-pi.cjs', FAKE_PI), command = write('fake-pi', `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`);
    fs.chmodSync(command, 0o755);
    bridge = await startPiBridge({ port: 0, host: '127.0.0.1', secret, publicUrl: 'https://pi.example.com', cwd, command, env });
    const call = async (method: string) => (await (await fetch(`${bridge!.url}/session`, { method, headers: { authorization: `Bearer ${signBridgeToken(secret, 'http', new Date(Date.now() + 60_000))}`, 'content-type': 'application/json' }, body: JSON.stringify({ location: { repository: 'r', folder: '' } }) })).json()).session as { id: string; socket: { protocols: string[]; }; };
    return { call, session: await call('POST') };
  }
  function open(protocol: string) {
    const ws = new WebSocket(`${bridge!.url.replace('http', 'ws')}/ws`, protocol);
    sockets.push(ws);
    ws.on('error', () => {});
    const received: Record<string, unknown>[] = [];
    ws.on('message', data => received.push(JSON.parse(String(data))));
    const until = (match: (record: Record<string, unknown>) => boolean) =>
      vi.waitFor(() => {
        const found = received.find(match);
        if (!found) throw new Error('nothing yet');
        return found;
      }, { timeout: 10_000 });
    let asked = 0;
    const ask = async (type: string, body: object = {}) => {
      const id = `ask-${++asked}`;
      ws.send(JSON.stringify({ id, type, ...body }));
      return await until(record => record.type === 'document_response' && record.id === id) as { result?: Record<string, unknown>; error?: string; };
    };
    return { ws, received, until, ask, opened: new Promise<void>((resolve, reject) => ws.once('open', () => resolve()).once('unexpected-response', (_req, res) => reject(new Error(String(res.statusCode))))) };
  }
  const said = (text: string) => (record: Record<string, unknown>) => record.type === 'message_end' && JSON.stringify(record).includes(text);

  it('lists and reads what Pi showed, for the asking page alone', async () => {
    write('home/notes/a.md', '# A');
    const { session: { socket } } = await start();
    const page = open(socket.protocols[0]), other = open(socket.protocols[0]);
    await Promise.all([page.opened, other.opened]);
    await page.until(record => record.type === 'bridge_status' && (record.session as { documents?: boolean; }).documents === true);
    page.ws.send(JSON.stringify({ type: 'prompt', message: 'show a.md' }));
    await page.until(record => record.type === 'tool_execution_end');
    const { result } = await page.ask('document_list');
    const [entry] = result!.documents as { id: string; title: string; }[];
    expect(entry.title).toBe('A');
    expect((await page.ask('document_read', { document: entry.id })).result).toMatchObject({ text: '# A' });
    expect(await page.ask('document_read', { document: path.join(cwd, 'a.md') })).toMatchObject({ error: 'unknown' });
    expect(await page.ask('document_asset', { document: entry.id, path: '../../x.png' })).toMatchObject({ error: 'refused' });
    expect(other.received.some(record => record.type === 'document_response')).toBe(false);
    expect(page.received.some(record => record.type === 'leaked')).toBe(false);
  });

  it('refuses the socket, and so every document, to a token of another session, another secret or none', async () => {
    write('home/notes/a.md', '# A');
    const { session, call } = await start();
    const next = await call('PUT');
    const token = (id: string, key = secret) => `${BRIDGE_PROTOCOL_PREFIX}${signBridgeToken(key, 'socket', new Date(Date.now() + 60_000), id)}`;
    for (const protocol of [session.socket.protocols[0], token(session.id), token(next.id, 'other-secret-0123456789'), `${BRIDGE_PROTOCOL_PREFIX}none`]) await expect(open(protocol).opened).rejects.toThrow('401');
    await expect(open(next.socket.protocols[0]).opened).resolves.toBeUndefined();
  });

  it('tells Pi once that a page shows documents, again after its extensions reload, and keeps that command to itself', async () => {
    const { session: { socket } } = await start();
    const page = open(socket.protocols[0]);
    await page.opened;
    await page.until(record => record.type === 'documents_changed' || (record.session as { documents?: boolean; } | undefined)?.documents === true);
    await page.ask('document_list');
    await page.ask('document_list');
    await page.until(said(`/${DOCUMENTS_VIEWER_COMMAND}`));
    const told = () => page.received.filter(said(`/${DOCUMENTS_VIEWER_COMMAND}`)).length;
    expect(told()).toBe(1);
    page.ws.send(JSON.stringify({ type: 'prompt', message: 'reload' }));
    await vi.waitFor(() => expect(told()).toBe(2), { timeout: 10_000 });
    page.ws.send(JSON.stringify({ id: 'commands', type: 'get_commands' }));
    expect((await page.until(record => record.id === 'commands')).data).toEqual({ commands: [{ name: 'reload' }] });
    expect(page.received.some(record => record.type === 'response' && record.command === 'prompt')).toBe(false);
  });

  it('tells Pi once the last page that shows documents has stayed away, and not over a short reconnect', async () => {
    const script = write('fake-pi.cjs', FAKE_PI), command = write('fake-pi', `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`);
    fs.chmodSync(command, 0o755);
    const pi = new PiSession({ cwd, location: { repository: 'r', folder: '' }, command, viewerGraceMs: 300 });
    try {
      const told: string[] = [];
      const listener = (heard: (record: Record<string, any>) => void = () => {}) => ({ send: (text: string) => heard(JSON.parse(text)), close: () => {} });
      // It only watches the conversation, so it is no viewer.
      pi.attach(listener(record => record.type === 'message_end' && told.push(record.message.content[0].text)));
      const page = () => {
        const own = listener(), leave = pi.attach(own);
        expect(pi.forward(JSON.stringify({ id: 'l', type: 'document_list' }), own)).toBeUndefined();
        return leave;
      };
      await vi.waitFor(() => expect(pi.info.documents).toBe(true), { timeout: 10_000 });
      const present = `/${DOCUMENTS_VIEWER_COMMAND}`, absent = `${present} absent`;
      const first = page(), second = page();
      await vi.waitFor(() => expect(told).toEqual([present]), { timeout: 5000 });
      first();
      second();
      const back = page();
      await new Promise(resolve => setTimeout(resolve, 500));
      expect(told).toEqual([present]);
      back();
      await vi.waitFor(() => expect(told).toEqual([present, absent]), { timeout: 5000 });
      page();
      await vi.waitFor(() => expect(told).toEqual([present, absent, present]), { timeout: 5000 });
    } finally {
      await pi.end();
    }
  });

  it('answers nothing where Pi has no documents to show, as on the default bridge', async () => {
    session('old', [{ id: 'c1', paths: ['a.md'], opened: ['a.md'] }]);
    const { session: { socket } } = await start({ FAKE_NO_DOCUMENTS: '1' });
    const page = open(socket.protocols[0]);
    await page.opened;
    expect(await page.ask('document_list')).toMatchObject({ error: 'unavailable' });
    expect(await page.ask('document_read', { document: 'x' })).toMatchObject({ error: 'unavailable' });
    expect(page.received.some(said(`/${DOCUMENTS_VIEWER_COMMAND}`))).toBe(false);
  });
});
