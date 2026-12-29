// @vitest-environment jsdom
import { markdown } from '@codemirror/lang-markdown';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { afterEach, expect, it, vi } from 'vitest';
import { codeMirrorRail } from './codemirror-adapter.js';
import { domRailAdapter } from './dom-adapter.js';

const BOOK = `
  <section class="compilation-book-section compilation-book-chapter" data-level="2">
    <div class="compilation-book-heading-row"><h2 data-book-anchor="c1"><span>Part One</span></h2></div>
    <div class="compilation-book-chapter-items">
      <section class="compilation-book-section" data-level="3">
        <div class="compilation-book-heading-row"><h3 data-book-anchor="c1/a"><button>Note A</button></h3></div>
        <div class="screen-markdown">
          <h2>Setup</h2>
          <p>Some words.</p>
          <ul><li>one<ul><li>nested</li></ul></li></ul>
          <h3>Details</h3>
          <pre><code><p>not a block</p></code></pre>
          <blockquote><p>quoted</p></blockquote>
        </div>
      </section>
    </div>
  </section>
  <section class="compilation-book-section" data-level="2">
    <div class="compilation-book-heading-row"><h2 data-book-anchor="b"><button>Note B</button></h2></div>
    <div class="cm-content"><div class="cm-line live-md-heading live-md-h1"># Live title</div><div class="cm-line">typing 中文</div><div class="cm-line"></div></div>
    <table><tr><td><p>cell</p></td></tr></table>
    <img alt="">
  </section>
`;

function mount(html = BOOK) {
  const scroller = document.createElement('div');
  scroller.className = 'compilation-book';
  scroller.innerHTML = html;
  document.body.append(scroller);
  return scroller;
}

afterEach(() => {
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

/** Gives every element a box: `tops` by text of the element, else 0. */
const place = (element: Element, top: number, height = 20) => {
  element.getBoundingClientRect = () => ({ top, bottom: top + height, left: 0, right: 0, width: 0, height, x: 0, y: top, toJSON: () => ({}) });
};

it('reads the entries and the notes’ headings in document order, each note’s headings one level under its entry', () => {
  const adapter = domRailAdapter(mount(), { entries: '[data-book-anchor]' });
  const { headings } = adapter.landmarks();
  expect(headings.map(({ label, depth }) => [label, depth])).toEqual([['Part One', 1], ['Note A', 2], ['Setup', 3], ['Details', 4], ['Note B', 1], ['Live title', 2]]);
  // Lines are synthetic and rise in document order.
  const lines = headings.map(heading => heading.line);
  expect(lines.every((line, index) => index === 0 || line > lines[index - 1])).toBe(true);
});

it('lists no heading a section marks as its own title again under its entry', () => {
  const html = '<section class="compilation-book-section" data-level="2"><h2 data-book-anchor="t"><span>Utility</span></h2><div class="screen-markdown"><h3 data-entry-title>Utility</h3><h4>Deeper</h4></div></section>';
  expect(domRailAdapter(mount(html), { entries: '[data-book-anchor]' }).landmarks().headings.map(({ label, depth }) => [label, depth])).toEqual([['Utility', 1], ['Deeper', 2]]);
});

it('breaks between top-level entries, each break labelled with the entry that ends there, the last one at the end', () => {
  const { breaks, endLabel, headings } = domRailAdapter(mount(), { entries: '[data-book-anchor]' }).landmarks();
  expect(breaks).toHaveLength(1);
  expect(breaks[0].label).toBe('Part One');
  expect(endLabel).toBe('Note B');
  // The break lies between the last of Part One and Note B.
  expect(breaks[0].line).toBeGreaterThan(headings.find(heading => heading.label === 'Details')!.line);
  expect(breaks[0].line).toBeLessThan(headings.find(heading => heading.label === 'Note B')!.line);
});

it("draws the notes' blocks for the minimap, nothing inside a block drawn whole and no empty line", () => {
  const { blocks } = domRailAdapter(mount(), { entries: '[data-book-anchor]' }).landmarks();
  expect(blocks.map(({ kind, depth, length }) => [kind, depth, length])).toEqual([['text', 0, 11], ['text', 1, 3], ['text', 2, 6], ['code', 0, 0], ['quote', 0, 0], ['text', 1, 6], ['text', 0, 11], ['table', 0, 0], ['media', 0, 0]]);
});

it('takes tops from the elements, within the scrolled content, and the break from the gap between two entries', () => {
  const scroller = mount();
  const adapter = domRailAdapter(scroller, { entries: '[data-book-anchor]' });
  const { headings, breaks } = adapter.landmarks();
  place(scroller, 100);
  scroller.scrollTop = 300;
  const [chapter, noteB] = [scroller.querySelector('[data-book-anchor="c1"]')!, scroller.querySelector('[data-book-anchor="b"]')!];
  place(chapter, 150);
  place(noteB, 900);
  place(chapter.closest('section')!, 140, 700);
  place(noteB.closest('section')!, 880, 400);
  const [chapterTop, noteBTop, breakTop] = adapter.tops([{ line: headings[0].line, column: 0 }, { line: headings[4].line, column: 0 }, { line: breaks[0].line, column: 0 }]);
  expect(chapterTop).toBe(350);
  expect(noteBTop).toBe(1100);
  // Part One's section ends at 840 + 200, Note B's starts at 880 + 200: the break is midway.
  expect(breakTop).toBe((1040 + 1080) / 2);
  expect(adapter.extents([headings[4].line])).toEqual([{ top: 1100, bottom: 1120 }]);
});

it("ends a list item's extent where its nested list starts", () => {
  const scroller = mount();
  const adapter = domRailAdapter(scroller, { entries: '[data-book-anchor]' });
  const { blocks } = adapter.landmarks();
  place(scroller, 0);
  const item = scroller.querySelector('li')!;
  place(item, 200, 60);
  place(item.querySelector('ul')!, 230, 30);
  expect(adapter.extents([blocks[1].line])).toEqual([{ top: 200, bottom: 230 }]);
});

it('keeps where an element was once a re-render took it away, until the landmarks are read again', () => {
  const scroller = mount();
  const adapter = domRailAdapter(scroller, { entries: '[data-book-anchor]' });
  const { headings } = adapter.landmarks();
  place(scroller, 0);
  const noteB = scroller.querySelector<HTMLElement>('[data-book-anchor="b"]')!;
  place(noteB, 500);
  expect(adapter.tops([{ line: headings[4].line, column: 0 }])).toEqual([500]);
  noteB.remove();
  expect(adapter.tops([{ line: headings[4].line, column: 0 }])).toEqual([500]);
});

it('jumps by putting the line at the top of the body, smoothly unless the reader asked for less motion', () => {
  const scroller = mount();
  const adapter = domRailAdapter(scroller, { entries: '[data-book-anchor]' });
  const { headings } = adapter.landmarks();
  place(scroller, 100);
  scroller.scrollTop = 40;
  place(scroller.querySelector('[data-book-anchor="b"]')!, 700);
  adapter.jumpTo(headings[4].line);
  expect(scroller.scrollTop).toBe(640);
  const scrollTo = vi.fn();
  scroller.scrollTo = scrollTo as unknown as typeof scroller.scrollTo;
  scroller.scrollTop = 40;
  adapter.jumpTo(headings[4].line);
  expect(scrollTo).toHaveBeenLastCalledWith({ top: 640, behavior: 'smooth' });
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce') }));
  adapter.jumpTo(headings[4].line);
  expect(scrollTo).toHaveBeenLastCalledWith({ top: 640, behavior: 'auto' });
});

it('tells the rail of a scroll as layout and of a change to the content as text, until it lets go', async () => {
  const scroller = mount();
  const adapter = domRailAdapter(scroller, { entries: '[data-book-anchor]' });
  const listener = vi.fn();
  const unsubscribe = adapter.subscribe(listener);
  scroller.dispatchEvent(new Event('scroll'));
  expect(listener).toHaveBeenLastCalledWith('layout');
  const texts = () => adapter.landmarks().blocks.filter(block => block.kind === 'text').length;
  const before = texts();
  scroller.querySelector('.screen-markdown')!.append(Object.assign(document.createElement('p'), { textContent: 'loaded' }));
  await vi.waitFor(() => expect(listener).toHaveBeenLastCalledWith('doc'));
  expect(texts()).toBe(before + 1);
  unsubscribe();
  listener.mockClear();
  scroller.dispatchEvent(new Event('scroll'));
  scroller.querySelector('.screen-markdown')!.append(document.createElement('p'));
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(listener).not.toHaveBeenCalled();
});

// Owner report (bookjump): a book's rail drew only the top of a note that a live editor shows, and blank below it, as if the rail
// covered more than the page or part shown: the editor draws only the lines near the view.
it("reads a live editor's whole note, not only the lines it has drawn: the headings and paragraphs past them are on the rail, below the drawn ones", () => {
  const scroller = mount(`<section class="compilation-book-section" data-level="2"><div class="compilation-book-heading-row"><h2 data-book-anchor="n"><button>Long note</button></h2></div><div class="host"></div></section>`);
  const rail = codeMirrorRail({ labels: () => ({ page: 'Page', block: () => '' }) });
  const paragraphs = Array.from({ length: 1500 }, (_, index) => `Paragraph ${index} of the note.`);
  const text = ['# First', ...paragraphs, '# Last', 'The end.'].join('\n\n');
  const view = new EditorView({ state: EditorState.create({ doc: text, extensions: [markdown(), rail.extension] }), parent: scroller.querySelector<HTMLElement>('.host')! });
  const drawn = view.contentDOM.querySelectorAll('.cm-line').length;
  expect(drawn).toBeLessThan(view.state.doc.lines);
  const adapter = domRailAdapter(scroller, { entries: '[data-book-anchor]' });
  const { headings, blocks } = adapter.landmarks();
  expect(headings.map(({ label, depth }) => [label, depth])).toEqual([['Long note', 1], ['First', 2], ['Last', 2]]);
  expect(blocks.filter(block => block.kind === 'text')).toHaveLength(paragraphs.length + 1);
  const [first, last] = adapter.tops(headings.slice(1).map(heading => ({ line: heading.line, column: 0 })));
  expect(last).toBeGreaterThan(first + 1500 * 10);
  // Typing changes what is read; what was read is kept only while the text is the same.
  expect(adapter.landmarks().headings).toHaveLength(3);
  view.dispatch({ changes: { from: view.state.doc.length, insert: '\n\n## Typed' } });
  expect(adapter.landmarks().headings.map(heading => heading.label)).toEqual(['Long note', 'First', 'Last', 'Typed']);
  view.destroy();
  // A live editor no longer there is read by its elements, of which none are left.
  expect(adapter.landmarks().headings.map(heading => heading.label)).toEqual(['Long note']);
});

it("reads a source textarea's note by its lines, which it draws as no elements, at their places in the body", () => {
  const scroller = mount(`<section class="compilation-book-section" data-level="2"><div class="compilation-book-heading-row"><h2 data-book-anchor="n"><button>Source note</button></h2></div><div data-markdown-editor><div><div><textarea style="line-height: 20px; padding-top: 10px"></textarea></div></div></div></section>`);
  const area = scroller.querySelector('textarea')!;
  area.value = '# One\n\nSome text.\n\n## Two\n\nMore text.';
  const adapter = domRailAdapter(scroller, { entries: '[data-book-anchor]' });
  const { headings, blocks } = adapter.landmarks();
  expect(headings.map(({ label, depth }) => [label, depth])).toEqual([['Source note', 1], ['One', 2], ['Two', 3]]);
  expect(blocks.filter(block => block.kind === 'text')).toHaveLength(2);
  place(scroller, 100);
  scroller.scrollTop = 50;
  place(area, 300, 160);
  // `## Two` is the textarea's fifth line: 300 - 100 + 50 + 10 + 4 × 20.
  expect(adapter.extents([headings[2].line])).toEqual([{ top: 340, bottom: 360 }]);
});

it('has no scroller once the body leaves the page, and shows no caret', () => {
  const scroller = mount();
  const adapter = domRailAdapter(scroller, { entries: '[data-book-anchor]' });
  expect(adapter.scroller()).toBe(scroller);
  expect(adapter.cursor()).toBeNull();
  scroller.remove();
  expect(adapter.scroller()).toBeNull();
});

// A long book (180 notes, 100,000 elements) measured every element on each height change while it scrolled, at under 20 frames a second.
it("measures a note's elements again only once their section changes size, placing them where the section lies now", () => {
  const scroller = mount();
  const adapter = domRailAdapter(scroller, { entries: '[data-book-anchor]' });
  const { headings } = adapter.landmarks();
  place(scroller, 0);
  const note = scroller.querySelector<HTMLElement>('[data-book-anchor="c1/a"]')!.closest('section')!;
  const setup = [...scroller.querySelectorAll('h2')].find(element => element.textContent === 'Setup')!;
  const line = headings.find(heading => heading.label === 'Setup')!.line;
  place(note, 100, 500);
  place(setup, 180);
  const measured = vi.spyOn(setup, 'getBoundingClientRect');
  expect(adapter.extents([line])).toEqual([{ top: 180, bottom: 200 }]);
  // Scrolled, or moved by a section above that grew, the section keeps its size: the heading lies as far into it as before.
  scroller.scrollTop = 1000;
  place(note, -650, 500);
  expect(adapter.extents([line])).toEqual([{ top: 430, bottom: 450 }]);
  expect(adapter.tops([{ line, column: 0 }])).toEqual([430]);
  expect(measured).toHaveBeenCalledTimes(1);
  // The section grew (an image above the heading loaded): the heading is measured again.
  place(note, -650, 800);
  place(setup, -400);
  expect(adapter.extents([line])).toEqual([{ top: 600, bottom: 620 }]);
});
