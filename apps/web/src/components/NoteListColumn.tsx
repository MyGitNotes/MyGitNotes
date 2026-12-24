import { type DragEvent, type ReactNode, useCallback, useEffect, useId, useRef } from 'react';
import { ChevronLeft, Columns3, Kanban, List } from 'lucide-react';
import type { BrowsePresentation } from '../lib/browse-columns.js';
import { useTranslation } from '../lib/i18n/index.js';
import { bindingsFor, keymapEntry } from '../lib/keyboard/keymap.js';
import { formatKeys } from '../lib/keyboard/keys.js';
import { keyEnvironment } from '../lib/keyboard/platform.js';
import { carriesNoteMove } from '../lib/note-drag.js';
import { TOUCH_NOTE_OVER } from '../lib/touch-note-drag.js';
import { LoadingStatus } from './LoadingStatus.js';
import { type MarkedNotebook, NotebookMark } from './NotebookMark.js';
import { Select } from './Select.js';
import { Tooltip } from './Tooltip.js';

/** How long a dragged note rests on the back button before the folders show under it. */
export const BACK_HOLD_MS = 600;

/** A folder the header's folder menu offers while the sidebar is collapsed; `value` is '' for the notebook's root. */
export interface FolderChoice {
  value: string;
  label: string;
}

export interface NoteListColumnProps {
  notebookTitle: string;
  /** The notebook shown, whose mark goes before its name where it has one. */
  notebook?: MarkedNotebook;
  /** Below the notebook: the folders down to the one shown, or the kind of list (outlines, compilations). */
  path: string[];
  /** The notes the list holds, or null while counting. */
  count: number | null;
  presentation: BrowsePresentation;
  onPresentationChange: (presentation: BrowsePresentation) => void;
  /** While the list is the sidebar's second stage: its header goes back to the folders, also for a note held over it. */
  back?: { onBack: () => void; onDragHold: () => void; };
  /** While the board is folded into the list: 「展開看板」, which `onExpand` does, or explains why not while it is absent. */
  expandBoard?: { onExpand?: () => void; };
  /** While the sidebar is collapsed beside the table or the board, the folder is picked from the path instead. */
  folderMenu?: { folders: FolderChoice[]; value: string; onChange: (folder: string) => void; };
  /** The Status, Tags and Sort buttons under the header. */
  chips: ReactNode;
  /** The list or the board. */
  children: ReactNode;
}

/**
 * The stage's back button: it goes to the folders on a press, and after {@link BACK_HOLD_MS} under a dragged note, mouse or touch. It shows only
 * the current place, so its tooltip and name carry the whole path.
 */
function BackButton({ where, countId, back, children }: { where: string; countId: string; back: NonNullable<NoteListColumnProps['back']>; children: ReactNode; }) {
  const { t } = useTranslation();
  const button = useRef<HTMLButtonElement>(null);
  const timer = useRef<number>();
  const release = useCallback(function release() {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    document.removeEventListener('dragend', release);
  }, []);
  const hold = () => {
    if (timer.current !== undefined) return;
    document.addEventListener('dragend', release);
    timer.current = window.setTimeout(() => {
      release();
      back.onDragHold();
    }, BACK_HOLD_MS);
  };
  useEffect(() => release, [release]);
  // A touch drag (lib/touch-note-drag) has no native drag events; it tells the target under the finger with its own.
  useEffect(() => {
    const element = button.current!;
    const over = (event: Event) => (event as CustomEvent<boolean>).detail ? hold() : release();
    element.addEventListener(TOUCH_NOTE_OVER, over);
    return () => element.removeEventListener(TOUCH_NOTE_OVER, over);
  });
  const [keys] = bindingsFor(keymapEntry('browse.switchStage'), keyEnvironment);
  return (
    <Tooltip label={where} detail={keys && formatKeys(keys, keyEnvironment).join(' ')}>
      <button
        ref={button}
        type='button'
        className='browse-list-back'
        data-stage-back=''
        data-note-drop=''
        aria-label={t('browse.backToFolders', { path: where })}
        aria-describedby={countId}
        onClick={back.onBack}
        onDragOver={(event: DragEvent) => {
          if (carriesNoteMove(event)) hold();
        }}
        onDragLeave={event => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) release();
        }}
        onDrop={release}
      >
        <ChevronLeft size={16} aria-hidden='true' />
        {children}
      </button>
    </Tooltip>
  );
}

const PRESENTATIONS = [{ value: 'list', label: 'browse.viewList', Icon: List }, { value: 'kanban', label: 'browse.viewKanban', Icon: Kanban }] as const;
/**
 * The Notes page's note list, as the sidebar's second stage or as the main content (the table, the board): a header naming where the list is
 * (notebook › folder; in the sidebar the folder alone) and how many notes it holds, which there is the button back to the folders, and the switch between the list and
 * the board; then the Status, Tags and Sort buttons; then the list. It is always the notes the folder and filters pick: a book in a Focus pane
 * keeps its contents in its own drawer.
 */
export function NoteListColumn({ notebookTitle, notebook, path, count, presentation, onPresentationChange, back, expandBoard, folderMenu, chips, children }: NoteListColumnProps): JSX.Element {
  const { t } = useTranslation();
  const countId = useId();
  const board = presentation === 'kanban';
  const where = [notebookTitle, ...path].join(' › ');
  const current = path.at(-1) ?? notebookTitle;
  const names = (
    <>
      <span>{notebookTitle}</span>
      {path.map((segment, index) => (
        <span key={`${index}:${segment}`} className='browse-list-segment'>
          <span className='browse-list-separator' aria-hidden='true'>›</span> {segment}
        </span>
      ))}
    </>
  );
  const mark = notebook && <NotebookMark notebook={notebook} size='inline' />;
  const counted = <span id={countId} className='browse-list-count'>{count === null ? <LoadingStatus as='span'>{t('notes.countsLoading')}</LoadingStatus> : t(count === 1 ? 'folder.noteCount' : 'folder.notesCount', { count })}</span>;
  return (
    <>
      <header className='browse-list-header' data-board-toolbar={board && !back || undefined}>
        {back
          ? (
            <h2 className='browse-list-heading'>
              <BackButton where={where} countId={countId} back={back}>
                <span className='browse-list-path'>
                  {mark}
                  <span>{current}</span>
                </span>
                {counted}
              </BackButton>
            </h2>
          )
          : (
            <>
              <Tooltip label={where}>
                <h2 className='browse-list-path'>{mark}{/* With the sidebar collapsed the folder picker takes the whole path, its root choice named after the notebook, so it is never cut short. */}{folderMenu ? <Select aria-label={t('browse.folder')} value={folderMenu.value} onValueChange={folderMenu.onChange} options={folderMenu.folders} /> : names}</h2>
              </Tooltip>
              {counted}
            </>
          )}
        <div className='browse-view-switch' role='group' aria-label={t('browse.view')}>
          {PRESENTATIONS.map(({ value, label, Icon }) => (
            <Tooltip key={value} label={t(label)}>
              <button
                type='button'
                aria-label={t(label)}
                aria-pressed={presentation === value}
                onClick={() => onPresentationChange(value)}
              >
                <Icon size={16} aria-hidden='true' />
              </button>
            </Tooltip>
          ))}
        </div>
        {board && !back && chips}
      </header>
      {(back || !board) && (
        <div className='browse-list-filters' data-board-toolbar={board || undefined}>
          {chips}
          {expandBoard && (
            // Kept focusable while it cannot expand, so its tooltip still says why.
            <Tooltip label={t('kanban.expandBoard')} detail={expandBoard.onExpand ? undefined : t('kanban.expandBoardPanes')}>
              <button type='button' className='ui-icon-button' aria-label={t('kanban.expandBoard')} aria-disabled={expandBoard.onExpand ? undefined : 'true'} onClick={expandBoard.onExpand}>
                <Columns3 size={16} aria-hidden='true' />
              </button>
            </Tooltip>
          )}
        </div>
      )}
      <div className='workspace-scroll browse-list-body'>{children}</div>
    </>
  );
}
