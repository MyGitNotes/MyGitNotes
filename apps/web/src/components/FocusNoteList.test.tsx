// @vitest-environment jsdom
import { createElement } from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import type { NoteListItem } from '@mygitnotes/core/note-query';
import { I18nProvider } from '../lib/i18n/index.js';
import { HOVER_CARD_CLOSE_MS, HOVER_CARD_OPEN_MS } from '../lib/use-note-hover-card.js';
import { hoverCardPosition } from './NoteHoverCard.js';
import { FocusNoteList } from './FocusNoteList.js';

beforeAll(() => {
  // Radix Select measures and captures the pointer, which jsdom does not implement.
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.releasePointerCapture = () => {};
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  window.localStorage.setItem('github-notes:language', 'en');
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.localStorage.clear();
});

const note = (name: string, extra: Partial<NoteListItem> = {}): NoteListItem => ({ id: name, path: `notes/life/projects/${name}.md`, notebookId: 'life', title: `Title of ${name}`, status: 'todo', tags: ['alpha', 'beta', 'gamma', 'delta'], metadata: { created: '2026-10-01T09:00:00Z', updated: '2026-10-20T10:30:00Z' }, ...extra });

function setup(overrides: Record<string, unknown> = {}) {
  const props = { notes: [note('a'), note('b', { status: 'done', tags: [] })], statuses: ['todo', 'working', 'done'], onOpenNote: vi.fn(), onDeleteNote: vi.fn(), onMoveNote: vi.fn(), onUpdateNoteStatus: vi.fn(), onNewNote: vi.fn(), focusMode: { onZoomNote: vi.fn(), canDrag: () => true, readNote: vi.fn(async () => ({ content: '# Title of a\n\nThe opening line says **what** the note is about, with a [link](x.md).\n\n```js\nignored()\n```\n' })) }, ...overrides };
  render(createElement(I18nProvider, null, createElement(FocusNoteList, props as never)));
  return props as typeof props & Record<string, never>;
}

const rowOf = (name: string) => [...document.querySelectorAll<HTMLElement>('[data-focus-row]')].find(row => row.textContent?.includes(`Title of ${name}`))!;
const openCard = async (name: string) => {
  fireEvent.pointerEnter(rowOf(name), { pointerType: 'mouse' });
  await act(async () => {
    vi.advanceTimersByTime(HOVER_CARD_OPEN_MS);
    await Promise.resolve();
  });
  return screen.getByRole('group', { name: `Details for Title of ${name}` });
};

it('lists each note as a status dot and a title that is clamped to two lines, with every row reserving both', () => {
  setup();
  const rows = document.querySelectorAll('[data-focus-row]');
  expect(rows).toHaveLength(2);
  for (const row of rows) {
    const title = row.querySelector('.focus-row-title') as HTMLElement;
    expect(title).toBeInTheDocument();
    expect(title.style.getPropertyValue('--title-lines')).toBe('2');
    expect(row.querySelector('.status-dot')).toBeInTheDocument();
    // Nothing else on the row: tags, date and actions live in the hover card.
    expect(row.querySelector('.note-tag-chip, time, .ui-icon-button')).toBeNull();
  }
  const css = readFileSync(resolve(process.cwd(), 'apps/web/src/components/focus-list.css'), 'utf8');
  expect(css).toMatch(/\.focus-row-title \{[^}]*-webkit-line-clamp: var\(--title-lines, 2\)/);
  expect(css).toMatch(/\.focus-row-title \{[^}]*min-height: calc\(var\(--title-lines, 2\) \* 1\.375em\)/);
});

// Boss review of the three-column list (A1): each row also shows its updated date and tags on a second line, with the title on one.
it('adds a second line with the updated date and the tags when the list column asks for row meta', () => {
  setup({ focusMode: { onZoomNote: vi.fn(), canDrag: () => true, rowMeta: true } });
  const [tagged, untagged] = document.querySelectorAll<HTMLElement>('[data-focus-row]');
  const title = tagged.querySelector('.focus-row-title') as HTMLElement;
  expect(title.style.getPropertyValue('--title-lines')).toBe('1');
  const meta = tagged.querySelector('.focus-row-meta') as HTMLElement;
  const date = new Date('2026-10-20T10:30:00Z').toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  expect(meta.textContent).toBe(`${date} · alpha · beta · gamma · delta`);
  expect(untagged.querySelector('.focus-row-meta')!.textContent).toBe(date);
});

it('dates a row by the edit date the server resolved from Git, not its frontmatter', () => {
  setup({ notes: [note('a', { tags: [], lastCommitAt: '2026-11-03T12:00:00.000Z', updated: '2026-11-03T12:00:00.000Z' })], focusMode: { onZoomNote: vi.fn(), canDrag: () => true, rowMeta: true } });
  const date = new Date('2026-11-03T12:00:00.000Z').toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  expect(document.querySelector('.focus-row-meta')!.textContent).toBe(date);
});

it('uses a labelled table with real folder, status, tags and localized date while browsing', () => {
  window.localStorage.setItem('github-notes:language', 'zh-TW');
  const props = setup({ tableFolder: () => ({ key: 'projects', label: 'Projects' }) });
  const table = within(screen.getByRole('table'));
  expect(table.getAllByRole('columnheader').map(cell => cell.textContent)).toEqual(['標題', '狀態', '標籤', '資料夾', '更新']);
  const row = rowOf('a');
  expect(row).toHaveAttribute('role', 'row');
  expect(row).toHaveAttribute('draggable', 'true');
  expect(within(row).getAllByRole('cell').map(cell => cell.textContent)).toEqual(['Title of a', 'todo', 'alpha · beta · gamma · delta', 'Projects', '10月20日']);
  fireEvent.keyDown(row, { key: 'Enter' });
  expect(props.onOpenNote).toHaveBeenCalledOnce();
});

it('keeps phone rows informative even without a hover card', () => {
  setup({ swipeActions: true });
  expect(rowOf('a').querySelector('.focus-row-meta')).toHaveTextContent('alpha · beta');
});

it('does not raise a card under a resting pointer on the active note but keeps keyboard actions', async () => {
  setup({ focusMode: { openPath: note('a').path, onZoomNote: vi.fn(), canDrag: () => false } });
  const row = rowOf('a');
  fireEvent.pointerEnter(row, { pointerType: 'mouse' });
  act(() => vi.advanceTimersByTime(HOVER_CARD_OPEN_MS));
  expect(screen.queryByRole('group', { name: /Details for/ })).toBeNull();
  fireEvent.focus(row);
  act(() => vi.advanceTimersByTime(HOVER_CARD_OPEN_MS));
  fireEvent.keyDown(row, { key: 'ArrowRight' });
  expect(screen.getByRole('group', { name: /Details for/ }).contains(document.activeElement)).toBe(true);
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  act(() => vi.advanceTimersByTime(HOVER_CARD_OPEN_MS));
  expect(screen.queryByRole('group', { name: /Details for/ })).toBeNull();
  await openCard('b');
});

it('still offers an explicit details action on the active row without opening the note again', () => {
  const props = setup({ focusMode: { openPath: note('a').path, onZoomNote: vi.fn(), canDrag: () => false } });
  const button = within(rowOf('a')).getByRole('button', { name: 'Details for Title of a' });
  fireEvent.click(button);
  expect(screen.getByRole('group', { name: 'Details for Title of a' })).toBeInTheDocument();
  expect(props.onOpenNote).not.toHaveBeenCalled();
  fireEvent.click(button);
  expect(screen.queryByRole('group', { name: /Details for/ })).toBeNull();
});

it('cancels even a pending preview when clicking to open the note', () => {
  setup();
  const row = rowOf('a');
  fireEvent.pointerEnter(row, { pointerType: 'mouse' });
  fireEvent.click(row);
  act(() => vi.advanceTimersByTime(HOVER_CARD_OPEN_MS));
  expect(screen.queryByRole('group', { name: /Details for/ })).toBeNull();
});

it('keeps the two-line title and no meta line where row meta is not asked for', () => {
  setup();
  expect(document.querySelector('.focus-row-meta')).toBeNull();
});

// FU P3: a broken frontmatter read as "no status" in the list while the editor said it could not be read.
it('marks a row whose frontmatter cannot be read with the warning sign in place of its status dot', () => {
  setup({ notes: [note('a'), note('b', { status: undefined, frontmatterInvalid: true })] });
  const [plain, broken] = document.querySelectorAll('[data-focus-row]');
  expect(plain.querySelector('.status-dot')).toBeInTheDocument();
  expect(broken.querySelector('.status-dot, [role=combobox]')).toBeNull();
  expect(within(broken as HTMLElement).getByRole('img', { name: 'Frontmatter cannot be read' })).toBeInTheDocument();
});

it('opens a note on a click and on Enter, and marks the one the active pane shows as open', () => {
  const props = setup({ focusMode: { onZoomNote: vi.fn(), canDrag: () => false, openPath: 'notes/life/projects/b.md' } });
  fireEvent.click(rowOf('a'));
  expect(props.onOpenNote).toHaveBeenCalledWith(expect.objectContaining({ title: 'Title of a' }));
  fireEvent.keyDown(rowOf('b'), { key: 'Enter' });
  expect(props.onOpenNote).toHaveBeenCalledTimes(2);
  expect(rowOf('b')).toHaveAttribute('data-open', 'true');
  expect(rowOf('b')).toHaveAttribute('aria-current', 'true');
  expect(rowOf('a')).not.toHaveAttribute('data-open');
});

it.each(['dock', 'table'])('changes the status from the keyboard without opening a note in the %s', async layout => {
  const props = setup(layout === 'table' ? { tableFolder: () => ({ key: 'projects', label: 'Projects' }) } : {});
  const dot = within(rowOf('a')).getByRole('combobox', { name: 'Status for Title of a' });
  expect(dot).not.toBeDisabled();
  expect(dot.classList.contains('status-cell-dot')).toBe(layout === 'dock');
  // Select mounts its options on first focus. Send the arrow to the focused control, as Tab navigation does.
  act(() => dot.focus());
  expect(dot).toHaveFocus();
  fireEvent.keyDown(dot, { key: 'ArrowDown' });
  await act(async () => {
    await Promise.resolve();
  });
  const listbox = screen.getByRole('listbox');
  fireEvent.click(within(listbox).getByRole('option', { name: 'working' }));
  expect(props.onUpdateNoteStatus).toHaveBeenCalledWith(expect.objectContaining({ title: 'Title of a' }), 'working');
  expect(props.onOpenNote).not.toHaveBeenCalled();
});

it('leaves the status dot inert in a read-only notebook', () => {
  setup({ readOnly: true });
  for (const dot of screen.getAllByRole('combobox')) expect(dot).toBeDisabled();
});

it('shows the hover card after the pointer rests on a row: status, every tag, both dates, file name, folder, excerpt and actions', async () => {
  const props = setup();
  fireEvent.pointerEnter(rowOf('a'), { pointerType: 'mouse' });
  act(() => vi.advanceTimersByTime(HOVER_CARD_OPEN_MS - 1));
  expect(screen.queryByRole('group', { name: /Details for/ })).toBeNull();
  await act(async () => {
    vi.advanceTimersByTime(1);
    await Promise.resolve();
  });
  const card = screen.getByRole('group', { name: 'Details for Title of a' });
  expect(within(card).getByRole('combobox', { name: 'Status for Title of a' })).toHaveTextContent('todo');
  expect([...card.querySelectorAll('.note-tag-chip')].map(chip => chip.textContent)).toEqual(['alpha', 'beta', 'gamma', 'delta']);
  expect(card.querySelectorAll('time')).toHaveLength(2);
  expect(within(card).getByText('File name')).toBeInTheDocument();
  expect(within(card).getByText('a.md')).toBeInTheDocument();
  expect(within(card).getByText('notes/life/projects')).toBeInTheDocument();
  // The excerpt drops the repeated heading, the Markdown marks, the link target and the code fence.
  expect(within(card).getByText('The opening line says what the note is about, with a link.')).toBeInTheDocument();
  expect(props.focusMode.readNote).toHaveBeenCalledTimes(1);
  expect(within(card).getByRole('button', { name: 'Open in zoom' })).toBeInTheDocument();
  expect(within(card).getByRole('button', { name: 'Move note' })).toBeInTheDocument();
  expect(within(card).getByRole('button', { name: 'Delete note' })).toBeInTheDocument();
});

it('closes the hover card on Escape and after the pointer leaves, but not while it is over the card', async () => {
  setup();
  let card = await openCard('a');
  fireEvent.keyDown(document.body, { key: 'Escape' });
  expect(screen.queryByRole('group', { name: /Details for/ })).toBeNull();

  card = await openCard('a');
  fireEvent.pointerLeave(rowOf('a'));
  fireEvent.pointerEnter(card, { pointerType: 'mouse' });
  act(() => vi.advanceTimersByTime(HOVER_CARD_CLOSE_MS * 3));
  expect(screen.getByRole('group', { name: /Details for/ })).toBeInTheDocument();
  fireEvent.pointerLeave(card);
  act(() => vi.advanceTimersByTime(HOVER_CARD_CLOSE_MS));
  expect(screen.queryByRole('group', { name: /Details for/ })).toBeNull();
});

it('opens the hover card from keyboard focus after a short delay, moves into it with the right arrow and returns on Escape', async () => {
  setup();
  const row = rowOf('a');
  row.focus();
  fireEvent.focus(row);
  await act(async () => {
    vi.advanceTimersByTime(HOVER_CARD_OPEN_MS);
    await Promise.resolve();
  });
  const card = screen.getByRole('group', { name: 'Details for Title of a' });
  fireEvent.keyDown(row, { key: 'ArrowRight' });
  expect(card.contains(document.activeElement)).toBe(true);
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  expect(screen.queryByRole('group', { name: /Details for/ })).toBeNull();
  expect(document.activeElement).toBe(row);
});

/** Answers the media queries as a touch phone does: no hover, a coarse pointer. */
const touchDevice = () => vi.stubGlobal('matchMedia', (query: string) => ({ matches: !/hover: hover|pointer: fine/.test(query), media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false }));

it('opens the hover card only for a mouse: a touch, a pen or a pointer of no stated kind resting on a row opens nothing', () => {
  setup();
  for (const pointerType of ['touch', 'pen', '']) {
    fireEvent.pointerEnter(rowOf('a'), { pointerType });
    act(() => vi.advanceTimersByTime(HOVER_CARD_OPEN_MS * 2));
    fireEvent.pointerLeave(rowOf('a'), { pointerType });
  }
  expect(screen.queryByRole('group', { name: /Details for/ })).toBeNull();
});

it('never opens the hover card on a device that cannot hover, not even for a mouse event or keyboard focus', () => {
  touchDevice();
  try {
    setup();
    // A touch screen can still report a stray mouse pointer under a finger that has lifted, as the list scrolls under it.
    fireEvent.pointerEnter(rowOf('a'), { pointerType: 'mouse' });
    act(() => vi.advanceTimersByTime(HOVER_CARD_OPEN_MS * 2));
    rowOf('b').focus();
    fireEvent.focus(rowOf('b'));
    act(() => vi.advanceTimersByTime(HOVER_CARD_OPEN_MS * 2));
    expect(screen.queryByRole('group', { name: /Details for/ })).toBeNull();
  } finally {
    vi.unstubAllGlobals();
  }
});

it('moves between rows with the arrow keys', () => {
  setup();
  rowOf('a').focus();
  fireEvent.keyDown(rowOf('a'), { key: 'ArrowDown' });
  expect(document.activeElement).toBe(rowOf('b'));
  fireEvent.keyDown(rowOf('b'), { key: 'ArrowUp' });
  expect(document.activeElement).toBe(rowOf('a'));
});

it('runs the card actions: zoom and move close it, delete waits for a second click when deletes need confirming', async () => {
  const props = setup({ confirmDelete: true });
  let card = await openCard('a');
  fireEvent.click(within(card).getByRole('button', { name: 'Open in zoom' }));
  expect(props.focusMode.onZoomNote).toHaveBeenCalledWith(expect.objectContaining({ title: 'Title of a' }));
  expect(screen.queryByRole('group', { name: /Details for/ })).toBeNull();

  card = await openCard('a');
  fireEvent.click(within(card).getByRole('button', { name: 'Move note' }));
  expect(props.onMoveNote).toHaveBeenCalledTimes(1);

  card = await openCard('a');
  fireEvent.click(within(card).getByRole('button', { name: 'Delete note' }));
  expect(props.onDeleteNote).not.toHaveBeenCalled();
  fireEvent.click(within(screen.getByRole('group', { name: /Details for/ })).getByRole('button', { name: 'Click again to confirm deletion' }));
  expect(props.onDeleteNote).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('group', { name: /Details for/ })).toBeNull();
});

it('leaves move and delete out of the card in a read-only notebook, and delete out when deleting is not allowed', async () => {
  setup({ readOnly: true });
  const card = await openCard('a');
  expect(within(card).getByRole('button', { name: 'Open in zoom' })).toBeInTheDocument();
  expect(within(card).queryByRole('button', { name: 'Move note' })).toBeNull();
  expect(within(card).queryByRole('button', { name: 'Delete note' })).toBeNull();
  expect(within(card).getByRole('combobox', { name: 'Status for Title of a' })).toBeDisabled();
});

it('omits delete when the notebook does not allow it', async () => {
  setup({ canDelete: false });
  const card = await openCard('a');
  expect(within(card).getByRole('button', { name: 'Move note' })).toBeInTheDocument();
  expect(within(card).queryByRole('button', { name: 'Delete note' })).toBeNull();
});

it('keeps group headings, bulk selection and the leading entry working in rows', () => {
  const onToggleSelect = vi.fn();
  const onToggleGroup = vi.fn();
  setup({ leading: createElement('button', null, 'Index entry'), groupOf: (n: NoteListItem) => ({ key: n.title === 'Title of a' ? 'x' : 'y', label: n.title === 'Title of a' ? 'Folder X' : 'Folder Y' }), onToggleGroup, collapsedGroups: new Set(['y']), onToggleSelect, selectedKeys: new Set(['life:notes/life/projects/a.md']) });
  expect(screen.getByRole('button', { name: 'Index entry' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Folder X/ }));
  expect(onToggleGroup).toHaveBeenCalledWith('x');
  // The collapsed folder keeps its heading and hides its note.
  expect(screen.getByRole('button', { name: /Folder Y/ })).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByText('Title of b')).toBeNull();
  expect(rowOf('a')).toHaveAttribute('data-selected', 'true');
  fireEvent.click(rowOf('a'), { shiftKey: true });
  expect(onToggleSelect).toHaveBeenCalledTimes(1);
});

it('starts a drag into the Focus from a row', () => {
  setup();
  const data: Record<string, string> = {};
  fireEvent.dragStart(rowOf('a'), { dataTransfer: { setData: (type: string, value: string) => (data[type] = value), effectAllowed: '' } });
  expect(data['application/x-mygitnotes-note']).toBe('notes/life/projects/a.md');
});

it('places the hover card beside the dock at the row height, never over the list, and keeps it in the window', () => {
  const rect = (left: number, top: number, width: number, height: number) => ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
  const dock = rect(44, 98, 240, 800);
  expect(hoverCardPosition({ rowRect: rect(50, 200, 228, 56), dockRect: dock }, { width: 320, height: 300 }, { width: 1440, height: 900 })).toEqual({ left: 292, top: 200 });
  // A wide table has no gap between its rows: leave no other row to cross on the way to the card.
  expect(hoverCardPosition({ rowRect: rect(280, 220, 1060, 44) }, { width: 304, height: 300 }, { width: 1440, height: 900 }).top).toBe(264);
  expect(hoverCardPosition({ rowRect: rect(280, 720, 1060, 44) }, { width: 304, height: 300 }, { width: 1440, height: 900 }).top).toBe(420);
  // Near the bottom it slides up instead of running off the window.
  expect(hoverCardPosition({ rowRect: rect(50, 800, 228, 56), dockRect: dock }, { width: 320, height: 300 }, { width: 1440, height: 900 }).top).toBe(592);
  // With no room on the right it stays inside the window.
  expect(hoverCardPosition({ rowRect: rect(50, 200, 228, 56), dockRect: dock }, { width: 320, height: 300 }, { width: 500, height: 900 }).left).toBe(172);
});

it('carries no native title tooltip on a row, so the hover card is not covered', () => {
  setup();
  for (const name of ['a', 'b']) expect(rowOf(name)).not.toHaveAttribute('title');
});
