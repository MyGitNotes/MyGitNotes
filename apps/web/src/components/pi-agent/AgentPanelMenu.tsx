import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Ellipsis, Files, FolderCog, FolderGit2, Power, ShieldCheck } from 'lucide-react';
import { forwardRef, useRef } from 'react';
import { Button } from '../Button.js';
import { Tooltip } from '../Tooltip.js';
import { useTranslation } from '../../lib/i18n/index.js';

/** What the menu offers now; an action that is absent is not listed. */
export interface AgentMenuActions {
  /** Opens Pi's status and moves the keyboard there; called once the menu is gone. */
  onStatus?: () => void;
  /** What needs a look in Pi's status, in one line. */
  attention?: string;
  /** Lists the documents Pi showed and moves the keyboard there; called once the menu is gone. */
  onDocuments?: () => void;
  workspace?: string;
  onSwitchWorkspace?: () => void;
  onOpenAgents?: () => void;
  agentsDisabled?: boolean;
  onEnd?: () => void;
}

/** A menu item's name over a line saying more; the space between keeps them apart where they are read as one. */
function ItemText({ label, detail, tone }: { label: string; detail?: string; tone?: 'warning'; }) {
  return <span>{detail ? `${label} ` : label}{detail && <small data-tone={tone}>{detail}</small>}</span>;
}

/** The panel header's 「⋯」 menu: what is needed now and then. */
export const AgentPanelMenu = forwardRef<HTMLButtonElement, AgentMenuActions>(function AgentPanelMenu({ onStatus, attention, onDocuments, workspace, onSwitchWorkspace, onOpenAgents, agentsDisabled, onEnd }, ref) {
  const { t } = useTranslation();
  /** What the chosen item opens beside the menu. */
  const opens = useRef<() => void>();
  return (
    <DropdownMenu.Root>
      <Tooltip label={t('piAgent.menu')}>
        <DropdownMenu.Trigger asChild>
          <Button ref={ref} size='icon' className='pi-agent-more' aria-label={t('piAgent.menu')}>
            <Ellipsis aria-hidden='true' />
          </Button>
        </DropdownMenu.Trigger>
      </Tooltip>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className='focus-menu assistant-dock-menu pi-agent-menu'
          align='end'
          sideOffset={4}
          collisionPadding={8}
          aria-label={t('piAgent.menu')}
          onEscapeKeyDown={event => event.stopPropagation()}
          onCloseAutoFocus={event => {
            const open = opens.current;
            if (!open) return;
            // The keyboard goes on in what the menu opened, not back to the menu's button.
            opens.current = undefined;
            event.preventDefault();
            open();
          }}
        >
          {onStatus && (
            <DropdownMenu.Item onSelect={() => (opens.current = onStatus)}>
              <ShieldCheck aria-hidden='true' />
              <ItemText label={t('piAgent.info')} detail={attention} tone='warning' />
            </DropdownMenu.Item>
          )}
          {onDocuments && (
            <DropdownMenu.Item onSelect={() => (opens.current = onDocuments)}>
              <Files aria-hidden='true' />
              <span>{t('agentDocument.past')}</span>
            </DropdownMenu.Item>
          )}
          {(onStatus || onDocuments) && (onSwitchWorkspace || onOpenAgents) && <DropdownMenu.Separator />}
          {onSwitchWorkspace && (
            <DropdownMenu.Item onSelect={onSwitchWorkspace}>
              <FolderGit2 aria-hidden='true' />
              <ItemText label={t('piAgent.switchWorkspace')} detail={workspace} />
            </DropdownMenu.Item>
          )}
          {onOpenAgents && (
            <DropdownMenu.Item disabled={agentsDisabled} onSelect={onOpenAgents}>
              <FolderCog aria-hidden='true' />
              <span>{t('piAgent.menu.agents')}</span>
            </DropdownMenu.Item>
          )}
          {onEnd && (
            <>
              <DropdownMenu.Separator />
              <DropdownMenu.Item className='focus-menu-danger' onSelect={onEnd}>
                <Power aria-hidden='true' />
                <ItemText label={t('piAgent.end')} detail={t('piAgent.end.hint')} />
              </DropdownMenu.Item>
            </>
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
});
