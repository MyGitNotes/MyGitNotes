import { useEffect, useRef, useState } from 'react';
import type { DocumentContent } from '../../../lib/pi-agent/documents.js';
import { useTranslation } from '../../../lib/i18n/index.js';
import { PAGE_SANDBOX, type PageAnswer, pageDocument, pageMessage } from './page-frame.js';

export interface PageReply {
  accepted: boolean;
  reason?: string;
}

/**
 * An HTML or React page Pi wrote, running in its sandboxed frame. It can only say two things: which text is selected, and an answer it
 * asks to send, which the surface shows to the person first.
 */
export function DocumentPage({ content, asset, onSelect, onAnswer }: { content: DocumentContent; asset: (path: string) => Promise<{ mime: string; data: string; }>; onSelect: (quote: string) => void; onAnswer: (answer: PageAnswer, reply: (reply: PageReply) => void) => void; }) {
  const { t } = useTranslation();
  const frame = useRef<HTMLIFrameElement>(null);
  const [page, setPage] = useState<{ html: string; serial: number; }>();
  /** The frame left the page it was given, so what it shows now is not Pi's document. */
  const [left, setLeft] = useState(false);
  /** The frame element that has loaded its page; each page gets an element of its own, so a second load is another document. */
  const loaded = useRef<HTMLIFrameElement>();
  useEffect(() => {
    let current = true;
    pageDocument(content, asset).then(html => {
      if (!current) return;
      setLeft(false);
      setPage(before => ({ html, serial: (before?.serial ?? 0) + 1 }));
    }, () => current && setLeft(true));
    return () => {
      current = false;
    };
  }, [content, asset]);
  const handlers = useRef({ onSelect, onAnswer });
  useEffect(() => {
    handlers.current = { onSelect, onAnswer };
  });
  useEffect(() => {
    if (left || page === undefined) return;
    const listen = (event: MessageEvent) => {
      const own = frame.current?.contentWindow;
      const message = pageMessage(event, own);
      if (!message) return;
      if ('selection' in message) return handlers.current.onSelect(message.selection);
      const { answerId } = message.answer;
      handlers.current.onAnswer(message.answer, reply => own?.postMessage({ source: 'pbs-host', type: 'answer-result', answerId, ...reply }, '*'));
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, [left, page]);
  if (left) return <p className='agent-document-problem' role='alert'>{t('agentDocument.pageLeft')}</p>;
  if (page === undefined) return null;
  return (
    <iframe
      key={page.serial}
      ref={frame}
      className='agent-document-frame'
      title={content.title}
      sandbox={PAGE_SANDBOX}
      referrerPolicy='no-referrer'
      srcDoc={page.html}
      onLoad={({ currentTarget }) => {
        if (loaded.current === currentTarget) setLeft(true);
        loaded.current = currentTarget;
      }}
    />
  );
}
