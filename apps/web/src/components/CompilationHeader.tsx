import { Tooltip } from './Tooltip.js';
import { type ButtonHTMLAttributes, createContext, type ReactNode, useContext } from 'react';
import { ChevronLeft, ChevronRight, Zap } from 'lucide-react';
import { type CompilationRow, nestedDisplay } from '@mygitnotes/core/compilation';
import { type I18nContextValue, useTranslation } from '../lib/i18n/index.js';
import type { ScrollDirection } from '../lib/use-hold-scroll.js';
import { Button } from './Button.js';
import { Select } from './Select.js';
import './study.css';

/**
 * What the display switch marks: the whiteboard for the graph arrangement it replaces, which no file is read as any more, and the book for a
 * `focus` arrangement, which shows as a book until the Notes page hosts a compilation's own Focus.
 */
export const shownView = nestedDisplay;

/** The displays a compilation can be switched to, in the switch's order. */
export const COMPILATION_SWITCH_VIEWS = ['book', 'board', 'thumbnail', 'small', 'medium'] as const;

/** A display's name in the switch: 書本, 白板, or the lane with its card size (卡片盒・小). */
export const displayLabel = (view: (typeof COMPILATION_SWITCH_VIEWS)[number], t: I18nContextValue['t']) => view === 'book' || view === 'board' ? t(`screen.${view}`) : t('screen.laneSize', { size: t(`screen.${view}`) });

/**
 * Whether the display Select of a compilation that cannot be written still shows, to choose the display for this visit only: on the
 * 合輯 page it sets `display=` in the address and writes nothing.
 */
export const DisplayForVisitContext = createContext(false);

export interface CompilationHeaderProps {
  row: CompilationRow;
  count: number;
  disabled: boolean;
  readOnly?: boolean;
  onView?: (view: CompilationRow['view']) => void;
  /** Renames the compilation from its name; absent when it cannot be renamed. */
  onRename?: () => void;
  /** Props for the left and right scroll buttons; absent when the display does not scroll sideways. */
  scrollButton?: (direction: ScrollDirection) => ButtonHTMLAttributes<HTMLButtonElement>;
  /** The compilation's ⋯ menu, after the display switch. */
  menu?: ReactNode;
  /** The pane's own controls (its menu and ✕) where the compilation is a lone Focus tab: the end of the toolbar row, as in a note's toolbar. */
  trailing?: ReactNode;
  /** The Focus pane's note toolbar for the section in view: the second row. */
  noteActions?: ReactNode;
  /** The button that opens the compilation's list (目錄 or 清單) where the list is not in the list column: first in the title row. */
  listButton?: ReactNode;
  /** Hides the display switch, as a phone does on a whiteboard, which it only shows. */
  hideArrangement?: boolean;
}

/** A dynamic source in a few words: its tags as `#tag`, its folders and status. */
function sourceSummary(source: Extract<CompilationRow, { kind: 'dynamic'; }>['source'], t: I18nContextValue['t']): string {
  if (source.kind === 'tag') return `#${source.tag}`;
  if (source.kind === 'folder') return source.path;
  return [...source.tags.map(tag => `#${tag}`), ...source.folders, ...(source.status ? [source.status] : [])].join(' · ') || t('boards.dynamicFilter');
}

/**
 * The compilation's header, from the Focus pane's note header: a title row with the compilation's own properties (its name, count and
 * source, the display switch and its ⋯), then a row with only the Focus note toolbar for the section in view, ending with the pane's ✕.
 * Its list's controls (status, sort, add, arrange) are not here: they sit with the list, in the list column or the list drawer.
 */
export function CompilationHeader({ row, count, disabled, readOnly, onView, onRename, scrollButton, menu, trailing, noteActions, listButton, hideArrangement = false }: CompilationHeaderProps) {
  const { t } = useTranslation();
  const source = row.kind === 'dynamic' ? sourceSummary(row.source, t) : '';
  // A display with no note toolbar (a whiteboard) has no second row: the pane's controls end the title row.
  const toolbarRow = Boolean(noteActions);
  const forVisit = useContext(DisplayForVisitContext) && Boolean(readOnly);
  return (
    <header className='screen-lane-header'>
      <div className='screen-lane-heading'>
        {listButton}
        {/* As a Focus pane's header, one row: the description is the title's tooltip, not a paragraph under it. */}
        <h3>
          {onRename && !readOnly
            ? (
              <Tooltip label={row.description || t('files.rename')} detail={row.description ? t('files.rename') : undefined}>
                <button type='button' className='title-rename' disabled={disabled} onClick={onRename}>{row.name}</button>
              </Tooltip>
            )
            : row.description
            ? (
              <Tooltip label={row.description}>
                <span className='screen-lane-name' tabIndex={0}>{row.name}</span>
              </Tooltip>
            )
            : row.name}
        </h3>
        <span className='screen-count'>{count}</span>
        {row.kind === 'dynamic' && (
          <Tooltip label={t('screen.dynamicHint')}>
            <span className='screen-dynamic-label'>
              <Zap size={12} />
              {t('screen.dynamic')}
              {' · '}
              {source}
            </span>
          </Tooltip>
        )}
        <div className='screen-lane-properties'>
          {(!readOnly || forVisit) && !hideArrangement && <Select className='screen-view-select' aria-label={`${t('screen.display')}: ${row.name}`} value={shownView(row.view)} disabled={disabled && !forVisit} onValueChange={value => onView?.(value as CompilationRow['view'])} options={COMPILATION_SWITCH_VIEWS.map(value => ({ value, label: displayLabel(value, t) }))} />}
          {/* A lane that scrolls sideways goes with the display: after its switch. */}
          {scrollButton && (
            <>
              <Button type='button' size='icon' className='screen-lane-scroll' aria-label={`${t('screen.scrollLeft')}: ${row.name}`} {...scrollButton(-1)}>
                <ChevronLeft size={16} />
              </Button>
              <Button type='button' size='icon' className='screen-lane-scroll' aria-label={`${t('screen.scrollRight')}: ${row.name}`} {...scrollButton(1)}>
                <ChevronRight size={16} />
              </Button>
            </>
          )}
          {menu}
          {!toolbarRow && trailing}
        </div>
      </div>
      {toolbarRow && <div className='screen-lane-actions'>{noteActions} {trailing}</div>}
    </header>
  );
}
