import { useState } from 'react';
import { useTranslation } from '../../../lib/i18n/index.js';
import { Button } from '../../Button.js';

/** How long what a page brought up has been there before a click on it counts, so none lands under a click meant for something else. */
export const SETTLE_MS = 600;

/** The address as a browser would open it, for the kinds of link a document's text may hold too. */
function openable(href: string): string | undefined {
  try {
    const url = new URL(href);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : undefined;
  } catch {
    return undefined;
  }
}

/** Where a link pressed in a page leads. The page may only say so: the person reads the address and opens it, in a new tab as any link of a document. */
export function PageLink({ href, onClose }: { href: string; onClose: () => void; }) {
  const { t } = useTranslation();
  const [since] = useState(() => performance.now());
  const url = openable(href);
  const label = t(url ? 'agentDocument.pageLink' : 'agentDocument.pageLinkInside');
  return (
    <div className='agent-document-asked' role='group' aria-label={label}>
      <p>{label}</p>
      <pre>{url ?? href}</pre>
      <div className='agent-document-composer-actions'>
        <Button className='agent-document-plain' onClick={onClose}>{t('common.close')}</Button>
        {url && (
          <a
            className='ui-button ui-button-primary'
            href={url}
            target='_blank'
            rel='noopener noreferrer'
            onClick={event => {
              if (performance.now() - since < SETTLE_MS) event.preventDefault();
              else onClose();
            }}
          >
            {t('agentDocument.openLink')}
          </a>
        )}
      </div>
    </div>
  );
}
