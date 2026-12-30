import { noteRefKey, sameNote } from '@mygitnotes/core/note-query';
import React, { type ReactNode, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Pencil } from 'lucide-react';
import type { NoteItem } from '../lib/types.js';
import { HeadingViewContext, useAddressedHeading } from '../lib/addressed-heading.js';
import { headingSlug } from '../lib/workspace-links.js';
import { useNoteEditing } from '../lib/note-editing.js';
import { followsNote, useFollowedKey } from '../lib/note-follows.js';
import { useNoteLookup } from '../lib/use-note-queries.js';
import { renderNote } from '../lib/markdown.js';
import { noteLanguageTag } from '../lib/note-language.js';
import { useTranslation } from '../lib/i18n/index.js';
import { NoteEditor, type NoteEditorHandle, type NoteEditorProps } from './NoteEditor.js';
import type { DocumentPanelSeat } from '../lib/document-panel/rail.js';
import { youtubeLabels } from '../lib/youtube-embed.js';
import { LoadingStatus } from './LoadingStatus.js';
import { NoteHtml } from './NoteHtml.js';
import { sameValue } from '../lib/merge-note.js';
import { isSlideNote } from '../lib/slides/note.js';

/** Whether two reads of a note hold the same text and metadata, apart from the timestamps every save stamps. */
function sameNoteBody(a: NoteItem, b: NoteItem): boolean {
  const strip = ({ created: _created, updated: _updated, ...rest }: Record<string, unknown>) => rest;
  return a.content === b.content && sameValue(strip(a.metadata || {}), strip(b.metadata || {}));
}

export interface HostedNoteEditorProps {
  notebookId: string;
  path: string;
  frame: 'pane' | 'inline';
  /** An inline editor reads as one continuous text (a Book section, a card) unless this is false: a paged book's page reads as a pane's note. */
  continuous?: boolean;
  active: boolean;
  /** The host's seat at the rail's document tools (`useDocumentPanelOwner`); zoom borrowing the editor keeps its own panel instead. */
  documentPanel: DocumentPanelSeat;
  /** Where a pane's tab bar takes the editor's actions. */
  actionsSlot?: HTMLElement | null;
  /** A lone Focus pane's menu and close button, for the end of the editor's actions. */
  paneControls?: ReactNode;
  editorRef?: React.Ref<NoteEditorHandle>;
  onSession?: NoteEditorProps['onSession'];
  onPageRow?: NoteEditorProps['onPageRow'];
  onCaret?: NoteEditorProps['onCaret'];
  agentSection?: NoteEditorProps['agentSection'];
  /** Mounted because the person asked to edit here: the host takes the note's editor from its owner instead of showing the preview. */
  claim?: boolean;
}

/**
 * A place that shows a note's editor: a Focus pane or a compilation's card or Book section. A note has one mounted editor across
 * these hosts and zoom. The owning host renders it into a stable element so zoom can borrow it without
 * remounting; while zoom shows the note the other hosts say so, and otherwise they show a preview with a
 * control that moves editing there. A host whose note the page followed to where it moved (another person moved or
 * renamed it, §20.4) keeps its editor and its place among the note's hosts; another note shown in its place is another editor.
 */
export const HostedNoteEditor: React.FC<HostedNoteEditorProps> = ({ notebookId, path, frame, continuous, active, documentPanel, actionsSlot, paneControls, editorRef, onSession, onPageRow, onCaret, agentSection, claim = false }) => {
  const { t } = useTranslation();
  const editing = useNoteEditing();
  const { hosts } = editing;
  const id = useId();
  const key = noteRefKey({ notebookId, path });
  const editorKey = useFollowedKey(key);
  useSyncExternalStore(hosts.subscribe, hosts.snapshot);
  useLayoutEffect(() => {
    const from = hosts.keyOf(id);
    if (from === key) return;
    if (from !== undefined && followsNote(from, key)) hosts.follow(from, key, id);
    else {
      if (from !== undefined) hosts.release(from, id);
      hosts.register(key, id);
    }
  }, [hosts, key, id]);
  useLayoutEffect(() => () => {
    const at = hosts.keyOf(id);
    if (at !== undefined) hosts.release(at, id);
  }, [hosts, id]);
  const owner = hosts.owner(key) === id;
  // A host that was asked to edit claims the note once it is registered; until the claim settles it shows the loading status, and a failed claim leaves the preview with its Edit here button.
  const [claiming, setClaiming] = useState(claim);
  const claimed = useRef(false);
  const { claimEditor } = editing;
  useEffect(() => {
    if (!claim || claimed.current) return;
    claimed.current = true;
    // The first host of a note is its owner already and has nothing to claim.
    if (hosts.owner(key) === id) return;
    void claimEditor(key, id).finally(() => setClaiming(false));
  }, [claim, claimEditor, hosts, key, id]);
  // An owner has nothing left to claim or wait for; a host that loses the note later shows the preview, not the loading status.
  if (owner && claiming) setClaiming(false);
  const lookup = useNoteLookup([{ notebookId, path }], true);
  const found = lookup.notes[0], committed = lookup.committed[0];
  const loaded = found && typeof found.content === 'string' ? found as NoteItem : null;
  // Zoom names the note where it lay until it follows the note too.
  const zoom = editing.zoom && (editing.zoom.key === key || followsNote(editing.zoom.key, key)) ? editing.zoom : null;
  const lending = owner && Boolean(zoom?.borrowed);
  const showsEditor = owner && (!zoom || lending);
  // Like zoom, the editor keeps the note it opened and follows only its own saves.
  const [pinned, setPinned] = useState<NoteItem | null>(null);
  // Unsaved typing in the editor, which a note that changed elsewhere must not replace.
  const [typing, setTyping] = useState(false);
  const [seen, setSeen] = useState(loaded);
  // The note followed to where it moved is pinned there at once, before the lists read it there; another note is not pinned.
  if (pinned && noteRefKey(pinned) !== key) setPinned(showsEditor && followsNote(noteRefKey(pinned), key) ? { ...pinned, notebookId, path } : null);
  else if (!showsEditor && pinned) setPinned(null);
  else if (showsEditor && !pinned && loaded) setPinned(loaded);
  // A note that changes under an editor with nothing unsaved (a rename that retitled it) is what the editor shows next. Only
  // a change of the loaded note counts, so a read that lags behind the editor's own save never takes the editor back.
  if (loaded !== seen && !(loaded && seen && sameNoteBody(loaded, seen))) {
    setSeen(loaded);
    if (showsEditor && pinned && loaded && !typing && !sameNoteBody(loaded, pinned)) setPinned(loaded);
  }
  const note = (showsEditor && pinned) || loaded;

  const zoomSlot = lending ? zoom!.slot : null;
  const [host] = useState(() => {
    const element = document.createElement('div');
    element.className = 'note-editor-host';
    return element;
  });
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const parent = zoomSlot ?? slot;
    if (!parent) return;
    parent.appendChild(host);
    return () => host.remove();
  }, [zoomSlot, slot, host]);

  if (zoom && !lending) return <p className='note-editor-placeholder' role='status'>{t('focus.editingInZoom')}</p>;
  if (!note) return lookup.error ? <p className='note-editor-placeholder' role='alert'>{lookup.error}</p> : <LoadingStatus className='note-editor-placeholder'>{t('notes.loadingNote')}</LoadingStatus>;
  if (!owner && claim && claiming) return <LoadingStatus className='note-editor-placeholder'>{t('notes.loadingNote')}</LoadingStatus>;
  const here = lending || (active && !editing.zoom);
  if (!owner) {
    return (
      <HeadingViewContext.Provider value={here}>
        <NotePreview note={note} onClaim={() => void editing.claimEditor(key, id)} />
      </HeadingViewContext.Provider>
    );
  }
  const props = editing.editorProps(note, committed && typeof committed.content === 'string' ? committed as NoteItem : undefined);
  return (
    <HeadingViewContext.Provider value={here}>
      <div ref={setSlot} className='note-editor-slot' />
      {lending && <p className='note-editor-placeholder' role='status'>{t('focus.editingInZoom')}</p>}
      {createPortal(
        <NoteEditor
          ref={editorRef}
          key={`${props.draftScope}:${editorKey}`}
          {...props}
          note={note}
          onSave={async params => {
            const saved = await props.onSave(params);
            setPinned(current => current && sameNote(current, saved) ? saved : current);
            return saved;
          }}
          {...lending ? { frame: 'zoom' as const } : { frame, documentPanel }}
          continuous={lending ? undefined : continuous}
          active={here}
          onClose={lending ? editing.closeZoom : undefined}
          onMove={editing.moveNote?.(note)}
          onRename={editing.renameNoteTo && (title => editing.renameNoteTo!(note, title))}
          actionsSlot={lending ? undefined : actionsSlot}
          paneControls={lending ? undefined : paneControls}
          onSession={session => {
            setTyping(Boolean(session?.dirty));
            onSession?.(session);
          }}
          onPageRow={onPageRow}
          onCaret={onCaret}
          agentSection={agentSection}
        />,
        host,
      )}
    </HeadingViewContext.Provider>
  );
};

/** The note as another host is editing it, with the control that moves editing here. */
const NotePreview: React.FC<{ note: NoteItem; onClaim: () => void; }> = ({ note, onClaim }) => {
  const { t } = useTranslation();
  const tableLabel = t('preview.scrollableTable');
  const slides = isSlideNote(note.metadata);
  const noteLang = noteLanguageTag(note.metadata);
  const html = useMemo(() => renderNote(note.content, note.path, tableLabel, youtubeLabels(t), note.notebookId, { slides: slides ? 'preview' : undefined, noteLang }), [note.content, note.path, note.notebookId, tableLabel, t, slides, noteLang]);
  const body = useRef<HTMLDivElement>(null);
  const heading = useAddressedHeading(note.path);
  useLayoutEffect(() => {
    const scroller = body.current;
    if (!scroller || !heading || heading.answered()) return;
    const slug = headingSlug(heading.fragment);
    // As in the editor (`fragmentOffset`): a heading, else the marker where a page of the book begins.
    const target = [...scroller.querySelectorAll<HTMLElement>('[data-heading-slug]')].find(node => node.dataset.headingSlug === slug) ?? [...scroller.querySelectorAll<HTMLElement>('.book-page-marker')].find(node => node.id === heading.fragment);
    if (!target) return;
    heading.answer();
    scroller.scrollTop += target.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
  }, [heading, html]);
  return (
    <div className='note-preview'>
      <div className='note-preview-bar'>
        <span>{t('editor.editingElsewhere')}</span>
        <button type='button' className='ui-button' onClick={onClaim}>
          <Pencil size={13} aria-hidden='true' />
          {t('editor.editHere')}
        </button>
      </div>
      <div ref={body} className='note-preview-body'>
        <NoteHtml className='prose-custom screen-markdown' html={html} notebookId={note.notebookId} components />
      </div>
    </div>
  );
};
