import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { fileURLToPath } from 'node:url';
import { DocumentError, PiDocuments } from './pi-documents.js';

/** What the panel sees of the bridged Pi process. */
export interface PiSessionInfo {
  id: string;
  cwd: string;
  /** The agent workspace the panel picked as `cwd`. */
  location: PiLocation;
  /** Pi's own project-trust decision for `cwd`, once it reports it; Pi makes it from trust.json and its extensions. */
  trusted?: boolean;
  /** The MCP servers pi-mcp-adapter has configured and how each stands, once the adapter reports them. */
  mcpServers?: PiMcpServer[];
  /** The session file Pi records this conversation in, once Pi reports it; a later start resumes from it. */
  sessionFile?: string;
  /** Pi can show documents (`show_doc` of a pi-better-show whose contract this bridge reads), so a page may list and read them over its socket. */
  documents?: boolean;
  status: 'starting' | 'ready' | 'exited';
  /**
   * Where the web panel opens its WebSocket when the agent runs elsewhere (a hosted sandbox); absent, it uses
   * `/api/pi/ws` on the page's own host. `protocols` are the WebSocket subprotocols to offer.
   */
  socket?: { url: string; protocols?: string[]; };
  pid?: number;
  startedAt: string;
  exit?: { code: number | null; signal: string | null; stderr: string; };
  /** Why this server ended the session, when it did so on its own: its repository was hidden or removed from the workspace. */
  endedBecause?: 'repository-hidden';
}

/** An agent workspace: a folder of one repository of the workspace, empty for the repository root. */
export interface PiLocation {
  repository: string;
  folder: string;
}

export interface PiMcpServer {
  name: string;
  /** pi-mcp-adapter's runtime status: connected, cached, not-connected, needs-auth, failed, disabled or blocked. */
  status: string;
  toolCount: number;
  /** Why a project server is blocked (untrusted, approval required, denied). */
  blockedReason?: string;
}

/** A connected client: receives Pi's stdout records and bridge notices as JSON text. */
export interface PiSessionListener {
  send: (text: string) => void;
  close: () => void;
}

/**
 * Commands a client may forward to Pi; everything else on the RPC surface stays out of the browser's reach.
 * `bash` grants nothing Pi's own tools do not: the panel already drives a process that runs commands as this user.
 * Commands that name a path (switch_session, export_html) stay out, so the bridge alone picks the files Pi opens.
 */
const CLIENT_COMMANDS = new Set(['prompt', 'steer', 'follow_up', 'abort', 'clear_queue', 'new_session', 'get_state', 'get_messages', 'extension_ui_response', 'get_available_models', 'set_model', 'get_available_thinking_levels', 'set_thinking_level', 'get_commands', 'compact', 'set_session_name', 'get_session_stats', 'bash', 'abort_bash']);
/** The commands that run a shell, which a session started with `shell: false` refuses. */
const SHELL_COMMANDS = new Set(['bash', 'abort_bash']);
/** The commands that put words in front of Pi: the client that sent the latest of them is the one whose page answers Pi's note tools. */
const PROMPT_COMMANDS = new Set(['prompt', 'steer', 'follow_up']);
const DIALOG_METHODS = new Set(['select', 'confirm', 'input', 'editor']);
/** Fire-and-forget UI state keyed by extension; the latest of each is replayed to a client that attaches later. */
const STATE_KEYS: Record<string, string> = { setStatus: 'statusKey', setWidget: 'widgetKey' };
const READY_PROBE_ID = 'mygitnotes-bridge-ready';
/** Re-reads the session file after Pi starts a new conversation, which records into a new one. */
const STATE_PROBE_ID = 'mygitnotes-bridge-state';
/** The extension that reports Pi's project-trust decision, and the status key it reports it under (kept equal to its TRUST_STATUS_KEY). */
export const TRUST_EXTENSION = fileURLToPath(new URL('./pi-trust-extension.mjs', import.meta.url));
export const TRUST_STATUS_KEY = 'mygitnotes-project-trust';
/** The status key the same extension relays pi-mcp-adapter's server list under (kept equal to its MCP_STATUS_KEY). */
export const MCP_STATUS_KEY = 'mygitnotes-mcp-servers';
/** The status key the same extension relays pi-better-show's documents under, and the command that tells it a page shows them (kept equal to its constants). */
export const DOCUMENTS_STATUS_KEY = 'mygitnotes-documents';
export const DOCUMENTS_VIEWER_COMMAND = 'mygitnotes-documents-viewer';
const VIEWER_REQUEST_ID = 'mygitnotes-bridge-documents-viewer';
/** What a page asks about documents (see PiDocuments); the bridge answers the asking page alone, and Pi never sees it. */
const DOCUMENT_COMMANDS = new Set(['document_list', 'document_read', 'document_asset']);
/** Appended to Pi's system prompt: what the web chat can and cannot do, which Pi cannot tell from RPC mode alone. */
export const WEB_CHAT_PROMPT = ["You are running inside MyGitNotes' web chat panel, bridged to Pi in RPC mode. The user reads your replies in a browser and types into a chat box.", 'Interactive extension dialogs (ask_user choices, confirmations and text input) work there, and so do slash commands: extension commands, /skill:name and prompt templates, plus /reload, /compact, /name and /new.', 'The user can run a shell command from that chat box by typing `!command` (its output joins your context) or `!!command` (kept out of your context), as in the terminal. A tool that places a command in the editor (such as robot_hand placing `! command` in the prompt) fills that chat box for the user to send.', "A user message that arrives while you are working is the user's own interjection, typed in the same chat box and queued until your current tool calls finish; treat it as coming from the user and act on it.", "A message may begin with an <editor-context> block naming the file open in the user's editor, with the caret or selection; its path is relative to your working directory, or, when the block also has a `notebook` line, to that notebook's repository. The `cursor` or `selection` lines count in that `file`. A `compilation` line names the compilation (a .compilation.yml) the note is read in as a section of a book, or that is itself open as a lane or board: it is only the container. A line number or a request about the text means the `file`, never the compilation, unless the `file` is the compilation itself.", 'The panel draws pi-better-show blocks: fenced code blocks in your reply whose language is the kind. The user answers `options` (YAML list of `title`, `body`, `recommended: true`), `form` (YAML `questions:`, each with `label` and optional `choices`), `checklist` and `suggest` (YAML lists of texts) with a click, and the answer comes back as their next message; use these when you need a choice or several answers. Use `mermaid`, `table` (YAML `columns` and `rows`), `steps` (YAML list of `title`, `status`), `stats` (YAML list of `label`, `value`), `cards`, `diff`, `tree`, `mindmap` or a `> [!WARNING]` alert when a picture or a structure reads better than prose, and plain Markdown for everything else.'].join('\n');
/** The extension that gives Pi the web agent's note and agent-system tools, answered by the page through `callWebTool`, and loads the session workspace's agent system into its prompt. */
export const WEB_TOOLS_EXTENSION = fileURLToPath(new URL('./pi-web-tools-extension.mjs', import.meta.url));
/** Appended to the web chat prompt when the note tools edit the page's working changes. */
export const WEB_TOOLS_PROMPT = "Edit the workspace's notes only with the mygitnotes_* tools. They change the person's working changes in their browser and never commit: the person reviews and commits them, and a deleted note waits in their trash until then. Your files are not the notes: an <editor-context> block names the open note as `file` (repository-relative, such as notes/plan.md) and `notebook`; pass them as the path and notebookId of the tools. Its `compilation` line, when present, only names the compilation that note is read in; edit the compilation only when the person asks to change the compilation itself and it is also the `file`.\nYou may change only the note the person has open in their editor (the `file` of the latest <editor-context> block) and notes they have marked editable for you. You may also create a note that does not exist yet, with mygitnotes_write_note (a new path, or a template) in the notebook of one of those notes, and the note you create stays editable for you for the session. The page refuses mygitnotes_edit_note and mygitnotes_delete_note on any other note, mygitnotes_write_note on a note that already exists outside that list, and creating a note in any other notebook. Reading is not limited. When a change belongs in another note, or a call is refused, do not retry or work around it: write the proposed change as text in your reply (the note's path and the new text), and the person applies it or opens that note and allows you.\nThe agent system of your own workspace (its AGENTS.md and skills) is added to this prompt when the page can read it. Before you create or edit a note in a folder other than your workspace's, call mygitnotes_agent_system with the note's path (and notebookId) from the <editor-context> block, and follow the instructions and skills it returns; read a skill or reference file with mygitnotes_read_agent_file.";
const SESSION_HEADER_LIMIT = 64 * 1024;

/**
 * The session file a start may resume: an existing Pi session file inside the home directory whose header
 * records `cwd` as its folder. Anything else (gone, moved, another folder's) is not resumable, and Pi starts
 * a new conversation instead.
 */
export function resumableSession(file: unknown, cwd: string): string | undefined {
  if (typeof file !== 'string' || !path.isAbsolute(file) || !file.endsWith('.jsonl')) return undefined;
  try {
    const real = fs.realpathSync(file);
    const home = fs.realpathSync(os.homedir());
    if (!real.startsWith(`${home}${path.sep}`) || !fs.statSync(real).isFile()) return undefined;
    const handle = fs.openSync(real, 'r');
    const buffer = Buffer.alloc(SESSION_HEADER_LIMIT);
    const length = fs.readSync(handle, buffer, 0, SESSION_HEADER_LIMIT, 0);
    fs.closeSync(handle);
    const header = JSON.parse(buffer.subarray(0, length).toString('utf8').split('\n', 1)[0]) as { type?: unknown; cwd?: unknown; };
    return header.type === 'session' && typeof header.cwd === 'string' && fs.realpathSync(header.cwd) === cwd ? real : undefined;
  } catch {
    return undefined;
  }
}

/** How long a note tool waits for the page to answer. */
export const WEB_TOOL_TIMEOUT_MS = 30_000;
const STDERR_LIMIT = 8000;
const SHUTDOWN_GRACE_MS = 5000;
const KILL_GRACE_MS = 3000;
/** How long the last page that shows documents may be gone (a reload, a dropped socket) before Pi is told that none does. */
const VIEWER_GRACE_MS = 20_000;

export function piCommand(env: NodeJS.ProcessEnv = process.env): string {
  return env.MYGITNOTES_PI_COMMAND?.trim() || 'pi';
}

const isExecutable = (file: string) => {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
};

/** Whether `command` names an executable: a path to one, or a name found on PATH. */
export function commandAvailable(command: string, env: NodeJS.ProcessEnv = process.env): boolean {
  if (command.includes('/')) return isExecutable(command);
  return (env.PATH ?? '').split(path.delimiter).filter(Boolean).some(dir => isExecutable(path.join(dir, command)));
}

/** Splits a byte stream into JSONL records on LF only; Node's readline would also split on U+2028/U+2029 inside JSON strings. */
export function jsonlSplitter(onRecord: (line: string) => void) {
  const decoder = new StringDecoder('utf8');
  let pending = '';
  return (chunk: Buffer) => {
    pending += decoder.write(chunk);
    let newline = pending.indexOf('\n');
    while (newline >= 0) {
      const line = pending.slice(0, newline).replace(/\r$/, '');
      pending = pending.slice(newline + 1);
      if (line.trim()) onRecord(line);
      newline = pending.indexOf('\n');
    }
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Reads the relayed server list, keeping only well-formed entries; anything unreadable reports no list. */
function parseMcpServers(text: unknown): PiMcpServer[] | undefined {
  let value: unknown;
  try {
    value = typeof text === 'string' ? JSON.parse(text) : undefined;
  } catch {
    return undefined;
  }
  if (!Array.isArray(value)) return undefined;
  return value.flatMap(entry => isRecord(entry) && typeof entry.name === 'string' && typeof entry.status === 'string' ? [{ name: entry.name, status: entry.status, toolCount: typeof entry.toolCount === 'number' ? entry.toolCount : 0, ...(typeof entry.blockedReason === 'string' ? { blockedReason: entry.blockedReason } : {}) }] : []);
}

/** A note tool call the page refused or could not answer; its message is the agent's to read. */
export class WebToolError extends Error {
  constructor(message: string, readonly status = 409) {
    super(message);
  }
}

interface PendingWebTool {
  listener: PiSessionListener;
  resolve: (result: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

/** `env` without the bridge's own settings (`MYGITNOTES_BRIDGE_SECRET` and the rest), which Pi and what it runs have no use for. */
const withoutBridgeSettings = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(env).filter(([name]) => !name.startsWith('MYGITNOTES_BRIDGE_')));

/** One `pi --mode rpc` process. It outlives the sockets attached to it and ends only through `end()` or its own exit. */
export class PiSession {
  readonly info: PiSessionInfo;
  /** The bearer token Pi's note tools present; absent when the session has none. */
  private readonly webToolToken: string | undefined;
  private readonly webToolCalls = new Map<string, PendingWebTool>();
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly listeners = new Set<PiSessionListener>();
  /** Dialog requests still waiting for an answer, replayed to a client that attaches later. */
  private readonly openDialogs = new Map<string, string>();
  private readonly uiState = new Map<string, string>();
  /** Pi's latest pending steering and follow-up queue, replayed to a client that attaches while messages wait. */
  private queue: string | undefined;
  /** The client that sent the latest prompt, steer or follow-up; it holds the panel the person is typing into. */
  private prompter: PiSessionListener | undefined;
  private readonly exited: Promise<void>;
  private stderr = '';
  private readonly documents: PiDocuments;
  /** The attached pages that show documents. */
  private readonly viewers = new Set<PiSessionListener>();
  /** Whether Pi was told that a page shows its documents, which each new runtime of its extensions is told again. */
  private documentsShown = false;
  private viewersGone: ReturnType<typeof setTimeout> | undefined;
  private readonly viewerGraceMs: number;

  /** Whether a client may run shell commands through `bash`; a session in a hosted sandbox refuses them. */
  private readonly shell: boolean;

  /** `resume` names a session file to continue; without it Pi starts a new conversation. */
  /**
   * `webTools.url` is where Pi's note tools reach the bridge (see `callWebTool`); with it, Pi edits notes through
   * the page that holds the panel instead of its own file tools.
   * `piArgs` are appended to Pi's arguments and `env` to its environment; `fixedArgs` come after `piArgs`, so an option
   * the host must keep (a later `--tools` replaces an earlier one) wins over anything the person put in `piArgs`.
   * Pi never inherits the bridge's own `MYGITNOTES_BRIDGE_*` settings, which hold its secret. `shell: false` refuses `bash` from clients.
   */
  constructor({ cwd, location, resume, command = piCommand(), onExit, webTools, piArgs = [], fixedArgs = [], env: extraEnv = {}, shell = true, viewerGraceMs = VIEWER_GRACE_MS }: { cwd: string; location: PiLocation; resume?: string; command?: string; onExit?: (session: PiSession) => void; webTools?: { url: string; }; piArgs?: string[]; fixedArgs?: string[]; env?: Record<string, string>; shell?: boolean; viewerGraceMs?: number; }) {
    this.shell = shell;
    this.viewerGraceMs = viewerGraceMs;
    this.info = { id: randomUUID(), cwd, location, status: 'starting', startedAt: new Date().toISOString() };
    this.documents = new PiDocuments(cwd, () => this.info.sessionFile);
    this.webToolToken = webTools ? randomBytes(32).toString('base64url') : undefined;
    const prompt = webTools ? `${WEB_CHAT_PROMPT}\n${WEB_TOOLS_PROMPT}` : WEB_CHAT_PROMPT;
    // No --approve: project trust stays Pi's decision, as it is in the user's terminal.
    const args = ['--mode', 'rpc', '--extension', TRUST_EXTENSION, ...webTools ? ['--extension', WEB_TOOLS_EXTENSION] : [], '--append-system-prompt', prompt, ...resume ? ['--session', resume] : [], ...piArgs, ...fixedArgs];
    const env = { ...withoutBridgeSettings(process.env), ...extraEnv, ...webTools ? { MYGITNOTES_WEB_TOOLS_URL: webTools.url, MYGITNOTES_WEB_TOOLS_TOKEN: this.webToolToken, MYGITNOTES_AGENT_REPOSITORY: location.repository, MYGITNOTES_AGENT_FOLDER: location.folder } : {} };
    this.child = spawn(command, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
    this.info.pid = this.child.pid;
    this.child.stdout.on('data', jsonlSplitter(line => this.receive(line)));
    this.child.stderr.on('data', (chunk: Buffer) => {
      this.stderr = (this.stderr + chunk.toString('utf8')).slice(-STDERR_LIMIT);
    });
    // A failed spawn emits 'error' and may never emit 'exit'; either one settles the session.
    this.exited = new Promise(resolve => {
      const settle = (code: number | null, signal: string | null, failure?: Error) => {
        if (this.info.status === 'exited') return;
        this.info.status = 'exited';
        this.info.exit = { code, signal, stderr: failure ? `${failure.message}\n${this.stderr}`.trim() : this.stderr };
        this.openDialogs.clear();
        this.prompter = undefined;
        clearTimeout(this.viewersGone);
        for (const [id, call] of this.webToolCalls) this.settleWebTool(id, () => call.reject(new WebToolError('The Pi session has ended.')));
        this.broadcastStatus();
        for (const listener of this.listeners) listener.close();
        this.listeners.clear();
        onExit?.(this);
        resolve();
      };
      this.child.once('exit', (code, signal) => settle(code, signal));
      this.child.once('error', error => settle(null, null, error));
    });
    this.child.stdin.on('error', () => {});
    this.write({ id: READY_PROBE_ID, type: 'get_state' });
  }

  get alive(): boolean {
    return this.info.status !== 'exited';
  }

  attach(listener: PiSessionListener): () => void {
    listener.send(JSON.stringify({ type: 'bridge_status', session: this.info }));
    for (const request of this.openDialogs.values()) listener.send(request);
    for (const record of this.uiState.values()) listener.send(record);
    // An empty queue is said too: a page that comes back may still show messages Pi has read since.
    listener.send(this.queue ?? JSON.stringify({ type: 'queue_update', steering: [], followUp: [] }));
    if (!this.alive) {
      listener.close();
      return () => {};
    }
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
      if (this.prompter === listener) this.prompter = undefined;
      if (this.viewers.delete(listener) && !this.viewers.size && this.alive) this.viewersGone = setTimeout(() => this.tellViewer(false), this.viewerGraceMs).unref();
      for (const [id, call] of this.webToolCalls) if (call.listener === listener) this.settleWebTool(id, () => call.reject(new WebToolError('The page holding the agent panel closed before it answered. Ask the person to keep MyGitNotes open.')));
    };
  }

  /** Whether `token` is the one this session's note tools were given. */
  acceptsWebToolToken(token: string | undefined): boolean {
    if (!this.webToolToken || !token) return false;
    const expected = Buffer.from(this.webToolToken), given = Buffer.from(token);
    return expected.length === given.length && timingSafeEqual(expected, given);
  }

  /**
   * Asks a page to run a note tool, and resolves with its answer: the page that sent the latest prompt, steer or
   * follow-up, since its person is the one whose editor and permissions the tool applies to; while that page is not
   * attached (it left, or nothing was sent yet), the page that attached last.
   * Fails without a page, when the page leaves first, and after WEB_TOOL_TIMEOUT_MS.
   */
  callWebTool(tool: string, args: unknown, timeoutMs = WEB_TOOL_TIMEOUT_MS): Promise<unknown> {
    const listener = this.prompter && this.listeners.has(this.prompter) ? this.prompter : [...this.listeners].at(-1);
    if (!listener) return Promise.reject(new WebToolError('Open MyGitNotes in a browser to let the agent edit notes.', 503));
    const id = randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.settleWebTool(id, () => reject(new WebToolError('The page did not answer the note tool in time.', 504))), timeoutMs);
      this.webToolCalls.set(id, { listener, resolve, reject, timer });
      listener.send(JSON.stringify({ type: 'web_tool_request', id, tool, arguments: args }));
    });
  }

  private settleWebTool(id: string, settle: () => void) {
    const call = this.webToolCalls.get(id);
    if (!call) return;
    this.webToolCalls.delete(id);
    clearTimeout(call.timer);
    settle();
  }

  /** Forwards one frame sent by the attached client `from`; returns an error message when the frame is not an allowed command. */
  forward(text: string, from: PiSessionListener): string | undefined {
    let command: unknown;
    try {
      command = JSON.parse(text);
    } catch {
      return 'Commands must be JSON objects.';
    }
    // A page's answer to a note tool goes to the call waiting for it, never to Pi; a late or unknown one is dropped.
    if (isRecord(command) && command.type === 'web_tool_response' && typeof command.id === 'string') {
      const call = this.webToolCalls.get(command.id);
      if (call) this.settleWebTool(command.id, () => typeof command.error === 'string' ? call.reject(new WebToolError(command.error)) : call.resolve(command.result));
      return undefined;
    }
    if (isRecord(command) && DOCUMENT_COMMANDS.has(String(command.type))) {
      if (typeof command.id !== 'string') return 'A document request needs an id.';
      void this.answerDocuments(command, command.id, from);
      return undefined;
    }
    if (!isRecord(command) || typeof command.type !== 'string' || !CLIENT_COMMANDS.has(command.type) || (!this.shell && SHELL_COMMANDS.has(command.type))) return 'Command is not allowed.';
    if (!this.alive) return 'The Pi session has ended.';
    if (command.type === 'extension_ui_response' && typeof command.id === 'string' && this.openDialogs.delete(command.id)) {
      this.broadcast(JSON.stringify({ type: 'bridge_ui_resolved', id: command.id }));
    }
    if (PROMPT_COMMANDS.has(command.type) && this.listeners.has(from)) this.prompter = from;
    this.write(command);
    return undefined;
  }

  /** Answers one page's document request with `document_response`: a `result`, or an `error` naming the problem. */
  private async answerDocuments(command: Record<string, unknown>, id: string, from: PiSessionListener) {
    const answer = (body: { result: unknown; } | { error: string; }) => {
      if (this.listeners.has(from)) from.send(JSON.stringify({ type: 'document_response', id, ...body }));
    };
    if (!this.alive) return answer({ error: 'unavailable' });
    try {
      if (command.type === 'document_read') return answer({ result: await this.documents.read(command.document, command.rev) });
      if (command.type === 'document_asset') return answer({ result: await this.documents.asset(command.document, command.path) });
      if (!this.documents.available) throw new DocumentError('unavailable');
      if (this.listeners.has(from)) {
        this.viewers.add(from);
        clearTimeout(this.viewersGone);
        if (!this.documentsShown) this.tellViewer(true);
      }
      answer({ result: { documents: await this.documents.list() } });
    } catch (error) {
      answer({ error: error instanceof DocumentError ? error.problem : 'refused' });
    }
  }

  /** Tells Pi whether a page shows its documents; while none does, pi-better-show opens them in a browser tab on its own computer. */
  private tellViewer(present: boolean) {
    this.documentsShown = present;
    this.write({ id: VIEWER_REQUEST_ID, type: 'prompt', message: `/${DOCUMENTS_VIEWER_COMMAND}${present ? '' : ' absent'}` });
  }

  /** Closes stdin for Pi's orderly shutdown, then escalates to signals if it lingers; `reason` tells clients why. */
  async end(reason?: PiSessionInfo['endedBecause']): Promise<void> {
    if (this.alive) {
      if (reason) this.info.endedBecause = reason;
      this.child.stdin.end();
      const term = setTimeout(() => this.child.kill('SIGTERM'), SHUTDOWN_GRACE_MS);
      const kill = setTimeout(() => this.child.kill('SIGKILL'), SHUTDOWN_GRACE_MS + KILL_GRACE_MS);
      await this.exited;
      clearTimeout(term);
      clearTimeout(kill);
    }
  }

  private write(command: Record<string, unknown>) {
    if (this.child.stdin.writable) this.child.stdin.write(`${JSON.stringify(command)}\n`);
  }

  private receive(line: string) {
    let record: unknown;
    try {
      record = JSON.parse(line);
    } catch {
      return;
    }
    if (!isRecord(record)) return;
    if (record.type === 'response' && record.command === 'get_state') this.noteSessionFile(record.data);
    if (record.type === 'response' && (record.id === READY_PROBE_ID || record.id === STATE_PROBE_ID)) {
      if (this.info.status === 'starting') {
        this.info.status = 'ready';
        this.broadcastStatus();
      }
      return;
    }
    if (record.type === 'response' && record.id === VIEWER_REQUEST_ID) return;
    if (record.type === 'response' && record.command === 'get_commands' && isRecord(record.data) && Array.isArray(record.data.commands)) {
      // The bridge's own command is not one for the person's menu.
      this.broadcast(JSON.stringify({ ...record, data: { ...record.data, commands: record.data.commands.filter(entry => !isRecord(entry) || entry.name !== DOCUMENTS_VIEWER_COMMAND) } }));
      return;
    }
    if (record.type === 'queue_update') this.queue = (Array.isArray(record.steering) && record.steering.length) || (Array.isArray(record.followUp) && record.followUp.length) ? line : undefined;
    if (record.type === 'response' && record.command === 'new_session' && record.success === true) this.write({ id: STATE_PROBE_ID, type: 'get_state' });
    if (record.type === 'extension_ui_request' && typeof record.id === 'string' && DIALOG_METHODS.has(String(record.method))) {
      const id = record.id;
      this.openDialogs.set(id, line);
      // Pi resolves a timed dialog itself; drop it so a later client is not shown a stale question.
      if (typeof record.timeout === 'number') setTimeout(() => this.openDialogs.delete(id), record.timeout).unref();
    }
    if (record.type === 'extension_ui_request' && record.method === 'setStatus' && record.statusKey === TRUST_STATUS_KEY) {
      this.info.trusted = record.statusText === 'trusted';
      this.broadcastStatus();
      return;
    }
    if (record.type === 'extension_ui_request' && record.method === 'setStatus' && record.statusKey === MCP_STATUS_KEY) {
      this.info.mcpServers = parseMcpServers(record.statusText);
      this.broadcastStatus();
      return;
    }
    if (record.type === 'extension_ui_request' && record.method === 'setStatus' && record.statusKey === DOCUMENTS_STATUS_KEY) {
      const restarted = this.documents.relay(record.statusText);
      if (Boolean(this.info.documents) !== this.documents.available) {
        this.info.documents = this.documents.available;
        this.broadcastStatus();
      }
      // A page attached before /reload or a new conversation still shows the documents, which the new runtime has not heard.
      if (restarted && this.documentsShown && this.documents.available) this.tellViewer(true);
      if (this.documents.available) this.broadcast(JSON.stringify({ type: 'documents_changed' }));
      return;
    }
    const stateKey = record.type === 'extension_ui_request' ? STATE_KEYS[String(record.method)] : undefined;
    if (stateKey && typeof record[stateKey] === 'string') {
      const key = `${String(record.method)}:${record[stateKey]}`;
      // A record without a value clears that key, so nothing is replayed for it.
      if (record.statusText === undefined && record.widgetLines === undefined) this.uiState.delete(key);
      else this.uiState.set(key, line);
    }
    const documentsChanged = this.documents.observe(record);
    this.broadcast(line);
    if (documentsChanged) this.broadcast(JSON.stringify({ type: 'documents_changed' }));
  }

  private noteSessionFile(data: unknown) {
    const file = isRecord(data) && typeof data.sessionFile === 'string' ? data.sessionFile : undefined;
    if (!file || file === this.info.sessionFile) return;
    this.info.sessionFile = file;
    if (this.info.status !== 'starting') this.broadcastStatus();
  }

  private broadcastStatus() {
    this.broadcast(JSON.stringify({ type: 'bridge_status', session: this.info }));
  }

  private broadcast(text: string) {
    for (const listener of this.listeners) listener.send(text);
  }
}
