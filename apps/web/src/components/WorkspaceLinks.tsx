import { Button } from './Button.js';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import type { NoteListItem, NoteRef } from '@mygitnotes/core/note-query';
import type { AssetItem, FolderItem, NotebookConfig } from '../lib/types.js';
import { ApiError, fetchAssets } from '../lib/api.js';
import { rawFileUrl, readFile } from '../lib/files-api.js';
import { isNotebookPath } from '@mygitnotes/core/notebook-path';
import { noteLookupOptions, notePathsOptions, useNoteQueryScope } from '../lib/use-note-queries.js';
import { filesRoute, notebookRoute, noteRoute, parseWorkspaceRoute } from '../lib/routes.js';
import { headingSlug, notebookOfPath, resolveWorkspaceHref } from '../lib/workspace-links.js';
import { WorkspaceDialog } from './WorkspaceDialog.js';
import { useTranslation } from '../lib/i18n/index.js';
import { keyedLink, linkAliases, linkedNote, linkScope, useLinkedNotePreload } from '../lib/use-linked-note-preload.js';
import { DEMO_BASE, useDemo } from '../lib/demo.js';
import { newTabRel } from '../lib/same-origin.js';
import { MentionLinksScope } from '../lib/mention-links.js';
import { useNoteYouTubeEmbed } from '../lib/use-note-youtube-embed.js';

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

export function WorkspaceLinks({ notebooks, folders, children, onOpenNote }: {
  notebooks: NotebookConfig[];
  folders: FolderItem[];
  children: ReactNode;
  /** `source` is the clicked link, so the caller can tell which Focus pane it came from. */
  onOpenNote: (note: NoteListItem, anchor?: string, source?: HTMLElement) => void;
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
  useLinkedNotePreload(surfaceRef, notebooks);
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
  const open = async (element: HTMLElement, newTab: boolean) => {
    const href = element.dataset.workspaceLink || '';
    const sourcePath = element.dataset.sourcePath || '';
    // A link reaches only the notebooks in its note's repository; a target elsewhere is missing.
    const reach = linkScope(element, notebooks, scope.repositories, scope.sourceId);
    const resolved = resolveWorkspaceHref(href, sourcePath, linkAliases(reach), window.location.origin);
    // A link written before notebook keys names a bare id; it opens the notebook that id stands for.
    const link = resolved && keyedLink(resolved, reach);
    setError('');
    if (!link) {
      setError(t('links.invalid'));
      return;
    }
    if (link.kind === 'external') {
      window.open(link.url, '_blank', 'noopener,noreferrer');
      return;
    }
    if (link.kind === 'anchor') {
      const container = element.closest('[data-markdown-view], .cm-editor');
      const target = [...(container?.querySelectorAll<HTMLElement>('[data-heading-slug]') || [])].find(node => node.dataset.headingSlug === headingSlug(link.anchor));
      target?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      if (!target) setError(t('links.missing'));
      return;
    }
    if (link.kind === 'route') {
      const url = new URL(link.url, window.location.origin);
      const routed = parseWorkspaceRoute(url.pathname, url.search);
      if (routed.note && notebooks.some(nb => nb.id === routed.notebook) && !reach.notebooks.some(nb => nb.id === routed.notebook)) {
        setError(t('links.missing'));
        return;
      }
      if (newTab) window.open(inDemo(link.url), '_blank', 'noopener,noreferrer');
      else {
        const target = linkedNote(href, sourcePath, reach, window.location.origin);
        if (target) {
          try {
            await queryClient.fetchQuery(noteLookupOptions(scope, [target], true));
          } catch (error) {
            setError((error as Error).message);
            return;
          }
        }
        if (await ready()) navigate(link.url);
      }
      return;
    }
    // A link target is read by notebook and path instead of being looked up in a client-side note list.
    const notebook = link.kind === 'path' ? notebookOfPath(link.path, reach.notebooks) : undefined;
    let note: NoteListItem | undefined;
    if (link.kind === 'path' && notebook) {
      try {
        note = (await queryClient.fetchQuery(noteLookupOptions(scope, [{ notebookId: notebook.id, path: link.path }], !newTab))).notes[0];
      } catch (error) {
        setError((error as Error).message);
        return;
      }
    }
    if (note && notebook && link.kind === 'path') {
      if (newTab) window.open(inDemo(`${noteRoute(notebook.id, note.path.slice(notebook.root.length + 1))}${link.anchor ? `#${encodeURIComponent(link.anchor)}` : ''}`), '_blank', 'noopener,noreferrer');
      else if (await ready()) {
        // The destination reads the body from the shared cache and overlays its latest local draft.
        // Passing a committed body here would pin it ahead of that draft in the routed editor.
        onOpenNote({ ...note, content: undefined }, link.anchor, element);
      }
      return;
    }
    if (link.kind === 'path' && notebook) {
      const root = `${notebook.root}/${notebook.assets || 'assets'}`;
      if (link.path === root || link.path.startsWith(`${root}/`) && !/\.[^/]+$/.test(link.path)) {
        const route = filesRoute(notebook.id, { directory: link.path.slice(root.length + 1) });
        if (newTab) window.open(inDemo(route), '_blank', 'noopener,noreferrer');
        else if (await ready()) navigate(route);
        return;
      }
    }
    const folderHasNotes = async () => {
      if (link.kind !== 'path' || !notebook) return false;
      try {
        const result = await queryClient.fetchQuery(notePathsOptions(scope, { notebookId: notebook.id, folders: [link.path], descendants: true, showHidden: true }));
        return result.notes.length > 0;
      } catch (error) {
        setError((error as Error).message);
        return false;
      }
    };
    if (link.kind === 'path' && notebook && (link.path === notebook.root || folders.some(folder => folder.notebookId === notebook.id && `${notebook.root}/${folder.path}` === link.path) || await folderHasNotes())) {
      const route = notebookRoute(notebook.id, link.path.slice(notebook.root.length + 1) || null);
      if (newTab) window.open(inDemo(route), '_blank', 'noopener,noreferrer');
      else if (await ready()) navigate(route);
      return;
    }
    try {
      const candidates = notebook ? [notebook] : reach.notebooks;
      const lists = await Promise.all(candidates.map(async nb => ({ notebookId: nb.id, assets: await fetchAssets(nb.id) })));
      for (const list of lists) {
        const asset = list.assets.find(asset => link.kind === 'asset-hash' ? asset.hash === link.hash : asset.path === link.path);
        if (asset) {
          setPreview({ asset, notebookId: list.notebookId });
          return;
        }
      }
      // Any other file inside the notebook opens read-only; the file manager decides what is there to read.
      if (link.kind === 'path' && notebook && link.path.startsWith(`${notebook.root}/`) && isNotebookPath(link.path.slice(notebook.root.length + 1), notebook)) {
        try {
          const { content } = await readFile(notebook.id, link.path);
          const text = typeof content === 'string' ? content : null;
          setFilePreview({ name: link.path.split('/').pop() || link.path, path: link.path, rawUrl: rawFileUrl(notebook.id, link.path), text: text === null ? null : text.slice(0, FILE_PREVIEW_LIMIT), truncated: text !== null && text.length > FILE_PREVIEW_LIMIT });
        } catch (error) {
          setError(error instanceof ApiError && (error.status === 404 || error.status === 403) ? t('links.missing') : t('links.loadFailed'));
        }
        return;
      }
      setError(t('links.missing'));
    } catch {
      setError(t('links.loadFailed'));
    }
  };
  const clickedLink = (target: EventTarget) => {
    if (!(target instanceof Element)) return null;
    if (target.closest('[contenteditable="true"]') && !target.closest('a, button, [contenteditable="false"]')) return null;
    return target.closest<HTMLElement>('[data-workspace-link]');
  };
  return (
    <Context.Provider value={value}>
      <div
        ref={surfaceRef}
        className='workspace-link-surface'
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
