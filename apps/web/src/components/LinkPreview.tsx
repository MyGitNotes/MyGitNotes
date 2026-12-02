import type { NoteListItem } from '@mygitnotes/core/note-query';
import { useLinkHoverCard } from '../lib/use-link-hover-card.js';
import { type LinkTarget, type LinkTargetContext, readLink, resolveLinkTarget } from '../lib/workspace-link-target.js';
import { ApiError } from '../lib/api.js';
import { readFile } from '../lib/files-api.js';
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
  /**
   * A file with an extension is not read until it is opened: its card says it is a file and the click reports a missing one. A `.md`
   * or `.mdx` path the note lookup missed, or an extensionless path that is no note, folder or asset, is almost always a dead note
   * link (a renamed note, an old site URL), so it is read once to say so; a notebook file of that kind that exists (an excluded
   * Markdown file, an extensionless file) is rare and small, and its card still says it is a file.
   */
  const resolve = async (link: HTMLElement): Promise<LinkTarget> => {
    const target = await resolveLinkTarget(link, context, true);
    if (target.kind !== 'file' || /\.[^/]+$/.test(target.path) && !/\.mdx?$/i.test(target.path)) return target;
    try {
      await readFile(target.notebook.id, target.path);
      return target;
    } catch (error) {
      return error instanceof ApiError && (error.status === 404 || error.status === 403) ? { kind: 'missing' } : { kind: 'error' };
    }
  };
  const anchor = hover.target?.anchor;
  const card = hover.target && anchor ? <LinkPreviewCard key={hover.target.id} target={hover.target} cardRef={hover.card} cardProps={hover.cardProps} resolve={resolve} follow={(target, newTab) => follow(target, anchor, newTab)} followInCard={(link, newTab) => open(link, newTab, anchor)} onZoom={onZoomNote} addToFocus={addToFocus} onDone={() => hover.close()} /> : null;
  return { surfaceProps: hover.surfaceProps, card };
}
