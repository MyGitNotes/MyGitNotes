import { AlertTriangle, ArrowDown, Check, CircleCheck, CircleX, Copy, Info, LoaderCircle, SquareTerminal } from 'lucide-react';
import { memo, type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { type BlockFields, type BlockHost, BlockMarkdown, type ChatLinks } from '../blocks/BlockMarkdown.js';
import { Tooltip } from '../Tooltip.js';
import { copyToClipboard } from '../../lib/clipboard.js';
import { type BlockAnswer, blockAnswerId } from '../../lib/pi-agent/block-answers.js';
import { answeredBlocks, focusLabel, type ShellEntry, type TranscriptEntry, type TranscriptState } from '../../lib/pi-agent/transcript.js';
import { conversationItems, type Notice, type Turn, type TurnPart } from '../../lib/pi-agent/turns.js';
import { useTranslation } from '../../lib/i18n/index.js';
import { AgentShownDocument } from './AgentShownDocument.js';
import { FeedbackMessage } from './documents/FeedbackMessage.js';
import { clip, Thinking, ToolGroup } from './AgentToolCall.js';

/** Sends a block's answer to Pi; answers with nothing once it went, or with why it did not. */
export type AnswerBlock = (answer: BlockAnswer, text: string) => string | undefined;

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
        <Icon role='img' aria-label={label} className='pi-agent-tool-state' />
      </summary>
      {entry.output && <pre className='pi-agent-pre'>{clip(entry.output)}</pre>}
    </details>
  );
}

/** One text of a reply with its blocks, which can be answered once the reply is finished and named. */
const ReplyText = memo(function ReplyText({ part, answers, links, onAnswer }: { part: Extract<TurnPart, { type: 'text'; }>; answers: Record<string, BlockFields>; links?: ChatLinks; onAnswer?: AnswerBlock; }) {
  const { stamp, text } = part.source ?? {};
  const host = useMemo<BlockHost | undefined>(() => {
    if (stamp === undefined || text === undefined) return undefined;
    const prefix = blockAnswerId(stamp, text, 0).slice(0, -1);
    const own = Object.entries(answers).filter(([id]) => id.startsWith(prefix)).map(([id, fields]) => [Number(id.slice(prefix.length)), fields] as const);
    return { answers: Object.fromEntries(own), ...(onAnswer ? { onAnswer: (block, answer, message) => onAnswer({ id: blockAnswerId(stamp, text, block), fields: answer.fields.map(([name, value]) => [name, value]) }, message) } : {}) };
  }, [stamp, text, answers, onAnswer]);
  return <BlockMarkdown text={part.text} links={links} host={host} streaming={part.streaming} proseClassName='pi-agent-markdown' />;
}, (before, after) => before.part.text === after.part.text && before.part.streaming === after.part.streaming && before.part.source?.stamp === after.part.source?.stamp && before.part.source?.text === after.part.source?.text && before.answers === after.answers && before.links === after.links && before.onAnswer === after.onAnswer);

const COPIED_MS = 1500;

/** Copies a reply as the Markdown Pi wrote. */
function CopyReply({ markdown }: { markdown: string; }) {
  const { t } = useTranslation();
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  useEffect(() => {
    if (state === 'idle') return;
    const timer = setTimeout(() => setState('idle'), COPIED_MS);
    return () => clearTimeout(timer);
  }, [state]);
  return (
    <button type='button' className='pi-agent-copy' onClick={() => void copyToClipboard(markdown).then(copied => setState(copied ? 'copied' : 'failed'))}>
      {state === 'copied' ? <Check aria-hidden='true' /> : <Copy aria-hidden='true' />}
      <span aria-live='polite'>{t(state === 'copied' ? 'piAgent.copied' : state === 'failed' ? 'piAgent.copyFailed' : 'piAgent.copy')}</span>
    </button>
  );
}

const NOTICE_ICONS = { info: Info, warning: AlertTriangle, error: CircleX };

function NoticeLine({ entry }: { entry: Notice; }) {
  const { t } = useTranslation();
  const Icon = NOTICE_ICONS[entry.level];
  return (
    <p className='pi-agent-notice' data-level={entry.level}>
      <Icon aria-hidden='true' />
      {entry.text === 'compacted' ? t('piAgent.compacted') : entry.text}
    </p>
  );
}

function Reply({ turn, live, transcript, answers, links, onAnswer }: { turn: Turn; /** Pi is still at it. */ live: boolean; transcript: TranscriptState; answers: Record<string, BlockFields>; links?: ChatLinks; onAnswer?: AnswerBlock; }) {
  return (
    <div className='pi-agent-message' data-role='assistant' data-streaming={live || undefined}>
      {turn.parts.map((part, index) => {
        switch (part.type) {
          case 'text':
            return <ReplyText key={part.key} part={part} answers={answers} links={links} onAnswer={onAnswer} />;
          case 'thinking':
            return <Thinking key={part.key} text={part.text} />;
          case 'tools':
            return <ToolGroup key={part.key} steps={part.steps} transcript={transcript} live={live && index === turn.parts.length - 1} />;
          case 'document':
            return <AgentShownDocument key={part.key} block={part.block} transcript={transcript} />;
          case 'error':
            return <p key={part.key} role='alert' className='pi-agent-error'>{part.text}</p>;
          case 'notice':
            return <NoticeLine key={part.key} entry={part.entry} />;
        }
      })}
      {turn.markdown && !live && <CopyReply markdown={turn.markdown} />}
    </div>
  );
}

function UserMessage({ entry }: { entry: Extract<TranscriptEntry, { kind: 'user'; }>; }) {
  const { t } = useTranslation();
  return (
    <div className='pi-agent-message' data-role='user'>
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
      {entry.feedback ? <FeedbackMessage feedback={entry.feedback} /> : entry.text && <p className='pi-agent-text'>{entry.text}</p>}
    </div>
  );
}

/** How near the bottom still counts as at it, so a fraction of a pixel never stops the list following. */
const PIN_SLACK_PX = 24;

/** The conversation: sent messages with the note they named, Pi's replies with its tool calls, and notices; `children` follow the latest entry, as Pi's open questions do, and `empty` stands where nothing was said yet. */
export function AgentTranscript({ transcript, links, onAnswer, empty, children }: { transcript: TranscriptState; links?: ChatLinks; onAnswer?: AnswerBlock; empty?: ReactNode; children?: ReactNode; }) {
  const { t } = useTranslation();
  const list = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  // Follows the latest entry while the reader is at the bottom, which the list starts at, so a restored history
  // opens on its end; reading further up stops following. Scrolls only this list; scrollIntoView would also
  // move the panels around it.
  const pinned = useRef(true);
  const [away, setAway] = useState(false);
  const follow = useCallback(() => {
    if (list.current && pinned.current) list.current.scrollTop = list.current.scrollHeight;
  }, []);
  useLayoutEffect(follow, [transcript, follow]);
  // Markdown, math and diagrams can grow after they render, so the list keeps its end in view as they do.
  useEffect(() => {
    if (!content.current || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(follow);
    observer.observe(content.current);
    // The list itself shrinks as the message box grows or Pi's present activity appears under it.
    observer.observe(list.current!);
    return () => observer.disconnect();
  }, [follow]);
  const onScroll = () => {
    const element = list.current;
    if (!element) return;
    pinned.current = element.scrollHeight - element.scrollTop - element.clientHeight < PIN_SLACK_PX;
    setAway(!pinned.current);
  };
  const toLatest = () => {
    pinned.current = true;
    setAway(false);
    follow();
    // The button goes away, so the keyboard continues in the conversation it scrolled.
    list.current?.focus({ preventScroll: true });
  };
  const items = useMemo(() => conversationItems(transcript), [transcript]);
  // The same answers keep their identity, so a reply is drawn again only when one of them changed.
  const answersKey = JSON.stringify(answeredBlocks(transcript));
  const answers = useMemo(() => JSON.parse(answersKey) as Record<string, BlockFields>, [answersKey]);
  return (
    <div className='pi-agent-transcript-frame'>
      <div ref={list} className='pi-agent-transcript' role='log' aria-live='polite' aria-label={t('piAgent.conversation')} tabIndex={0} onScroll={onScroll}>
        <div ref={content} className='pi-agent-transcript-content'>
          {items.length === 0 && transcript.dialogs.length === 0 && !transcript.running && empty}
          {items.map((item, index) => {
            if (item.kind === 'turn') return <Reply key={item.key} turn={item} live={transcript.running && index === items.length - 1} transcript={transcript} answers={answers} links={links} onAnswer={onAnswer} />;
            if (item.kind === 'user') return <UserMessage key={item.key} entry={item} />;
            if (item.kind === 'shell') return <ShellRun key={item.key} entry={item} />;
            return <NoticeLine key={item.key} entry={item} />;
          })}
          {children}
        </div>
      </div>
      {away && (
        <button type='button' className='pi-agent-latest' onClick={toLatest}>
          <ArrowDown aria-hidden='true' />
          {t('piAgent.toLatest')}
        </button>
      )}
    </div>
  );
}
