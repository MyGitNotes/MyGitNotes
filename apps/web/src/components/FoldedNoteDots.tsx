import type { NoteListItem, NoteQuery } from '@mygitnotes/core/note-query';
import { noteRefKey } from '@mygitnotes/core/note-query';
import { type CSSProperties, useLayoutEffect, useRef } from 'react';
import { useIdle } from '../lib/use-idle.js';
import { useTranslation } from '../lib/i18n/index.js';
import { useNoteList } from '../lib/use-note-queries.js';
import { useStatusDotClass, useStatusLabel } from '../lib/status-color.js';
import type { BookEntry } from '../lib/book-chapters.js';
import { Tooltip } from './Tooltip.js';

export interface FoldedNoteDotsProps {
  /** The notes the folded list holds, in its order. */
  notes: readonly NoteListItem[];
  /** The path of the note open in the Focus, marked among the dots. */
  openPath: string | null | undefined;
  onOpenNote: (note: NoteListItem) => void;
}

/** How long the page sits untouched before the dots start to dance. */
export const DOTS_IDLE_MS = 90_000;
/** The band of the column, as fractions of its height, the open note's dot is kept in; outside it the column scrolls it to {@link DOT_REST}. */
const DOT_BAND = [0.1, 0.45] as const;
const DOT_REST = 0.25;

/** Where the column's scroll goes so the open dot sits in the upper part of it, or null where it already does. */
export function dotScrollTarget(dot: { top: number; height: number; }, column: { top: number; height: number; scrollTop: number; }): number | null {
  const center = dot.top + dot.height / 2 - column.top;
  if (center >= column.height * DOT_BAND[0] && center <= column.height * DOT_BAND[1]) return null;
  return Math.max(0, column.scrollTop + center - column.height * DOT_REST);
}

const reducedMotion = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** One mark of a folded column: a status-coloured dot, or a short dash for a chapter heading. */
export interface FoldedDot {
  key: string;
  title: string;
  shape: 'dot' | 'dash';
  /** The status that colours the dot; none leaves it empty. */
  status?: string;
  /** Muted after the title in the tooltip. */
  detail?: string;
  /** What is happening to a note others have open. */
  live?: 'pending' | 'editing' | 'changed';
}

export interface FoldedDotsProps {
  dots: readonly FoldedDot[];
  /** The key of the dot marked as the current one. */
  current: string | null | undefined;
  /** Names the column. */
  label: string;
  onPick: (key: string) => void;
}

/**
 * A folded column kept as a column of dots: one per entry, in its order, its title and detail in a
 * tooltip, and a press does what the entry's row would. The current dot is kept in the upper part of the column, and after
 * {@link DOTS_IDLE_MS} untouched the dots dance in a wave until the next touch.
 */
export function FoldedDots({ dots, current, label, onPick }: FoldedDotsProps) {
  const dotClass = useStatusDotClass();
  const idle = useIdle(DOTS_IDLE_MS);
  const list = useRef<HTMLUListElement>(null);
  const hasDots = dots.length > 0;
  // The current dot is brought to the upper part of the column when the current entry changes or the column appears.
  useLayoutEffect(() => {
    const column = list.current, dot = column?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!column || !dot || typeof column.scrollTo !== 'function') return;
    const columnBox = column.getBoundingClientRect(), dotBox = dot.getBoundingClientRect();
    const top = dotScrollTarget({ top: dotBox.top, height: dotBox.height }, { top: columnBox.top, height: column.clientHeight, scrollTop: column.scrollTop });
    if (top !== null) column.scrollTo({ top, behavior: reducedMotion() ? 'auto' : 'smooth' });
  }, [current, hasDots]);
  if (!hasDots) return null;
  return (
    <ul ref={list} className='browse-folded-notes' aria-label={label} data-idle={idle || undefined}>
      {dots.map((dot, index) => (
        <li key={dot.key} style={{ '--dot-index': index % 16 } as CSSProperties}>
          <Tooltip label={dot.title} detail={dot.detail} side='right'>
            <button
              type='button'
              className='browse-folded-note'
              data-live={dot.live}
              aria-label={dot.title}
              aria-current={current === dot.key ? 'true' : undefined}
              onClick={() => onPick(dot.key)}
            >
              {dot.shape === 'dash' ? <span className='browse-folded-dash' aria-hidden='true' /> : <span className={dot.status ? `status-dot ${dotClass(dot.status)}` : 'status-dot status-dot-empty'} aria-hidden='true' />}
            </button>
          </Tooltip>
        </li>
      ))}
    </ul>
  );
}

/** The folded note list kept as {@link FoldedDots}: a dot per note in the list's colour of its status; a press opens the note. */
export function FoldedNoteDots({ notes, openPath, onOpenNote }: FoldedNoteDotsProps) {
  const { t } = useTranslation();
  const labelOf = useStatusLabel();
  const byKey = new Map(notes.map(note => [noteRefKey(note), note]));
  const dots = notes.map((note): FoldedDot => {
    const status = note.status ?? '';
    const { live } = note;
    const state = live?.pending ? 'pending' : live && live.activeEditors > 0 ? 'editing' : live?.changed ? 'changed' : undefined;
    const liveLabel = state === 'pending' ? t('live.pending') : state === 'editing' ? t('live.badge', { count: live!.activeEditors }) : state === 'changed' ? t('live.badgeQuiet') : undefined;
    const statusLabel = status ? labelOf(status) : t('notes.noStatus');
    return { key: noteRefKey(note), title: note.title || note.path, shape: 'dot', status, detail: liveLabel ? `${statusLabel} · ${liveLabel}` : statusLabel, ...(state ? { live: state } : {}) };
  });
  const open = openPath ? notes.find(note => note.path === openPath) : undefined;
  return <FoldedDots dots={dots} current={open ? noteRefKey(open) : null} label={t('browse.foldedNotes')} onPick={key => onOpenNote(byKey.get(key)!)} />;
}

/** The dots of a list the page does not hold, asked for while they show: a folded board's, whose groups each page their own notes. */
export function QueriedNoteDots({ query, hide, openPath, onOpenNote }: Omit<FoldedNoteDotsProps, 'notes'> & { query: Partial<NoteQuery>; hide?: string; }) {
  const result = useNoteList(query, { hide });
  return <FoldedNoteDots notes={[...result.uncommitted, ...result.notes]} openPath={openPath} onOpenNote={onOpenNote} />;
}

export interface FoldedBookDotsProps {
  entries: readonly BookEntry[];
  /** The anchor of the entry in view. */
  active: string | null;
  onJump: (anchor: string) => void;
}

/**
 * A book's contents kept as {@link FoldedDots} while the column that holds them is folded: a note's section is a dot in its status's
 * colour, a chapter heading a short dash, the entry in view marked; a press jumps there as the contents list does.
 */
export function FoldedBookDots({ entries, active, onJump }: FoldedBookDotsProps) {
  const { t } = useTranslation();
  const labelOf = useStatusLabel();
  const dots = entries.map((entry): FoldedDot => {
    const detail = entry.missing ? t('screen.missing') : entry.note ? (entry.note.status ? labelOf(entry.note.status) : t('notes.noStatus')) : undefined;
    return { key: entry.anchor, title: entry.title, shape: entry.heading ? 'dash' : 'dot', ...(entry.note?.status ? { status: entry.note.status } : {}), ...(detail ? { detail } : {}) };
  });
  return <FoldedDots dots={dots} current={active} label={t('book.foldedContents')} onPick={onJump} />;
}
