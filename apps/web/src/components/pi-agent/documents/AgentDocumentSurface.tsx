import type { Answer } from 'pi-better-show';
import { flushSync } from 'react-dom';
import { ArrowLeft, Check, Copy, MessageSquare, Pencil, Send, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { copyToClipboard } from '../../../lib/clipboard.js';
import { useTranslation } from '../../../lib/i18n/index.js';
import type { TranslationKey } from '../../../lib/i18n/en.js';
import { documentDrafts, useDocumentDraft, type WritingComment } from '../../../lib/pi-agent/document-drafts.js';
import { type AgentDocument, documentAnswerId, type DocumentContent, type DocumentProblem, documentProblem, useAgentDocuments } from '../../../lib/pi-agent/documents.js';
import { usePiAgent } from '../../../lib/pi-agent/session.js';
import { answeredBlocks } from '../../../lib/pi-agent/transcript.js';
import { usePhone } from '../../../lib/use-phone.js';
import { type BlockHost, BlockMarkdown, type ChatLinks } from '../../blocks/BlockMarkdown.js';
import { Button } from '../../Button.js';
import { Tooltip } from '../../Tooltip.js';
import { sessionLinks } from '../session-links.js';
import { badgePlaces, type Line, locateQuote, markBox, type Passage, rangeLines, selectedPassage } from './anchors.js';
import { CommentComposer } from './CommentComposer.js';
import { type DocumentBlocks, documentBlocks } from './document-blocks.js';
import { DocumentPage, type PageReply } from './DocumentPage.js';
import { localReference, type PageAnswer } from './page-frame.js';
import { PageLink, SETTLE_MS } from './PageLink.js';
import './documents.css';

/** How long a selection rests before the button to comment on it shows. */
const SELECTION_REST_MS = 200;

const PROBLEMS: Record<DocumentProblem, TranslationKey> = { offline: 'agentDocument.problem.offline', unavailable: 'agentDocument.problem.unavailable', unknown: 'agentDocument.problem.unknown', gone: 'agentDocument.problem.gone', moved: 'agentDocument.problem.moved', 'too-large': 'agentDocument.problem.tooLarge', binary: 'agentDocument.problem.binary', refused: 'agentDocument.problem.refused' };

/** A document with what its Markdown needs before it is drawn. */
interface ReadyDocument {
  content: DocumentContent;
  blocks: DocumentBlocks;
}

/** The document as its file is now, read again when Pi may have changed it; the last one read stays while a later read fails. */
function useDocument(id: string): { ready?: ReadyDocument; problem?: DocumentProblem; } {
  const { read, asset, revision, available } = useAgentDocuments();
  const { connected } = usePiAgent();
  const [ready, setReady] = useState<ReadyDocument>();
  const [problem, setProblem] = useState<DocumentProblem>();
  const rev = useRef<string>();
  useEffect(() => {
    let current = true;
    const load = async () => {
      const content = await read(id, rev.current);
      if (content.unchanged) return;
      const blocks = await documentBlocks(content.kind === 'markdown' ? content.text ?? '' : '', path => asset(id, path).then(({ mime, data }) => `data:${mime};base64,${data}`, () => undefined));
      if (!current) return;
      rev.current = content.rev;
      setReady({ content, blocks });
    };
    load().then(() => current && setProblem(undefined), error => current && setProblem(documentProblem(error)));
    return () => {
      current = false;
    };
  }, [id, read, asset, revision, available, connected]);
  return { ready, problem };
}

/** Fills the prose's images, which keep their source in `data-image`, from the document's folder. */
function useProseImages(root: React.RefObject<HTMLElement>, content: DocumentContent | undefined) {
  const { asset } = useAgentDocuments();
  useEffect(() => {
    const element = root.current;
    if (!element || content?.kind !== 'markdown') return;
    const fill = () => {
      for (const image of element.querySelectorAll<HTMLImageElement>('img[data-image]')) {
        const path = localReference(image.dataset.image!);
        image.removeAttribute('data-image');
        if (path) asset(content.id, path).then(({ mime, data }) => image.src = `data:${mime};base64,${data}`, () => undefined);
      }
    };
    fill();
    // The block library loads later and draws the prose again.
    const observer = new MutationObserver(fill);
    observer.observe(element, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [root, content, asset]);
}

interface Mark {
  /** The comment's id, or `writing` for the passage being commented on. */
  id: string;
  /** Tells the passage from the one marked before it under the same id. */
  passage: string;
  lines: Line[];
}
const passageKey = ({ quote, start }: { quote: string; start?: number; }) => `${start}:${quote}`;

/** Where each comment's passage is on the page, followed as the page is laid out again and as a table or code around it scrolls; one that is not found has no mark. */
function useMarks(page: React.RefObject<HTMLElement>, root: React.RefObject<HTMLElement>, passages: readonly { id: string; quote: string; start?: number; }[], drawn: unknown): Mark[] {
  const [marks, setMarks] = useState<Mark[]>([]);
  const key = JSON.stringify(passages);
  useLayoutEffect(() => {
    const element = root.current, origin = page.current;
    if (!element || !origin) return;
    let frame = 0;
    let found: { id: string; passage: string; range: Range; }[] = [];
    const measure = () => setMarks(found.map(({ range, ...mark }) => ({ ...mark, lines: rangeLines(range, element, origin) })));
    const place = () => {
      const wanted = JSON.parse(key) as typeof passages;
      found = wanted.flatMap(({ id, quote, start }) => {
        const range = quote && start !== undefined ? locateQuote(element, quote, start) : undefined;
        return range ? [{ id, passage: passageKey({ quote, start }), range }] : [];
      });
      measure();
    };
    place();
    // Drawn before the scrolled frame is, or the marks would trail behind their text.
    const scrolled = () => {
      if (found.length) flushSync(measure);
    };
    element.addEventListener('scroll', scrolled, { capture: true, passive: true });
    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    };
    const mutations = new MutationObserver(later);
    mutations.observe(element, { childList: true, subtree: true });
    const size = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(later);
    size?.observe(element);
    return () => {
      cancelAnimationFrame(frame);
      element.removeEventListener('scroll', scrolled, { capture: true });
      mutations.disconnect();
      size?.disconnect();
    };
  }, [page, root, key, drawn]);
  return marks;
}

/** The passage the person has selected in the document, once the selection rests. */
function useSelectedPassage(root: React.RefObject<HTMLElement>, page: React.RefObject<HTMLElement>, on: boolean): [Passage | undefined, () => void] {
  const [passage, setPassage] = useState<Passage>();
  useEffect(() => {
    if (!on) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const changed = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setPassage(root.current && page.current ? selectedPassage(root.current, page.current) : undefined), SELECTION_REST_MS);
    };
    // The reading area's own scroll carries the button along; one inside it, as a wide table's, moves the passage away from it.
    const element = root.current;
    document.addEventListener('selectionchange', changed);
    element?.addEventListener('scroll', changed, { capture: true, passive: true });
    return () => {
      clearTimeout(timer);
      document.removeEventListener('selectionchange', changed);
      element?.removeEventListener('scroll', changed, { capture: true });
    };
  }, [root, page, on]);
  return [passage, useCallback(() => setPassage(undefined), [])];
}

/** Takes what the document covers out of the keyboard's and a screen reader's reach while it is open; it stays mounted, unsaved text, caret and scroll included. */
function useCovered(surface: React.RefObject<HTMLElement>, phone: boolean, zoomed: boolean) {
  useEffect(() => {
    const column = surface.current?.parentElement;
    if (!column) return;
    const page = column.querySelector(':scope > .notes-main > .browse-columns');
    // Beside the Notes page's sidebar the lists stay usable; elsewhere the document covers the whole page.
    const covered = page && !phone && !zoomed ? [...page.querySelectorAll('.browse-column-note, .browse-column-list')].filter(element => element.matches('.browse-column-note') || page.getAttribute('data-list') === 'main') : [...column.children].filter(element => element !== surface.current);
    if (zoomed) covered.push(...document.querySelectorAll('.note-overlay'));
    if (phone) covered.push(...document.querySelectorAll('#assistant-dock'));
    const taken = covered.filter(element => !element.hasAttribute('inert'));
    for (const element of taken) element.setAttribute('inert', '');
    return () => {
      for (const element of taken) element.removeAttribute('inert');
    };
  }, [surface, phone, zoomed]);
}

function CopyDocument({ text }: { text: string; }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  const label = t(copied ? 'common.copied' : 'agentDocument.copy');
  return (
    <Tooltip label={label}>
      <Button size='icon' aria-label={label} onClick={() => void copyToClipboard(text).then(setCopied)}>{copied ? <Check aria-hidden='true' /> : <Copy aria-hidden='true' />}</Button>
    </Tooltip>
  );
}

/** An answer the page in the frame asked to send. The page's own script may have asked, so it goes only from this button, with its words in view. */
interface AskedAnswer {
  answer: Answer;
  text: string;
  reply: (reply: PageReply) => void;
  since: number;
}

function Surface({ document: shown, zoomed }: { document: AgentDocument; zoomed: boolean; }) {
  const { t } = useTranslation();
  const agent = usePiAgent();
  const documents = useAgentDocuments();
  const { id } = shown;
  const { close, sendAnswer, sendFeedback, asset } = documents;
  const { ready, problem } = useDocument(id);
  const content = ready?.content;
  const draft = useDocumentDraft(id);
  const phone = usePhone();
  const surface = useRef<HTMLElement>(null), page = useRef<HTMLDivElement>(null), body = useRef<HTMLDivElement>(null);
  useCovered(surface, phone, zoomed);
  useProseImages(body, content);
  const framed = content?.kind === 'html' || content?.kind === 'react';
  const readAsset = useCallback((path: string) => asset(id, path), [asset, id]);

  // The document takes the keyboard's place, and gives it back; a card's button, gone while its document is open, takes it back itself.
  useEffect(() => {
    const before = document.activeElement;
    surface.current?.focus({ preventScroll: true });
    return () => {
      if (before instanceof HTMLElement && before.isConnected) {
        requestAnimationFrame(() => {
          if (document.activeElement === null || document.activeElement === document.body) before.focus({ preventScroll: true });
        });
      }
    };
  }, []);

  const { writing, comments, sending } = draft;
  const passages = useMemo(() => [...comments.filter(comment => comment.id !== writing?.id), ...writing ? [{ id: 'writing', quote: writing.quote, start: writing.start }] : []].map(({ id, quote, start }) => ({ id, quote, start })), [comments, writing]);
  const marks = useMarks(page, body, passages, ready);
  const places = badgePlaces(marks.map(mark => mark.id === 'writing' ? undefined : mark.lines.at(-1)));
  const [selected, clearSelected] = useSelectedPassage(body, page, Boolean(content) && !framed);
  const [framePassage, setFramePassage] = useState('');
  const passage: Passage | undefined = framed ? framePassage ? { quote: framePassage } : undefined : selected;
  const [listOpen, setListOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [asked, setAsked] = useState<AskedAnswer>();
  const asking = useRef(false);
  const [link, setLink] = useState<{ href: string; serial: number; }>();
  const pressLink = useCallback((href: string) => setLink(before => ({ href, serial: (before?.serial ?? 0) + 1 })), []);

  const change = (next: (draft: ReturnType<typeof documentDrafts.get>) => ReturnType<typeof documentDrafts.get>) => documentDrafts.update(id, next);
  /** The draft with the comment being typed among the comments; an empty one is dropped. */
  const added = (current: ReturnType<typeof documentDrafts.get>) => {
    const { writing, ...rest } = current;
    if (!writing?.text.trim()) return rest;
    const { id: known, ...comment } = { ...writing, text: writing.text.trim() };
    return { ...rest, comments: known && rest.comments.some(entry => entry.id === known) ? rest.comments.map(entry => entry.id === known ? { ...entry, text: comment.text } : entry) : [...rest.comments, { ...comment, id: crypto.randomUUID() }] };
  };
  // Starting another comment keeps the one being typed.
  const write = (next: WritingComment) => {
    change(current => next.id !== undefined && current.writing?.id === next.id ? current : { ...added(current), writing: next });
    setListOpen(false);
    clearSelected();
    document.getSelection()?.removeAllRanges();
  };
  const remove = (comment: string) => change(current => ({ ...current, comments: current.comments.filter(entry => entry.id !== comment), ...current.writing?.id === comment ? { writing: undefined } : {} }));

  const explain = (problem: string) => problem === 'offline' ? t('agentDocument.offline') : problem === 'too-large' ? t('agentDocument.tooLargeToSend') : t('agentDocument.notSent', { reason: problem });
  const send = async () => {
    setReason('');
    const problem = await sendFeedback({ id, title: content?.title ?? shown.title, display: shown.display });
    if (problem === undefined) setListOpen(false);
    else setReason(explain(problem));
  };

  const answers = useMemo(() => answeredBlocks(agent.transcript), [agent.transcript]);
  const { session, notebooks, repositories } = agent;
  const links = useMemo<ChatLinks | undefined>(() => {
    const links = sessionLinks(session, notebooks, repositories);
    // A document outside Pi's folder has no place its relative links could start from.
    if (!links || shown.display.startsWith('~/')) return undefined;
    const folder = shown.display.includes('/') ? shown.display.slice(0, shown.display.lastIndexOf('/')) : '';
    return { ...links, base: { ...links.base, folder: [links.base.folder, folder].filter(Boolean).join('/') } };
  }, [session, notebooks, repositories, shown.display]);
  const blocks = ready?.blocks;
  const imageUrl = useCallback((reference: string) => blocks?.images.get(reference), [blocks]);
  // Kept through each word Pi writes, since a block draws again when what answers it changes.
  const deliver = useRef<NonNullable<BlockHost['onAnswer']>>(() => undefined);
  useEffect(() => {
    deliver.current = (block, answer, text) => {
      const key = blocks?.keys[block];
      if (key === undefined) return t('agentDocument.problem.refused');
      const problem = sendAnswer(shown, key, answer, text);
      return problem && explain(problem);
    };
  });
  const onAnswer = useCallback<NonNullable<BlockHost['onAnswer']>>((block, answer, text) => deliver.current(block, answer, text), []);
  const host = useMemo<BlockHost>(() => ({ deferImages: true, imageUrl, onAnswer, answers: Object.fromEntries((blocks?.keys ?? []).flatMap((key, index) => answers[documentAnswerId(id, key)] ? [[index, answers[documentAnswerId(id, key)]]] : [])) }), [imageUrl, onAnswer, blocks, answers, id]);

  const askToSend = (answer: PageAnswer, reply: (reply: PageReply) => void) => {
    // The question the person is reading stays as it is, so a click meant for it sends nothing else.
    if (asking.current) return reply({ accepted: false, reason: 'busy' });
    asking.current = true;
    const refuse = () => {
      asking.current = false;
      reply({ accepted: false, reason: 'refused' });
    };
    void import('pi-better-show').then(({ encodeAnswer }) => {
      const text = encodeAnswer({ kind: answer.kind, fields: answer.fields } as Answer);
      if (!text.trim()) return refuse();
      // The text is all the person sees, so it is all that goes: the fields behind it may say more.
      setAsked({ answer: { kind: answer.kind, fields: [] } as Answer, text, reply, since: performance.now() });
    }).catch(refuse);
  };
  const settleAsked = (go: boolean) => {
    if (!asked || (go && performance.now() - asked.since < SETTLE_MS)) return;
    const problem = go ? sendAnswer(shown, `page.${Date.now()}`, asked.answer, asked.text) : 'cancelled';
    if (go && problem) return setReason(explain(problem));
    asked.reply({ accepted: !problem, ...problem ? { reason: problem } : {} });
    asking.current = false;
    setAsked(undefined);
  };

  const written = framed || phone || !writing ? undefined : marks.find(mark => mark.id === 'writing' && mark.passage === passageKey(writing))?.lines;
  const composerAt = written?.length ? { left: Math.min(...written.map(line => line.left)), top: written[0].top, bottom: written.at(-1)!.top + written.at(-1)!.height } : undefined;
  const docked = !composerAt;
  const composer = writing && <CommentComposer writing={writing} at={composerAt} onChange={text => change(current => current.writing ? { ...current, writing: { ...current.writing, text } } : current)} onCancel={() => change(current => ({ ...current, writing: undefined }))} onAdd={() => change(added)} />;
  const count = comments.length;
  const busy = Boolean(sending);
  const overall = <input className='agent-document-overall' value={draft.overall} disabled={busy} placeholder={t('agentDocument.overall')} aria-label={t('agentDocument.overall')} onChange={event => change(current => ({ ...current, overall: event.target.value }))} />;
  const said = shown.shows.at(-1)?.reason;
  return (
    <section
      ref={surface}
      className='agent-document'
      data-zoomed={zoomed || undefined}
      tabIndex={-1}
      aria-label={content?.title ?? shown.title}
      {...phone ? { role: 'dialog', 'aria-modal': true } : {}}
      onKeyDown={event => {
        if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        if (listOpen) setListOpen(false);
        else close();
      }}
    >
      <header className='agent-document-header'>
        <button type='button' className='agent-document-back' onClick={close}>
          <ArrowLeft aria-hidden='true' />
          {t(phone ? 'agentDocument.backToChat' : 'agentDocument.backToNote')}
        </button>
        <p className='agent-document-name'>{phone ? content?.title ?? shown.title : said || shown.display}</p>
        {content?.text !== undefined && <CopyDocument text={content.text} />}
        {!phone && (
          <Tooltip label={t('agentDocument.close')}>
            <Button size='icon' aria-label={t('agentDocument.close')} onClick={close}>
              <X aria-hidden='true' />
            </Button>
          </Tooltip>
        )}
      </header>
      {problem && <p className='agent-document-problem' role='alert'>{t(PROBLEMS[problem])}{content && ` ${t('agentDocument.lastRead')}`}</p>}
      {!content && !problem && <p className='agent-document-problem' role='status'>{t('agentDocument.loading')}</p>}
      {content?.kind === 'text' && shown.kind === 'react' && <p className='agent-document-problem' role='status'>{t('agentDocument.sourceOnly')}</p>}
      {content && framed ? <DocumentPage content={content} asset={readAsset} onSelect={setFramePassage} onLink={pressLink} onAnswer={askToSend} /> : (
        <div className='agent-document-scroll'>
          {content && (
            <div ref={page} className='agent-document-page' data-kind={content.kind}>
              <div ref={body} className='agent-document-body'>{content.kind === 'markdown' && <BlockMarkdown text={content.text ?? ''} links={links} host={host} />}{content.kind === 'text' && <pre>{content.text}</pre>}{content.kind === 'image' && <img src={`data:${content.mime};base64,${content.data}`} alt={content.title} />}</div>
              <div className='agent-document-marks'>
                {marks.map(({ id: mark, lines }, at) => {
                  const number = comments.findIndex(comment => comment.id === mark) + 1, place = places[at];
                  return (
                    <div key={mark}>
                      {lines.map((line, index) => {
                        const box = markBox(line);
                        return box && <span key={index} className='agent-document-mark' data-writing={mark === 'writing' || undefined} style={box} />;
                      })}
                      {number > 0 && place && (
                        <button
                          type='button'
                          className='agent-document-badge'
                          style={place}
                          disabled={busy}
                          aria-label={t('agentDocument.commentNumber', { number, text: comments[number - 1].text })}
                          onClick={() => write(comments[number - 1])}
                        >
                          {number}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
              {!docked && composer}
              {passage?.at && !phone && !busy && (
                <Button
                  size='small'
                  className='agent-document-pick'
                  data-above={passage.at.above || undefined}
                  style={{ left: `max(0px, min(${passage.at.left}px, 100% - 110px))`, top: passage.at.above ? passage.at.top - 6 : passage.at.bottom + 6 }}
                  onPointerDown={event => event.preventDefault()}
                  onClick={() => write({ quote: passage.quote, start: passage.start, text: '' })}
                >
                  <MessageSquare aria-hidden='true' />
                  {t('agentDocument.comment')}
                </Button>
              )}
            </div>
          )}
        </div>
      )}
      {docked && composer}
      {asked && (
        <div className='agent-document-asked' role='group' aria-label={t('agentDocument.pageAsks')}>
          <p>{t('agentDocument.pageAsks')}</p>
          <pre>{asked.text}</pre>
          <div className='agent-document-composer-actions'>
            <Button className='agent-document-plain' onClick={() => settleAsked(false)}>{t('common.cancel')}</Button>
            <Button variant='primary' onClick={() => settleAsked(true)}>{t('agentDocument.send')}</Button>
          </div>
        </div>
      )}
      {link && <PageLink key={link.serial} href={link.href} onClose={() => setLink(undefined)} />}
      {listOpen && (
        <div className='agent-document-list' role='group' aria-label={t('agentDocument.comments')}>
          <ol>
            {comments.map((comment, index) => (
              <li key={comment.id}>
                <span className='agent-document-number' aria-hidden='true'>{index + 1}</span>
                <div>
                  {comment.quote && <p className='agent-document-quote'>{comment.quote}</p>}
                  <p>{comment.text}</p>
                </div>
                <Button
                  size='icon'
                  disabled={busy}
                  aria-label={t('agentDocument.editComment', { number: index + 1 })}
                  onClick={() => write(comment)}
                >
                  <Pencil aria-hidden='true' />
                </Button>
                <Button
                  size='icon'
                  disabled={busy}
                  aria-label={t('agentDocument.deleteComment', { number: index + 1 })}
                  onClick={() => remove(comment.id)}
                >
                  <Trash2 aria-hidden='true' />
                </Button>
              </li>
            ))}
          </ol>
          {phone && overall}
        </div>
      )}
      {content && (
        <footer className='agent-document-footer'>
          {reason && <p className='agent-document-reason' role='alert'>{reason}</p>}
          {passage && (phone || framed) && !writing && !busy
            ? (
              <Button className='agent-document-count' onPointerDown={event => event.preventDefault()} onClick={() => write({ quote: passage.quote, start: passage.start, text: '' })}>
                <MessageSquare aria-hidden='true' />
                {t('agentDocument.commentOnSelection')}
              </Button>
            )
            : (
              <button type='button' className='agent-document-count' aria-expanded={listOpen} disabled={!count && !phone} onClick={() => setListOpen(open => !open)}>
                <MessageSquare aria-hidden='true' />
                <span role='status'>{busy ? t('agentDocument.sending') : count ? t(count === 1 ? 'agentDocument.unsentOne' : 'agentDocument.unsent', { count }) : t(content.kind === 'image' ? 'agentDocument.hintImage' : 'agentDocument.hint')}</span>
              </button>
            )}
          {!phone && overall}
          <Button variant='primary' className='agent-document-send' disabled={busy || (!count && !draft.overall.trim())} onClick={() => void send()}>
            <Send aria-hidden='true' />
            {t('agentDocument.send')}
          </Button>
        </footer>
      )}
    </section>
  );
}

/**
 * The document Pi showed, over the note area with the conversation beside it, and full screen on a phone. The note stays as it is
 * underneath. Opening something else on the page puts the document away; its unsent comments wait for it (see `documentDrafts`).
 */
export function AgentDocumentSurface({ zoomed = false }: { /** A note is zoomed, which covers the page and so the place the document would take. */ zoomed?: boolean; }) {
  const { opened, documents, close } = useAgentDocuments();
  const { pathname, search } = useLocation();
  const address = pathname + search;
  const [openedAt, setOpenedAt] = useState({ opened, address });
  if (openedAt.opened !== opened) setOpenedAt({ opened, address });
  const moved = opened !== null && openedAt.opened === opened && openedAt.address !== address;
  useEffect(() => {
    if (moved) close();
  }, [moved, close]);
  // The row of the note underneath has nowhere to go, so pressing it uncovers the note.
  useEffect(() => {
    if (opened === null) return;
    const pressed = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest('.browse-column-list .focus-row[data-open]')) close();
    };
    document.addEventListener('click', pressed);
    return () => document.removeEventListener('click', pressed);
  }, [opened, close]);
  const shown = documents.find(entry => entry.id === opened);
  return shown && !moved ? <Surface key={shown.id} document={shown} zoomed={zoomed} /> : null;
}
