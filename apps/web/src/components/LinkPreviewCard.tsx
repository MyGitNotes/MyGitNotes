import { type KeyboardEvent, type MouseEvent, type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { LayoutGrid, Maximize2 } from 'lucide-react';
import type { NoteListItem } from '@mygitnotes/core/note-query';
import { isCompilationPath } from '@mygitnotes/core/compilation';
import { useTranslation } from '../lib/i18n/index.js';
import { useStatusLabel } from '../lib/status-color.js';
import type { LinkHoverTarget } from '../lib/use-link-hover-card.js';
import type { HoverCardProps } from '../lib/use-hover-card.js';
import type { LinkTarget } from '../lib/workspace-link-target.js';
import type { NotebookConfig } from '../lib/types.js';
import { headingSlug, type PublishedLinkProblem } from '../lib/workspace-links.js';
import { renderNoteKept } from '../lib/rendered-note-cache.js';
import { noteLanguageTag } from '../lib/note-language.js';
import { isSlideNote } from '../lib/slides/note.js';
import { youtubeLabels } from '../lib/youtube-embed.js';
import { LoadingStatus } from './LoadingStatus.js';
import { NoteHtml } from './NoteHtml.js';
import './focus-list.css';

const CARD_WIDTH = 480;
const GAP = 6;
const MARGIN = 8;

/**
 * Where the card goes: below the link, or above it when there is no room below, kept inside the window. When it fits on neither side
 * it takes the roomier one with `maxHeight` that room, so it never covers the link; its body scrolls. It is held by the edge facing
 * the link (`top` below it, `bottom` above it), so content that grows or shrinks once it is placed never moves it over the link.
 */
export function linkCardPosition(link: Pick<DOMRect, 'left' | 'top' | 'bottom'>, size: { width: number; height: number; }, viewport: { width: number; height: number; }): { left: number; maxHeight: number; } & ({ top: number; } | { bottom: number; }) {
  const left = Math.max(MARGIN, Math.min(link.left, viewport.width - size.width - MARGIN));
  const below = viewport.height - MARGIN - (link.bottom + GAP), above = link.top - GAP - MARGIN;
  const downward = size.height <= below || size.height > above && below >= above;
  const maxHeight = Math.max(0, downward ? below : above);
  return downward ? { left, maxHeight, top: link.bottom + GAP } : { left, maxHeight, bottom: viewport.height - (link.top - GAP) };
}

export interface LinkPreviewCardProps {
  target: LinkHoverTarget;
  cardRef: RefObject<HTMLDivElement>;
  cardProps: HoverCardProps;
  /** What the link leads to, read once the card opens. */
  resolve: (link: HTMLElement) => Promise<LinkTarget>;
  /** Follows the link to what it leads to, as clicking it does; `newTab` for a Cmd or Ctrl click. */
  follow: (target: LinkTarget, newTab: boolean) => void;
  /** Follows a link inside the card, opening its note where the card's own link would. */
  followInCard: (link: HTMLElement, newTab: boolean) => void;
  /** Opens the note in zoom. */
  onZoom?: (note: NoteListItem, anchor: string) => void;
  /** The Add to Focus action for a note, or undefined when it cannot join one; offered only for a link in a Focus pane. */
  addToFocus?: (note: NoteListItem) => (() => void) | undefined;
  /** Called after an action that leaves the card with nothing to show. */
  onDone: () => void;
}

/** What the link leads to, read once for the link the card opened on. */
function useLinkTarget(link: HTMLElement, resolve: LinkPreviewCardProps['resolve']): LinkTarget | undefined {
  const [read, setRead] = useState<{ link: HTMLElement; target: LinkTarget; }>();
  useEffect(() => {
    let current = true;
    resolve(link).then(target => current && setRead({ link, target }), (error: Error) => current && setRead({ link, target: { kind: 'error', message: error.message } }));
    return () => {
      current = false;
    };
    // The card is keyed by its opening, so one read serves it.
  }, [link]); // eslint-disable-line react-hooks/exhaustive-deps
  return read?.link === link ? read.target : undefined;
}

/** The note read as Focus's read view reads it, scrolled to the link's heading. */
function NoteBody({ note, anchor }: { note: NoteListItem; anchor: string; }) {
  const { t } = useTranslation();
  const body = useRef<HTMLDivElement>(null);
  const tableLabel = t('preview.scrollableTable');
  const slides = isSlideNote(note.metadata);
  const noteLang = noteLanguageTag(note.metadata);
  const content = note.content ?? '';
  const html = useMemo(() => renderNoteKept(content, note.path, tableLabel, youtubeLabels(t), note.notebookId, { slides: slides ? 'preview' : undefined, noteLang }), [content, note.path, note.notebookId, tableLabel, t, slides, noteLang]);
  useLayoutEffect(() => {
    const scroller = body.current;
    if (!scroller || !anchor) return;
    const slug = headingSlug(anchor);
    const heading = [...scroller.querySelectorAll<HTMLElement>('[data-heading-slug]')].find(node => node.dataset.headingSlug === slug);
    if (heading) scroller.scrollTop += heading.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
  }, [html, anchor]);
  return (
    <div ref={body} className='link-preview-body' tabIndex={0}>
      <NoteHtml className='prose-custom screen-markdown' html={html} notebookId={note.notebookId} components />
    </div>
  );
}

/**
 * A link's preview beside it: a note's title, which follows the link, its body as the read view shows it, and Open in zoom and (in a
 * Focus pane) Add to Focus; any other target says what it is with the action clicking the link takes.
 */
export function LinkPreviewCard({ target, cardRef, cardProps, resolve, follow, followInCard, onZoom, addToFocus, onDone }: LinkPreviewCardProps) {
  const { t } = useTranslation();
  const link = target.anchor;
  const resolved = useLinkTarget(link, resolve);
  const [position, setPosition] = useState<ReturnType<typeof linkCardPosition>>();
  // The side is chosen for the loading line, then for what was read, and again when the window is resized. What grows later (a
  // diagram drawing, an image loading) only fills the room that side has, growing away from the link.
  useLayoutEffect(() => {
    const element = cardRef.current;
    if (!element) return;
    const place = () => {
      // Measured under the stylesheet's height limit alone, so the room an earlier placement held the card to does not pick the side.
      const body = element.querySelector('.link-preview-body');
      const scrolled = body?.scrollTop ?? 0;
      const held = element.style.maxHeight;
      element.style.maxHeight = '';
      const { width, height } = element.getBoundingClientRect();
      element.style.maxHeight = held;
      // The body, briefly taller, may have lost part of its scroll to the link's heading.
      if (body) body.scrollTop = scrolled;
      setPosition(linkCardPosition(target.rect, { width: width || CARD_WIDTH, height }, { width: window.innerWidth, height: window.innerHeight }));
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [target, cardRef, resolved]);

  const act = (run: () => void) => () => {
    run();
    onDone();
  };
  /** Follows the link as a click on it would: in a new tab with Cmd or Ctrl. */
  const followFrom = (target: LinkTarget) => (event: MouseEvent<HTMLElement>) => {
    follow(target, event.metaKey || event.ctrlKey);
    onDone();
  };
  // A link in the card follows as links do, opening its note where the card's own link would; it opens no card of its own.
  const clickInside = (event: MouseEvent<HTMLElement>) => {
    const inner = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-workspace-link]') : null;
    if (!inner || event.button !== 0) return;
    event.preventDefault();
    followInCard(inner, event.ctrlKey || event.metaKey);
    onDone();
  };
  const keyInside = (event: KeyboardEvent<HTMLElement>) => {
    const inner = event.target instanceof HTMLElement && event.target.matches('[data-workspace-link]:not(a[href])') ? event.target : null;
    if (!inner || !['Enter', ' '].includes(event.key)) return;
    event.preventDefault();
    followInCard(inner, false);
    onDone();
  };

  const note = resolved?.kind === 'note' ? resolved.note : resolved?.kind === 'route' ? resolved.note : undefined;
  const anchor = resolved?.kind === 'note' ? resolved.anchor : '';
  const published = resolved?.kind === 'note' || resolved?.kind === 'route' ? resolved.published : undefined;
  const focusAction = note && link.closest('[data-focus-pane]') ? addToFocus?.(note) : undefined;
  const title = note?.title ?? link.textContent?.trim() ?? '';

  return createPortal(
    <div
      ref={cardRef}
      role='group'
      aria-label={t('links.previewLabel', { title })}
      className='note-hover-card link-preview-card'
      data-link-preview
      style={position ? { ...position, maxHeight: `min(60vh, ${position.maxHeight}px)` } : { left: -9999, top: 0 }}
      {...cardProps}
      onClick={clickInside}
      onKeyDown={event => {
        keyInside(event);
        cardProps.onKeyDown(event);
      }}
    >
      {!resolved && <LoadingStatus className='link-preview-status'>{t('links.previewLoading')}</LoadingStatus>}
      {resolved && note && (
        <>
          <h3 className='note-hover-title'>
            <button type='button' className='link-preview-title' onClick={followFrom(resolved)}>{note.title}</button>
          </h3>
          {!isCompilationPath(note.path) && <NoteBody note={note} anchor={anchor} />}
          {published && <PublishedWarning problem={published} statuses={resolved.kind === 'note' ? resolved.notebook.statuses : undefined} />}
          <div className='note-hover-actions'>
            {onZoom && (
              <button
                type='button'
                className='ui-button ui-button-small'
                onClick={act(() => onZoom(note, anchor))}
              >
                <Maximize2 aria-hidden='true' />
                {t('focus.zoomNote')}
              </button>
            )}
            {focusAction && (
              <button type='button' className='ui-button ui-button-small' onClick={act(focusAction)}>
                <LayoutGrid aria-hidden='true' />
                {t('focus.addTo')}
              </button>
            )}
          </div>
        </>
      )}
      {resolved && !note && <OtherTarget target={resolved} heading={title} onOpen={followFrom(resolved)} />}
      {resolved && !note && published && <PublishedWarning problem={published} statuses={undefined} />}
    </div>,
    // A link in a modal dialog (a deck played with showModal) sits in the top layer, over anything portaled to the body.
    link.closest<HTMLElement>('dialog[open]') ?? document.body,
  );
}

/**
 * Why the link will not work once its notebook is published: its target's status is not published, the target is not on the site,
 * or it is written as an app address or a relative file link.
 */
function PublishedWarning({ problem, statuses }: { problem: PublishedLinkProblem; statuses: NotebookConfig['statuses']; }) {
  const { t } = useTranslation();
  const labelOf = useStatusLabel(statuses ?? []);
  const text = problem.kind === 'notebook' ? t('links.unpublishedNotebook') : problem.kind === 'app-route' ? t('links.unpublishedAppRoute') : problem.kind === 'relative' ? t('links.unpublishedRelative') : t('links.unpublishedStatus', { status: problem.status ? labelOf(problem.status) : t('notes.noStatus') });
  return <p className='link-preview-warning'>{text}</p>;
}

/** A target that is no note: what it is, and the action clicking the link takes; a missing or unreadable one says so. */
function OtherTarget({ target, heading, onOpen }: { target: LinkTarget; heading: string; onOpen: (event: MouseEvent<HTMLElement>) => void; }) {
  const { t } = useTranslation();
  const problem = target.kind === 'missing' ? t('links.missing') : target.kind === 'invalid' ? t('links.invalid') : target.kind === 'error' ? target.message ?? t('links.loadFailed') : undefined;
  if (problem) return <p className='link-preview-status' role='alert'>{problem}</p>;
  const kind = target.kind === 'folder' ? t('links.kindFolder') : target.kind === 'asset' ? t('links.kindAsset') : target.kind === 'file' ? t('links.kindFile') : target.kind === 'anchor' ? t('links.kindHeading') : t('links.kindPage');
  const where = target.kind === 'folder' || target.kind === 'file' ? target.path : target.kind === 'asset' ? target.asset.path : target.kind === 'anchor' ? target.anchor : target.kind === 'route' ? target.url : '';
  return (
    <>
      <h3 className='note-hover-title'>{heading || where}</h3>
      <dl className='note-hover-fields'>
        <div className='note-hover-field'>
          <dt>{kind}</dt>
          <dd>
            <span className='note-hover-path'>{where}</span>
          </dd>
        </div>
      </dl>
      <div className='note-hover-actions'>
        <button type='button' className='ui-button ui-button-small' onClick={onOpen}>{t('links.open')}</button>
      </div>
    </>
  );
}
