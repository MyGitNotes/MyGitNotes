// @vitest-environment jsdom
import { cleanup, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { editing, note, onOpenNote, openBoard, resetBoardTest, thesisNotes } from './board-test-helpers.js';

vi.mock('../../lib/near-viewport.js', async importOriginal => ({ ...await importOriginal<typeof import('../../lib/near-viewport.js')>(), useNearViewport: () => false }));
vi.mock('../../lib/note-editing.js', async importOriginal => ({ ...await importOriginal<typeof import('../../lib/note-editing.js')>(), useEditorRegistry: () => () => () => {}, useNoteEditing: () => editing }));

const BOARD = 'notes/thesis/wall.compilation.yml';
const raw = `version: 1
id: wall
title: Wall
arrangement: board
items:
  - { id: n1, kind: note, path: notes/thesis/第三章導論.md }
  - { id: c1, kind: note, path: notes/thesis/music.compilation.yml }
  - { id: c2, kind: note, path: notes/thesis/plan.compilation.yml }
`;
// A dynamic compilation in a lane of medium cards, and a custom one arranged as Focus, which nested reads as a book.
const music = note('thesis', 'notes/thesis/music.compilation.yml', '音樂板', 'version: 1\nid: music\ntitle: 音樂板\narrangement: lane\nsize: medium\nsource: { kind: tag, tag: music }\n');
const plan = note('thesis', 'notes/thesis/plan.compilation.yml', '計畫', 'version: 1\nid: plan\ntitle: 計畫\narrangement: focus\nitems:\n  - { id: a, kind: note, path: notes/thesis/a.md }\n  - { id: b, kind: note, path: notes/thesis/b.md }\n');
const members = ['x', 'y', 'z'].map(name => ({ notebookId: 'thesis', path: `notes/thesis/${name}.md` }));
const sidePanel = { focusNotebook: 'thesis', openInFocus: vi.fn(), fullscreen: vi.fn() };
const card = (key: string) => document.querySelector<HTMLElement>(`[data-board-card="${key}"]`)!;

beforeEach(resetBoardTest);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('draws a compilation item as one card: its title, the display it opens in and its count, no YAML excerpt (level 0, the 合輯 page)', async () => {
  openBoard({ path: BOARD, notebookId: 'thesis', raw, notes: [...thesisNotes, music, plan], members, view: { frame: 'page', sidePanel } });
  await waitFor(() => expect(card('c1')).toHaveTextContent('3 items'));
  expect(card('c1').querySelector('.board-card-title')).toHaveTextContent('音樂板');
  expect(card('c1').querySelector('.screen-nested-summary')).toHaveAttribute('data-display', 'medium');
  expect(card('c1')).not.toHaveTextContent('version');
  expect(card('c2').querySelector('.board-card-title')).toHaveTextContent('計畫');
  expect(card('c2').querySelector('.screen-nested-summary')).toHaveAttribute('data-display', 'book');
  expect(card('c2')).toHaveTextContent('Book2 items');
  expect(card('n1').querySelector('.screen-nested-summary')).toBeNull();
});

// Owner decision 10 (2026-11-30): a board in a Focus pane is a nested level, so its compilation items are reference cards naming them and
// their display, reading none of what they hold.
it('draws a compilation item of a board in a Focus pane (level 1) as a reference card: its title and display, no count', async () => {
  openBoard({ path: BOARD, notebookId: 'thesis', raw, notes: [...thesisNotes, music, plan], members });
  await waitFor(() => expect(card('c1').querySelector('.screen-nested-summary')).toHaveAttribute('data-display', 'medium'));
  for (const key of ['c1', 'c2']) expect(card(key).querySelector('.screen-nested-summary')).toHaveAttribute('data-reference', '');
  expect(card('c1').querySelector('.board-card-title')).toHaveTextContent('音樂板');
  expect(card('c1')).not.toHaveTextContent('items');
  expect(card('c2').querySelector('.screen-nested-summary')).toHaveTextContent(/^Book$/);
  fireEvent.click(card('c2'));
  expect(onOpenNote).toHaveBeenCalledWith(expect.objectContaining({ path: 'notes/thesis/plan.compilation.yml' }), undefined);
});

it('opens a compilation card as the compilation, never as a note in the side panel', async () => {
  openBoard({ path: BOARD, notebookId: 'thesis', raw, notes: [...thesisNotes, music, plan], members, view: { frame: 'page', sidePanel } });
  await waitFor(() => expect(card('c2')).toHaveTextContent('2 items'));
  fireEvent.click(card('c2'));
  expect(onOpenNote).toHaveBeenCalledWith(expect.objectContaining({ path: 'notes/thesis/plan.compilation.yml' }), undefined);
  expect(document.querySelector('.board-side-panel')).toBeNull();
});
