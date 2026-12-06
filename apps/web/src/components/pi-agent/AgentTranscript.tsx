import { Tooltip } from '../Tooltip.js';
import { AlertTriangle, ChevronRight, CircleCheck, CircleX, Info, LoaderCircle, SquareTerminal, Wrench } from 'lucide-react';
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { NoteHtml } from '../NoteHtml.js';
import { type ChatLinkBase, renderChatMarkdown } from '../../lib/markdown.js';
import { type AssistantBlock, focusLabel, type ShellEntry, type TranscriptState } from '../../lib/pi-agent/transcript.js';
import { useTranslation } from '../../lib/i18n/index.js';

const OUTPUT_LIMIT = 4000;

/** One line naming a tool call's main argument: a path, a command or a pattern. */
function argsSummary(args: unknown): string {
  if (typeof args !== 'object' || args === null) return '';
  const record = args as Record<string, unknown>;
  const main = record.path ?? record.command ?? record.pattern ?? record.query ?? record.url ?? record.question;
  if (typeof main === 'string') return main;
  const json = JSON.stringify(args);
  return json === '{}' ? '' : json;
}

type ToolBlock = Extract<AssistantBlock, { type: 'toolCall'; }>;
type ToolState = 'pending' | 'running' | 'error' | 'done';

function toolState(block: ToolBlock, transcript: TranscriptState): ToolState {
  const outcome = transcript.tools[block.id];
  return !outcome ? 'pending' : outcome.running ? 'running' : outcome.isError ? 'error' : 'done';
}

function ToolCall({ block, transcript }: { block: ToolBlock; transcript: TranscriptState; }) {
  const { t } = useTranslation();
  const outcome = transcript.tools[block.id];
  const state = toolState(block, transcript);
  const Icon = state === 'running' || state === 'pending' ? LoaderCircle : state === 'error' ? CircleX : CircleCheck;
  const output = outcome?.text ?? '';
  return (
    <details className='pi-agent-tool' data-state={state}>
      <summary>
        <Wrench aria-hidden='true' />
        <span className='pi-agent-tool-name'>{block.name}</span>
        <Tooltip label={argsSummary(block.args)}>
          <span className='pi-agent-tool-args'>{argsSummary(block.args)}</span>
        </Tooltip>
        <Icon aria-label={t(`piAgent.tool.${state}`)} className='pi-agent-tool-state' />
      </summary>
      {block.args !== undefined && <pre className='pi-agent-pre'>{JSON.stringify(block.args, null, 2)}</pre>}
      {output && <pre className='pi-agent-pre'>{clip(output)}</pre>}
    </details>
  );
}

/**
 * Two or more tool calls in a row, as one summary row ("Ran 2 tools: bash, read") that opens onto the calls. The group
 * is open while a call runs and stays open when one failed; the reader's own toggle wins over that until it changes.
 */
function ToolGroup({ blocks, transcript }: { blocks: ToolBlock[]; transcript: TranscriptState; }) {
  const { t } = useTranslation();
  const states = blocks.map(block => toolState(block, transcript));
  const working = blocks.find((_, index) => states[index] === 'running' || states[index] === 'pending');
  const failed = states.includes('error');
  const state = working ? 'running' : failed ? 'error' : 'done';
  const automatic = state !== 'done';
  const [chosen, setChosen] = useState<boolean | null>(null);
  const [wasAutomatic, setWasAutomatic] = useState(automatic);
  // The reader's choice answers the state the group was in; a new state (a call starts, or fails) opens it afresh.
  if (wasAutomatic !== automatic) {
    setWasAutomatic(automatic);
    setChosen(null);
  }
  const open = chosen ?? automatic;
  const names = [...new Set(blocks.map(block => block.name))];
  const Icon = state === 'running' ? LoaderCircle : state === 'error' ? CircleX : CircleCheck;
  return (
    <details className='pi-agent-tool-group' data-state={state} open={open} onToggle={event => event.currentTarget.open !== open && setChosen(event.currentTarget.open)}>
      <summary>
        <ChevronRight aria-hidden='true' className='pi-agent-tool-group-chevron' />
        <span className='pi-agent-tool-group-text'>{working ? t('piAgent.toolGroup.running', { name: working.name, count: blocks.length }) : t('piAgent.toolGroup', { count: blocks.length, names: names.join(', ') })}</span>
        <Icon aria-label={t(`piAgent.tool.${state === 'running' ? 'running' : state}`)} className='pi-agent-tool-state' />
      </summary>
      <div className='pi-agent-tool-group-body'>{blocks.map((block, index) => <ToolCall key={block.id || index} block={block} transcript={transcript} />)}</div>
    </details>
  );
}

const clip = (output: string) => output.length > OUTPUT_LIMIT ? `${output.slice(0, OUTPUT_LIMIT)}\n…` : output;

/** A command the user ran with `!`, in a tool call's card: `!!` marks one kept out of Pi's context. */
function ShellRun({ entry }: { entry: ShellEntry; }) {
  const { t } = useTranslation();
  const state = entry.running ? 'running' : entry.cancelled || (entry.exitCode !== undefined && entry.exitCode !== 0) ? 'error' : 'done';
  const Icon = state === 'running' ? LoaderCircle : state === 'error' ? CircleX : CircleCheck;
  const label = entry.cancelled ? t('piAgent.shell.cancelled') : entry.exitCode !== undefined && entry.exitCode !== 0 ? t('piAgent.shell.exit', { code: entry.exitCode }) : t(`piAgent.tool.${state}`);
  return (
    <details className='pi-agent-tool pi-agent-shell' data-state={state} open={entry.running || undefined}>
      <summary>
        <SquareTerminal aria-hidden='true' />
        <span className='pi-agent-tool-name'>{entry.excluded ? '!!' : '!'}</span>
        <Tooltip label={entry.command}>
          <span className='pi-agent-tool-args'>{entry.command}</span>
        </Tooltip>
        {entry.excluded && (
          <Tooltip label={t('piAgent.shell.excludedHint')}>
            <span className='pi-agent-badge'>{t('piAgent.shell.excluded')}</span>
          </Tooltip>
        )}
        <Icon aria-label={label} className='pi-agent-tool-state' />
      </summary>
      {entry.output && <pre className='pi-agent-pre'>{clip(entry.output)}</pre>}
    </details>
  );
}

/** Pi writes Markdown; the reply is re-rendered as it streams in. */
function MarkdownText({ text, links }: { text: string; links?: ChatLinks; }) {
  const html = useMemo(() => renderChatMarkdown(text, links?.base), [text, links?.base]);
  return <NoteHtml className='prose-custom pi-agent-markdown' html={html} notebookId={links?.notebookId} untrusted />;
}

/** Where reply links resolve: the session's notebook, which scopes them to its repository, and its folder. */
export interface ChatLinks {
  notebookId: string;
  base: ChatLinkBase;
}

function Blocks({ blocks, transcript, links }: { blocks: AssistantBlock[]; transcript: TranscriptState; links?: ChatLinks; }) {
  const { t } = useTranslation();
  const parts: (AssistantBlock | ToolBlock[])[] = [];
  for (const block of blocks) {
    const last = parts[parts.length - 1];
    if (block.type !== 'toolCall') parts.push(block);
    else if (Array.isArray(last)) last.push(block);
    else parts.push([block]);
  }
  return (
    <>
      {parts.map((part, index) => {
        if (Array.isArray(part)) return part.length > 1 ? <ToolGroup key={part[0].id || index} blocks={part} transcript={transcript} /> : <ToolCall key={part[0].id || index} block={part[0]} transcript={transcript} />;
        if (part.type === 'text') return part.text ? <MarkdownText key={index} text={part.text} links={links} /> : null;
        if (part.type === 'thinking') {
          return (
            <details key={index} className='pi-agent-thinking'>
              <summary>{t('piAgent.thinking')}</summary>
              <p className='pi-agent-text'>{part.text}</p>
            </details>
          );
        }
        return null;
      })}
    </>
  );
}

const NOTICE_ICONS = { info: Info, warning: AlertTriangle, error: CircleX };
/** How near the bottom still counts as at it, so a fraction of a pixel never stops the list following. */
const PIN_SLACK_PX = 24;

/** The conversation: sent messages with the note they named, Pi's replies with its tool calls, and notices; `children` follow the latest entry, as Pi's open questions do. */
export function AgentTranscript({ transcript, links, children }: { transcript: TranscriptState; links?: ChatLinks; children?: ReactNode; }) {
  const { t } = useTranslation();
  const list = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  // Follows the latest entry while the reader is at the bottom, which the list starts at, so a restored history
  // opens on its end; reading further up stops following. Scrolls only this list; scrollIntoView would also
  // move the panels around it.
  const pinned = useRef(true);
  const follow = () => {
    if (list.current && pinned.current) list.current.scrollTop = list.current.scrollHeight;
  };
  useLayoutEffect(follow, [transcript]);
  // Markdown, math and diagrams can grow after they render, so the list keeps its end in view as they do.
  useEffect(() => {
    if (!content.current || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(follow);
    observer.observe(content.current);
    return () => observer.disconnect();
  }, []);
  const onScroll = () => {
    const element = list.current;
    if (element) pinned.current = element.scrollHeight - element.scrollTop - element.clientHeight < PIN_SLACK_PX;
  };
  return (
    <div ref={list} className='pi-agent-transcript' aria-live='polite' onScroll={onScroll}>
      <div ref={content} className='pi-agent-transcript-content'>
        {transcript.entries.length === 0 && !transcript.streaming && transcript.dialogs.length === 0 && <p className='pi-agent-empty'>{t('piAgent.empty')}</p>}
        {transcript.entries.map(entry => {
          if (entry.kind === 'user') {
            return (
              <div key={entry.key} className='pi-agent-message' data-role='user'>
                {(entry.skill || entry.focus || entry.files) && (
                  <span className='pi-agent-chips'>
                    {entry.skill && (
                      <Tooltip label={t('piAgent.skillChip')}>
                        <span className='pi-agent-focus-chip' data-kind='skill'>/skill:{entry.skill}</span>
                      </Tooltip>
                    )}
                    {entry.focus && (
                      <Tooltip label={entry.focus.file}>
                        <span className='pi-agent-focus-chip'>{focusLabel(entry.focus)}</span>
                      </Tooltip>
                    )}
                    {entry.files?.map((file, index) => (
                      <Tooltip key={index} label={t('piAgent.fileChip', { name: file })}>
                        <span className='pi-agent-focus-chip' data-kind='file'>{file}</span>
                      </Tooltip>
                    ))}
                  </span>
                )}
                {entry.text && <p className='pi-agent-text'>{entry.text}</p>}
              </div>
            );
          }
          if (entry.kind === 'assistant') {
            return (
              <div key={entry.key} className='pi-agent-message' data-role='assistant'>
                <Blocks blocks={entry.blocks} transcript={transcript} links={links} />
                {entry.error && <p role='alert' className='pi-agent-error'>{entry.error}</p>}
              </div>
            );
          }
          if (entry.kind === 'shell') return <ShellRun key={entry.key} entry={entry} />;
          const Icon = NOTICE_ICONS[entry.level];
          return (
            <p key={entry.key} className='pi-agent-notice' data-level={entry.level}>
              <Icon aria-hidden='true' />
              {entry.text === 'compacted' ? t('piAgent.compacted') : entry.text}
            </p>
          );
        })}
        {transcript.streaming && (
          <div className='pi-agent-message' data-role='assistant' data-streaming='true'>
            <Blocks blocks={transcript.streaming} transcript={transcript} links={links} />
          </div>
        )}
        {(transcript.compacting || (transcript.running && !transcript.streaming)) && (
          <p className='pi-agent-working'>
            <LoaderCircle aria-hidden='true' />
            {t(transcript.compacting ? 'piAgent.compacting' : 'piAgent.working')}
          </p>
        )}
        {children}
      </div>
    </div>
  );
}
