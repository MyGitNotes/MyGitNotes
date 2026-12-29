import { Check, ChevronRight, CircleCheck, CircleMinus, CircleX, LoaderCircle } from 'lucide-react';
import { useState } from 'react';
import { Tooltip } from '../Tooltip.js';
import { argsSummary, countTools, type ToolBlock, toolKind, type ToolState, toolState } from '../../lib/pi-agent/tools.js';
import type { TranscriptState } from '../../lib/pi-agent/transcript.js';
import type { TurnPart } from '../../lib/pi-agent/turns.js';
import { type TranslationKey, useTranslation } from '../../lib/i18n/index.js';

const OUTPUT_LIMIT = 4000;
export const clip = (output: string) => output.length > OUTPUT_LIMIT ? `${output.slice(0, OUTPUT_LIMIT)}\n…` : output;

const ICONS: Record<ToolState, typeof Check> = { pending: LoaderCircle, running: LoaderCircle, error: CircleX, done: Check, stopped: CircleMinus };

/** One tool call: what it does in plain words and what it works on, opening onto what it was given and answered. */
export function ToolCall({ block, transcript }: { block: ToolBlock; transcript: TranscriptState; }) {
  const { t } = useTranslation();
  const state = toolState(block, transcript);
  const kind = toolKind(block.name);
  const output = transcript.tools[block.id]?.text ?? '';
  const args = argsSummary(block.args);
  const Icon = ICONS[state];
  return (
    <details className='pi-agent-tool' data-state={state}>
      <summary>
        <Tooltip label={kind === 'tool' ? undefined : block.name}>
          <span className='pi-agent-tool-name'>{kind === 'tool' ? block.name : t(`piAgent.toolKind.${kind}`)}</span>
        </Tooltip>
        <Tooltip label={args}>
          <span className='pi-agent-tool-args'>{args}</span>
        </Tooltip>
        <Icon role='img' aria-label={t(`piAgent.tool.${state}`)} className='pi-agent-tool-state' />
      </summary>
      {block.args !== undefined && <pre className='pi-agent-pre'>{JSON.stringify(block.args, null, 2)}</pre>}
      {output && <pre className='pi-agent-pre'>{clip(output)}</pre>}
    </details>
  );
}

export function Thinking({ text }: { text: string; }) {
  const { t } = useTranslation();
  return (
    <details className='pi-agent-thinking'>
      <summary>{t('piAgent.thinking')}</summary>
      <p className='pi-agent-text'>{text}</p>
    </details>
  );
}

/**
 * Tool calls that follow each other, across replies too, as one line of plain words ("Read 2 files, ran 1 command") that opens onto
 * the calls. It is open while Pi is at it (`live`) and stays open when one failed; the reader's own toggle wins over that until it changes.
 */
export function ToolGroup({ steps, transcript, live }: { steps: Extract<TurnPart, { type: 'tools'; }>['steps']; transcript: TranscriptState; /** Pi may still add calls to it. */ live: boolean; }) {
  const { t } = useTranslation();
  const calls = steps.filter((step): step is ToolBlock => step.type === 'toolCall');
  const { counts, failed } = countTools(calls, transcript);
  const state = counts.some(count => count.active) ? 'running' : failed ? 'error' : counts.length ? 'done' : 'stopped';
  const automatic = live || state === 'running' || state === 'error';
  const [chosen, setChosen] = useState<boolean | null>(null);
  const [wasAutomatic, setWasAutomatic] = useState(automatic);
  // The reader's choice answers the state the group was in; a new state (a call starts, or fails) opens it afresh.
  if (wasAutomatic !== automatic) {
    setWasAutomatic(automatic);
    setChosen(null);
  }
  const open = chosen ?? automatic;
  const phrases = counts.map(({ kind, active, count }) => t(`piAgent.tools.${kind}.${active ? 'active' : 'done'}${count === 1 ? '.one' : ''}` as TranslationKey, { count }));
  if (failed) phrases.push(t('piAgent.tools.failed', { count: failed }));
  const summary = phrases.join(t('piAgent.tools.separator')) || t('piAgent.tools.stopped');
  const Icon = state === 'done' ? CircleCheck : ICONS[state];
  return (
    <details className='pi-agent-tool-group' data-state={state} open={open} onToggle={event => event.currentTarget.open !== open && setChosen(event.currentTarget.open)}>
      <summary>
        <ChevronRight aria-hidden='true' className='pi-agent-tool-group-chevron' />
        <span className='pi-agent-tool-group-text'>{summary.charAt(0).toUpperCase() + summary.slice(1)}</span>
        <Icon role='img' aria-label={t(`piAgent.tool.${state}`)} className='pi-agent-tool-state' />
      </summary>
      <div className='pi-agent-tool-group-body'>{steps.map((step, index) => step.type === 'thinking' ? <Thinking key={index} text={step.text} /> : <ToolCall key={step.id || index} block={step} transcript={transcript} />)}</div>
    </details>
  );
}
