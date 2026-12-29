import { ShieldCheck, ShieldOff, TriangleAlert, X } from 'lucide-react';
import { forwardRef, useState } from 'react';
import { Button } from '../Button.js';
import { Tooltip } from '../Tooltip.js';
import { type PiContextUsage, type PiMcpServer, type PiSessionInfo, usePiAgent } from '../../lib/pi-agent/session.js';
import { type TranslationKey, useTranslation } from '../../lib/i18n/index.js';

const OPEN_KEY = 'mygitnotes.piAgent.infoSection';

/** Whether Pi's status is open, remembered so it stays open across reloads until the user closes it. */
export function useStatusOpen(): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(() => {
    try {
      return Boolean(localStorage.getItem(OPEN_KEY));
    } catch {
      return false;
    }
  });
  const choose = (next: boolean) => {
    setOpen(next);
    try {
      if (next) localStorage.setItem(OPEN_KEY, 'open');
      else localStorage.removeItem(OPEN_KEY);
    } catch { /* It still opens until the panel closes. */ }
  };
  return [open, choose];
}

const off = (server: PiMcpServer) => server.status === 'disabled';
const MCP_STATUSES = new Set(['connected', 'cached', 'not-connected', 'needs-auth', 'failed', 'blocked', 'disabled']);
/** How a status badge reads at a glance: working, idle, or needing attention. */
const MCP_TONES: Record<string, string> = { connected: 'ok', 'needs-auth': 'warning', failed: 'warning', blocked: 'warning' };

function useMcpStatus() {
  const { t } = useTranslation();
  return (server: PiMcpServer) => MCP_STATUSES.has(server.status) ? t(`piAgent.mcp.status.${server.status}` as TranslationKey) : server.status;
}

/** What in Pi's surroundings needs a look, one line each: a folder Pi does not trust, an MCP server that is not working. */
export function useAttention(session: PiSessionInfo | null): string[] {
  const { t } = useTranslation();
  const status = useMcpStatus();
  if (!session || session.status === 'exited') return [];
  const servers = (session.mcpServers ?? []).filter(server => MCP_TONES[server.status] === 'warning');
  return [...session.trusted === false ? [t('piAgent.untrusted')] : [], ...servers.map(server => `${server.name} ${status(server)}`)];
}

/** Token counts as the usage reads them: 1.2k, 200k. */
const tokenCount = (tokens: number | null) => tokens === null ? '?' : tokens < 1000 ? String(tokens) : `${Math.round(tokens / 100) / 10}k`.replace('.0k', 'k');
const percentText = (usage: PiContextUsage) => usage.percent === null ? '–' : `${Math.round(usage.percent)}%`;
const usageTone = (usage: PiContextUsage) => usage.percent !== null && usage.percent >= 80 ? 'warning' : undefined;
const RING = 2 * Math.PI * 5;

/** At the end of the message box's top row: how full the context is, and a warning when something needs a look. Each opens Pi's status. */
export function StatusButtons({ open, attention, onToggle, controls }: { open: boolean; attention: string[]; onToggle: (opener: HTMLElement) => void; controls: string; }) {
  const { t } = useTranslation();
  const usage = usePiAgent().contextUsage;
  const expanded = { 'aria-expanded': open, 'aria-controls': open ? controls : undefined };
  const usageLabel = usage && t('piAgent.contextUsage', { tokens: tokenCount(usage.tokens), window: tokenCount(usage.contextWindow) });
  return (
    <div className='pi-agent-indicators'>
      {attention.length > 0 && (
        <Tooltip label={attention.join('\n')}>
          <Button
            size='icon'
            className='pi-agent-attention'
            aria-label={`${t('piAgent.info.attention')}: ${attention.join(', ')}`}
            {...expanded}
            onClick={event => onToggle(event.currentTarget)}
          >
            <TriangleAlert aria-hidden='true' />
          </Button>
        </Tooltip>
      )}
      {usage && (
        <Tooltip label={usageLabel}>
          <button type='button' className='pi-agent-usage' data-tone={usageTone(usage)} aria-label={usageLabel} {...expanded} onClick={event => onToggle(event.currentTarget)}>
            <svg viewBox='0 0 14 14' aria-hidden='true'>
              <circle cx='7' cy='7' r='5' />
              <circle cx='7' cy='7' r='5' strokeDasharray={`${RING * Math.min(usage.percent ?? 0, 100) / 100} ${RING}`} transform='rotate(-90 7 7)' />
            </svg>
            {percentText(usage)}
          </button>
        </Tooltip>
      )}
    </div>
  );
}

/** An extension's report, which clamps to two lines until clicked, since some report long ones. */
function StatusLine({ name, text }: { name: string; text: string; }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <li>
      <span className='pi-agent-info-name'>{name}</span>
      <button type='button' className='pi-agent-info-text' aria-expanded={expanded} onClick={() => setExpanded(current => !current)}>{text}</button>
    </li>
  );
}

/** Pi's status, over the message box until closed: how full the context is, project trust, MCP servers and what extensions report. */
export const AgentStatus = forwardRef<HTMLElement, { id: string; onClose: () => void; }>(function AgentStatus({ id, onClose }, ref) {
  const { t } = useTranslation();
  const { session, contextUsage: usage, transcript } = usePiAgent();
  const mcpStatus = useMcpStatus();
  const servers = [...session?.mcpServers ?? []].sort((a, b) => Number(off(a)) - Number(off(b)));
  const statuses = Object.entries(transcript.statuses);
  const widgets = Object.entries(transcript.widgets).filter(([, lines]) => lines.length > 0);
  const trusted = session?.trusted;
  return (
    <section
      ref={ref}
      id={id}
      className='pi-agent-info'
      aria-label={t('piAgent.info')}
      tabIndex={-1}
      onKeyDown={event => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
    >
      <header>
        <h3>{t('piAgent.info')}</h3>
        <Tooltip label={t('piAgent.info.close')}>
          <Button size='icon' aria-label={t('piAgent.info.close')} onClick={onClose}>
            <X aria-hidden='true' />
          </Button>
        </Tooltip>
      </header>
      <div className='pi-agent-info-body'>
        {usage && (
          <>
            <h4>{t('piAgent.info.usage')}</h4>
            <p className='pi-agent-info-usage' data-tone={usageTone(usage)}>
              <span>{t('piAgent.info.tokens', { tokens: tokenCount(usage.tokens), window: tokenCount(usage.contextWindow) })}</span>
              <strong>{percentText(usage)}</strong>
              <span className='pi-agent-info-bar' aria-hidden='true'>
                <span style={{ width: `${Math.min(usage.percent ?? 0, 100)}%` }} />
              </span>
            </p>
          </>
        )}
        {trusted !== undefined && (
          <>
            <h4>{t('piAgent.info.trust')}</h4>
            {/* How to change the decision stays folded while there is nothing to change. */}
            <details className='pi-agent-info-trust' data-trusted={trusted} open={!trusted || undefined}>
              <summary>{trusted ? <ShieldCheck aria-hidden='true' /> : <ShieldOff aria-hidden='true' />} {t(trusted ? 'piAgent.trusted' : 'piAgent.untrusted')}</summary>
              <p>{t('piAgent.trustHint')}</p>
            </details>
          </>
        )}
        {servers.length > 0 && (
          <>
            <h4>{t('piAgent.info.mcp')}</h4>
            <ul>
              {servers.map(server => (
                <li key={server.name}>
                  <span className='pi-agent-info-name'>{server.name}</span>
                  <span className='pi-agent-badge' data-tone={MCP_TONES[server.status]}>{mcpStatus(server)}</span>
                  {server.toolCount > 0 && <span className='pi-agent-info-count'>{t(server.toolCount === 1 ? 'piAgent.mcp.tool' : 'piAgent.mcp.tools', { count: server.toolCount })}</span>}
                  {server.blockedReason && <small>{server.blockedReason}</small>}
                </li>
              ))}
            </ul>
          </>
        )}
        {statuses.length + widgets.length > 0 && (
          <>
            <h4>{t('piAgent.extensionInfo')}</h4>
            {statuses.length > 0 && <ul>{statuses.map(([key, text]) => <StatusLine key={key} name={key} text={text} />)}</ul>}
            {widgets.map(([key, lines]) => (
              <div key={key} className='pi-agent-info-widget'>
                <span className='pi-agent-info-name'>{key}</span>
                <pre>{lines.join('\n')}</pre>
              </div>
            ))}
          </>
        )}
        {!usage && trusted === undefined && servers.length + statuses.length + widgets.length === 0 && <p>{t('piAgent.info.none')}</p>}
      </div>
    </section>
  );
});
