import type { AssistantBlock, TranscriptState } from './transcript.js';

export type ToolBlock = Extract<AssistantBlock, { type: 'toolCall'; }>;
/** `stopped` is a call that never ran, as when the run was stopped before it. */
export type ToolState = 'pending' | 'running' | 'error' | 'done' | 'stopped';

/** What a tool does, in the words the panel uses for it instead of the tool's own name. */
export type ToolKind = 'read' | 'search' | 'edit' | 'command' | 'tool';
export const TOOL_KINDS: readonly ToolKind[] = ['read', 'search', 'edit', 'command', 'tool'];
const KINDS: Record<string, ToolKind> = { read: 'read', mygitnotes_read_note: 'read', mygitnotes_read_agent_file: 'read', grep: 'search', find: 'search', ls: 'search', mygitnotes_list_changes: 'search', mygitnotes_list_templates: 'search', edit: 'edit', write: 'edit', mygitnotes_write_note: 'edit', mygitnotes_edit_note: 'edit', mygitnotes_delete_note: 'edit', bash: 'command' };
export const toolKind = (name: string): ToolKind => Object.hasOwn(KINDS, name) ? KINDS[name] : 'tool';

/** Whether Pi may still run a call: it runs those of the reply it is at, never those of a reply that was stopped or that something follows. */
function awaitsCall(transcript: TranscriptState, id: string): boolean {
  if (!transcript.running) return false;
  const holds = (blocks: readonly AssistantBlock[]) => blocks.some(block => block?.type === 'toolCall' && block.id === id);
  if (transcript.streaming) return holds(transcript.streaming);
  for (let index = transcript.entries.length - 1; index >= 0; index--) {
    const entry = transcript.entries[index];
    if (entry.kind === 'assistant') return entry.error === undefined && holds(entry.blocks);
    if (entry.kind === 'user') return false;
  }
  return false;
}

export function toolState(block: ToolBlock, transcript: TranscriptState): ToolState {
  const outcome = transcript.tools[block.id];
  if (!outcome) return awaitsCall(transcript, block.id) ? 'pending' : 'stopped';
  return outcome.running ? 'running' : outcome.isError ? 'error' : 'done';
}

/** One line naming a tool call's main argument: a path, a command or a pattern. */
export function argsSummary(args: unknown): string {
  if (typeof args !== 'object' || args === null) return '';
  const record = args as Record<string, unknown>;
  const main = record.path ?? record.command ?? record.pattern ?? record.query ?? record.url ?? record.question;
  if (typeof main === 'string') return main;
  const json = JSON.stringify(args);
  return json === '{}' ? '' : json;
}

export interface ToolCount {
  kind: ToolKind;
  active: boolean;
  count: number;
}

/** How many of each kind of call a group holds, finished ones first; a file read or changed several times counts once. */
export function countTools(blocks: readonly ToolBlock[], transcript: TranscriptState): { counts: ToolCount[]; failed: number; } {
  const groups = new Map<string, Set<string>>();
  let failed = 0;
  for (const block of blocks) {
    const state = toolState(block, transcript);
    if (state === 'error') failed++;
    if (state === 'stopped') continue;
    const kind = toolKind(block.name);
    const active = state === 'pending' || state === 'running';
    const path = (kind === 'read' || kind === 'edit') && typeof block.args === 'object' && block.args !== null ? (block.args as { path?: unknown; }).path : undefined;
    const key = `${active ? 1 : 0}${TOOL_KINDS.indexOf(kind)}`;
    groups.set(key, (groups.get(key) ?? new Set()).add(typeof path === 'string' ? `path:${path}` : `call:${block.id}`));
  }
  const counts = [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([key, calls]): ToolCount => ({ kind: TOOL_KINDS[Number(key[1])], active: key[0] === '1', count: calls.size }));
  return { counts, failed };
}

/** What Pi is doing at this moment. `asking` waits for the person, not for Pi. */
export type ActivityKind = ToolKind | 'compacting' | 'asking' | 'thinking' | 'writing' | 'working';
export interface Activity {
  kind: ActivityKind;
  /** Changes when Pi turns to something else, so the time shown is that of the present activity. */
  key: string;
}

/** Pi's present activity, or nothing while it rests. */
export function activityOf(transcript: TranscriptState): Activity | undefined {
  if (transcript.compacting) return { kind: 'compacting', key: 'compacting' };
  if (transcript.dialogs.length) return { kind: 'asking', key: `asking:${transcript.dialogs[0].id}` };
  if (!transcript.running) return undefined;
  // Pi runs tools of its last reply only.
  for (let index = transcript.entries.length - 1; index >= 0; index--) {
    const entry = transcript.entries[index];
    if (entry.kind !== 'assistant') continue;
    const call = entry.blocks.find((block): block is ToolBlock => block.type === 'toolCall' && transcript.tools[block.id]?.running === true);
    if (call) return { kind: toolKind(call.name), key: `tool:${call.id}` };
    break;
  }
  const latest = transcript.streaming?.filter(Boolean).at(-1);
  const kind = latest?.type === 'thinking' ? 'thinking' : latest?.type === 'text' && latest.text ? 'writing' : 'working';
  return { kind, key: `${kind}:${transcript.nextKey}` };
}
