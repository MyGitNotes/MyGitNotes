import { type Answer, type BlockSegment, encodeAnswer, type InvalidSegment, parse } from 'pi-better-show';
import { configure, type PbsElement, TAGS } from 'pi-better-show/elements';
import { CircleCheck } from 'lucide-react';
import { memo, type RefObject, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button } from '../Button.js';
import { useTranslation } from '../../lib/i18n/index.js';
import { BlockDiagram } from './BlockDiagram.js';
import { carriesHiddenWords, elementData, isClosed, isInteractive, splitOptions, withOwnNames } from './block-answer.js';
import { AgentProse, type BlockFields, type BlockHost, type BlockMarkdownProps } from './BlockMarkdown.js';
import './blocks.css';

/** Image URLs a host resolved. The package's default would load any http(s) image a review names, telling its server the text was read. */
const resolvedImages = new Set<string>();
const INLINE_IMAGE = /^data:image\/(?:png|jpe?g|gif|webp);base64,/i;
configure({ imageUrl: ref => resolvedImages.has(ref) || INLINE_IMAGE.test(ref) ? ref : undefined });

/** The review with each item's image as the host's URL, or without one. */
function withHostImages(segment: BlockSegment, imageUrl: BlockHost['imageUrl']): BlockSegment {
  if (segment.kind !== 'review') return segment;
  const items = segment.data.items.map(({ image, ...item }) => {
    if (image === undefined) return item;
    const url = INLINE_IMAGE.test(image) ? image : imageUrl?.(image);
    if (url !== undefined) resolvedImages.add(url);
    return url === undefined ? item : { ...item, image: url };
  });
  return { ...segment, data: { ...segment.data, items } };
}

/** One `pbs-*` element, given its data and answer as properties. New data clears what the person typed, so it is set only when its content changes. */
function Element({ kind, data, answered, off, className, onAnswer }: { kind: BlockSegment['kind']; data: unknown; answered?: BlockFields; /** It cannot be used now. */ off?: boolean; className?: string; onAnswer?: (answer: Answer) => void; }) {
  const element = useRef<PbsElement>(null);
  const { language } = useTranslation();
  const dataKey = useMemo(() => JSON.stringify(data), [data]);
  useLayoutEffect(() => {
    element.current!.data = JSON.parse(dataKey) as unknown;
  }, [dataKey]);
  const answeredKey = answered && JSON.stringify(answered);
  useLayoutEffect(() => {
    element.current!.answered = answeredKey === undefined ? undefined : JSON.parse(answeredKey) as BlockFields;
  }, [answeredKey]);
  useLayoutEffect(() => {
    element.current!.toggleAttribute('inert', Boolean(off));
  }, [off]);
  const deliver = useRef(onAnswer);
  // Before the block can be seen, so no click on it goes unheard.
  useLayoutEffect(() => {
    deliver.current = onAnswer;
  });
  useLayoutEffect(() => {
    const current = element.current!;
    const take = (event: Event) => {
      // The host takes the answer, so the element stays open until the host lists it as sent.
      event.preventDefault();
      deliver.current?.((event as CustomEvent<Answer>).detail);
    };
    current.addEventListener('pbs-answer', take);
    return () => current.removeEventListener('pbs-answer', take);
  }, []);
  // React 18 passes a custom element's props on as attributes, so its class is `class`.
  const Tag = TAGS[kind] as 'div';
  return <Tag ref={element as unknown as RefObject<HTMLDivElement>} {...{ class: className, density: 'compact' }} lang={language} />;
}

/** An answered options block: only the picked card, with the others a click away, since the rejected ones fill half a narrow panel. */
function PickedOption({ segment, answered }: { segment: Extract<BlockSegment, { kind: 'options'; }>; answered: BlockFields; }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const key = JSON.stringify(answered);
  const { picked, others } = useMemo(() => splitOptions(segment.data, JSON.parse(key) as BlockFields), [segment, key]);
  const count = others.options.length;
  return (
    <>
      <Element kind='options' className='pbs-picked' data={picked} answered={answered} />
      <div className='block-sent'>
        <CircleCheck aria-hidden='true' />
        <span role='status'>{t('blocks.sent')}</span>
        {count > 0 && <button type='button' className='block-link' aria-expanded={open} onClick={() => setOpen(current => !current)}>{open ? t('blocks.options.hide') : count === 1 ? t('blocks.options.other') : t('blocks.options.others', { count })}</button>}
      </div>
      {open && <Element kind='options' className='pbs-others' data={others} answered={[]} />}
    </>
  );
}

const Block = memo(function Block({ segment: given, host }: { segment: BlockSegment; host?: BlockHost; }) {
  const { t } = useTranslation();
  // The text is parsed again whenever it grows; the same block keeps its first parse, as new data would clear what the person typed.
  const [kept, setKept] = useState(given);
  if (kept.raw !== given.raw || kept.index !== given.index) setKept(given);
  const segment = useMemo(() => withOwnNames(kept), [kept]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  /** The answer the person is reading before it goes, with the exact text. */
  const [confirming, setConfirming] = useState<{ answer: Answer; text: string; } | null>(null);
  const sending = useRef(false);
  const wrap = useRef<HTMLDivElement>(null);
  const data = useMemo(() => elementData(withHostImages(segment, host?.imageUrl)), [segment, host?.imageUrl]);
  const interactive = isInteractive(segment.kind);
  const answered = interactive ? host?.answers?.[segment.index] : undefined;
  const locked = answered !== undefined;
  // Locking replaces the control that was pressed, so the keyboard's place moves to the block instead of the page's start.
  const held = useRef(false);
  useLayoutEffect(() => {
    if (!locked) return;
    if (held.current && !wrap.current?.contains(document.activeElement)) wrap.current?.focus({ preventScroll: true });
    held.current = false;
  }, [locked]);

  const send = async (answer: Answer, text: string) => {
    if (sending.current || !host?.onAnswer) return;
    sending.current = held.current = true;
    setConfirming(null);
    setProblem('');
    setBusy(true);
    let reason: string | undefined;
    try {
      reason = await host.onAnswer(segment.index, answer, text);
    } catch (error) {
      reason = (error as Error).message;
    }
    sending.current = false;
    setBusy(false);
    if (!reason) return;
    held.current = false;
    setProblem(reason);
  };
  const take = (answer: Answer) => {
    if (!interactive || locked || sending.current || !host?.onAnswer) return;
    const text = encodeAnswer(answer);
    if (carriesHiddenWords(segment, answer.fields)) setConfirming({ answer, text });
    else void send(answer, text);
  };

  return (
    <div ref={wrap} className='agent-block' data-kind={segment.kind} data-answered={locked || undefined} tabIndex={-1}>
      {segment.kind === 'mermaid' ? <BlockDiagram source={segment.data.source} /> : segment.kind === 'options' && answered ? <PickedOption segment={segment} answered={answered} /> : <Element kind={segment.kind} data={data} answered={answered} off={busy || (interactive && !locked && !host?.onAnswer)} onAnswer={take} />}
      {confirming && !locked && (
        <div
          className='block-confirm'
          role='group'
          aria-label={t('blocks.confirm')}
          onKeyDown={event => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            setConfirming(null);
          }}
        >
          <p>{t('blocks.confirm')}</p>
          <pre>{confirming.text}</pre>
          <div className='block-confirm-actions'>
            <Button onClick={() => setConfirming(null)}>{t('blocks.confirm.back')}</Button>
            <Button
              variant='primary'
              autoFocus
              onClick={() => void send(confirming.answer, confirming.text)}
            >
              {t('blocks.confirm.send')}
            </Button>
          </div>
        </div>
      )}
      {(busy || problem) && <p className='block-note' role={problem ? 'alert' : 'status'} data-tone={problem ? 'error' : undefined}>{problem || t('blocks.sending')}</p>}
    </div>
  );
}, (before, after) => before.segment.raw === after.segment.raw && before.segment.index === after.segment.index && before.host?.onAnswer === after.host?.onAnswer && before.host?.imageUrl === after.host?.imageUrl && fieldsKey(before) === fieldsKey(after));

const fieldsKey = ({ segment, host }: { segment: BlockSegment; host?: BlockHost; }) => JSON.stringify(host?.answers?.[segment.index]);

/** A block that does not fit its kind: its source, and why it could not be drawn. */
function InvalidBlock({ segment }: { segment: InvalidSegment; }) {
  const { t } = useTranslation();
  return (
    <figure className='block-invalid'>
      <figcaption>{t('blocks.invalid', { kind: segment.kind, error: segment.error })}</figcaption>
      <pre>{segment.source}</pre>
    </figure>
  );
}

/** Names each segment for React: a block by its content, so one added above it does not redraw it and lose what was typed; prose by its place. */
function segmentKeys(segments: ReturnType<typeof parse>): string[] {
  const seen = new Map<string, number>();
  return segments.map((segment, index) => {
    if (segment.type !== 'block') return `${index}`;
    const content = `${segment.kind}:${JSON.stringify(segment.data)}`, copies = seen.get(content) ?? 0;
    seen.set(content, copies + 1);
    return `${content}:${copies}`;
  });
}

/** Agent-written text split into prose and blocks, each drawn; the lazy half of `BlockMarkdown`. */
export default function BlockSegments({ text, links, host, streaming, proseClassName }: BlockMarkdownProps) {
  const segments = useMemo(() => parse(text), [text]);
  const keys = useMemo(() => segmentKeys(segments), [segments]);
  return (
    <>
      {segments.map((segment, index) => {
        // Cut short, as when Pi is stopped, a block may offer an answer Pi had not finished writing.
        const unfinished = index === segments.length - 1 && segment.type !== 'markdown' && (streaming || isInteractive(segment.kind)) && !isClosed(segment.raw);
        if (segment.type === 'markdown') return <AgentProse key={keys[index]} text={segment.text} links={links} deferImages={host?.deferImages} className={proseClassName} />;
        if (unfinished) return <AgentProse key={`text:${index}`} text={segment.raw} links={links} deferImages={host?.deferImages} className={proseClassName} />;
        return segment.type === 'invalid' ? <InvalidBlock key={keys[index]} segment={segment} /> : <Block key={keys[index]} segment={segment} host={host} />;
      })}
    </>
  );
}
