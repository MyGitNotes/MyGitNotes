import { Button } from './Button.js';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import type { NoteListItem, NoteRef } from '@mygitnotes/core/note-query';
import type { AssetItem, FolderItem, NotebookConfig, NoteItem } from '../lib/types.js';
import { ApiError } from '../lib/api.js';
import { rawFileUrl, readFile } from '../lib/files-api.js';
import { noteLookupOptions, useNoteQueryScope } from '../lib/use-note-queries.js';
import { filesRoute, noteRoute } from '../lib/routes.js';
import { headingSlug } from '../lib/workspace-links.js';
import { type LinkTarget, readLink, resolveLinkTarget } from '../lib/workspace-link-target.js';
import { WorkspaceDialog } from './WorkspaceDialog.js';
import { useTranslation } from '../lib/i18n/index.js';
import { useLinkedNotePreload } from '../lib/use-linked-note-preload.js';
import { DEMO_BASE, useDemo } from '../lib/demo.js';
import { newTabRel } from '../lib/same-origin.js';
import { MentionLinksScope } from '../lib/mention-links.js';
import { useNoteYouTubeEmbed } from '../lib/use-note-youtube-embed.js';
import { useLinkPreview } from './LinkPreview.js';

/** Characters of a linked text file the viewer shows; the original file holds the rest. */
const FILE_PREVIEW_LIMIT = 200_000;

type BeforeNavigate = () => Promise<boolean>;
interface WorkspaceLinksValue {
  registerBeforeNavigate: (handler: BeforeNavigate) => () => void;
  /** Opens a component file (repository-relative) of a notebook in Files once the open editors have saved; outside the workspace, none. */
  openComponentFile?: (notebookId: string, file: string) => void;
  /** The workspace's notebooks; outside the workspace, none. */
  notebooks?: readonly NotebookConfig[];
  /** Opens a note as a link to it followed at `source` would (in that Focus pane, that note panel, or zoom); outside the workspace, none. */
  openNote?: (note: NoteRef, source?: HTMLElement) => void;
}
const Context = createContext<WorkspaceLinksValue>({ registerBeforeNavigate: () => () => {} });
export const useWorkspaceLinks = () => useContext(Context);

export function WorkspaceLinks({ notebooks, folders, children, onOpenNote, onZoomNote, addToFocus }: {
  notebooks: NotebookConfig[];
  folders: FolderItem[];
  children: ReactNode;
  /** `source` is the clicked link, so the caller can tell which Focus pane it came from. */
  onOpenNote: (note: NoteListItem, anchor?: string, source?: HTMLElement) => void;
  /** Opens a note in zoom, from a link's preview card. */
  onZoomNote?: (note: NoteListItem, anchor?: string) => void;
  /** The Add to Focus action for a note, offered by the preview card of a link in a Focus pane. */
  addToFocus?: (note: NoteItem) => (() => void) | undefined;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const demo = useDemo();
  // The router's basename is not part of a route, so a new tab on a demo page names it or opens the person's own app.
  const inDemo = (route: string) => demo && route.startsWith('/') && route !== DEMO_BASE && !route.startsWith(`${DEMO_BASE}/`) ? `${DEMO_BASE}${route}` : route;
  const queryClient = useQueryClient();
  const scope = useNoteQueryScope();
  const before = useRef(new Set<BeforeNavigate>());
  const surfaceRef = useRef<HTMLDivElement>(null);
  useNoteYouTubeEmbed(surfaceRef);
  useLinkedNotePreload(surfaceRef, notebooks, folders);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<{ asset: AssetItem; notebookId: string; } | null>(null);
  /** A linked file of the notebook that is no note or asset: its text when it is text, null when it is not. */
  const [filePreview, setFilePreview] = useState<{ name: string; path: string; rawUrl: string; text: string | null; truncated: boolean; } | null>(null);
  const registerBeforeNavigate = useCallback((handler: BeforeNavigate) => {
    before.current.add(handler);
    return () => {
      before.current.delete(handler);
    };
  }, []);
  const ready = async () => {
    for (const handler of before.current) if (!await handler()) return false;
    return true;
  };
  const latestNavigate = useRef(navigate);
  useEffect(() => {
    latestNavigate.current = navigate;
  });
  const openComponentFile = useCallback((notebookId: string, file: string) => {
    void (async () => {
      for (const handler of before.current) if (!await handler()) return;
      latestNavigate.current(filesRoute(notebookId, { asset: file }));
    })();
  }, []);
  // The opener the context hands out stays one function, so the editors reading it do not render again with every query scope.
  const latest = useRef({ onOpenNote, scope, t });
  useEffect(() => {
    latest.current = { onOpenNote, scope, t };
  });
  /** Says whether the note opened, so 加連結 drops its request for a note that did not. */
  const openRef = useCallback(async (ref: NoteRef, source?: HTMLElement) => {
    setError('');
    let note: NoteListItem | undefined;
    try {
      note = (await queryClient.fetchQuery(noteLookupOptions(latest.current.scope, [ref], true))).notes[0];
    } catch (error) {
      setError((error as Error).message);
      return false;
    }
    if (!note) {
      setError(latest.current.t('links.missing'));
      return false;
    }
    for (const handler of before.current) if (!await handler()) return false;
    // As a followed link: the destination reads the body from the shared cache and overlays its latest local draft.
    latest.current.onOpenNote({ ...note, content: undefined }, undefined, source);
    return true;
  }, [queryClient]);
  const openNote = useCallback((ref: NoteRef, source?: HTMLElement) => void openRef(ref, source), [openRef]);
  const value = useMemo(() => ({ registerBeforeNavigate, openComponentFile, notebooks, openNote }), [registerBeforeNavigate, openComponentFile, notebooks, openNote]);
  /**
   * Follows `element`'s link. `source`, when the link sits in a preview card, is the link the card belongs to: the note opens where
   * that link would open it (its Focus pane, its note panel, or zoom).
   */
  const open = async (element: HTMLElement, newTab: boolean, source: HTMLElement = element) => {
    setError('');
    const context = { client: queryClient, scope, notebooks, folders, origin: window.location.origin };
    // A web link or a heading of this note opens at once, while the click still counts as the person's gesture.
    const { link } = readLink(element, context);
    if (!link || link.kind === 'external' || link.kind === 'anchor') return follow(link ?? { kind: 'invalid' }, element, newTab, source);
    await follow(await resolveLinkTarget(element, context, !newTab), element, newTab, source);
  };
  const follow = async (target: LinkTarget, element: HTMLElement, newTab: boolean, source: HTMLElement) => {
    switch (target.kind) {
      case 'invalid':
        setError(t('links.invalid'));
        return;
      case 'external':
        window.open(target.url, '_blank', 'noopener,noreferrer');
        return;
      case 'anchor': {
        const container = element.closest('[data-markdown-view], .cm-editor');
        const heading = [...(container?.querySelectorAll<HTMLElement>('[data-heading-slug]') || [])].find(node => node.dataset.headingSlug === headingSlug(target.anchor));
        heading?.scrollIntoView({ block: 'start', behavior: 'smooth' });
        if (!heading) setError(t('links.missing'));
        return;
      }
      case 'route':
        if (newTab) window.open(inDemo(target.url), '_blank', 'noopener,noreferrer');
        else if (await ready()) navigate(target.url);
        return;
      case 'note':
        if (newTab) window.open(inDemo(`${noteRoute(target.notebook.id, target.note.path.slice(target.notebook.root.length + 1))}${target.anchor ? `#${encodeURIComponent(target.anchor)}` : ''}`), '_blank', 'noopener,noreferrer');
        else if (await ready()) {
          // The destination reads the body from the shared cache and overlays its latest local draft.
          // Passing a committed body here would pin it ahead of that draft in the routed editor.
          onOpenNote({ ...target.note, content: undefined }, target.anchor, source);
        }
        return;
      case 'folder':
        if (newTab) window.open(inDemo(target.route), '_blank', 'noopener,noreferrer');
        else if (await ready()) navigate(target.route);
        return;
      case 'asset':
        setPreview({ asset: target.asset, notebookId: target.notebookId });
        return;
      case 'file':
        try {
          const { content } = await readFile(target.notebook.id, target.path);
          const text = typeof content === 'string' ? content : null;
          setFilePreview({ name: target.path.split('/').pop() || target.path, path: target.path, rawUrl: rawFileUrl(target.notebook.id, target.path), text: text === null ? null : text.slice(0, FILE_PREVIEW_LIMIT), truncated: text !== null && text.length > FILE_PREVIEW_LIMIT });
        } catch (error) {
          setError(error instanceof ApiError && (error.status === 404 || error.status === 403) ? t('links.missing') : t('links.loadFailed'));
        }
        return;
      case 'missing':
        setError(t('links.missing'));
        return;
      case 'error':
        setError(target.message ?? t('links.loadFailed'));
    }
  };
  const linkPreview = useLinkPreview({ context: { client: queryClient, scope, notebooks, folders, origin: window.location.origin }, follow: (target, link, newTab) => void follow(target, link, newTab, link), open: (link, newTab, source) => void open(link, newTab, source), onZoomNote: onZoomNote && ((note, anchor) => void ready().then(go => go && onZoomNote({ ...note, content: undefined }, anchor))), addToFocus: addToFocus && (note => addToFocus({ ...note, content: note.content ?? '' })) });
  const clickedLink = (target: EventTarget) => {
    if (!(target instanceof Element)) return null;
    // A link's preview card follows its own links (portaled out of the surface, its events still reach it through React).
    if (target.closest('[data-link-preview]')) return null;
    if (target.closest('[contenteditable="true"]') && !target.closest('a, button, [contenteditable="false"]')) return null;
    return target.closest<HTMLElement>('[data-workspace-link]');
  };
  return (
    <Context.Provider value={value}>
      <div
        ref={surfaceRef}
        className='workspace-link-surface'
        {...linkPreview.surfaceProps}
        onMouseDownCapture={event => {
          if (event.button === 0 && clickedLink(event.target)) {
            event.preventDefault();
            event.stopPropagation();
          }
        }}
        onClickCapture={event => {
          const element = clickedLink(event.target);
          if (element && event.button === 0) {
            event.preventDefault();
            event.stopPropagation();
            void open(element, event.ctrlKey || event.metaKey);
          }
        }}
        onKeyDownCapture={event => {
          // Editable source owns Enter/Space; only the explicit link affordance should navigate.
          const target = event.target instanceof HTMLElement ? event.target : null;
          if (target?.isContentEditable && !target.closest('a, button, [contenteditable="false"]')) return;
          const element = clickedLink(event.target);
          if (element && ['Enter', ' '].includes(event.key)) {
            event.preventDefault();
            event.stopPropagation();
            void open(element, false);
          }
        }}
      >
        <MentionLinksScope open={openRef} onError={setError}>{children}</MentionLinksScope>
        {linkPreview.card}
        {error && (
          <div role='alert' className='workspace-link-error'>
            {error}
            <button onClick={() => setError('')} aria-label={t('common.close')}>×</button>
          </div>
        )}
        {preview && (
          <WorkspaceDialog title={preview.asset.name} onClose={() => setPreview(null)} className='workspace-asset-preview'>
            <p className='asset-location'>{preview.asset.path}</p>
            {/\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i.test(preview.asset.name) ? <img src={preview.asset.rawUrl} alt={preview.asset.name} /> : <p>{t('assets.openToViewFormat')}</p>}
            <div className='workspace-dialog-actions'>
              <a href={preview.asset.rawUrl} target='_blank' rel={newTabRel(preview.asset.rawUrl)} className='ui-button'>{t('assets.openOriginal')}</a>
              <Button
                variant='primary'
                onClick={async () => {
                  if (!await ready()) return;
                  navigate(filesRoute(preview.notebookId, { asset: preview.asset.path }));
                  setPreview(null);
                }}
              >
                {t('links.locateAsset')}
              </Button>
            </div>
          </WorkspaceDialog>
        )}
        {filePreview && (
          <WorkspaceDialog title={filePreview.name} onClose={() => setFilePreview(null)} className='workspace-asset-preview workspace-file-preview'>
            <p className='asset-location'>{filePreview.path}</p>
            {filePreview.text === null ? <p>{t('assets.openToViewFormat')}</p> : <pre className='workspace-file-text' tabIndex={0}>{filePreview.text}</pre>}
            {filePreview.truncated && <p className='asset-location'>{t('links.fileTruncated', { count: FILE_PREVIEW_LIMIT })}</p>}
            <div className='workspace-dialog-actions'>
              <a href={filePreview.rawUrl} target='_blank' rel={newTabRel(filePreview.rawUrl)} className='ui-button'>{t('assets.openOriginal')}</a>
            </div>
          </WorkspaceDialog>
        )}
      </div>
    </Context.Provider>
  );
}
