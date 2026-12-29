import { FileText, Image, PanelsTopLeft } from 'lucide-react';
import { type ReactNode, useEffect, useRef } from 'react';
import { useTranslation } from '../../../lib/i18n/index.js';
import { type AgentDocument, type DocumentKind, useAgentDocuments } from '../../../lib/pi-agent/documents.js';
import type { ToolBlock } from '../../../lib/pi-agent/tools.js';
import type { TranscriptState } from '../../../lib/pi-agent/transcript.js';
import { Button } from '../../Button.js';
import './documents.css';

export function DocumentIcon({ kind }: { kind: DocumentKind; }) {
  const Icon = kind === 'image' ? Image : kind === 'html' || kind === 'react' ? PanelsTopLeft : FileText;
  return <span className='agent-document-icon' aria-hidden='true'>{<Icon />}</span>;
}

/** How many comments the person sent on `document` after `call` showed it and before Pi showed it again. */
export function commentsAfter(transcript: TranscriptState, document: AgentDocument, call: string): number {
  const calls = new Set(document.shows.flatMap(show => show.call ?? []));
  let count = 0, counting = false;
  for (const entry of transcript.entries) {
    if (entry.kind === 'assistant') { for (const block of entry.blocks) if (block?.type === 'toolCall' && calls.has(block.id)) counting = block.id === call; }
    if (counting && entry.kind === 'user' && entry.feedback?.document === document.id) count += entry.feedback.comments.length + (entry.feedback.overall ? 1 : 0);
  }
  return count;
}

/** Pi often says itself which version it shows, and may count from another one than the times it was shown here. */
const NAMES_VERSION = /第\s*[\d一二三四五六七八九十]+\s*版|\b(?:version|revision|rev\.?|v)\s*\d/i;

/** The card whose button opened the document, so the keyboard comes back to it; kept out of the card, which is drawn anew when the window turns into a phone's. */
let opener: string | undefined;

function DocumentCard({ document, call, transcript }: { document: AgentDocument; call: string; transcript: TranscriptState; }) {
  const { t } = useTranslation();
  const { opened, open, seen } = useAgentDocuments();
  const at = document.shows.findIndex(show => show.call === call), show = document.shows[at];
  const reading = opened === document.id, latest = at === document.shows.length - 1;
  const comments = commentsAfter(transcript, document, call);
  const version = at > 0 && !NAMES_VERSION.test(show.reason) ? t('agentDocument.version', { number: at + 1 }) : '';
  const about = document.state !== 'ok' ? t(document.state === 'gone' ? 'agentDocument.gone' : 'agentDocument.moved') : comments ? t(comments === 1 ? 'agentDocument.youCommentedOne' : 'agentDocument.youCommented', { count: comments }) : [show.reason, version].filter(Boolean).join(t('agentDocument.separator'));
  const fresh = latest && !seen(document) && !comments;
  const button = useRef<HTMLButtonElement>(null);
  const card = `${call} ${document.id}`;
  useEffect(() => {
    if (reading || opener !== card || opened === document.id) return;
    opener = undefined;
    if (opened === null && globalThis.document.activeElement === globalThis.document.body) button.current?.focus({ preventScroll: true });
  }, [reading, opened, card, document.id]);
  return (
    <div className='agent-document-card' data-reading={reading || undefined}>
      <DocumentIcon kind={document.kind} />
      <div className='agent-document-card-text'>
        <p>{document.title}</p>
        {about && <p>{about}</p>}
      </div>
      {reading ? <span className='agent-document-reading'>{t('agentDocument.reading')}</span> : document.state === 'ok' && (
        <Button
          ref={button}
          variant={fresh ? 'primary' : 'default'}
          aria-label={t(fresh ? 'agentDocument.openNamed' : 'agentDocument.openAgainNamed', { title: document.title })}
          onClick={() => {
            opener = card;
            open(document.id);
          }}
        >
          {t(fresh ? 'agentDocument.open' : 'agentDocument.openAgain')}
        </Button>
      )}
    </div>
  );
}

/** A `show_doc` call as a card for each document it showed; `children`, the plain tool row, where the bridge knows none of them, as without pi-better-show. */
export function DocumentCards({ block, transcript, children }: { block: ToolBlock; transcript: TranscriptState; children: ReactNode; }) {
  const { documents } = useAgentDocuments();
  const place = (document: AgentDocument) => document.shows.find(show => show.call === block.id)?.index ?? -1;
  const shown = documents.filter(document => place(document) >= 0).sort((a, b) => place(a) - place(b));
  if (!shown.length) return children;
  return <div className='agent-document-cards'>{shown.map(document => <DocumentCard key={document.id} document={document} call={block.id} transcript={transcript} />)}</div>;
}
