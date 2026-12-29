import { X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useTranslation } from '../../../lib/i18n/index.js';
import { useAgentDocuments } from '../../../lib/pi-agent/documents.js';
import { Button } from '../../Button.js';
import { DocumentIcon } from './DocumentCards.js';
import './documents.css';

/** Every document Pi showed in this workspace, earlier conversations included, the latest first. */
export function PastDocuments({ onClose }: { /** `opened`: a document took its place, and the keyboard with it. */ onClose: (opened?: boolean) => void; }) {
  const { t, language } = useTranslation();
  const { documents, listed, open } = useAgentDocuments();
  const panel = useRef<HTMLElement>(null);
  useEffect(() => panel.current?.focus(), []);
  const day = new Intl.DateTimeFormat(language, { month: 'short', day: 'numeric' });
  return (
    <section
      ref={panel}
      className='agent-documents-panel'
      tabIndex={-1}
      aria-label={t('agentDocument.past')}
      onKeyDown={event => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
    >
      <header>
        <h2>{t('agentDocument.past')}</h2>
        <Button size='icon' aria-label={t('common.close')} onClick={() => onClose()}>
          <X aria-hidden='true' />
        </Button>
      </header>
      {!documents.length && <p className='agent-documents-empty'>{t(listed ? 'agentDocument.pastEmpty' : 'agentDocument.loading')}</p>}
      <ul>
        {documents.map(document => {
          const at = document.shows.at(-1)?.at;
          return (
            <li key={document.id}>
              <button
                type='button'
                disabled={document.state !== 'ok'}
                onClick={() => {
                  open(document.id);
                  onClose(true);
                }}
              >
                <DocumentIcon kind={document.kind} />
                <span className='agent-document-card-text'>
                  <span>{document.title}</span>
                  <span>{document.state === 'ok' ? document.display : t(document.state === 'gone' ? 'agentDocument.gone' : 'agentDocument.moved')}</span>
                </span>
                {Boolean(at) && <time dateTime={new Date(at!).toISOString()}>{day.format(at)}</time>}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
