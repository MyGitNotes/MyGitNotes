import { type BlockAnswer, splitBlockAnswer } from './block-answers.js';
import { type DocumentFeedback, splitDocumentFeedback } from './document-feedback.js';

/** The note and caret the agent panel names to Pi with each message. Lines and columns count from 1. */
/** The file a message is about, and the caret in it when the user sends the line too. */
export interface AgentFocus {
  file: string;
  /** The notebook `file` belongs to, named when Pi reaches notes through the page's note tools rather than as files. */
  notebookId?: string;
  /**
   * The compilation `file` is read in, as a book's section, or the compilation itself on a lane or board: only the
   * container, in the same notebook and named as `file` is, never the file a line number counts in.
   */
  compilation?: string;
  line?: number;
  column?: number;
  /** Where a selection that starts at `line`/`column` ends; absent for a bare caret. */
  endLine?: number;
  endColumn?: number;
}

export type AssistantBlock = { type: 'text'; text: string; } | { type: 'thinking'; text: string; } | { type: 'toolCall'; id: string; name: string; args: unknown; };

/** A file whose contents go into a message as text: a text or code file as it is, a PDF as the text of its pages. */
export interface AttachedFile {
  name: string;
  text: string;
}

export type TranscriptEntry = { kind: 'user'; key: number; text: string; focus?: AgentFocus; skill?: string; files?: string[]; /** The block of an earlier reply this message answers. */ answer?: BlockAnswer; /** The document this message comments on. */ feedback?: DocumentFeedback; } | { kind: 'assistant'; key: number; blocks: AssistantBlock[]; error?: string; /** When Pi wrote the reply, in milliseconds, which names it over a reload. */ stamp?: number; } | { kind: 'notice'; key: number; level: 'info' | 'warning' | 'error'; text: string; } | ShellEntry;

/** A shell command the user ran with `!` (or `!!`, kept out of Pi's context), streaming its output until Pi answers. */
export interface ShellEntry {
  kind: 'shell';
  key: number;
  /** The `bash` request id its output streams under; absent for one rebuilt from the history. */
  id?: string;
  /** Empty when another tab ran it, since only the id reaches the clients that did not send it. */
  command: string;
  output: string;
  excluded: boolean;
  running: boolean;
  exitCode?: number;
  cancelled?: boolean;
}

export interface ToolOutcome {
  text: string;
  isError: boolean;
  running: boolean;
}

/** A Pi extension dialog waiting for the user: `select`, `confirm`, `input` or `editor`. */
export interface AgentDialog {
  id: string;
  method: 'select' | 'confirm' | 'input' | 'editor';
  title: string;
  message?: string;
  options?: string[];
  placeholder?: string;
  prefill?: string;
}

export interface TranscriptState {
  entries: TranscriptEntry[];
  /** The assistant message Pi is streaming, until its `message_end` replaces it. */
  streaming?: AssistantBlock[];
  tools: Record<string, ToolOutcome>;
  dialogs: AgentDialog[];
  running: boolean;
  statuses: Record<string, string>;
  widgets: Record<string, string[]>;
  /** Messages Pi holds until the run reaches them: steering after the current tool calls, follow-ups once it ends. */
  queued: QueuedMessage[];
  /** Block answers sent from this page that the conversation or the queue does not show yet, by block, with the request that carried them. */
  answering: Record<string, { fields: BlockAnswer['fields']; request: string; }>;
  /** Pi is summarizing the conversation, by /compact or because the context filled up. */
  compacting: boolean;
  /** The conversation's display name, which /name sets. */
  name?: string;
  /** A title an extension set for the terminal window, which the panel shows when the conversation has no name. */
  title?: string;
  nextKey: number;
}

export interface QueuedMessage {
  kind: 'steer' | 'followUp';
  text: string;
  answer?: BlockAnswer;
  feedback?: DocumentFeedback;
}

export const emptyTranscript: TranscriptState = { entries: [], tools: {}, dialogs: [], running: false, statuses: {}, widgets: {}, queued: [], answering: {}, compacting: false, nextKey: 0 };

const CONTEXT_OPEN = '<editor-context>';
const CONTEXT_CLOSE = '</editor-context>';
const CONTEXT_PATTERN = /^<editor-context>\nfile: (.+)\n(?:notebook: (.+)\n)?(?:compilation: (.+)\n)?(?:(?:cursor: line (\d+), column (\d+)|selection: line (\d+), column (\d+) to line (\d+), column (\d+))\n)?<\/editor-context>\n\n/;

/** Prefixes a message with the file in focus and, when given, the caret; Pi reads the file itself when it needs it. */
export function withFocus(text: string, focus: AgentFocus | undefined): string {
  if (!focus) return text;
  const start = `line ${focus.line}, column ${focus.column ?? 1}`;
  const place = focus.line === undefined ? '' : focus.endLine === undefined ? `cursor: ${start}\n` : `selection: ${start} to line ${focus.endLine}, column ${focus.endColumn ?? 1}\n`;
  const notebook = focus.notebookId === undefined ? '' : `notebook: ${focus.notebookId}\n`;
  const compilation = focus.compilation === undefined ? '' : `compilation: ${focus.compilation}\n`;
  return `${CONTEXT_OPEN}\nfile: ${focus.file}\n${notebook}${compilation}${place}${CONTEXT_CLOSE}\n\n${text}`;
}

/**
 * How a focus reads in a chip: `name.md:12:5` for a caret, `name.md:12-15` for lines selected,
 * `name.md:12:5-9` for a selection within one line, or just the file name without a caret.
 */
export function focusLabel(focus: AgentFocus): string {
  const name = focus.file.slice(focus.file.lastIndexOf('/') + 1);
  if (focus.line === undefined) return name;
  if (focus.endLine === undefined) return `${name}:${focus.line}:${focus.column ?? 1}`;
  return focus.endLine === focus.line ? `${name}:${focus.line}:${focus.column ?? 1}-${focus.endColumn ?? 1}` : `${name}:${focus.line}-${focus.endLine}`;
}

/** Splits the focus prefix back off a sent message, for display. */
export function splitFocus(message: string): { text: string; focus?: AgentFocus; } {
  const match = CONTEXT_PATTERN.exec(message);
  if (!match) return { text: message };
  const [, file, notebookId, compilation, line, column, start, startColumn, end, endColumn] = match;
  const text = message.slice(match[0].length);
  const named: AgentFocus = { file, ...(notebookId === undefined ? {} : { notebookId }), ...(compilation === undefined ? {} : { compilation }) };
  if (line !== undefined) return { text, focus: { ...named, line: Number(line), column: Number(column) } };
  if (start !== undefined) return { text, focus: { ...named, line: Number(start), column: Number(startColumn), endLine: Number(end), endColumn: Number(endColumn) } };
  return { text, focus: named };
}

const escapeName = (name: string) => name.replace(/[\r\n]+/g, ' ').replaceAll('&', '&amp;').replaceAll('"', '&quot;');
const unescapeName = (name: string) => name.replaceAll('&quot;', '"').replaceAll('&amp;', '&');
// A file that names the tag itself cannot end its block early or start a new one.
const escapeContent = (text: string) => text.replace(/<(\/?)attached-file/g, '&lt;$1attached-file');
const unescapeContent = (text: string) => text.replace(/&lt;(\/?)attached-file/g, '<$1attached-file');

/**
 * Appends files to a message, each as an `<attached-file>` block, after what the person typed. Pi gets them as text,
 * since its `prompt` takes only images beside the message, and reads them as part of it.
 */
export function withFiles(text: string, files: readonly AttachedFile[]): string {
  const blocks = files.map(file => `<attached-file name="${escapeName(file.name)}">\n${escapeContent(file.text)}\n</attached-file>`);
  return [text, ...blocks].filter(Boolean).join('\n\n');
}

const FILE_OPEN = /<attached-file name="([^"]*)">\n/g;
const FILE_CLOSE = '\n</attached-file>';

/**
 * Takes the files {@link withFiles} wrote out of a message, wherever they stand (messages held while Pi started are
 * joined, so blocks may sit between texts): the text around them, joined, and each file. A block opens at the start
 * of the message or after a blank line; its content cannot hold the closing line, which {@link withFiles} escapes,
 * so each block ends at the first one, and the scan is linear.
 */
export function takeFiles(message: string): { text: string; files: AttachedFile[]; } {
  const files: AttachedFile[] = [];
  const texts: string[] = [];
  let at = 0;
  FILE_OPEN.lastIndex = 0;
  for (let open = FILE_OPEN.exec(message); open; open = FILE_OPEN.exec(message)) {
    const close = message.indexOf(FILE_CLOSE, open.index + open[0].length);
    const standalone = open.index === 0 || message.startsWith('\n\n', open.index - 2);
    const end = close + FILE_CLOSE.length;
    if (!standalone || close < 0 || (end < message.length && !message.startsWith('\n\n', end))) continue;
    texts.push(message.slice(at, open.index));
    files.push({ name: unescapeName(open[1]), text: unescapeContent(message.slice(open.index + open[0].length, close)) });
    at = end;
    FILE_OPEN.lastIndex = end;
  }
  if (!files.length) return { text: message, files };
  texts.push(message.slice(at));
  return { text: texts.map(text => text.trim()).filter(Boolean).join('\n\n'), files };
}

/** Splits the files {@link withFiles} appended back off a message, for display: the text around them and their names. */
export function splitFiles(message: string): { text: string; files?: string[]; } {
  const { text, files } = takeFiles(message);
  return files.length ? { text, files: files.map(file => file.name) } : { text: message };
}

const SKILL_PATTERN = /^<skill name="([^"]+)" location="[^"]*">\n[\s\S]*?\n<\/skill>(?:\n\n|$)/;

/**
 * Splits a sent message for display: the skill Pi expanded `/skill:name` into, then the focus prefix, then the files at
 * its end. A skill reads as its command and a file as its name, since their whole text otherwise fills the transcript.
 */
export function splitUserMessage(message: string): { text: string; focus?: AgentFocus; skill?: string; files?: string[]; answer?: BlockAnswer; feedback?: DocumentFeedback; } {
  const about = splitDocumentFeedback(message);
  if (about) return about;
  const answered = splitBlockAnswer(message);
  if (answered.answer) return answered;
  const skill = SKILL_PATTERN.exec(message);
  const { text, focus } = splitFocus(skill ? message.slice(skill[0].length) : message);
  const { text: typed, files } = splitFiles(text);
  return { text: typed, ...focus ? { focus } : {}, ...skill ? { skill: skill[1] } : {}, ...files ? { files } : {} };
}

/** A queued message as the user typed it, so taking it back restores the command rather than the skill's body. */
export function queuedText(message: string): string {
  const { text, skill } = splitUserMessage(message);
  return skill ? `/skill:${skill}${text ? ` ${text}` : ''}` : text;
}

/** Where a caret or selection sits in file lines: the caret's line and column, plus the selection's end when there is one. */
export function selectionPosition(body: string, selection: { from: number; to: number; }, lineOffset = 0): Pick<AgentFocus, 'line' | 'column' | 'endLine' | 'endColumn'> {
  const start = caretPosition(body, selection.from, lineOffset);
  if (selection.to <= selection.from) return start;
  const end = caretPosition(body, selection.to, lineOffset);
  return { ...start, endLine: end.line, endColumn: end.column };
}

/** The 1-based line and column of `offset` in a note body whose first line is file line `lineOffset + 1`. */
export function caretPosition(body: string, offset: number, lineOffset = 0): { line: number; column: number; } {
  const before = body.slice(0, Math.max(0, Math.min(offset, body.length)));
  const lineStart = before.lastIndexOf('\n') + 1;
  return { line: before.split('\n').length + lineOffset, column: before.length - lineStart + 1 };
}

// Terminal styling an extension writes for the TUI: CSI sequences such as colours, and OSC sequences such as hyperlinks.
// eslint-disable-next-line no-control-regex -- The escape character is what these sequences start with.
const TERMINAL_ESCAPES = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g;

/** Plain text of a status, widget or notice that an extension styled for a terminal. */
export const stripTerminalStyles = (text: string) => text.replace(TERMINAL_ESCAPES, '');

type PiRecord = Record<string, unknown>;
const isRecord = (value: unknown): value is PiRecord => typeof value === 'object' && value !== null && !Array.isArray(value);

function contentText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.filter(isRecord).map(block => block.type === 'text' && typeof block.text === 'string' ? block.text : block.type === 'image' ? '[image]' : '').filter(Boolean).join('\n');
}

/** A user message for display: its text split by {@link splitUserMessage}, then an `[image]` line for each image it carried. */
function userEntry(content: unknown): Omit<Extract<TranscriptEntry, { kind: 'user'; }>, 'key'> {
  const blocks = Array.isArray(content) ? content.filter(isRecord) : [];
  const entry = splitUserMessage(typeof content === 'string' ? content : contentText(blocks.filter(block => block.type === 'text')));
  const images = blocks.filter(block => block.type === 'image').length;
  return { kind: 'user', ...entry, text: [entry.text, ...Array.from({ length: images }, () => '[image]')].filter(Boolean).join('\n') };
}

function assistantBlocks(content: unknown): AssistantBlock[] {
  if (!Array.isArray(content)) return [];
  return content.filter(isRecord).flatMap((block): AssistantBlock[] => {
    if (block.type === 'text' && typeof block.text === 'string') return [{ type: 'text', text: block.text }];
    if (block.type === 'thinking' && typeof block.thinking === 'string' && block.thinking) return [{ type: 'thinking', text: block.thinking }];
    if (block.type === 'toolCall' && typeof block.id === 'string') return [{ type: 'toolCall', id: block.id, name: String(block.name ?? ''), args: block.arguments }];
    return [];
  });
}

type NewEntry = TranscriptEntry extends infer Entry ? Entry extends TranscriptEntry ? Omit<Entry, 'key'> : never : never;

function append(state: TranscriptState, entry: NewEntry): TranscriptState {
  return { ...state, entries: [...state.entries, { ...entry, key: state.nextKey }], nextKey: state.nextKey + 1 };
}

const omit = <T>(record: Record<string, T>, key: string): Record<string, T> => {
  const { [key]: _, ...rest } = record;
  return rest;
};

/** Marks a block as answered from the moment its answer is on the socket, before Pi echoes it. */
export function startAnswer(state: TranscriptState, answer: BlockAnswer, request: string): TranscriptState {
  return { ...state, answering: { ...state.answering, [answer.id]: { fields: answer.fields, request } } };
}

const LEFT_QUEUE = '';

/** Opens the blocks whose answers are among `messages`, which were taken back unsent. */
export function reopenAnswers(state: TranscriptState, messages: readonly string[]): TranscriptState {
  const taken = new Set(messages.flatMap(message => splitBlockAnswer(message).answer?.id ?? []));
  if (!taken.size) return state;
  return { ...state, answering: Object.fromEntries(Object.entries(state.answering).filter(([id]) => !taken.has(id))), queued: state.queued.filter(message => !message.answer || !taken.has(message.answer.id)) };
}

/** Every answer the conversation knows, by block: those sent, those Pi still holds in its queue, and those on their way. */
export function answeredBlocks(state: TranscriptState): Record<string, BlockAnswer['fields']> {
  const answers = Object.fromEntries(Object.entries(state.answering).map(([id, { fields }]) => [id, fields]));
  for (const message of state.queued) if (message.answer) answers[message.answer.id] = message.answer.fields;
  for (const entry of state.entries) if (entry.kind === 'user' && entry.answer) answers[entry.answer.id] = entry.answer.fields;
  return answers;
}

/** Adds one finished message; returns the state unchanged for roles the panel does not show. */
function addMessage(state: TranscriptState, message: unknown): TranscriptState {
  if (!isRecord(message)) return state;
  if (message.role === 'user') {
    const entry = userEntry(message.content);
    return append(entry.answer ? { ...state, answering: omit(state.answering, entry.answer.id) } : state, entry);
  }
  if (message.role === 'bashExecution') {
    return append(state, { kind: 'shell', command: String(message.command ?? ''), output: String(message.output ?? ''), excluded: message.excludeFromContext === true, running: false, ...(typeof message.exitCode === 'number' ? { exitCode: message.exitCode } : {}), ...(message.cancelled === true ? { cancelled: true } : {}) });
  }
  if (message.role === 'assistant') {
    const error = message.stopReason === 'error' || message.stopReason === 'aborted' ? String(message.errorMessage || message.stopReason) : undefined;
    return append(state, { kind: 'assistant', blocks: assistantBlocks(message.content), ...(error ? { error } : {}), ...(typeof message.timestamp === 'number' ? { stamp: message.timestamp } : {}) });
  }
  if (message.role === 'toolResult' && typeof message.toolCallId === 'string') {
    return { ...state, tools: { ...state.tools, [message.toolCallId]: { text: contentText(message.content), isError: message.isError === true, running: false } } };
  }
  if (message.role === 'compactionSummary') return append(state, { kind: 'notice', level: 'info', text: 'compacted' });
  return state;
}

/** Rebuilds the transcript from `get_messages`, as a client that attaches to a running session does. */
export function transcriptFromMessages(messages: unknown[]): TranscriptState {
  return messages.reduce<TranscriptState>(addMessage, emptyTranscript);
}

/**
 * Rebuilds the transcript from `get_messages` when the page attaches again. A reply this page already shows keeps its key, so what the
 * person typed in its blocks stays. Dialogs, status lines, widgets and the queue are not in the messages; the bridge replays them first.
 */
export function rebuiltTranscript(current: TranscriptState, messages: unknown[]): TranscriptState {
  const shown = new Map<number, number[]>();
  for (const entry of current.entries) if (entry.kind === 'assistant' && entry.stamp !== undefined) shown.set(entry.stamp, [...shown.get(entry.stamp) ?? [], entry.key]);
  const { entries, tools, nextKey } = messages.reduce<TranscriptState>(addMessage, { ...emptyTranscript, nextKey: current.nextKey });
  return { ...emptyTranscript, tools, nextKey, entries: entries.map(entry => entry.kind === 'assistant' && entry.stamp !== undefined ? { ...entry, key: shown.get(entry.stamp)?.shift() ?? entry.key } : entry), dialogs: current.dialogs, running: current.running, statuses: current.statuses, widgets: current.widgets, queued: current.queued };
}

function applyDelta(blocks: AssistantBlock[], event: PiRecord): AssistantBlock[] {
  const index = typeof event.contentIndex === 'number' ? event.contentIndex : -1;
  if (index < 0) return blocks;
  const next = [...blocks];
  const current = next[index];
  switch (event.type) {
    case 'text_start':
      next[index] = { type: 'text', text: '' };
      break;
    case 'text_delta':
      next[index] = { type: 'text', text: (current?.type === 'text' ? current.text : '') + String(event.delta ?? '') };
      break;
    case 'text_end':
      if (typeof event.content === 'string') next[index] = { type: 'text', text: event.content };
      break;
    case 'thinking_start':
      next[index] = { type: 'thinking', text: '' };
      break;
    case 'thinking_delta':
      next[index] = { type: 'thinking', text: (current?.type === 'thinking' ? current.text : '') + String(event.delta ?? '') };
      break;
    case 'thinking_end':
      if (typeof event.content === 'string') next[index] = { type: 'thinking', text: event.content };
      break;
    case 'toolcall_start':
      next[index] = { type: 'toolCall', id: String(event.id ?? ''), name: String(event.toolName ?? ''), args: undefined };
      break;
    case 'toolcall_end':
      if (isRecord(event.toolCall)) next[index] = { type: 'toolCall', id: String(event.toolCall.id ?? ''), name: String(event.toolCall.name ?? ''), args: event.toolCall.arguments };
      break;
    default:
      return blocks;
  }
  return next;
}

const DIALOG_METHODS = ['select', 'confirm', 'input', 'editor'];

function applyUiRequest(state: TranscriptState, record: PiRecord): TranscriptState {
  const method = String(record.method);
  if (DIALOG_METHODS.includes(method) && typeof record.id === 'string') {
    if (state.dialogs.some(dialog => dialog.id === record.id)) return state;
    const dialog: AgentDialog = { id: record.id, method: method as AgentDialog['method'], title: String(record.title ?? ''), ...(typeof record.message === 'string' ? { message: record.message } : {}), ...(Array.isArray(record.options) ? { options: record.options.map(String) } : {}), ...(typeof record.placeholder === 'string' ? { placeholder: record.placeholder } : {}), ...(typeof record.prefill === 'string' ? { prefill: record.prefill } : {}) };
    return { ...state, dialogs: [...state.dialogs, dialog] };
  }
  if (method === 'setTitle') return { ...state, title: typeof record.title === 'string' && record.title ? stripTerminalStyles(record.title) : undefined };
  if (method === 'notify') {
    const level = record.notifyType === 'error' || record.notifyType === 'warning' ? record.notifyType : 'info';
    return append(state, { kind: 'notice', level, text: stripTerminalStyles(String(record.message ?? '')) });
  }
  if (method === 'setStatus' && typeof record.statusKey === 'string') {
    const { [record.statusKey]: _, ...statuses } = state.statuses;
    return { ...state, statuses: typeof record.statusText === 'string' && record.statusText ? { ...statuses, [record.statusKey]: stripTerminalStyles(record.statusText) } : statuses };
  }
  if (method === 'setWidget' && typeof record.widgetKey === 'string') {
    const { [record.widgetKey]: _, ...widgets } = state.widgets;
    return { ...state, widgets: Array.isArray(record.widgetLines) ? { ...widgets, [record.widgetKey]: record.widgetLines.map(line => stripTerminalStyles(String(line))) } : widgets };
  }
  return state;
}

/** Starts the transcript entry for a shell command this tab sent, before its output arrives. */
export function startShell(state: TranscriptState, id: string, command: string, excluded: boolean): TranscriptState {
  return append(state, { kind: 'shell', id, command, output: '', excluded, running: true });
}

/** Updates the shell entry streaming under `id`, starting one when another tab sent the command. */
function updateShell(state: TranscriptState, id: string, update: (entry: ShellEntry) => ShellEntry): TranscriptState {
  const index = state.entries.findIndex(entry => entry.kind === 'shell' && entry.id === id);
  if (index < 0) {
    const started = startShell(state, id, '', false);
    return { ...started, entries: [...started.entries.slice(0, -1), update(started.entries.at(-1) as ShellEntry)] };
  }
  const entries = [...state.entries];
  entries[index] = update(entries[index] as ShellEntry);
  return { ...state, entries };
}

function applyResponse(state: TranscriptState, record: PiRecord): TranscriptState {
  if (record.command === 'bash' && typeof record.id === 'string') {
    const data = isRecord(record.data) ? record.data : {};
    const ended = updateShell(state, record.id, entry => ({ ...entry, running: false, output: entry.output || String(data.output ?? ''), ...(typeof data.exitCode === 'number' ? { exitCode: data.exitCode } : {}), ...(data.cancelled === true ? { cancelled: true } : {}) }));
    if (record.success !== false) return ended;
    return append(ended, { kind: 'notice', level: 'error', text: `bash: ${String(record.error ?? '')}` });
  }
  if (record.success === false) {
    // An answer Pi refused was not sent, so its block opens again.
    const refused = Object.entries(state.answering).find(([, answer]) => answer.request === record.id)?.[0];
    if (refused !== undefined) state = { ...state, answering: omit(state.answering, refused) };
    return append(state, { kind: 'notice', level: 'error', text: `${String(record.command ?? '')}: ${String(record.error ?? '')}` });
  }
  if (record.command === 'get_state' && isRecord(record.data)) return { ...state, name: typeof record.data.sessionName === 'string' && record.data.sessionName ? record.data.sessionName : undefined };
  return state;
}

const answerOf = (message: string): Pick<QueuedMessage, 'answer' | 'feedback'> => {
  const { answer } = splitBlockAnswer(message), feedback = splitDocumentFeedback(message)?.feedback;
  return { ...answer ? { answer } : {}, ...feedback ? { feedback } : {} };
};

/** Applies one record from the bridge: a Pi session event, extension UI request, command failure or bridge notice. */
export function applyRecord(state: TranscriptState, record: unknown): TranscriptState {
  if (!isRecord(record)) return state;
  switch (record.type) {
    case 'agent_start':
      return { ...state, running: true };
    case 'agent_settled':
      // One that left the queue and never arrived was taken back elsewhere.
      return { ...state, running: false, streaming: undefined, answering: Object.fromEntries(Object.entries(state.answering).filter(([, answer]) => answer.request !== LEFT_QUEUE)) };
    case 'message_start':
      return isRecord(record.message) && record.message.role === 'assistant' ? { ...state, streaming: [] } : state;
    case 'message_update':
      return isRecord(record.assistantMessageEvent) ? { ...state, streaming: applyDelta(state.streaming ?? [], record.assistantMessageEvent) } : state;
    case 'message_end': {
      const ended = addMessage(state, record.message);
      return isRecord(record.message) && record.message.role === 'assistant' ? { ...ended, streaming: undefined } : ended;
    }
    case 'tool_execution_start':
      return typeof record.toolCallId === 'string' ? { ...state, tools: { ...state.tools, [record.toolCallId]: { text: '', isError: false, running: true } } } : state;
    case 'tool_execution_update':
      return typeof record.toolCallId === 'string' && isRecord(record.partialResult) ? { ...state, tools: { ...state.tools, [record.toolCallId]: { text: contentText(record.partialResult.content), isError: false, running: true } } } : state;
    case 'tool_execution_end':
      return typeof record.toolCallId === 'string' && isRecord(record.result) ? { ...state, tools: { ...state.tools, [record.toolCallId]: { text: contentText(record.result.content), isError: record.isError === true, running: false } } } : state;
    case 'extension_ui_request':
      return applyUiRequest(state, record);
    case 'bridge_ui_resolved':
      return { ...state, dialogs: state.dialogs.filter(dialog => dialog.id !== record.id) };
    case 'response':
      return applyResponse(state, record);
    case 'bash_execution_update':
      return typeof record.id === 'string' ? updateShell(state, record.id, entry => ({ ...entry, output: entry.output + String(record.delta ?? '') })) : state;
    case 'compaction_start':
      return { ...state, compacting: true };
    case 'compaction_end': {
      const settled = { ...state, compacting: false };
      if (isRecord(record.result)) return append(settled, { kind: 'notice', level: 'info', text: 'compacted' });
      // A failed /compact also fails its command, whose response reports it; automatic compaction has none.
      return typeof record.errorMessage === 'string' && record.reason !== 'manual' ? append(settled, { kind: 'notice', level: 'error', text: record.errorMessage }) : settled;
    }
    case 'session_info_changed':
      return { ...state, name: typeof record.name === 'string' && record.name ? record.name : undefined };
    case 'bridge_error':
    case 'extension_error':
      return append(state, { kind: 'notice', level: 'error', text: String(record.error ?? '') });
    case 'queue_update': {
      const messages = (value: unknown, kind: QueuedMessage['kind']) => Array.isArray(value) ? value.map((message): QueuedMessage => ({ kind, text: queuedText(String(message)), ...answerOf(String(message)) })) : [];
      const queued = [...messages(record.steering, 'steer'), ...messages(record.followUp, 'followUp')];
      // An answer that left the queue is on its way into the conversation, so its block stays locked until it is there.
      const answering = { ...state.answering };
      for (const { answer } of state.queued) if (answer) answering[answer.id] = { fields: answer.fields, request: LEFT_QUEUE };
      for (const { answer } of queued) if (answer) delete answering[answer.id];
      return { ...state, queued, answering };
    }
    case 'auto_retry_start':
      return append(state, { kind: 'notice', level: 'warning', text: String(record.errorMessage ?? 'retrying') });
    default:
      return state;
  }
}
