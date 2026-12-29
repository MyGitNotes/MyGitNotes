import { LoaderCircle, MessageCircleQuestion, Square } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '../Button.js';
import { Tooltip } from '../Tooltip.js';
import { usePiAgent } from '../../lib/pi-agent/session.js';
import { activityOf } from '../../lib/pi-agent/tools.js';
import { useTranslation } from '../../lib/i18n/index.js';

/** How long since `since`, in whole seconds, counted on while shown. The clock may lag `since` by a moment, which reads as 0. */
function useElapsed(since: number | undefined): number | undefined {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (since === undefined) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [since]);
  return since === undefined ? undefined : Math.max(0, Math.floor((now - since) / 1000));
}

/** What Pi is doing now and for how long, above the message box, with Stop beside it; nothing while Pi rests. */
export function AgentActivity() {
  const { t } = useTranslation();
  const { transcript, activitySince, connected, abort } = usePiAgent();
  const activity = activityOf(transcript);
  const seconds = useElapsed(activity && activitySince);
  if (!activity) return null;
  const asking = activity.kind === 'asking';
  const minutes = Math.floor((seconds ?? 0) / 60);
  const elapsed = seconds === undefined ? '' : minutes >= 60 ? t('piAgent.elapsed.hours', { hours: Math.floor(minutes / 60), minutes: minutes % 60 }) : minutes ? t('piAgent.elapsed.minutes', { minutes, seconds: seconds % 60 }) : t('piAgent.elapsed.seconds', { seconds });
  return (
    <div className='pi-agent-activity' data-kind={activity.kind}>
      {asking ? <MessageCircleQuestion aria-hidden='true' /> : <LoaderCircle aria-hidden='true' />}
      <span role='status'>{t(connected ? `piAgent.activity.${activity.kind}` as const : 'piAgent.connecting')}</span>
      {/* Outside the live region, so a screen reader does not count along. */}
      {connected && elapsed && <span className='pi-agent-activity-time'>{elapsed}</span>}
      {transcript.running && (
        <Tooltip label={transcript.queued.length ? t('piAgent.abortQueued') : undefined}>
          <Button size='small' disabled={!connected} onClick={abort}>
            <Square aria-hidden='true' />
            {t('piAgent.abort')}
          </Button>
        </Tooltip>
      )}
    </div>
  );
}
