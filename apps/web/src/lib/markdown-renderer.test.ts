// @vitest-environment node
import { JSDOM } from 'jsdom';
import createDOMPurify from 'dompurify';
import { describe, expect, it } from 'vitest';
import { createNoteRenderer } from './markdown.js';
import { componentOpenTag } from './mdx-components/placeholder.js';

const NOTE = '# Title\n\nA **bold** word, `code`, and a [link](https://example.com).\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n::: tip\nKeep going\n:::\n\nInline $x^2$ and\n\n$$\\frac{1}{2}$$\n\n![Alt](images/pic.png)\n\n```mermaid\ngraph TD\n  A --> B\n```\n';

/** The renderer a server builds: the same pipeline under a jsdom window, without any browser global. */
function serverRenderer(mathOutput?: 'html' | 'mathml') {
  const { window } = new JSDOM('');
  return createNoteRenderer({ parser: new window.DOMParser() as unknown as DOMParser, purify: createDOMPurify(window as unknown as Window & typeof globalThis), origin: 'https://app.example', mathOutput });
}

it('renders a note on a server with the app pipeline, without a browser global', () => {
  expect(typeof globalThis.DOMParser).toBe('undefined');
  const html = serverRenderer().renderNote(NOTE, 'notes/a/b.md');
  expect(html).toContain('<h1 data-heading-slug="title">Title</h1>');
  expect(html).toContain('<strong>bold</strong>');
  expect(html).toContain('markdown-table-scroll');
  expect(html).toContain('class="katex"');
  expect(html).toContain('<div class="note-mermaid"><pre>graph TD\n  A --&gt; B</pre></div>');
  expect(html).toContain('src="/raw-assets/notes/a/images/pic.png"');
  expect(html).toContain('Keep going');
});

it('draws formulas as MathML without inline style or the TeX source when asked', () => {
  const html = serverRenderer('mathml').renderNote('Inline $x^2$ and\n\n$$\\frac{1}{2}$$\n', 'notes/a.md');
  expect(html).toContain('<math');
  expect(html).not.toContain('style=');
  expect(html).not.toContain('annotation');
  expect(html.replace(/aria-label="[^"]*"/g, '')).not.toContain('x^2');
  expect(html).toContain('aria-label="x^2"');
});

it('keeps the app output for HTML formulas', () => {
  const html = serverRenderer('html').renderNote('Inline $x^2$\n', 'notes/a.md');
  expect(html).toContain('class="katex-html"');
});

// A pasted block of spaces once cost seconds: marked's inline text rule read to the end of the run at every space.
describe('a long run of spaces inside a line', () => {
  const SPACES = ' '.repeat(120_000);
  const render = (source: string) => serverRenderer().renderNote(source, 'notes/a.md');

  it.each([['a list item', `- a${SPACES}x`], ['a task list item', `- [ ] a${SPACES}x`], ['a paragraph', `a${SPACES}x`], ['a heading', `# a${SPACES}x`], ['a line before a line break', `a${SPACES}\nx`]])('renders %s in well under a second', (_name, source) => {
    const started = performance.now();
    const html = render(source);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(html).toContain('a');
  });

  it('keeps line breaks and the text around trailing spaces as before', () => {
    expect(render('a  \nb')).toBe('<p>a<br>b</p>\n');
    expect(render('a\nb')).toBe('<p>a<br>b</p>\n');
    expect(render('a   \n')).toBe('<p>a   </p>\n');
    expect(render('a b  c   \n\nd')).toBe('<p>a b  c   </p>\n<p>d</p>\n');
    expect(render('  a  \n  b\n')).toBe('<p>  a<br>b</p>\n');
    expect(render('x  `y  `  \nz')).toBe('<p>x  <code>y  </code><br>z</p>\n');
  });
});

const MDX_BUILT_INS = '<YouTubeEmbed id="abc12345678" />\n\n<ProtectedContent title="密件">機密內容</ProtectedContent>\n\n<Card title="卡">卡片正文</Card>\n\nA <Tag>tag</Tag> and <Badge>badge</Badge>.\n\n<Chart data={[3, 1, 4]} title="π" />\n';

it('renders the MDX built-ins and a non-imported tag as before under the sanitizer', () => {
  expect(serverRenderer().renderNote(MDX_BUILT_INS, 'notes/a/n.mdx')).toMatchInlineSnapshot(`
    "<div class="note-youtube-embed" data-video-id="abc12345678" data-start="0" data-youtube-source-url="https://www.youtube.com/watch?v=abc12345678" data-youtube-session="notes/a/n.mdx:0:abc12345678:0" data-youtube-mode="thumbnail"><div class="note-youtube-mode-control" role="group" aria-label="YouTube display mode"><button type="button" data-youtube-mode-option="thumbnail" data-t1-label="Thumbnail" aria-label="Thumbnail" aria-pressed="true">Thumbnail</button><button type="button" data-youtube-mode-option="medium" data-t1-label="Medium" aria-label="Medium" aria-pressed="false">Medium</button><button type="button" data-youtube-mode-option="theater" data-t1-label="Theater" aria-label="Theater" aria-pressed="false">Theater</button><button type="button" class="note-youtube-copy" data-youtube-copy="" data-copy-label="Copy video URL" data-copied-label="Video URL copied" data-copy-failed-label="Could not copy video URL" aria-label="Copy video URL" data-t1-label="Copy video URL"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg></button></div><button type="button" class="note-youtube-poster" aria-label="Play YouTube video" data-youtube-player-label="YouTube video player"><img src="https://img.youtube.com/vi/abc12345678/hqdefault.jpg" alt="" loading="lazy"><span class="note-youtube-play-btn" aria-hidden="true"><svg width="48" height="48" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"></path></svg></span></button></div><div class="mdx-protected-content" data-type="protected-content"><div class="mdx-protected-header">🔒 密件</div><div class="mdx-protected-body">機密內容</div></div><div class="mdx-card"><div class="mdx-card-header"><strong class="mdx-card-title">卡</strong></div><div class="mdx-card-body">卡片正文</div></div><p>A <span class="mdx-badge">tag</span> and <span class="mdx-badge">badge</span>.</p>
    <p><span class="mdx-component-tag" data-component-name="Chart"><span class="mdx-component-icon" aria-hidden="true">⚛</span><span class="mdx-component-name">Chart</span><span class="mdx-component-attrs">1="" 4="" data="{[3,"</span></span></p>
    "
  `);
});

it('keeps the component placeholder attributes and the children through the sanitizer', () => {
  const note = 'import Chart from \'../components/Chart.tsx\'\n\n<Chart\n  format={(v) => v > 1 ? `${v}%` : "<1"}\n  data={[3, 1, 4]}\n/>\n\n<Chart title="kids">\nSee [the doc](https://example.com) and <script>alert(1)</script>**bold**.\n</Chart>\n';
  const html = serverRenderer().renderNote(note, 'notes/a/n.mdx');
  const { window } = new JSDOM(`<body>${html}</body>`);
  const blocks = [...window.document.querySelectorAll('.mdx-component')];
  expect(blocks).toHaveLength(2);
  expect(blocks.map(block => ({ name: block.getAttribute('data-mdx-name'), file: block.getAttribute('data-mdx-file'), exported: block.getAttribute('data-mdx-export') }))).toEqual([{ name: 'Chart', file: 'notes/components/Chart.tsx', exported: 'default' }, { name: 'Chart', file: 'notes/components/Chart.tsx', exported: 'default' }]);
  expect(componentOpenTag(blocks[0])).toBe('<Chart\n  format={(v) => v > 1 ? `${v}%` : "<1"}\n  data={[3, 1, 4]}\n/>');
  expect(componentOpenTag(blocks[1])).toBe('<Chart title="kids">');
  const children = blocks[1].querySelector('.mdx-component-children')!;
  expect(children.querySelector('strong')?.textContent).toBe('bold');
  expect(children.querySelector('a')?.getAttribute('data-workspace-link')).toBe('https://example.com');
  expect(html).not.toContain('<script');
});

it('marks a component placeholder with the line its block starts on, and nothing inside it', () => {
  const note = 'import Chart from \'./Chart.tsx\'\n\n# Title\n\n<Chart a="1" />\nText right after.\n\n<Chart>\nkid one\n\nkid two\n</Chart>\n';
  const html = serverRenderer().renderNote(note, 'notes/n.mdx', undefined, undefined, undefined, { sourceLines: true });
  const { window } = new JSDOM(`<body>${html}</body>`);
  const blocks = [...window.document.querySelectorAll('.mdx-component')];
  expect(blocks.map(block => block.getAttribute('data-source-line'))).toEqual(['5', '8']);
  expect(window.document.querySelector('.mdx-component-children [data-source-line]')).toBeNull();
  expect([...window.document.querySelectorAll('p')].find(p => p.textContent === 'Text right after.')?.getAttribute('data-source-line')).toBe('6');
});

it('marks nothing inside a directive that holds a component block', () => {
  const note = 'import Chart from \'./Chart.tsx\'\n\n:::info\n<Chart a="1" />\nafter\n:::\n';
  const html = serverRenderer().renderNote(note, 'notes/n.mdx', undefined, undefined, undefined, { sourceLines: true });
  const { window } = new JSDOM(`<body>${html}</body>`);
  expect([...window.document.querySelectorAll('[data-source-line]')].map(element => element.getAttribute('data-source-line'))).toEqual(['3']);
  expect(window.document.querySelector('.info-directive .mdx-component')).not.toBeNull();
});

it('closes a component block past a close tag in its fenced code, so the text after it reads as before', () => {
  const html = serverRenderer().renderNote("import T from './T.tsx'\n\n<T>\n```\n</T>\n```\n</T>\n\n# After heading\n", 'notes/n.mdx');
  const { window } = new JSDOM(`<body>${html}</body>`);
  expect(window.document.querySelector('h1')?.textContent).toBe('After heading');
  expect(window.document.querySelector('.mdx-component-children pre code')?.textContent).toBe('</T>\n');
});

it('keeps an open tag the sanitizer would read as markup in data-mdx-tag, encoded', () => {
  const tag = '<C f={n => n-->0} g="]>" h="</style>" />';
  const html = serverRenderer().renderNote(`import C from './C.tsx'\n\n${tag}\n`, 'notes/n.mdx');
  const { window } = new JSDOM(`<body>${html}</body>`);
  const block = window.document.querySelector('.mdx-component')!;
  expect(block.getAttribute('data-mdx-tag')).toBe(encodeURIComponent(tag));
  expect(componentOpenTag(block)).toBe(tag);
});

it('reports a slide error on the line of its source after a one-line component block followed by text', () => {
  const note = "import C from './C.tsx'\n\n<C />\ntext\n\n:::vertical\n";
  let line: number | undefined;
  try {
    serverRenderer().renderNote(note, 'slides/deck.mdx', undefined, undefined, undefined, { slides: 'deck' });
  } catch (error) {
    line = (error as { line?: number; }).line;
  }
  expect(line).toBe(6);
  const html = serverRenderer().renderNote(note, 'slides/deck.mdx', undefined, undefined, undefined, { sourceLines: true });
  const { window } = new JSDOM(`<body>${html}</body>`);
  expect([...window.document.querySelectorAll('p')].find(p => p.textContent === 'text')?.getAttribute('data-source-line')).toBe('4');
  expect(serverRenderer().renderNote(note.replace(':::vertical\n', ''), 'notes/n.mdx')).toMatch(/<\/span><\/div>\n?<p>text<\/p>/);
});

it("keeps a book page marker's id through the sanitizer, so #p-<n> links to it", () => {
  const html = serverRenderer().renderNote('text\n\n::page{n="xii" kind="illustration"}\n\nmore', 'notes/book/ch1.md');
  expect(html).toContain('<p id="p-xii" class="book-page-marker"><small>Page XII (full-page illustration)</small></p>');
});
