import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, responseError } from '../api.js';
import type { NotebookConfig } from '../types.js';
import type { RepositoryStatus } from '@mygitnotes/core/repository';
import { fetchAgentWorkspaces } from '../api.js';
import type { AgentWorkspace } from '../agent-workspaces.js';
import { FEATURE_IDS, useFeatureGate } from '../web-features.js';
import { frameBytes, imagesWithinLimits, MAX_FRAME_BYTES, type PiImage } from './attachments.js';
import type { CaretStore } from './caret-store.js';
import { type ScopedNote, scopedNoteKey, type WriteScope } from './write-scope.js';
import { commandsFromResponse, commandWithFocus, isSkillCommand, parseComposerInput, type PiCommand } from './commands.js';
import { type BlockAnswer, splitBlockAnswer, withBlockAnswer } from './block-answers.js';
import { documentDrafts } from './document-drafts.js';
import { type DocumentFeedback, splitDocumentFeedback, withDocumentFeedback } from './document-feedback.js';
import { SentImages } from './sent-images.js';
import { activityOf } from './tools.js';
import { type AgentDialog, type AgentFocus, applyRecord, type AttachedFile, emptyTranscript, queuedText, rebuiltTranscript, reopenAnswers, startAnswer, startShell, takeFiles, transcriptFromMessages, type TranscriptState, withFiles, withFocus } from './transcript.js';

/** Where Pi runs: an agent workspace, a folder of one repository (`folder` empty for its root). */
export interface PiLocation {
  repository: string;
  folder: string;
}

export interface PiMcpServer {
  name: string;
  /** connected, cached, not-connected, needs-auth, failed, disabled or blocked. */
  status: string;
  toolCount: number;
  blockedReason?: string;
}

export interface PiSessionInfo {
  id: string;
  cwd: string;
  location: PiLocation;
  /** Pi's own project-trust decision for `cwd`, once it reports it. */
  trusted?: boolean;
  /** The MCP servers pi-mcp-adapter has configured and how each stands, once it reports them. */
  mcpServers?: PiMcpServer[];
  /** Pi can show documents, which the page lists and reads over the socket (see `askDocuments`); absent from a bridge or a Pi that cannot. */
  documents?: boolean;
  /** The session file Pi records this conversation in, once Pi reports it. */
  sessionFile?: string;
  status: 'starting' | 'ready' | 'exited';
  /** Where to open the WebSocket when the agent runs elsewhere; absent, the panel uses `/api/pi/ws` on the page's host. */
  socket?: { url: string; protocols?: string[]; };
  pid?: number;
  startedAt: string;
  exit?: { code: number | null; signal: string | null; stderr: string; };
  /** Why the server ended the session on its own: its repository was hidden or removed from the workspace. */
  endedBecause?: 'repository-hidden';
}

/** The WebSocket the panel opens for a session: the agent's own socket when it names one, else the page's host. */
export function agentSocketTarget(info: Pick<PiSessionInfo, 'socket'> | null | undefined, page: Pick<Location, 'protocol' | 'host'> = location): { url: string; protocols?: string[]; } {
  return info?.socket ?? { url: `${page.protocol === 'https:' ? 'wss' : 'ws'}://${page.host}/api/pi/ws` };
}

/**
 * The file the agent panel can name to Pi: the note in the zoomed editor or the active Focus pane, the section of a
 * book being read (with the compilation apart), or a compilation pane's file. Only a note editor has a caret, so only
 * it can send a line.
 */
export interface AgentTarget {
  notebookId: string;
  /** Repository-relative; the panel resolves it to the absolute path Pi reads. */
  path: string;
  caret?: CaretStore;
  /** The editor body the caret offset counts in, read when the caret moves. */
  content?: () => string;
  /** Frontmatter lines above the body, so the line Pi is told matches the file. */
  lineNumberOffset?: number;
  /** Puts the cursor back in this editor where its caret was. */
  focusEditor?: () => void;
  /** The repository-relative compilation (same notebook) this note is read in as a book's section, or that this target is itself. */
  compilation?: string;
  /**
   * How it stands against other targets: a zoom or Focus pane editor (`editor`, the default) covers a book section a
   * compilation names (`section`), which covers the compilation itself (`container`); among equals the latest wins.
   */
  rank?: 'editor' | 'section' | 'container';
}

const RANKS = { container: 0, section: 1, editor: 2 } as const;

/** The target named to the agent among those published: the highest rank, the latest among equals. */
export function namedTarget(targets: readonly AgentTarget[]): AgentTarget | null {
  let named: AgentTarget | null = null;
  for (const target of targets) if (!named || RANKS[target.rank ?? 'editor'] >= RANKS[named.rank ?? 'editor']) named = target;
  return named;
}

/**
 * Runs one of the agent's note tools on this page and answers its result; a thrown error is the agent's to read.
 * `scope` is what the agent may change at the moment the call arrives (see `WriteScope`); reads ignore it. `keep` adds a
 * note the call created to the notes kept editable for this session in this tab, so the agent may go on changing it.
 */
export type WebToolHandler = (tool: string, args: Record<string, unknown>, scope: WriteScope, keep?: (note: ScopedNote, on?: boolean) => void) => Promise<unknown>;

/** A model Pi has credentials for; `value` is `provider/id`, the key the panel selects it by. */
export interface PiModelOption {
  value: string;
  label: string;
  /** The model's own name without its provider, for the message box's narrow model button; the label when absent. */
  name?: string;
}

/** The session's model and thinking level, and what Pi offers to switch them to. */
export interface PiModelState {
  model?: string;
  thinking?: string;
  models: PiModelOption[];
  /** Whether Pi has answered with its models; an empty list it answered means it has no model it can call. */
  loaded?: boolean;
  /** The thinking levels the current model supports. */
  levels: string[];
  /** Whether the current model declares image input, which is what the message box offers images for. */
  images?: boolean;
}

const emptyModelState: PiModelState = { models: [], levels: [] };

type PiModel = { provider: string; id: string; name?: string; input?: unknown; };
const readsImages = (model: PiModel | undefined) => Array.isArray(model?.input) && model.input.includes('image');
const modelKey = (model: PiModel) => `${model.provider}/${model.id}`;

/**
 * Folds Pi's answers to the model commands into the model state. Answers reach every client attached to the
 * session, whichever asked, so a switch made in one tab shows in all of them.
 */
export function applyModelResponse(state: PiModelState, record: Record<string, unknown>): PiModelState {
  if (record.type !== 'response' || record.success !== true) return state;
  const data = (record.data ?? {}) as { model?: PiModel; thinkingLevel?: string; models?: PiModel[]; levels?: string[]; };
  switch (record.command) {
    case 'get_state':
      return { ...state, model: data.model ? modelKey(data.model) : undefined, thinking: data.thinkingLevel, images: readsImages(data.model) };
    case 'get_available_models':
      return { ...state, loaded: true, models: (data.models ?? []).map(model => ({ value: modelKey(model), label: `${model.name || model.id} (${model.provider})`, name: model.name || model.id })) };
    case 'get_available_thinking_levels':
      return { ...state, levels: data.levels ?? [] };
    case 'set_model': {
      // Unlike get_state, set_model answers with the model object itself.
      const model = record.data as PiModel | undefined;
      return model?.provider && model.id ? { ...state, model: modelKey(model), images: readsImages(model) } : state;
    }
    default:
      return state;
  }
}

export type DialogAnswer = { value: string; } | { confirmed: boolean; } | { cancelled: true; };

/** How full the model's context window is, as `get_session_stats` reports it; `tokens` and `percent` are unknown right after compaction. */
export interface PiContextUsage {
  tokens: number | null;
  contextWindow: number;
  percent: number | null;
}

/** Text for the message box: an extension's (`set_editor_text`), or a message that comes back unsent. `serial` tells a repeat of the same text apart. */
export interface PiEditorText {
  text: string;
  serial: number;
  /** The images that went with a held or queued message, which return to the message box with its text. */
  images?: PiImage[];
  /** The files that went with a held or queued message, which return with it too. */
  files?: AttachedFile[];
  /** Goes above what the message box holds instead of replacing it, as messages taken back out of the queue do. */
  above?: boolean;
}

function contextUsageOf(data: unknown): PiContextUsage | undefined {
  const usage = typeof data === 'object' && data !== null ? (data as { contextUsage?: Record<string, unknown>; }).contextUsage : undefined;
  if (!usage || typeof usage.contextWindow !== 'number') return undefined;
  return { contextWindow: usage.contextWindow, tokens: typeof usage.tokens === 'number' ? usage.tokens : null, percent: typeof usage.percent === 'number' ? usage.percent : null };
}

export interface PiAgentValue {
  /** Only a local workspace served from this computer, with Pi installed on it, bridges to Pi. */
  available: boolean;
  /** The server has not yet answered whether it offers an agent here; `available` is false until it does, though the answer may be yes. */
  availabilityPending?: boolean;
  session: PiSessionInfo | null;
  /** What the panel can name to Pi right now; null on the notebook list or an empty pane. */
  target: AgentTarget | null;
  /** Notes the person has kept editable for the agent beyond the open one, and the notes the agent created through the page in this session; empty unless the agent edits notes through the page. */
  editable: ScopedNote[];
  /** Keeps `note` editable for the agent (or stops), so it may change it after the person opens another note. */
  setEditable: (note: ScopedNote, on: boolean) => void;
  notebooks: NotebookConfig[];
  repositories: Pick<RepositoryStatus, 'id' | 'repository' | 'notebooks' | 'title'>[];
  /** The default repository, whose root workspace Pi starts in by default. */
  defaultRepository: string;
  /** The agent workspaces Pi may run in, once `loadWorkspaces` has listed them. */
  workspaces: AgentWorkspace[];
  loadWorkspaces: () => Promise<void>;
  connected: boolean;
  /**
   * The live session's history has arrived, so the panel can show the conversation and take messages. It stays true
   * while the socket reconnects to the same session, and turns false only for another session.
   */
  historyLoaded: boolean;
  transcript: TranscriptState;
  error: string;
  /** Pi is being started (a hosted sandbox takes seconds to resume, half a minute the first time). */
  starting: boolean;
  start: () => Promise<void>;
  /**
   * The person is about to use the agent, as by pressing Cmd+' (Ctrl+` outside macOS): starts Pi when no session runs, none is
   * starting and none ended on its own, so nobody pays for a hosted sandbox they only looked at, and one stopped
   * for idling comes back on the next use.
   */
  wake: () => void;
  /**
   * Sends what the message box holds, read as Pi's terminal editor reads it (see parseComposerInput); returns false
   * when it is not complete enough to send, such as /name without a name, or Pi is not connected. `images` go with a
   * message or a command Pi expands, and `files` (appended to the text, see withFiles) with a message or a skill; a shell
   * run or built-in takes none.
   */
  send: (text: string, focus?: AgentFocus, images?: readonly PiImage[], files?: readonly AttachedFile[]) => boolean;
  /** A message sent before Pi was ready, which goes once Pi connects; if Pi fails to start it returns to the message box. */
  held: string | null;
  /** The slash commands Pi offers, as of the last `loadCommands`; the built-ins are the panel's to add. */
  commands: PiCommand[];
  /** Asks Pi for its commands again, as a /reload may have changed them. */
  loadCommands: () => void;
  contextUsage?: PiContextUsage;
  /** Text an extension placed in the message box, until the panel takes it. */
  editorText: PiEditorText | null;
  /** Marks `text` as placed in the message box, so a panel opened later does not place it again. */
  takeEditorText: (text: PiEditorText) => void;
  /** Stops the run after taking back the messages still queued, as Esc does in Pi's terminal; they return through `editorText`. */
  abort: () => void;
  /** Takes back every message still queued, for the person to change, while the run goes on; they return through `editorText`, so none is lost when the panel closes meanwhile. */
  takeBack: () => void;
  /** Sends an answer to a block of a reply, `text` being what Pi reads. Returns why it could not go, or nothing once it is on the socket. */
  answerBlock: (answer: BlockAnswer, text: string) => 'offline' | 'too-large' | undefined;
  /** Sends the person's comments on a document as one message; resolves with why it did not go, or nothing once Pi has it. Across a dropped socket it waits for the conversation to say. */
  sendFeedback: (feedback: DocumentFeedback) => Promise<string | undefined>;
  /** Asks the bridge about the documents Pi showed; it answers this page alone. Rejects with the problem's name. */
  askDocuments: (type: 'document_list' | 'document_read' | 'document_asset', body?: Record<string, unknown>) => Promise<unknown>;
  /** Changes when Pi showed a document or may have changed one. */
  documentsRevision: number;
  /** When Pi's present activity (see `activityOf`) began, as this page saw it. */
  activitySince?: number;
  answer: (dialog: AgentDialog, answer: DialogAnswer) => void;
  newConversation: () => void;
  end: () => Promise<void>;
  modelState: PiModelState;
  /** Starts Pi afresh to read its models again, as after the person added a provider key, which Pi reads only when it starts. */
  checkModels: () => void;
  /** Switches this session's model (`provider/id`); the thinking level follows what the model supports. */
  setModel: (value: string) => void;
  setThinking: (level: string) => void;
  /** Restarts Pi in another agent workspace; the current conversation ends with the old process. */
  switchWorkspace: (location: PiLocation) => Promise<void>;
  /** The absolute file of a note on the machine Pi runs on; it rejects without asking the server while `noteTools` is set, as no file exists to name. */
  locate: (path: string, notebookId: string) => Promise<string>;
  /** Pi reaches the notes through the page's note tools, not as files, so the panel names a note by its repository-relative path and notebook instead of locating a file. */
  noteTools: boolean;
}

const LOCATION_KEY = 'mygitnotes.piAgent.location';
/** The conversation to resume when Pi next starts, as the server restarting otherwise loses it; per browser, not per page. */
const SESSION_FILE_KEY = 'mygitnotes.piAgent.sessionFile';
/** Responses that only feed the model state; get_state also carries whether Pi is mid-run. */
const MODEL_COMMANDS = new Set(['get_state', 'get_available_models', 'get_available_thinking_levels', 'set_model', 'set_thinking_level']);
const RECONNECT_MS = 1500;

const HELD_TOO_LARGE = 'The held messages are too large to send in one go, so they were put back in the message box.';
const HELD_TOO_LARGE_TO_ADD = 'This message and the held ones together are too large to send at once. Wait for Pi to connect, then send it on its own.';
/** A message as Pi gets it. One typed to begin as a block answer does starts on a line of its own, so nothing takes it for one. */
function typedMessage(text: string, focus: AgentFocus | undefined, files: readonly AttachedFile[]): string {
  const message = withFocus(withFiles(text, files), focus);
  return splitBlockAnswer(message).answer ? `\n${message}` : message;
}
/** The `images` field of a `prompt` (and so of the `steer` it becomes while Pi works); absent when there are none, as Pi expects. */
const promptImages = (images: readonly PiImage[]) => images.length ? { images } : {};

/** The workspace the user last switched to; the server refuses it once it is no longer a workspace. */
function savedLocation(): PiLocation | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(LOCATION_KEY) || 'null') as Partial<PiLocation> | null;
    return typeof saved?.repository === 'string' && typeof saved.folder === 'string' ? { repository: saved.repository, folder: saved.folder } : undefined;
  } catch {
    return undefined;
  }
}

function remember(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch { /* Not remembering only costs the next start its default. */ }
}

/** The workspace the next start uses: the one last used, else the default repository's root. */
export const nextStartLocation = (defaultRepository: string): PiLocation => savedLocation() ?? { repository: defaultRepository, folder: '' };

/** Whether starting Pi picks up an earlier conversation. */
export const resumesConversation = (): boolean => savedSessionFile() !== undefined;

function savedSessionFile(): string | undefined {
  try {
    return localStorage.getItem(SESSION_FILE_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

async function sessionRequest(method: 'GET' | 'POST' | 'PUT' | 'DELETE', body?: unknown): Promise<{ session: PiSessionInfo | null; piAvailable?: boolean; }> {
  const init: RequestInit = body === undefined ? { method } : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
  const res = await fetch('/api/pi/session', init);
  if (!res.ok) throw await responseError(res, 'The Pi session request failed');
  return res.json();
}

export const PiAgentContext = createContext<PiAgentValue | null>(null);
/** Kept apart from the session value so publishing a target never re-renders on every transcript change. */
const PiAgentTargetContext = createContext<((target: AgentTarget) => () => void) | null>(null);

/**
 * Names `target` to the agent panel while `active`. The most recently activated editor or pane of the highest rank wins
 * (see `AgentTarget.rank`); when it leaves, the one it covered (a Focus pane under a zoomed note) is named again.
 */
export function usePublishAgentTarget(target: AgentTarget | null, active: boolean) {
  const register = useContext(PiAgentTargetContext);
  useEffect(() => (register && active && target ? register(target) : undefined), [register, target, active]);
}

export function usePiAgent(): PiAgentValue {
  const value = useContext(PiAgentContext);
  if (!value) throw new Error('usePiAgent must be used within a PiAgentProvider');
  return value;
}

/** Whether the agent panel can be offered; false outside a PiAgentProvider, as in isolated component tests. */
export function usePiAgentAvailable(): boolean {
  return useContext(PiAgentContext)?.available ?? false;
}

/**
 * Whether the dock is offered: `pending` until the server answers the session probe, so a surface that offers the Agents
 * page where the dock is absent waits for the answer instead of showing it for the length of a slow round trip.
 */
export function usePiAgentOffer(): 'offered' | 'pending' | 'none' {
  const agent = useContext(PiAgentContext);
  if (agent?.available) return 'offered';
  return agent?.availabilityPending ? 'pending' : 'none';
}

/**
 * Starts the workspace's Pi process when the person first reaches for the agent (see `wake`), and keeps it across
 * panel and page changes until the user ends it or, hosted, its sandbox stops for idling. It starts
 * in the agent workspace the user last switched to, else at the root of the default repository, and resumes the
 * conversation it last had while that is still valid there.
 */
export function PiAgentProvider({ enabled, defaultRepository, notebooks, repositories, webTools, children }: { enabled: boolean; defaultRepository: string; notebooks: NotebookConfig[]; repositories: Pick<RepositoryStatus, 'id' | 'repository' | 'notebooks' | 'title'>[]; /** Answers the agent's note tools, for a remote workspace whose notes this page holds as working changes. */ webTools?: WebToolHandler; children: ReactNode; }) {
  const noteTools = Boolean(webTools);
  const webToolsRef = useRef(webTools);
  useEffect(() => {
    webToolsRef.current = webTools;
  }, [webTools]);
  const agentGate = useFeatureGate(FEATURE_IDS.agent);
  const [session, setSession] = useState<PiSessionInfo | null>(null);
  const [piAvailable, setPiAvailable] = useState(false);
  /** Whether the session probe has answered, either way, since the agent was last enabled. */
  const [probed, setProbed] = useState(false);
  // Turned off, the agent is asked again, and waited for, once it is turned back on.
  if (!enabled && probed) setProbed(false);
  const [target, setTarget] = useState<AgentTarget | null>(null);
  const targets = useRef<AgentTarget[]>([]);
  const registerTarget = useCallback((next: AgentTarget) => {
    targets.current = [...targets.current, next];
    setTarget(namedTarget(targets.current));
    return () => {
      targets.current = targets.current.filter(candidate => candidate !== next);
      setTarget(namedTarget(targets.current));
    };
  }, []);
  const [connected, setConnected] = useState(false);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [transcript, setTranscript] = useState<TranscriptState>(emptyTranscript);
  const [error, setError] = useState('');
  const [modelState, setModelState] = useState<PiModelState>(emptyModelState);
  const [commands, setCommands] = useState<PiCommand[]>([]);
  const [contextUsage, setContextUsage] = useState<PiContextUsage>();
  const [workspaces, setWorkspaces] = useState<AgentWorkspace[]>([]);
  const loadWorkspaces = useCallback(async () => {
    try {
      setWorkspaces(await fetchAgentWorkspaces());
    } catch (reason) {
      setError((reason as Error).message);
    }
  }, []);
  const activity = activityOf(transcript)?.key;
  const [activityStart, setActivityStart] = useState<{ key?: string; at?: number; }>({});
  useEffect(() => {
    // eslint-disable-next-line react/set-state-in-effect -- An activity begins with whichever record of Pi's changed the transcript, and the clock is read once then.
    setActivityStart(activity === undefined ? {} : { key: activity, at: Date.now() });
  }, [activity]);
  const activitySince = activityStart.key === activity ? activityStart.at : undefined;
  const [editorText, setEditorText] = useState<PiEditorText | null>(null);
  /** What `held` names, with the prompt it becomes and the images and files that go with it, kept in a ref for the socket that sends it. */
  const heldMessage = useRef<{ text: string; message: string; images: PiImage[]; files: AttachedFile[]; } | null>(null);
  const [held, setHeld] = useState<string | null>(null);
  const releaseHeld = useCallback(() => {
    const waiting = heldMessage.current;
    if (!waiting) return;
    heldMessage.current = null;
    setHeld(null);
    setEditorText(current => ({ text: waiting.text, serial: (current?.serial ?? 0) + 1, ...waiting.images.length ? { images: waiting.images } : {}, ...waiting.files.length ? { files: waiting.files } : {} }));
  }, []);
  const socket = useRef<WebSocket | null>(null);
  /** The socket the live session named, kept here because `connect` also runs from timers that have only the ref. */
  const socketInfo = useRef<PiSessionInfo['socket']>(undefined);
  const sessionId = useRef<string | null>(null);
  // Notes the person kept editable for the agent, and those the agent created. They belong to the session they were kept in: another session starts with none.
  const [kept, setKept] = useState<{ session: string; notes: ScopedNote[]; } | null>(null);
  const keptRef = useRef(kept);
  const keptNotes = (own: typeof kept, session: string | null) => own && own.session === session ? own.notes : [];
  const setEditable = useCallback((note: ScopedNote, on: boolean) => {
    const session = sessionId.current;
    if (!session) return;
    const key = scopedNoteKey(note);
    const others = keptNotes(keptRef.current, session).filter(candidate => scopedNoteKey(candidate) !== key);
    keptRef.current = { session, notes: on ? [...others, { notebookId: note.notebookId, path: note.path }] : others };
    setKept(keptRef.current);
  }, []);
  const editable = keptNotes(kept, session?.id ?? null);
  const pending = useRef(new Map<string, 'messages' | 'state'>());
  /** `clear_queue` requests whose answer brings the queued messages back. */
  const takingBack = useRef(new Set<string>());
  /** The queue as Pi last told it, for when the socket drops before that answer. */
  const queuedMessages = useRef<string[]>([]);
  /** The images of the messages sent, for those taken back out of the queue. */
  const sentImages = useRef(new SentImages());

  const documentRequests = useRef(new Map<string, { resolve: (result: unknown) => void; reject: (error: Error) => void; }>());
  const [documentsRevision, setDocumentsRevision] = useState(0);
  /** Comments on their way to Pi, by the request that carries them; `dropped` once its socket closed before the answer. */
  const feedbackRequests = useRef(new Map<string, { message: string; dropped: boolean; settle: (reason?: string) => void; }>());
  const askDocuments = useCallback<PiAgentValue['askDocuments']>((type, body) =>
    new Promise((resolve, reject) => {
      const ws = socket.current;
      if (ws?.readyState !== WebSocket.OPEN) return reject(new Error('offline'));
      const id = crypto.randomUUID();
      documentRequests.current.set(id, { resolve, reject });
      ws.send(JSON.stringify({ ...body, id, type }));
    }), []);
  /** The socket is gone, so no document request on it is answered; comments wait for the next one, unless there is `none`. */
  const dropRequests = useCallback((none: boolean) => {
    for (const { reject } of documentRequests.current.values()) reject(new Error('offline'));
    documentRequests.current.clear();
    for (const [id, request] of feedbackRequests.current) {
      request.dropped = true;
      if (!none) continue;
      feedbackRequests.current.delete(id);
      request.settle('offline');
    }
  }, []);

  /** Puts messages that left the queue unsent above what the message box holds, whole: text, files and images. */
  const putBack = useCallback((taken: string[]) => {
    // Comments on a document go back to the document, where they were written.
    const messages = taken.filter(message => {
      const feedback = splitDocumentFeedback(message)?.feedback;
      if (feedback) documentDrafts.restore(feedback);
      return !feedback;
    });
    const images = sentImages.current.giveBack(taken);
    if (!messages.length && !images.length) return;
    const files = messages.flatMap(message => takeFiles(message).files);
    const text = messages.map(queuedText).filter(Boolean).join('\n\n');
    setTranscript(current => reopenAnswers(current, messages));
    // Text still waiting for a closed panel is kept, below these.
    setEditorText(waiting => ({ text: [text, waiting?.text].filter(Boolean).join('\n\n'), serial: (waiting?.serial ?? 0) + 1, above: true, ...images.length || waiting?.images ? { images: [...images, ...waiting?.images ?? []] } : {}, ...files.length || waiting?.files ? { files: [...files, ...waiting?.files ?? []] } : {} }));
  }, []);

  const reconnect = useRef<ReturnType<typeof setTimeout>>(undefined);
  const disconnect = useCallback(() => {
    clearTimeout(reconnect.current);
    reconnect.current = undefined;
    const current = socket.current;
    socket.current = null;
    current?.close();
    dropRequests(true);
    setConnected(false);
  }, [dropRequests]);

  const connect = useCallback(function connect() {
    if (socket.current) return;
    const target = agentSocketTarget({ socket: socketInfo.current });
    const ws = new WebSocket(target.url, target.protocols);
    socket.current = ws;
    const loadId = crypto.randomUUID(), stateId = crypto.randomUUID();
    const requestStats = () => ws.send(JSON.stringify({ id: crypto.randomUUID(), type: 'get_session_stats' }));
    pending.current.set(loadId, 'messages');
    pending.current.set(stateId, 'state');
    ws.onopen = () => {
      if (socket.current !== ws) return;
      setConnected(true);
      ws.send(JSON.stringify({ id: loadId, type: 'get_messages' }));
      ws.send(JSON.stringify({ id: stateId, type: 'get_state' }));
      ws.send(JSON.stringify({ id: crypto.randomUUID(), type: 'get_available_models' }));
      ws.send(JSON.stringify({ id: crypto.randomUUID(), type: 'get_available_thinking_levels' }));
      requestStats();
      const waiting = heldMessage.current;
      if (waiting) {
        // Pi may be working already, and refuses a message then unless it says how to go in; an idle Pi takes no notice of it.
        const id = crypto.randomUUID();
        const frame = JSON.stringify({ id, type: 'prompt', message: waiting.message, streamingBehavior: 'steer', ...promptImages(waiting.images) });
        // A frame the server would refuse is never sent: the message goes back to the message box with its images instead of being lost.
        if (frameBytes(frame) > MAX_FRAME_BYTES) {
          setError(HELD_TOO_LARGE);
          releaseHeld();
        } else {
          ws.send(frame);
          sentImages.current.add(id, waiting.message, waiting.images);
          heldMessage.current = null;
          setHeld(null);
        }
      }
    };
    ws.onmessage = event => {
      if (socket.current !== ws || typeof event.data !== 'string') return;
      const record = JSON.parse(event.data) as Record<string, unknown>;
      if (record.type === 'web_tool_request' && typeof record.id === 'string') {
        const id = record.id, handler = webToolsRef.current;
        const reply = (answer: { result: unknown; } | { error: string; }) => {
          if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'web_tool_response', id, ...answer }));
        };
        if (!handler) reply({ error: 'This page cannot edit notes for the agent.' });
        else {
          // Read when the call arrives, not when the agent started: the note open now and the notes kept editable now.
          const open = namedTarget(targets.current);
          const scope: WriteScope = { open: open ? { notebookId: open.notebookId, path: open.path } : null, allowed: keptNotes(keptRef.current, sessionId.current) };
          // A note this call creates is kept for the session the call arrived in; a call that outlives its session keeps nothing.
          const calledIn = sessionId.current;
          const keep = (note: ScopedNote, on = true) => {
            if (calledIn !== null && sessionId.current === calledIn) setEditable(note, on);
          };
          handler(String(record.tool), (record.arguments ?? {}) as Record<string, unknown>, scope, keep).then(result => reply({ result }), (error: Error) => reply({ error: error.message }));
        }
        return;
      }
      if (record.type === 'document_response') {
        const request = documentRequests.current.get(String(record.id));
        documentRequests.current.delete(String(record.id));
        if (typeof record.error === 'string') request?.reject(new Error(record.error));
        else request?.resolve(record.result);
        return;
      }
      if (record.type === 'documents_changed') {
        setDocumentsRevision(current => current + 1);
        return;
      }
      const feedback = record.type === 'response' ? feedbackRequests.current.get(String(record.id)) : undefined;
      if (feedback) {
        feedbackRequests.current.delete(String(record.id));
        feedback.settle(record.success === true ? undefined : String(record.error ?? 'Pi rejected the message.'));
        return;
      }
      if (record.type === 'bridge_status') {
        // A bridge on another host does not know the address it was reached at, so the session keeps the one that opened it.
        const info = { ...record.session as PiSessionInfo, ...(socketInfo.current ? { socket: socketInfo.current } : {}) };
        sessionId.current = info.id;
        setSession(info);
        return;
      }
      if (record.type === 'response' && MODEL_COMMANDS.has(String(record.command))) {
        if (record.success !== true) setError(String(record.error ?? `Pi rejected ${String(record.command)}.`));
        setModelState(current => applyModelResponse(current, record));
        // A new model can clamp the thinking level and change the levels on offer, so both are read again.
        if (record.success === true && (record.command === 'set_model' || record.command === 'set_thinking_level')) {
          ws.send(JSON.stringify({ id: crypto.randomUUID(), type: 'get_state' }));
          ws.send(JSON.stringify({ id: crypto.randomUUID(), type: 'get_available_thinking_levels' }));
        }
        // Another model has another context window.
        if (record.success === true && record.command === 'set_model') requestStats();
        if (record.command !== 'get_state') return;
      }
      if (record.type === 'response' && record.success === true && record.command === 'get_commands') {
        setCommands(commandsFromResponse(record.data));
        return;
      }
      if (record.type === 'response' && record.success === true && record.command === 'get_session_stats') {
        setContextUsage(contextUsageOf(record.data));
        return;
      }
      if (record.type === 'extension_ui_request' && record.method === 'set_editor_text') {
        setEditorText(current => ({ text: String(record.text ?? ''), serial: (current?.serial ?? 0) + 1 }));
        return;
      }
      // A finished run or compaction changes how full the context is.
      if (record.type === 'agent_settled' || record.type === 'compaction_end') requestStats();
      // Nothing is queued any more once the run is over.
      if (record.type === 'agent_settled') sentImages.current.clear();
      if (record.type === 'response' && record.command === 'prompt' && typeof record.id === 'string') sentImages.current.answered(record.id, record.success === true, (record.data as { disposition?: unknown; } | undefined)?.disposition);
      // While messages are being taken back, the queue already reads empty; what it held is kept until they are here.
      if (record.type === 'queue_update' && !takingBack.current.size) {
        const held = [record.steering, record.followUp].flatMap(messages => Array.isArray(messages) ? messages.map(String) : []);
        sentImages.current.queueChanged(queuedMessages.current, held);
        queuedMessages.current = held;
      }
      if (record.type === 'response' && typeof record.id === 'string' && takingBack.current.delete(record.id)) {
        // Refused, the queue still holds the messages.
        if (record.success === true) queuedMessages.current = [];
        else setError(String(record.error ?? 'Pi rejected clear_queue.'));
        const data = (record.data ?? {}) as { steering?: unknown[]; followUp?: unknown[]; };
        putBack([...data.steering ?? [], ...data.followUp ?? []].map(String));
        return;
      }
      const request = typeof record.id === 'string' && record.type === 'response' ? pending.current.get(record.id) : undefined;
      if (request) {
        pending.current.delete(record.id as string);
        const data = (record.data ?? {}) as { messages?: unknown[]; isStreaming?: boolean; };
        // A refused history still ends the wait, so the panel never hangs on loading; the conversation then starts empty.
        if (request === 'messages') setHistoryLoaded(true);
        if (request === 'messages') {
          const known = [...(data.messages ?? []).flatMap(message => transcriptFromMessages([message]).entries.map(entry => entry.kind === 'user' ? entry.feedback?.id : undefined)), ...queuedMessages.current.map(message => splitDocumentFeedback(message)?.feedback.id)];
          for (const [id, { message, dropped, settle }] of feedbackRequests.current) {
            if (!dropped) continue;
            feedbackRequests.current.delete(id);
            settle(known.includes(message) ? undefined : 'offline');
          }
        }
        const { messages } = data;
        if (request === 'messages' && Array.isArray(messages)) setTranscript(current => rebuiltTranscript(current, messages));
        // Nothing is queued while Pi rests, as when its run ended while this page was offline.
        if (request === 'state' && data.isStreaming !== true) sentImages.current.clear();
        if (request === 'state') setTranscript(current => ({ ...applyRecord(current, record), running: data.isStreaming === true }));
        return;
      }
      if (record.type === 'response' && record.command === 'new_session' && record.success === true && !(record.data as { cancelled?: boolean; } | undefined)?.cancelled) {
        setTranscript(emptyTranscript);
        sentImages.current.clear();
        requestStats();
        return;
      }
      setTranscript(current => applyRecord(current, record));
    };
    ws.onclose = () => {
      if (socket.current !== ws) return;
      socket.current = null;
      setConnected(false);
      // Whether Pi cleared the queue is unknown now; a message shown twice can be deleted, a lost one cannot be typed again.
      if (takingBack.current.size) putBack(queuedMessages.current);
      takingBack.current.clear();
      dropRequests(false);
      // The process may still run (a dev-server restart dropped the socket); reattach while it does.
      const timer = setTimeout(() => {
        sessionRequest('GET').then(({ session: info }) => {
          // The page has gone, or gone to another session, meanwhile.
          if (reconnect.current !== timer) return;
          // The session's address may carry a ticket that is valid once, so a reattach takes the fresh one.
          if (info) socketInfo.current = info.socket;
          setSession(info);
          if (info && info.status !== 'exited' && info.id === sessionId.current) connect();
          else dropRequests(true);
        }).catch((reason: Error) => {
          if (reconnect.current !== timer) return;
          dropRequests(true);
          setError(reason.message);
        });
      }, RECONNECT_MS);
      reconnect.current = timer;
    };
  }, [releaseHeld, setEditable, putBack, dropRequests]);

  const attach = useCallback((info: PiSessionInfo | null) => {
    if (info?.id !== sessionId.current) {
      disconnect();
      setHistoryLoaded(false);
      setTranscript(emptyTranscript);
      setModelState(emptyModelState);
      setCommands([]);
      setContextUsage(undefined);
      setEditorText(null);
      // What was queued, or on its way back, ended with that session.
      takingBack.current.clear();
      queuedMessages.current = [];
      sentImages.current.clear();
    }
    sessionId.current = info?.id ?? null;
    socketInfo.current = info?.socket;
    setSession(info);
    setError('');
    if (info && info.status !== 'exited') connect();
    else releaseHeld();
  }, [connect, disconnect, releaseHeld]);

  const [starting, setStarting] = useState(false);
  /** Whether a start is on its way, read where two calls in one render would both still see `starting` false. */
  const startingNow = useRef(false);
  const start = useCallback(async () => {
    startingNow.current = true;
    setStarting(true);
    try {
      // A running session is kept whatever is asked for; the server only uses the workspace and the conversation
      // to start one, by default the default repository's root, resuming the last conversation while it is still valid there.
      const home = { repository: defaultRepository, folder: '' };
      const saved = savedLocation();
      try {
        attach((await sessionRequest('POST', { ...saved ?? home, sessionFile: savedSessionFile() })).session);
      } catch (reason) {
        // Only a refused workspace is forgotten (its folder lost its core instructions, or its repository left the
        // workspace); any other failure keeps the user's choice for the next try.
        if (!saved || !(reason instanceof ApiError && (reason.status === 403 || reason.status === 404))) throw reason;
        remember(LOCATION_KEY, null);
        attach((await sessionRequest('POST', home)).session);
      }
    } catch (reason) {
      setError((reason as Error).message);
      releaseHeld();
    } finally {
      startingNow.current = false;
      setStarting(false);
    }
  }, [attach, defaultRepository, releaseHeld]);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    sessionRequest('GET').then(({ session: info, piAvailable: installed }) => {
      if (cancelled) return;
      // Without Pi on this computer the agent tab stays hidden and nothing starts.
      setPiAvailable(installed === true);
      setProbed(true);
      // Reading the session starts nothing, hosted or not, so a Pi already running is joined at once, history and all.
      if (installed === true && info && info.status !== 'exited') attach(info);
    }).catch(() => {
      if (cancelled) return;
      setPiAvailable(false);
      setProbed(true);
    });
    return () => {
      cancelled = true;
      disconnect();
    };
  }, [enabled, attach, disconnect]);

  // A gated-off agent is not started behind the panel's back: its reason is shown instead of a request the server would refuse.
  const ready = enabled && piAvailable && agentGate.allowed && Boolean(defaultRepository);
  // A session that ended on its own (Pi exited, say for want of a key) waits for the start button, so focus never loops a failing start.
  const wake = useCallback(() => {
    if (ready && !session && !startingNow.current) void start();
  }, [ready, session, start]);

  // The live conversation's file is the one to resume; an ended session's is not.
  useEffect(() => {
    if (session?.sessionFile && session.status !== 'exited') remember(SESSION_FILE_KEY, session.sessionFile);
  }, [session]);

  const takeEditorText = useCallback((text: PiEditorText) => setEditorText(current => current === text ? null : current), []);

  const command = useCallback((record: Record<string, unknown>): boolean => {
    if (socket.current?.readyState === WebSocket.OPEN) {
      socket.current.send(JSON.stringify({ id: crypto.randomUUID(), ...record }));
      return true;
    }
    setError('Pi is not connected.');
    return false;
  }, []);
  const takeBack = useCallback(() => {
    const id = crypto.randomUUID();
    if (command({ id, type: 'clear_queue' })) takingBack.current.add(id);
  }, [command]);
  // Stable, since the panel asks again each time its menu opens rather than on every transcript change.
  const loadCommands = useCallback(() => command({ type: 'get_commands' }), [command]);

  // Stable, so a caller that locates in an effect runs again for another note, not for each change of the transcript.
  const locate = useCallback(async (path: string, notebookId: string) => {
    if (noteTools) throw new Error('Pi reads notes through the page, so they have no file to locate.');
    const res = await fetch(`/api/pi/locate?${new URLSearchParams({ path, notebookId })}`);
    if (!res.ok) throw await responseError(res, 'The note could not be located');
    return ((await res.json()) as { file: string; }).file;
  }, [noteTools]);

  const value = useMemo<PiAgentValue>(() => ({
    available: enabled && piAvailable,
    availabilityPending: enabled && !probed,
    session,
    target,
    notebooks,
    repositories,
    defaultRepository,
    workspaces,
    loadWorkspaces,
    connected,
    historyLoaded,
    transcript,
    error,
    starting,
    start,
    wake,
    send: (text, focus, images = [], files = []) => {
      const input = parseComposerInput(text);
      // Before Pi connects a message or command waits, starting Pi if none runs; the built-ins and shell runs need Pi itself.
      const waiting = socket.current?.readyState !== WebSocket.OPEN && (startingNow.current || (session ? session.status !== 'exited' : ready));
      if (waiting && (input.kind === 'message' || input.kind === 'command')) {
        const message = input.kind === 'message' ? typedMessage(input.text, focus, files) : commandWithFocus(input.text, focus, files);
        // Only a message or a skill carries files (see commandWithFocus), so only theirs come back if Pi fails to start.
        const carried = input.kind === 'message' || isSkillCommand(input.text) ? files : [];
        const before = heldMessage.current;
        const merged = before ? { text: `${before.text}\n\n${text}`, message: `${before.message}\n\n${message}`, images: [...before.images, ...images], files: [...before.files, ...carried] } : { text, message, images: [...images], files: [...carried] };
        // Merging must not make a frame the server refuses; the held message stays as it was and the new one stays in the box.
        if (!imagesWithinLimits(merged.images) || frameBytes(JSON.stringify({ id: crypto.randomUUID(), type: 'prompt', message: merged.message, ...promptImages(merged.images) })) > MAX_FRAME_BYTES) {
          setError(HELD_TOO_LARGE_TO_ADD);
          return false;
        }
        heldMessage.current = merged;
        setHeld(merged.text);
        wake();
        return true;
      }
      // A message sent while Pi works steers the current run, as Enter does in Pi's terminal.
      const steer = transcript.running ? { streamingBehavior: 'steer' } : {};
      const prompt = (message: string) => {
        const id = crypto.randomUUID();
        const sent = command({ id, type: 'prompt', message, ...promptImages(images), ...steer });
        if (sent) sentImages.current.add(id, message, images);
        return sent;
      };
      switch (input.kind) {
        case 'shell': {
          if (socket.current?.readyState !== WebSocket.OPEN) {
            setError('Pi is not connected.');
            return false;
          }
          const id = crypto.randomUUID();
          setTranscript(current => startShell(current, id, input.command, input.excludeFromContext));
          return command({ id, type: 'bash', command: input.command, ...(input.excludeFromContext ? { excludeFromContext: true } : {}) });
        }
        case 'builtin':
          if (input.name === 'new') return command({ type: 'new_session' });
          if (input.name === 'compact') return command({ type: 'compact', ...(input.args ? { customInstructions: input.args } : {}) });
          if (input.args) return command({ type: 'set_session_name', name: input.args });
          return false;
        case 'command':
          return prompt(commandWithFocus(input.text, focus, files));
        case 'message':
          return prompt(typedMessage(input.text, focus, files));
      }
    },
    held,
    commands,
    loadCommands,
    contextUsage,
    editorText,
    takeEditorText,
    abort: () => {
      // Queued messages would otherwise run on their own once the run stops; they go back to the message box instead.
      takeBack();
      command({ type: 'abort' });
    },
    takeBack,
    answerBlock: (answer, text) => {
      const ws = socket.current;
      if (ws?.readyState !== WebSocket.OPEN) return 'offline';
      const id = crypto.randomUUID();
      const message = withBlockAnswer(text, answer);
      const frame = JSON.stringify({ id, type: 'prompt', message, ...(transcript.running ? { streamingBehavior: 'steer' } : {}) });
      if (frameBytes(frame) > MAX_FRAME_BYTES) return 'too-large';
      ws.send(frame);
      sentImages.current.add(id, message, []);
      setTranscript(current => startAnswer(current, answer, id));
      return undefined;
    },
    sendFeedback: feedback => {
      const ws = socket.current;
      if (ws?.readyState !== WebSocket.OPEN) return Promise.resolve('offline');
      const id = crypto.randomUUID(), message = withDocumentFeedback(feedback);
      const frame = JSON.stringify({ id, type: 'prompt', message, ...(transcript.running ? { streamingBehavior: 'steer' } : {}) });
      if (frameBytes(frame) > MAX_FRAME_BYTES) return Promise.resolve('too-large');
      return new Promise(resolve => {
        feedbackRequests.current.set(id, { message: feedback.id, dropped: false, settle: resolve });
        ws.send(frame);
        sentImages.current.add(id, message, []);
      });
    },
    askDocuments,
    documentsRevision,
    activitySince,
    answer: (dialog, answer) => {
      command({ type: 'extension_ui_response', ...answer, id: dialog.id });
      setTranscript(current => ({ ...current, dialogs: current.dialogs.filter(open => open.id !== dialog.id) }));
    },
    newConversation: () => command({ type: 'new_session' }),
    modelState,
    // Pi reads its credentials only when it starts, so a key added since takes a fresh session; one without a model holds no conversation.
    checkModels: () => {
      void (async () => {
        // Starting from the stop on, so the stopped session between the two never offers the start button.
        setStarting(true);
        try {
          attach((await sessionRequest('DELETE')).session);
          remember(SESSION_FILE_KEY, null);
          await start();
        } catch (reason) {
          setError((reason as Error).message);
          setStarting(false);
        }
      })();
    },
    setModel: value => {
      const slash = value.indexOf('/');
      command({ type: 'set_model', provider: value.slice(0, slash), modelId: value.slice(slash + 1) });
    },
    setThinking: level => command({ type: 'set_thinking_level', level }),
    end: async () => {
      try {
        attach((await sessionRequest('DELETE')).session);
        // Ending the session is the manual clear: the next start begins a new conversation.
        remember(SESSION_FILE_KEY, null);
      } catch (reason) {
        setError((reason as Error).message);
      }
    },
    switchWorkspace: async location => {
      try {
        remember(SESSION_FILE_KEY, null);
        const { session: info } = await sessionRequest('PUT', location);
        remember(LOCATION_KEY, JSON.stringify(location));
        attach(info);
      } catch (reason) {
        setError((reason as Error).message);
        throw reason;
      }
    },
    noteTools,
    editable,
    setEditable,
    locate,
  }), [editable, setEditable, enabled, piAvailable, probed, noteTools, locate, session, target, notebooks, repositories, defaultRepository, workspaces, loadWorkspaces, connected, historyLoaded, transcript, error, starting, ready, wake, held, modelState, commands, contextUsage, editorText, takeEditorText, loadCommands, start, command, takeBack, activitySince, attach, askDocuments, documentsRevision]);

  return (
    <PiAgentTargetContext.Provider value={registerTarget}>
      <PiAgentContext.Provider value={value}>{children}</PiAgentContext.Provider>
    </PiAgentTargetContext.Provider>
  );
}
