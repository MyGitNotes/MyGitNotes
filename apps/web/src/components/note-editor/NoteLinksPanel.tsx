import { useId, useMemo } from 'react';
import { type NoteRef, noteRefKey } from '@mygitnotes/core/note-query';
import { backlinks } from '../../lib/backlinks.js';
import { useTranslation } from '../../lib/i18n/index.js';
import type { NotebookConfig } from '../../lib/types.js';
import { useNoteGraph } from '../../lib/use-note-queries.js';
import { LoadingStatus } from '../LoadingStatus.js';
import { Tooltip } from '../Tooltip.js';

export interface NoteLinksPanelProps {
  note: NoteRef;
  /** The workspace's notebooks, which name each row's notebook. */
  notebooks: readonly NotebookConfig[];
  /** Opens a note where a link followed in this note would open it. */
  onOpen: (note: NoteRef) => void;
}

/** The document panel's 「連結」 section: 連到這裡, the notes of the repository with a link to this note (the note graph, drafts overlaid), by title. */
export function NoteLinksPanel({ note, notebooks, onOpen }: NoteLinksPanelProps) {
  const { t } = useTranslation();
  const heading = useId();
  const { graph, loading, error } = useNoteGraph(true);
  const key = noteRefKey(note);
  const rows = useMemo(() => graph ? backlinks(graph, key) : [], [graph, key]);
  const notebookTitle = (id: string) => notebooks.find(notebook => notebook.id === id)?.title ?? id;
  const list = () => {
    if (error) return <p role='alert'>{error}</p>;
    if (!graph && loading) return <LoadingStatus>{t('editor.linksLoading')}</LoadingStatus>;
    if (!rows.length) return <p>{t('editor.linksHereEmpty')}</p>;
    return (
      <nav aria-labelledby={heading}>
        {rows.map(row => (
          <Tooltip key={row.id} label={row.path}>
            <button
              type='button'
              style={{ paddingInlineStart: '12px' }}
              onClick={() => onOpen({ notebookId: row.notebookId, path: row.path })}
            >
              <span>{row.title}</span>
              <small>{notebookTitle(row.notebookId)}</small>
            </button>
          </Tooltip>
        ))}
      </nav>
    );
  };
  return (
    <section className='note-outline note-links' aria-labelledby={heading}>
      <h4 id={heading}>{t('editor.linksHere')}</h4>
      {list()}
    </section>
  );
}
