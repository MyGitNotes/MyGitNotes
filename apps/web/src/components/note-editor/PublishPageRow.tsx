import { useLayoutEffect, useRef } from 'react';
import { sameValue } from '../../lib/merge-note.js';
import type { NoteRowProps } from './NoteRow.js';

/** A page frames its editor, so its title row lives above the editor rather than inside it. Publish only what the
 * row displays: the host rebuilds its option arrays and action closures when it receives a session update. */
export function PublishPageRow({ row, publish }: { row: NoteRowProps; publish: (row: NoteRowProps | null) => void; }) {
  const current = useRef(row);
  const last = useRef<unknown>(null);
  useLayoutEffect(() => {
    current.current = row;
    const { path, statuses, availableTags, template, panelUnavailable } = row;
    const { title, locked, metadata } = row.session;
    const { showFrontmatter } = row.docPanel;
    const display = { path, statuses, availableTags, template, title, locked, metadata, showFrontmatter, panelUnavailable, canRename: Boolean(row.onRename) };
    if (sameValue(last.current, display)) return;
    last.current = display;
    publish({ path, statuses, availableTags, template, panelUnavailable, session: { title, locked, metadata, setMetadata: value => current.current.session.setMetadata(value) }, docPanel: { showFrontmatter, setNotePanel: mode => current.current.docPanel.setNotePanel(mode) }, onRename: row.onRename ? name => current.current.onRename?.(name) : undefined });
  });
  useLayoutEffect(() => () => {
    last.current = null;
    publish(null);
  }, [publish]);
  return null;
}
