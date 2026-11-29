import { type ReactNode, useRef, useState } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { ArrowDownRight, Heading, Play, Plus } from 'lucide-react';
import { INSERT_END, type InsertAt, type InsertChoice, insertKey, useCompilationInsert } from '../lib/compilation-insert.js';
import { useTranslation } from '../lib/i18n/index.js';

const CHOICE_ICONS: Record<InsertChoice, ReactNode> = { note: <Plus aria-hidden='true' />, existing: <ArrowDownRight aria-hidden='true' />, chapter: <Heading aria-hidden='true' />, asset: <Play aria-hidden='true' /> };

/** The one menu every insertion line, 「＋ 新增一節」 row and the list's 「＋ 加入」 opens, its trigger being the line, the row or the button. */
export function InsertMenu({ at, side = 'bottom', children }: { at: InsertAt; /** A line between cards side by side spans the lane's height, so its menu opens beside it. */ side?: 'bottom' | 'right'; children: ReactNode; }) {
  const { t } = useTranslation();
  const insert = useCompilationInsert();
  // A choice moves focus on (the chapter title field, a picker, the new note's editor); only a menu dismissed returns it to the line.
  const chosen = useRef(false);
  if (!insert) return null;
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>{children}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className='focus-menu compilation-insert-menu'
          side={side}
          align='start'
          sideOffset={4}
          collisionPadding={8}
          onEscapeKeyDown={event => event.stopPropagation()}
          onCloseAutoFocus={event => {
            if (chosen.current) event.preventDefault();
            chosen.current = false;
          }}
        >
          {insert.choices.map(choice => (
            <DropdownMenu.Item
              key={choice}
              onSelect={() => {
                chosen.current = true;
                insert.choose(choice, at);
              }}
            >
              {CHOICE_ICONS[choice]}
              <span className='compilation-insert-choice'>
                <span>{t(`book.insert.${choice}`)}</span>
                <small>{t(`book.insert.${choice}Hint`)}</small>
              </span>
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** The title field of a chapter heading being added: Enter or leaving it saves, Escape saves what was typed or, empty, drops it. */
function ChapterDraft() {
  const { t } = useTranslation();
  const insert = useCompilationInsert();
  const [title, setTitle] = useState('');
  // Enter or Escape ends the draft; the blur of the field going away must not end it again.
  const ended = useRef(false);
  if (!insert) return null;
  const label = t('book.insert.chapterTitle');
  const end = (save: boolean) => {
    if (ended.current) return;
    ended.current = true;
    if (save) insert.saveChapter(title);
    else insert.cancelChapter();
  };
  return (
    <div className='compilation-insert-chapter'>
      <input
        className='ui-control'
        aria-label={label}
        placeholder={label}
        maxLength={100}
        autoFocus
        value={title}
        onChange={event => setTitle(event.target.value)}
        onBlur={() => end(true)}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Enter') {
            event.preventDefault();
            end(true);
          } else if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            end(Boolean(title.trim()));
          }
        }}
      />
    </div>
  );
}

/**
 * The insertion line between two sections or cards: no room of its own until hovered or focused, then a "+" line that
 * opens the insert menu. While a chapter heading is titled at its place, the title field takes it. Absent for a
 * compilation that cannot be added to in place, and while an item is dragged.
 */
export function InsertGap({ at, axis = 'vertical' }: { at: InsertAt; axis?: 'vertical' | 'horizontal'; }) {
  const { t } = useTranslation();
  const insert = useCompilationInsert();
  if (!insert) return null;
  if (insert.draftChapter && insertKey(insert.draftChapter) === insertKey(at)) return <ChapterDraft />;
  if (!insert.gaps || insert.dragging) return null;
  return (
    <div className='compilation-insert-gap' data-axis={axis}>
      <InsertMenu at={at} side={axis === 'horizontal' ? 'right' : 'bottom'}>
        <button type='button' className='compilation-insert-line' aria-label={t('book.insertHere')}>
          <span className='compilation-insert-plus'>
            <Plus aria-hidden='true' />
          </span>
        </button>
      </InsertMenu>
    </div>
  );
}

/** 「＋ 新增一節」 at the end of the book, the contents or a lane; it opens the same menu for the end. */
export function InsertEnd({ place }: { place: 'book' | 'contents' | 'lane'; }) {
  const { t } = useTranslation();
  const insert = useCompilationInsert();
  if (!insert) return null;
  // The body shows the title field of a chapter added at the end; the contents' row stays as it is.
  if (place !== 'contents' && insert.draftChapter && 'end' in insert.draftChapter) return <ChapterDraft />;
  return (
    <InsertMenu at={INSERT_END}>
      <button type='button' className='compilation-insert-end' data-place={place}>
        <Plus aria-hidden='true' />
        <span>{t('book.addSection')}</span>
      </button>
    </InsertMenu>
  );
}
