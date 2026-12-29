import { useEffect, useRef, useState } from 'react';
import type { DocumentContent } from '../../../lib/pi-agent/documents.js';
import { useTranslation } from '../../../lib/i18n/index.js';
import { framedPage, PAGE_SANDBOX, type PageAnswer, pageDocument, pageLeft, pageMessage, pageWindow } from './page-frame.js';

export interface PageReply {
  accepted: boolean;
  reason?: string;
}

/**
 * An HTML or React page Pi wrote, running in its sandboxed frame. It can only say three things: which text is selected, which link was
 * pressed, and an answer it asks to send; the surface shows the last two to the person, who alone opens or sends them.
 */
export function DocumentPage({ content, asset, onSelect, onLink, onAnswer }: { content: DocumentContent; asset: (path: string) => Promise<{ mime: string; data: string; }>; onSelect: (quote: string) => void; onLink: (href: string) => void; onAnswer: (answer: PageAnswer, reply: (reply: PageReply) => void) => void; }) {
  const { t } = useTranslation();
  const frame = useRef<HTMLIFrameElement>(null);
  const [page, setPage] = useState<{ html: string; serial: number; }>();
  /** The page tried to go elsewhere, so what its frame shows now is not Pi's document. */
  const [left, setLeft] = useState(false);
  useEffect(() => {
    let current = true;
    pageDocument(content, asset).then(html => {
      if (!current) return;
      setLeft(false);
      setPage(before => ({ html: framedPage(html), serial: (before?.serial ?? 0) + 1 }));
    }, () => current && setLeft(true));
    return () => {
      current = false;
    };
  }, [content, asset]);
  const handlers = useRef({ onSelect, onLink, onAnswer });
  useEffect(() => {
    handlers.current = { onSelect, onLink, onAnswer };
  });
  useEffect(() => {
    if (left || page === undefined) return;
    const listen = (event: MessageEvent) => {
      const outer = frame.current?.contentWindow, own = pageWindow(outer);
      if (pageLeft(event, outer)) return setLeft(true);
      const message = pageMessage(event, own);
      if (!message) return;
      if ('selection' in message) return handlers.current.onSelect(message.selection);
      if ('link' in message) return handlers.current.onLink(message.link);
      const { answerId } = message.answer;
      handlers.current.onAnswer(message.answer, reply => own?.postMessage({ source: 'pbs-host', type: 'answer-result', answerId, ...reply }, '*'));
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, [left, page]);
  if (left) return <p className='agent-document-problem' role='alert'>{t('agentDocument.pageLeft')}</p>;
  if (page === undefined) return null;
  return <iframe key={page.serial} ref={frame} className='agent-document-frame' title={content.title} sandbox={PAGE_SANDBOX} referrerPolicy='no-referrer' srcDoc={page.html} />;
}
