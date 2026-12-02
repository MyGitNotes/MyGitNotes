import type { NoteListItem } from '@mygitnotes/core/note-query';
import { useLinkHoverCard } from '../lib/use-link-hover-card.js';
import { type LinkTarget, type LinkTargetContext, readLink, resolveLinkTarget } from '../lib/workspace-link-target.js';
import { LinkPreviewCard } from './LinkPreviewCard.js';

export interface LinkPreviewOptions {
  context: LinkTargetContext;
  /** Follows `link` to `target`, as clicking it does; `newTab` for a Cmd or Ctrl click. */
  follow: (target: LinkTarget, link: HTMLElement, newTab: boolean) => void;
  /** Follows `link` (one inside the card) as clicking it does, opening its note where `source` would. */
  open: (link: HTMLElement, newTab: boolean, source: HTMLElement) => void;
  onZoomNote?: (note: NoteListItem, anchor: string) => void;
  addToFocus?: (note: NoteListItem) => (() => void) | undefined;
}

/**
 * The preview card of a link surface's internal links; a web link keeps its icon and has none. `surfaceProps` go on the surface,
 * and `card` is rendered inside it.
 */
export function useLinkPreview({ context, follow, open, onZoomNote, addToFocus }: LinkPreviewOptions) {
  const hover = useLinkHoverCard(link => {
    const resolved = readLink(link, context).link;
    return Boolean(resolved && resolved.kind !== 'external');
  });
  // A file is not read until it is opened, so its card says it is a file and the click reports a missing one.
  const resolve = (link: HTMLElement) => resolveLinkTarget(link, context, true);
  const anchor = hover.target?.anchor;
  const card = hover.target && anchor ? <LinkPreviewCard key={hover.target.id} target={hover.target} cardRef={hover.card} cardProps={hover.cardProps} resolve={resolve} follow={(target, newTab) => follow(target, anchor, newTab)} followInCard={(link, newTab) => open(link, newTab, anchor)} onZoom={onZoomNote} addToFocus={addToFocus} onDone={() => hover.close()} /> : null;
  return { surfaceProps: hover.surfaceProps, card };
}
