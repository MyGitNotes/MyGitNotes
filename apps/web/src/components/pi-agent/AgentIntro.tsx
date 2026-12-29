import { Bot, CalendarDays, FileText, ListChecks, Play } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '../Button.js';
import { type AgentTarget, resumesConversation } from '../../lib/pi-agent/session.js';
import { headingAt } from '../../lib/pi-agent/starters.js';
import { useTranslation } from '../../lib/i18n/index.js';

/** In place of the conversation while Pi is not running: a start in the middle, or another workspace first. `reason` says why the last session ended. */
export function AgentNotRunning({ reason, onStart, onSwitchWorkspace }: { reason?: ReactNode; onStart: () => void; onSwitchWorkspace: () => void; }) {
  const { t } = useTranslation();
  return (
    <div className='pi-agent-rest'>
      <span className='pi-agent-rest-mark'>
        <Bot aria-hidden='true' />
      </span>
      {reason ?? (
        <>
          <h3>{t('piAgent.rest')}</h3>
          <p>{t(resumesConversation() ? 'piAgent.rest.resumes' : 'piAgent.rest.new')}</p>
        </>
      )}
      <Button variant='primary' onClick={onStart}>
        <Play aria-hidden='true' />
        {t('piAgent.start')}
      </Button>
      <button type='button' className='pi-agent-link' onClick={onSwitchWorkspace}>{t('piAgent.rest.switch')}</button>
    </div>
  );
}

/** Three ways into a new conversation, about the note each message will name or else the workspace. One is put into the message box to change, not sent. */
export function AgentStarters({ target, offset, onPick }: { target: AgentTarget | null; /** Where the caret is in the note's body. */ offset: number; onPick: (text: string) => void; }) {
  const { t } = useTranslation();
  const heading = target?.content ? headingAt(target.content(), offset) : undefined;
  const starters = target ? [t('piAgent.starter.open'), heading ? t('piAgent.starter.planSection').replace('{section}', () => heading) : t('piAgent.starter.plan'), t('piAgent.starter.page')] : [t('piAgent.starter.workspaceOpen'), t('piAgent.starter.workspacePlan'), t('piAgent.starter.workspacePage')];
  const icons = [ListChecks, CalendarDays, FileText];
  return (
    <section className='pi-agent-starters' aria-label={t(target ? 'piAgent.starters' : 'piAgent.starters.workspace')}>
      <h3>{t(target ? 'piAgent.starters' : 'piAgent.starters.workspace')}</h3>
      <p>{t(target ? 'piAgent.starters.hint' : 'piAgent.starters.workspaceHint')}</p>
      {starters.map((text, index) => {
        const Icon = icons[index];
        return (
          <button key={index} type='button' onClick={() => onPick(text)}>
            <Icon aria-hidden='true' />
            <span>{text}</span>
          </button>
        );
      })}
    </section>
  );
}
