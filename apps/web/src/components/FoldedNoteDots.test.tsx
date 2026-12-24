// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import type { NoteListItem } from '@mygitnotes/core/note-query';
import { I18nProvider } from '../lib/i18n/index.js';
import type { BookEntry } from '../lib/book-chapters.js';
import { DOTS_IDLE_MS, dotScrollTarget, FoldedBookDots, FoldedNoteDots, QueriedNoteDots } from './FoldedNoteDots.js';

const useNoteList = vi.hoisted(() => vi.fn());
vi.mock('../lib/use-note-queries.js', () => ({ useNoteList }));

const note = (path: string, title: string, status?: string): NoteListItem => ({ notebookId: 'life', path, title, status, tags: [] }) as unknown as NoteListItem;
const notes = [note('a.md', 'Weekly meeting', 'todo'), note('b.md', 'Spec draft', 'done'), note('c.md', 'Loose idea')];

beforeEach(() => {
  vi.useFakeTimers();
  window.localStorage.setItem('github-notes:language', 'en');
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.localStorage.clear();
});

it('keeps one status dot per listed note beside the folded list, the open one marked, and opens the note pressed', () => {
  const onOpenNote = vi.fn();
  render(
    <I18nProvider>
      <FoldedNoteDots notes={notes} openPath='b.md' onOpenNote={onOpenNote} />
    </I18nProvider>,
  );
  const list = screen.getByRole('list', { name: 'Notes in the list' });
  const buttons = within(list).getAllByRole('button');
  expect(buttons.map(button => button.getAttribute('aria-label'))).toEqual(['Weekly meeting', 'Spec draft', 'Loose idea']);
  expect(buttons[0].querySelector('.status-dot')).not.toHaveClass('status-dot-empty');
  expect(buttons[2].querySelector('.status-dot')).toHaveClass('status-dot-empty');
  expect(buttons[1]).toHaveAttribute('aria-current', 'true');
  expect(buttons[0]).not.toHaveAttribute('aria-current');
  fireEvent.click(buttons[0]);
  expect(onOpenNote).toHaveBeenCalledWith(notes[0]);
});

it("names a dot's note and its status in a tooltip on hover", () => {
  render(
    <I18nProvider>
      <FoldedNoteDots notes={notes} openPath={null} onOpenNote={() => {}} />
    </I18nProvider>,
  );
  const [first, , third] = screen.getAllByRole('button');
  fireEvent.pointerEnter(first, { pointerType: 'mouse' });
  act(() => {
    vi.advanceTimersByTime(1000);
  });
  expect(screen.getByRole('tooltip')).toHaveTextContent('Weekly meeting');
  expect(screen.getByRole('tooltip')).toHaveTextContent('todo');
  fireEvent.pointerLeave(first, { pointerType: 'mouse' });
  fireEvent.pointerEnter(third, { pointerType: 'mouse' });
  act(() => {
    vi.advanceTimersByTime(1000);
  });
  expect(screen.getByRole('tooltip')).toHaveTextContent('No status');
});

it.each([['editing', { activeEditors: 2, changed: true }, 'Editing · 2'], ['changed', { activeEditors: 0, changed: true }, 'Editing'], ['pending', { activeEditors: 1, pending: true }, 'Not filed'], [null, { activeEditors: 0 }, null], [null, undefined, null]] as const)('marks %s and describes the live state on hover', (state, props, label) => {
  const item = { ...notes[0], live: props && { since: '', editorUrl: '', ...props } };
  render(
    <I18nProvider>
      <FoldedNoteDots notes={[item]} openPath={null} onOpenNote={() => {}} />
    </I18nProvider>,
  );
  const button = screen.getByRole('button');
  expect(button.getAttribute('data-live')).toBe(state);
  fireEvent.pointerEnter(button, { pointerType: 'mouse' });
  act(() => {
    vi.advanceTimersByTime(1000);
  });
  expect(screen.getByRole('tooltip')).toHaveTextContent(label ? `todo · ${label}` : 'todo');
});

it('shows nothing for an empty list', () => {
  const { container } = render(
    <I18nProvider>
      <FoldedNoteDots notes={[]} openPath={null} onOpenNote={() => {}} />
    </I18nProvider>,
  );
  expect(container).toBeEmptyDOMElement();
});

it('scrolls the open dot to a quarter of the column only when it sits outside the upper band', () => {
  const column = { top: 100, height: 400, scrollTop: 50 };
  // Center at 140 px into the column, inside 40–180: left alone.
  expect(dotScrollTarget({ top: 230, height: 20 }, column)).toBeNull();
  // Center at 340 px, below the band: brought to 100 px.
  expect(dotScrollTarget({ top: 430, height: 20 }, column)).toBe(50 + 340 - 100);
  // Above the band near the top: never scrolls past the start.
  expect(dotScrollTarget({ top: 90, height: 20 }, column)).toBe(0);
});

it('lets the dots dance after the page sits untouched, and stops them at the next touch', () => {
  render(
    <I18nProvider>
      <FoldedNoteDots notes={notes} openPath='b.md' onOpenNote={() => {}} />
    </I18nProvider>,
  );
  const list = screen.getByRole('list', { name: 'Notes in the list' });
  expect(list).not.toHaveAttribute('data-idle');
  act(() => {
    vi.advanceTimersByTime(DOTS_IDLE_MS - 1);
  });
  expect(list).not.toHaveAttribute('data-idle');
  act(() => {
    vi.advanceTimersByTime(1);
  });
  expect(list).toHaveAttribute('data-idle');
  fireEvent.pointerMove(window);
  expect(list).not.toHaveAttribute('data-idle');
  expect(within(list).getAllByRole('listitem').map(item => item.style.getPropertyValue('--dot-index'))).toEqual(['0', '1', '2']);
});

const entries: BookEntry[] = [{ anchor: 'chapter:a', title: 'Welcome', level: 0, note: note('a.md', 'Welcome', 'todo') }, { anchor: 'chapter:h', title: 'Part two', level: 0, heading: true }, { anchor: 'chapter:b', title: 'Spec draft', level: 1, note: note('b.md', 'Spec draft') }, { anchor: 'chapter:v', title: 'A talk', level: 1 }];

// Boss: 「你怎麼沒有做收納起來的 dot 列表？」 A book's contents folded with the list column keep a dot per section.
it("keeps a book's contents as a dot per note section in its status colour and a dash per chapter heading, the entry in view marked, and jumps to the one pressed", () => {
  const onJump = vi.fn();
  render(
    <I18nProvider>
      <FoldedBookDots entries={entries} active='chapter:b' onJump={onJump} />
    </I18nProvider>,
  );
  const list = screen.getByRole('list', { name: 'Sections of the book' });
  const buttons = within(list).getAllByRole('button');
  expect(buttons.map(button => button.getAttribute('aria-label'))).toEqual(['Welcome', 'Part two', 'Spec draft', 'A talk']);
  expect(buttons[0].querySelector('.status-dot')).toHaveClass('status-dot');
  expect(buttons[0].querySelector('.status-dot')).not.toHaveClass('status-dot-empty');
  expect(buttons[1].querySelector('.status-dot')).toBeNull();
  expect(buttons[1].querySelector('.browse-folded-dash')).not.toBeNull();
  expect(buttons[2].querySelector('.status-dot')).toHaveClass('status-dot-empty');
  expect(buttons.map(button => button.getAttribute('aria-current'))).toEqual([null, null, 'true', null]);
  fireEvent.click(buttons[1]);
  expect(onJump).toHaveBeenCalledWith('chapter:h');
});

it("names a book dot's section and its note's status in a tooltip, and only the title for a heading", () => {
  render(
    <I18nProvider>
      <FoldedBookDots entries={entries} active={null} onJump={() => {}} />
    </I18nProvider>,
  );
  const [welcome, part, spec] = screen.getAllByRole('button');
  const hover = (button: HTMLElement) => {
    fireEvent.pointerEnter(button, { pointerType: 'mouse' });
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    const text = screen.getByRole('tooltip').textContent;
    fireEvent.pointerLeave(button, { pointerType: 'mouse' });
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    return text;
  };
  expect(hover(welcome)).toBe('Welcometodo');
  expect(hover(part)).toBe('Part two');
  expect(hover(spec)).toBe('Spec draftNo status');
});

// A folded board's groups page their own notes, so the page holds no list for the dots to take.
it('asks for the list itself where the page holds none, leaving out the note the list keeps apart', () => {
  useNoteList.mockReturnValue({ uncommitted: [notes[2]], notes: notes.slice(0, 2) });
  const query = { notebookId: 'life' };
  render(
    <I18nProvider>
      <QueriedNoteDots query={query} hide='index.md' openPath={null} onOpenNote={() => {}} />
    </I18nProvider>,
  );
  expect(useNoteList).toHaveBeenCalledWith(query, { hide: 'index.md' });
  expect(screen.getAllByRole('button').map(button => button.getAttribute('aria-label'))).toEqual(['Loose idea', 'Weekly meeting', 'Spec draft']);
});
