import { useEffect, useRef, useSyncExternalStore } from 'react';
import { mdxComponentsOn, mdxComponentsRevision, subscribeMdxComponents } from './mdx-components/availability.js';
import { type ComponentFrame, mountComponentFrame } from './mdx-components/frame.js';
import { COMPONENT_PLACEHOLDER_SELECTOR, readPlaceholder } from './mdx-components/placeholder.js';
import { componentSource } from './mdx-components/source.js';
import { observeNear } from './near-viewport.js';

/** Opens a component file (repository-relative) of a notebook in Files. */
export type OpenComponentFile = (notebookId: string, file: string) => void;

export interface MdxComponentsOptions {
  /** Whether this surface runs component blocks at all; only the read surfaces do (the spec's Surfaces table). */
  enabled: boolean;
  /** The note's notebook, which a component file is read through; without one nothing runs. */
  notebookId?: string;
  /** What the error box's 「開啟」 does; without it the box has no such button. */
  openFile?: OpenComponentFile;
}

/** The last height each block's frame drew at, by notebook, file, open tag and children, so a block drawn again keeps its place. */
const drawnHeights = new Map<string, string>();
/** The most heights kept; the oldest go first. */
const DRAWN_HEIGHT_LIMIT = 200;

function blockKey(notebookId: string, placeholder: HTMLElement): string {
  const block = readPlaceholder(placeholder);
  return 'error' in block ? '' : [notebookId, block.file, block.openTag, block.children ?? ''].join('\0');
}

/** What a block's component file reads as at `revision`: its hash (or text), or why it does not read. A change rebuilds the frame. */
async function fileVersion(notebookId: string, placeholder: HTMLElement, revision: string): Promise<string> {
  const block = readPlaceholder(placeholder);
  if ('error' in block) return `invalid:${block.error}`;
  const source = await componentSource(notebookId, block.file, revision);
  return 'error' in source ? `error:${source.error}` : `file:${source.hash || source.content}`;
}

/** Whether component frames run here: the deployment's switch, as `/api/workspace` published it. */
export function useMdxComponentsOn(): boolean {
  return useSyncExternalStore(subscribeMdxComponents, mdxComponentsOn, () => false);
}

interface Mounted {
  frame: ComponentFrame;
  /** The file's version the frame was built from, read at the revision it was built at. */
  version: Promise<string>;
  /** Puts the last drawn height back off once the frame has drawn or failed. */
  release: () => void;
}

/**
 * Runs the component blocks of the `renderNote` HTML mounted in `surface`, each in its own frame (`mountComponentFrame`), where the
 * surface asks for them, the deployment has them on and the note's notebook is known. A block's frame is built once the block comes
 * within a screen of the part of its scroller in view, never before, and stays until the HTML changes or the surface goes; a block in
 * another block's children stays its chip. On each new workspace revision a frame whose component file changed there is built again;
 * the others keep running. Elsewhere every block shows its chip and children.
 */
export function useMdxComponents(surface: { readonly current: HTMLElement | null; }, html: string, { enabled, notebookId, openFile }: MdxComponentsOptions) {
  const on = useMdxComponentsOn();
  const active = enabled && on && Boolean(notebookId);
  const open = useRef(openFile);
  useEffect(() => {
    open.current = openFile;
  });
  useEffect(() => {
    const root = surface.current;
    if (!active || !root || !notebookId) return;
    const placeholders = [...root.querySelectorAll<HTMLElement>(COMPONENT_PLACEHOLDER_SELECTOR)].filter(placeholder => !placeholder.parentElement?.closest('.mdx-component'));
    const mounted = new Map<HTMLElement, Mounted>();
    let stopped = false;
    const options = { notebookId, openFile: (file: string) => open.current?.(notebookId, file) };

    // A block drawn again (a new rendering of the note, a new revision of its file) holds the height it last drew at until it draws.
    const hold = (placeholder: HTMLElement): () => void => {
      const key = blockKey(notebookId, placeholder);
      const height = key ? drawnHeights.get(key) : undefined;
      if (!height) return () => {};
      placeholder.style.minHeight = height;
      const release = () => {
        observer.disconnect();
        placeholder.style.removeProperty('min-height');
      };
      const observer = new MutationObserver(() => {
        if (placeholder.getAttribute('data-mdx-state') !== 'loading') release();
      });
      observer.observe(placeholder, { attributes: true, attributeFilter: ['data-mdx-state'] });
      return release;
    };
    const remember = (placeholder: HTMLElement) => {
      const height = placeholder.querySelector<HTMLElement>(':scope > .mdx-component-host > .mdx-component-frame')?.style.height;
      const key = blockKey(notebookId, placeholder);
      if (!key || !height || placeholder.getAttribute('data-mdx-state') !== 'ready') return;
      drawnHeights.delete(key);
      drawnHeights.set(key, height);
      if (drawnHeights.size > DRAWN_HEIGHT_LIMIT) drawnHeights.delete(drawnHeights.keys().next().value!);
    };
    const mount = (placeholder: HTMLElement) => {
      const version = fileVersion(notebookId, placeholder, mdxComponentsRevision());
      const release = hold(placeholder);
      mounted.set(placeholder, { frame: mountComponentFrame(placeholder, options), version, release });
    };
    const unmount = (placeholder: HTMLElement) => {
      const entry = mounted.get(placeholder);
      if (!entry) return;
      remember(placeholder);
      entry.release();
      entry.frame.destroy();
      mounted.delete(placeholder);
    };

    const stops = placeholders.map(placeholder => {
      let stop: (() => void) | undefined;
      let near = false;
      stop = observeNear(placeholder, isNear => {
        if (!isNear || near) return;
        near = true;
        stop?.();
        stop = undefined;
        mount(placeholder);
      });
      // Near at once (no observer to ask): the stop came after the mount.
      if (near) {
        stop();
        stop = undefined;
      }
      return () => stop?.();
    });

    const unsubscribe = subscribeMdxComponents(() => {
      const revision = mdxComponentsRevision();
      for (const [placeholder, entry] of mounted) {
        const before = entry.version;
        const after = fileVersion(notebookId, placeholder, revision);
        entry.version = after;
        void Promise.all([before, after]).then(([was, now]) => {
          if (stopped || was === now || mounted.get(placeholder) !== entry || entry.version !== after) return;
          unmount(placeholder);
          mount(placeholder);
        }, () => undefined);
      }
    });

    return () => {
      stopped = true;
      unsubscribe();
      for (const stop of stops) stop();
      for (const placeholder of mounted.keys()) unmount(placeholder);
    };
  }, [surface, html, active, notebookId]);
}
