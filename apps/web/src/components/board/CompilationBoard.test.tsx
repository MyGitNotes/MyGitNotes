// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { parseCompilation } from '@mygitnotes/core/compilation';
import { BOARD_NOTE_LINKS_STORAGE_KEY } from '../../lib/board/storage.js';
import { publishMdxComponents } from '../../lib/mdx-components/availability.js';
import { create, editing, fetches, note, notebooks, onOpenNote, openBoard as open, openExample, resetBoardTest, save } from './board-test-helpers.js';
import { chooseDisplay } from '../compilation-test-helpers.js';

// A book's note sections read here, far from view: their editors are the compilation tests' concern.
vi.mock('../../lib/near-viewport.js', async importOriginal => ({ ...await importOriginal<typeof import('../../lib/near-viewport.js')>(), useNearViewport: () => false }));
/** A component frame, were a card to mount one: a board's cards never do. */
const mountFrame = vi.hoisted(() => vi.fn(() => ({ reload() {}, destroy() {} })));
vi.mock('../../lib/mdx-components/frame.js', () => ({ mountComponentFrame: mountFrame }));
vi.mock('../../lib/note-editing.js', async importOriginal => ({ ...await importOriginal<typeof import('../../lib/note-editing.js')>(), useEditorRegistry: () => () => () => {}, useNoteEditing: () => editing }));

const cardButtons = (root: HTMLElement = document.body) => [...root.querySelectorAll<HTMLElement>('.board-card')];
const titles = (root?: HTMLElement) => cardButtons(root).map(button => button.querySelector('.board-card-title')!.textContent);
const description = (button: HTMLElement) => document.getElementById(button.getAttribute('aria-describedby')!)?.textContent ?? '';

// The demo workspace's example as it shipped before it became a board: a dynamic compilation in the graph arrangement with a graph layout.
const LEGACY_GRAPH_EXAMPLE = `version: 1
id: example-graph
title: Graph Playground
arrangement: graph
source:
  kind: tag
  tag: graph-demo
graph:
  nodes:
    - path: notes/example/graph-playground.md
      x: -220
      y: -160
      width: 380
      height: 320
      expanded: true
    - path: notes/example/river-reading.md
      x: 220
      y: -160
      width: 380
      height: 320
      expanded: true
    - path: notes/example/evening-ideas.md
      x: 260
      y: 260
    - path: notes/example/music-resources.md
      x: -50
      y: 330
    - path: notes/example/todo-demo.md
      x: -330
      y: 260
`;

beforeEach(resetBoardTest);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the board, drawn', () => {
  it('draws the example in book order: a region of the title, a group per section, then text and the arrows in words', async () => {
    openExample();
    const region = await screen.findByRole('region', { name: '第三章：德性與依據' });
    await waitFor(() => expect(titles(region)).toEqual(['第三章導論', '依據關係的因果條件', '德性與能力的區分', 'Sosa 2007 第三講', 'gone']));
    const first = screen.getByRole('group', { name: '一、問題' }), second = screen.getByRole('group', { name: '二、德性知識論' });
    expect(titles(first)).toEqual(['第三章導論', '依據關係的因果條件']);
    expect(titles(second)).toEqual(['德性與能力的區分', 'Sosa 2007 第三講', 'gone']);
    // Every card is a button named by its title, after its section in the DOM; free text and the arrows follow the cards.
    expect(within(first).getByRole('button', { name: /第三章導論/ })).toBeInTheDocument();
    const text = region.querySelector('[data-board-text="t8k2m"]')!;
    expect(text.textContent).toBe('口試前要定案：\n德性是否必要？');
    expect(text).toHaveAttribute('data-color', 'teal');
    expect(second.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const arrows = within(region).getByRole('list', { name: 'Arrows' });
    expect(within(arrows).getAllByRole('listitem').map(item => item.textContent)).toEqual(['第三章導論 提出 → 依據關係的因果條件', '依據關係的因果條件 需要 → 德性與能力的區分']);
    expect(text.compareDocumentPosition(arrows) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect([...region.querySelectorAll('.board-arrow-label')].map(label => label.textContent)).toEqual(['提出', '需要']);
    expect(region.querySelectorAll('[data-board-arrow]')).toHaveLength(2);
  });

  it('places stored cards where the file says, auto-places the rest inside their section, and writes nothing', async () => {
    openExample();
    await screen.findByRole('group', { name: '二、德性知識論' });
    const at = (key: string) => document.querySelector<HTMLElement>(`[data-board-card="${key}"]`)!;
    expect([at('n1').style.left, at('n1').style.top]).toEqual(['24px', '56px']);
    // n3 is stored at (360, 56) inside the section at (336, 0); n4 and n5 fill the free slots beside and under it.
    expect([at('n3').style.left, at('n3').style.top]).toEqual(['24px', '56px']);
    expect(at('n3')).toHaveAttribute('data-placed');
    expect(at('n4')).not.toHaveAttribute('data-placed');
    expect([at('n4').style.left, at('n4').style.top]).toEqual(['288px', '48px']);
    expect([at('n5').style.left, at('n5').style.top]).toEqual(['24px', '200px']);
    await new Promise(resolve => setTimeout(resolve, 500));
    expect(save).not.toHaveBeenCalled();
  });

  it('marks a card of another notebook and shows a missing note as not found', async () => {
    openExample();
    await waitFor(() => expect(document.querySelector('[data-board-card="n4"] .board-card-excerpt')).toHaveTextContent('動物知識'));
    const other = document.querySelector<HTMLElement>('[data-board-card="n4"]')!;
    expect(other).toHaveAttribute('data-other-notebook', 'Reading');
    expect(other.querySelector('.board-card-notebook .notebook-mark')).toBeInTheDocument();
    expect(description(other)).toContain('Notebook: Reading');
    expect(document.querySelector('[data-board-card="n1"]')).not.toHaveAttribute('data-other-notebook');
    const missing = document.querySelector<HTMLElement>('[data-board-card="n5"]')!;
    expect(missing).toHaveAttribute('data-missing');
    expect(missing).toHaveTextContent('Not found');
  });

  it('shows title and first lines, and describes each card: status, section and arrows in words', async () => {
    openExample();
    const card = await screen.findByRole('button', { name: /^第三章導論/ });
    await waitFor(() => expect(card.querySelector('.board-card-excerpt')).toHaveTextContent('本章回答：理據怎樣才算「被用上」？'));
    expect(card.querySelector('.status-dot')).toBeInTheDocument();
    expect(description(card)).toBe('draft; Section: 一、問題; 提出 → 依據關係的因果條件');
    expect(description(screen.getByRole('button', { name: /^依據關係的因果條件/ }))).toBe('Section: 一、問題; 第三章導論 提出 →; 需要 → 德性與能力的區分');
  });

  it('opens a card where the compilation opens notes', async () => {
    openExample();
    const card = await screen.findByRole('button', { name: /^依據關係的因果條件/ });
    await waitFor(() => expect(card.querySelector('.board-card-excerpt')).toBeInTheDocument());
    fireEvent.click(card);
    expect(onOpenNote).toHaveBeenCalledWith(expect.objectContaining({ path: 'notes/thesis/依據關係的因果條件.md' }), undefined);
  });

  it('draws one dashed line per pair of linked notes and hides them with the toggle, remembered on this device', async () => {
    const key = (path: string) => `thesis:notes/thesis/${path}`;
    openExample([{ source: key('第三章導論.md'), target: key('德性與能力的區分.md') }, { source: key('德性與能力的區分.md'), target: key('第三章導論.md') }]);
    await waitFor(() => expect(document.querySelectorAll('[data-board-note-link]')).toHaveLength(1));
    expect(description(screen.getByRole('button', { name: /^第三章導論/ }))).toContain('Linked inside notes: 德性與能力的區分');
    const toggle = screen.getByRole('button', { name: 'Show links inside notes' });
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(toggle);
    expect(document.querySelectorAll('[data-board-note-link]')).toHaveLength(0);
    expect(localStorage.getItem(BOARD_NOTE_LINKS_STORAGE_KEY)).toBe('off');
  });

  it("marks 白板 in the display Select, keeps the list controls in the board's list, and switching to the book keeps the board in the file", async () => {
    openExample();
    expect(await screen.findByRole('combobox', { name: 'Display: 第三章：德性與依據' })).toHaveTextContent('Whiteboard');
    // On a wider screen the compilation keeps its own actions: rename and its ⋯ in the title row; adding and arranging go with its list.
    expect(screen.getByRole('button', { name: '第三章：德性與依據' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'More compilation actions: 第三章：德性與依據' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^(Arrange contents|Add item|Status|Sort)/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show list' }));
    const list = screen.getByRole('dialog', { name: 'List' });
    const controls = within(list).getByRole('group', { name: 'List controls: 第三章：德性與依據' });
    // A board shows every member where it is placed: no status filter or sort.
    expect(within(controls).getAllByRole('button').map(button => button.getAttribute('aria-label'))).toEqual(['Add item: 第三章：德性與依據', 'List options: 第三章：德性與依據']);
    expect(within(list).getByRole('button', { name: '一、問題' })).toBeInTheDocument();
    // A whiteboard's list is the book contents of its items, ending with 「＋ 新增一節」 as every display's does.
    expect(within(list).getByRole('button', { name: 'Add a section' })).toBeInTheDocument();
    // A card chosen in the list closes it, and the board centres and selects that card.
    fireEvent.click(within(list).getByRole('button', { name: '依據關係的因果條件' }));
    expect(screen.queryByRole('dialog', { name: 'List' })).not.toBeInTheDocument();
    await waitFor(() => expect(document.querySelector('.board-card[data-selected]')).toHaveTextContent('依據關係的因果條件'));
    fireEvent.click(screen.getByRole('button', { name: 'Show list' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'List' })).getByRole('button', { name: 'Close list' }));
    await chooseDisplay('第三章：德性與依據', 'Book');
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    const written = parseCompilation(save.mock.calls[0][1], ['notes/thesis', 'notes/reading']);
    expect(written.arrangement).toBe('book');
    expect(written.board?.arrows).toHaveLength(2);
  });

  it("draws the demo workspace's example board: its sections, free text and labelled arrows, with no card overlapping another, and writes nothing", async () => {
    const raw = readFileSync(resolve(__dirname, '../../../../../examples/demo-workspace/notes/example/graph-playground.compilation.yml'), 'utf8');
    const paths = ['graph-playground', 'river-reading', 'evening-ideas', 'music-resources', 'todo-demo'].map(name => `notes/example/${name}.md`);
    const example = [{ id: 'example', title: 'Example', root: 'notes/example' }];
    notebooks.push(...example);
    try {
      open({ path: 'notes/example/graph-playground.compilation.yml', notebookId: 'example', raw, notes: paths.map(path => note('example', path, path.split('/').pop()!, `Body of ${path}`)) });
      const region = await screen.findByRole('region', { name: 'Whiteboard Playground' });
      await waitFor(() => expect(cardButtons()).toHaveLength(paths.length));
      expect(titles(screen.getByRole('group', { name: 'Start here' }))).toEqual(['graph-playground.md']);
      expect(titles(screen.getByRole('group', { name: 'Read and listen' }))).toEqual(['river-reading.md', 'evening-ideas.md', 'music-resources.md']);
      expect(titles(screen.getByRole('group', { name: 'Plan' }))).toEqual(['todo-demo.md']);
      expect(region.querySelector('[data-board-text]')).toHaveTextContent('Switch to Book to read the sections as chapters.');
      expect([...region.querySelectorAll('.board-arrow-label')].map(label => label.textContent)).toEqual(['start reading', 'continues in', 'then listen', 'plan the week', 'try it here']);
      // A card inside a section is placed relative to the section.
      const offset = (button: HTMLElement, side: 'left' | 'top') => Number.parseFloat(button.style[side]) + Number.parseFloat(button.closest<HTMLElement>('[data-board-section]')?.style[side] ?? '0');
      const rects = cardButtons().map(button => ({ x: offset(button, 'left'), y: offset(button, 'top') }));
      for (let a = 0; a < rects.length; a++) {
        for (let b = a + 1; b < rects.length; b++) expect(Math.abs(rects[a].x - rects[b].x) >= 240 || Math.abs(rects[a].y - rects[b].y) >= 128).toBe(true);
      }
      expect(cardButtons().every(button => button.hasAttribute('data-placed'))).toBe(true);
      await new Promise(resolve => setTimeout(resolve, 500));
      expect(save).not.toHaveBeenCalled();
    } finally {
      notebooks.splice(-example.length);
    }
  });

  it('draws the legacy graph example without overlapping cards, and opening it writes nothing', async () => {
    const raw = LEGACY_GRAPH_EXAMPLE;
    const paths = ['graph-playground', 'river-reading', 'evening-ideas', 'music-resources', 'todo-demo', 'extra-member'].map(name => `notes/example/${name}.md`);
    const members = paths.map(path => ({ ...note('example', path, path.split('/').pop()!, `Body of ${path}`), tags: ['graph-demo'] }));
    const example = [{ id: 'example', title: 'Example', root: 'notes/example' }];
    notebooks.push(...example);
    try {
      open({ path: 'notes/example/graph-playground.compilation.yml', notebookId: 'example', raw, notes: members, members: paths.map(path => ({ notebookId: 'example', path })) });
      await screen.findByRole('region', { name: 'Graph Playground' });
      await waitFor(() => expect(cardButtons()).toHaveLength(paths.length));
      const rects = cardButtons().map(button => ({ x: Number.parseFloat(button.style.left), y: Number.parseFloat(button.style.top) }));
      for (let a = 0; a < rects.length; a++) {
        for (let b = a + 1; b < rects.length; b++) {
          const apart = Math.abs(rects[a].x - rects[b].x) >= 240 || Math.abs(rects[a].y - rects[b].y) >= 128;
          expect(apart, `${cardButtons()[a].dataset.boardCard} overlaps ${cardButtons()[b].dataset.boardCard}`).toBe(true);
        }
      }
      // The legacy layout's notes are placed; the member it does not name is auto-placed.
      expect(cardButtons().filter(button => button.hasAttribute('data-placed'))).toHaveLength(5);
      expect(screen.getByRole('combobox', { name: 'Display: Graph Playground' })).toHaveTextContent('Whiteboard');
      await new Promise(resolve => setTimeout(resolve, 500));
      expect(save).not.toHaveBeenCalled();
    } finally {
      notebooks.splice(-example.length);
    }
  });

  it('shows every member of a dynamic board, whatever status filter the other arrangements keep', async () => {
    const raw = 'version: 1\nid: dyn\ntitle: Dyn\narrangement: board\nsource: { kind: tag, tag: t }\nstudy: { filter: all, dueFirst: false, status: done }\n';
    const member = { ...note('thesis', 'notes/thesis/draft.md', 'Draft note', 'Body', 'draft'), tags: ['t'] };
    open({ path: 'notes/thesis/dyn.compilation.yml', notebookId: 'thesis', raw, notes: [member], members: [{ notebookId: 'thesis', path: member.path }] });
    await screen.findByRole('button', { name: /^Draft note/ });
    const queries = fetches.requests.mock.calls.map(([input]) => new URL(String(input), 'http://localhost')).filter(url => url.pathname === '/api/notes/query');
    expect(queries.length).toBeGreaterThan(0);
    for (const url of queries) expect(url.searchParams.get('status')).toBeNull();
  });

  it('draws a legacy graph of more notes than a whiteboard keeps, and neither saves nor copies it', async () => {
    const paths = Array.from({ length: 2001 }, (_, index) => `notes/thesis/${index}.md`);
    const raw = `version: 1\nid: wide\ntitle: Wide\narrangement: graph\nsource: { kind: tag, tag: t }\ngraph:\n  nodes:\n${paths.map((path, index) => `    - { path: ${path}, x: ${index * 300}, y: 0 }`).join('\n')}\n`;
    open({ path: 'notes/thesis/wide.compilation.yml', notebookId: 'thesis', raw, notes: [], members: [] });
    await screen.findByRole('combobox', { name: 'Display: Wide' });
    await chooseDisplay('Wide', 'Book');
    expect(await screen.findByText(/Wide: not saved, its legacy graph layout places 2001 notes/)).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('button', { name: 'More compilation actions: Wide' }), { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Duplicate compilation' }));
    await new Promise(resolve => setTimeout(resolve, 500));
    expect(save).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(screen.getByRole('combobox', { name: 'Display: Wide' })).toHaveTextContent('Whiteboard');
  });

  it('on a phone: no arrangement switch, no minimap, and a tap opens the note', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('max-width: 767px'), media: query, addEventListener() {}, removeEventListener() {} }));
    openExample();
    const card = await screen.findByRole('button', { name: /^第三章導論/ });
    await waitFor(() => expect(card.querySelector('.board-card-excerpt')).toBeInTheDocument());
    expect(screen.queryByRole('combobox', { name: /^Display/ })).not.toBeInTheDocument();
    expect(document.querySelector('.board-minimap')).toBeNull();
    for (const tool of ['Select', 'Card', 'Text', 'Section', 'Arrow']) expect(screen.queryByRole('button', { name: tool })).not.toBeInTheDocument();
    // Nothing that changes the file, the outline or the compilation's place: no add, arrange, rename, settings, copy, move or delete.
    for (const action of [/^Add item/, /^Arrange contents/, /^Filters and sorting/, /^Create note in compilation/, /^Add to outline/, /^More compilation actions/, /^Start studying/]) expect(screen.queryByRole('button', { name: action })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '第三章：德性與依據' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem')).not.toBeInTheDocument();
    fireEvent.pointerDown(card, { pointerId: 1, pointerType: 'touch', clientX: 10, clientY: 10 });
    fireEvent.pointerUp(card, { pointerId: 1, pointerType: 'touch', clientX: 10, clientY: 10 });
    fireEvent.click(card);
    expect(onOpenNote).toHaveBeenCalledWith(expect.objectContaining({ path: 'notes/thesis/第三章導論.md' }), undefined);
  });

  it('pans on a drag instead of opening the card it started on', async () => {
    openExample();
    const card = await screen.findByRole('button', { name: /^第三章導論/ });
    fireEvent.pointerDown(card, { pointerId: 1, pointerType: 'touch', clientX: 10, clientY: 10 });
    fireEvent.pointerMove(card, { pointerId: 1, pointerType: 'touch', clientX: 60, clientY: 40 });
    fireEvent.pointerUp(card, { pointerId: 1, pointerType: 'touch', clientX: 60, clientY: 40 });
    fireEvent.click(card);
    expect(onOpenNote).not.toHaveBeenCalled();
  });
});

it("shows a .mdx note's card by its title and opening words, and runs no component frame on the board even where the deployment runs components", async () => {
  publishMdxComponents({ on: true, revision: 'r1' });
  const raw = 'version: 1\nid: charts\ntitle: Charts\narrangement: board\nitems:\n  - id: m1\n    kind: note\n    path: notes/thesis/chart.mdx\nboard:\n  cards:\n    - { item: m1, x: 24, y: 56 }\n';
  const content = 'import Chart from \'./components/Chart.tsx\'\n\n<Chart title="π">\nUnder the chart.\n</Chart>\n';
  try {
    open({ path: 'notes/thesis/charts.compilation.yml', notebookId: 'thesis', raw, notes: [note('thesis', 'notes/thesis/chart.mdx', 'Chart note', content)] });
    const card = await screen.findByRole('button', { name: /^Chart note/ });
    await waitFor(() => expect(card.querySelector('.board-card-excerpt')).toHaveTextContent('Under the chart.'));
    expect(document.querySelector('.board-card iframe, .board-card .mdx-component-host')).toBeNull();
    expect(mountFrame).not.toHaveBeenCalled();
  } finally {
    publishMdxComponents({ on: false, revision: '' });
  }
});
