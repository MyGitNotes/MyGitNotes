import { useId, useMemo } from 'react';
import { type NoteRef, noteRefKey } from '@mygitnotes/core/note-query';
import { backlinks } from '../../lib/backlinks.js';
import { useTranslation } from '../../lib/i18n/index.js';
import type { NotebookConfig } from '../../lib/types.js';
import { useNoteGraph } from '../../lib/use-note-queries.js';
import { useUnlinkedMentions } from '../../lib/use-unlinked-mentions.js';
import { LoadingStatus } from '../LoadingStatus.js';
import { Tooltip } from '../Tooltip.js';

export interface NoteLinksPanelProps {
  note: NoteRef;
  /** The note's title as the editor holds it, which 提到但沒連 looks for. */
  title: string;
  /** The workspace's notebooks, which name each row's notebook. */
  notebooks: readonly NotebookConfig[];
  /** Opens a note where a link followed in this note would open it. */
  onOpen: (note: NoteRef) => void;
  /** 加連結: opens a mentioning note and links its first unlinked mention there; absent where the person cannot write its notes. */
  onLinkMention?: (note: NoteRef) => void;
}

interface Row {
  notebookId: string;
  path: string;
  title: string;
}

/**
 * The document panel's 「連結」 section: 連到這裡, the notes of the repository with a link to this note (the note graph,
 * drafts overlaid), and 提到但沒連, the notes whose text holds its title outside a link, each by title.
 */
export function NoteLinksPanel({ note, title, notebooks, onOpen, onLinkMention }: NoteLinksPanelProps) {
  const { t } = useTranslation();
  const linkedHeading = useId(), mentionHeading = useId();
  const { graph, loading, error } = useNoteGraph(true);
  const key = noteRefKey(note);
  const rows = useMemo(() => graph ? backlinks(graph, key) : [], [graph, key]);
  const linked = useMemo(() => new Set(rows.map(row => row.id)), [rows]);
  const mentions = useUnlinkedMentions(note, title, linked);
  const notebookTitle = (id: string) => notebooks.find(notebook => notebook.id === id)?.title ?? id;
  const row = (entry: Row) => (
    <Tooltip key={noteRefKey(entry)} label={entry.path}>
      <button type='button' style={{ paddingInlineStart: '12px' }} onClick={() => onOpen({ notebookId: entry.notebookId, path: entry.path })}>
        <span>{entry.title}</span>
        <small>{notebookTitle(entry.notebookId)}</small>
      </button>
    </Tooltip>
  );
  const linkedList = () => {
    if (error) return <p role='alert'>{error}</p>;
    if (!graph && loading) return <LoadingStatus>{t('editor.linksLoading')}</LoadingStatus>;
    if (!rows.length) return <p>{t('editor.linksHereEmpty')}</p>;
    return <nav aria-labelledby={linkedHeading}>{rows.map(row)}</nav>;
  };
  const mentionList = () => {
    if (mentions.short) return <p>{t('editor.mentionsShort')}</p>;
    if (mentions.error) return <p role='alert'>{mentions.error}</p>;
    // The confirmed mentions show before the graph arrives; the notes it finds linking here then leave the list.
    if (mentions.loading) return <LoadingStatus>{t('editor.mentionsLoading')}</LoadingStatus>;
    if (!mentions.notes.length) return <p>{t('editor.mentionsEmpty')}</p>;
    return <nav aria-labelledby={mentionHeading}>{mentions.notes.map(entry => <div key={noteRefKey(entry)} className='note-mention'>{row(entry)}{onLinkMention && <button type='button' className='note-mention-link' aria-label={t('editor.mentionLinkIn', { title: entry.title })} onClick={() => onLinkMention({ notebookId: entry.notebookId, path: entry.path })}>{t('editor.mentionLink')}</button>}</div>)}</nav>;
  };
  return (
    <div className='note-outline note-links'>
      <section aria-labelledby={linkedHeading}>
        <h4 id={linkedHeading}>{t('editor.linksHere')}</h4>
        {linkedList()}
      </section>
      <section aria-labelledby={mentionHeading}>
        <h4 id={mentionHeading}>{t('editor.mentions')}</h4>
        {mentionList()}
      </section>
    </div>
  );
}
