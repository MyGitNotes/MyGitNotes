import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('dompurify', () => ({ default: { sanitize: (html: string) => html } }));

import { r2AssetUrl, r2Reference } from '@mygitnotes/core/r2-references';
import { renderNote } from './markdown.js';
import { setWorkspaceNotebooks } from './workspace-links.js';

class MockElement {
  tagName: string;
  attributes: Record<string, string> = {};
  dataset: Record<string, string> = {};
  childNodes: (MockElement | string)[] = [];
  parent: MockElement | null = null;
  tabIndex: number = 0;

  constructor(tagName: string) {
    this.tagName = tagName.toUpperCase();
  }

  get children(): MockElement[] {
    return this.childNodes.filter((n): n is MockElement => typeof n !== 'string');
  }

  get className(): string {
    return this.getAttribute('class') || '';
  }
  set className(val: string) {
    this.setAttribute('class', val);
  }

  get textContent(): string {
    return this.childNodes.map(n => (typeof n === 'string' ? n : n.textContent)).join('');
  }
  set textContent(val: string) {
    this.childNodes = [val];
  }

  getAttribute(name: string) {
    return this.attributes[name] ?? null;
  }
  setAttribute(name: string, value: string) {
    this.attributes[name] = value;
    if (name.startsWith('data-')) {
      const camel = name.slice(5).replace(/-([a-z])/g, (_, l) => l.toUpperCase());
      this.dataset[camel] = value;
    }
  }
  removeAttribute(name: string) {
    delete this.attributes[name];
    if (name.startsWith('data-')) {
      const camel = name.slice(5).replace(/-([a-z])/g, (_, l) => l.toUpperCase());
      delete this.dataset[camel];
    }
  }
  remove() {
    if (this.parent) {
      const idx = this.parent.childNodes.indexOf(this);
      if (idx !== -1) this.parent.childNodes.splice(idx, 1);
    }
  }
  replaceWith(newNode: MockElement) {
    if (this.parent) {
      const idx = this.parent.childNodes.indexOf(this);
      if (idx !== -1) {
        this.parent.childNodes.splice(idx, 1, newNode);
        newNode.parent = this.parent;
      }
    }
  }
  append(child: MockElement) {
    this.childNodes.push(child);
    child.parent = this;
  }

  set innerHTML(html: string) {
    this.childNodes = [];
    const doc = parseHtml(html);
    for (const c of doc.childNodes) {
      if (typeof c === 'string') {
        this.childNodes.push(c);
      } else {
        this.append(c);
      }
    }
  }

  get innerHTML(): string {
    return serializeChildren(this);
  }
}

function parseHtml(html: string): MockElement {
  const root = new MockElement('BODY');
  let current: MockElement = root;
  const tagRegex = /<(\/)?([a-zA-Z0-9]+)([^>]*)>|([^<]+)/g;
  let match;
  while ((match = tagRegex.exec(html)) !== null) {
    const [_, isClose, tagName, attrString, text] = match;
    if (text) {
      current.childNodes.push(text);
      continue;
    }
    if (isClose) {
      if (current.parent) current = current.parent;
    } else {
      const el = new MockElement(tagName);
      if (attrString) {
        const attrRegex = /([a-zA-Z0-9_-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
        let attrMatch;
        while ((attrMatch = attrRegex.exec(attrString)) !== null) {
          const name = attrMatch[1];
          const val = attrMatch[2] ?? attrMatch[3] ?? attrMatch[4] ?? '';
          el.setAttribute(name, val);
        }
      }
      current.append(el);
      if (!['IMG', 'BR', 'HR', 'INPUT'].includes(el.tagName)) {
        current = el;
      }
    }
  }
  return root;
}

function serialize(el: MockElement): string {
  let attrs = '';
  for (const [k, v] of Object.entries(el.attributes)) {
    attrs += ` ${k}="${v}"`;
  }
  for (const [k, v] of Object.entries(el.dataset)) {
    const kebab = 'data-' + k.replace(/([A-Z])/g, '-$1').toLowerCase();
    if (!el.attributes[kebab]) {
      attrs += ` ${kebab}="${v}"`;
    }
  }
  if (['IMG', 'BR', 'HR'].includes(el.tagName)) {
    return `<${el.tagName.toLowerCase()}${attrs} />`;
  }
  return `<${el.tagName.toLowerCase()}${attrs}>${serializeChildren(el)}</${el.tagName.toLowerCase()}>`;
}

function serializeChildren(el: MockElement): string {
  return el.childNodes.map(n => (typeof n === 'string' ? n : serialize(n))).join('');
}

function queryAll(node: MockElement, predicate: (el: MockElement) => boolean): MockElement[] {
  const result: MockElement[] = [];
  for (const child of node.children) {
    if (predicate(child)) result.push(child);
    result.push(...queryAll(child, predicate));
  }
  return result;
}

class MockDocument {
  body: MockElement;
  constructor(html: string) {
    this.body = parseHtml(html);
  }
  createElement(tag: string) {
    return new MockElement(tag);
  }
  querySelectorAll(sel: string) {
    const tags = sel.toLowerCase().split(',').map(s => s.trim());
    return queryAll(this.body, el => tags.includes(el.tagName.toLowerCase()));
  }
}

class MockDOMParser {
  parseFromString(html: string) {
    return new MockDocument(html);
  }
}

beforeEach(() => {
  vi.stubGlobal('DOMParser', MockDOMParser);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('renderNote YouTube embeds', () => {
  it('transforms standalone YouTube watch URL into a responsive embed container with poster facade', () => {
    const markdown = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
    const html = renderNote(markdown, 'notes/demo/test.md');
    expect(html).toContain('class="note-youtube-embed"');
    expect(html).toContain('data-video-id="dQw4w9WgXcQ"');
    expect(html).toContain('data-start="0"');
    expect(html).toContain('https://img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg');
    expect(html).toContain('note-youtube-poster');
    expect(html).toContain('note-youtube-play-btn');
    expect(html).toContain('data-youtube-mode="thumbnail"');
    expect(html).toContain('data-youtube-mode-option="thumbnail"');
    expect(html).toContain('data-youtube-mode-option="medium"');
    expect(html).toContain('data-youtube-mode-option="theater"');
    expect(html).toContain('data-youtube-copy');
    expect(html).toContain('data-youtube-source-url="https://www.youtube.com/watch?v=dQw4w9WgXcQ"');
  });

  it('preserves start timestamp from URL query parameters', () => {
    const markdown = 'https://youtu.be/dQw4w9WgXcQ?t=1m30s';
    const html = renderNote(markdown, 'notes/demo/test.md');
    expect(html).toContain('data-video-id="dQw4w9WgXcQ"');
    expect(html).toContain('data-start="90"');
  });

  it('handles bracketed markdown link containing solely a YouTube URL', () => {
    const markdown = '[Watch video](https://www.youtube.com/watch?v=dQw4w9WgXcQ)';
    const html = renderNote(markdown, 'notes/demo/test.md');
    expect(html).toContain('class="note-youtube-embed"');
    expect(html).toContain('data-video-id="dQw4w9WgXcQ"');
  });

  it('keeps inline YouTube links within paragraph text as standard hyperlinks', () => {
    const markdown = 'Check this video https://www.youtube.com/watch?v=dQw4w9WgXcQ for more information.';
    const html = renderNote(markdown, 'notes/demo/test.md');
    expect(html).not.toContain('class="note-youtube-embed"');
    expect(html).toContain('<a ');
    expect(html).toContain('href="https://www.youtube.com/watch?v=dQw4w9WgXcQ"');
    expect(html).toContain('target="_blank"');
  });

  it('does not transform non-YouTube URLs into embeds', () => {
    const markdown = 'https://example.com/some-page';
    const html = renderNote(markdown, 'notes/demo/test.md');
    expect(html).not.toContain('note-youtube-embed');
    expect(html).toContain('href="https://example.com/some-page"');
  });
});

describe('renderNote R2 assets', () => {
  it('resolves bare r2 references to the encoded asset route', () => {
    for (const key of ['nb/My Rules.pdf', 'nb/a(1).pdf', 'nb/100%.pdf', 'nb/c#x?.pdf', 'nb/規則書.pdf', 'nb/party🎉.pdf']) {
      const html = renderNote(r2Reference(key), 'notes/demo/n.md');
      expect(html).toContain(`href="${r2AssetUrl(key, 'notes/demo/n.md')}"`);
    }
  });

  it('previews an r2 PDF inline through the note-scoped asset route', () => {
    const html = renderNote('<p><img src="r2:trpg/Core%20Rules.pdf" alt="Rules"></p>', 'notes/demo/rules.md');
    expect(html).toContain('class="note-r2-asset note-r2-pdf"');
    expect(html).toContain('<iframe src="/r2-assets/trpg/Core%20Rules.pdf?note=notes%2Fdemo%2Frules.md"');
    expect(html).not.toContain('data-workspace-link');
  });

  it('renders r2 video, audio and image references with native media elements', () => {
    const html = renderNote('<p><img src="r2:a/clip.mp4" alt=""><img src="r2:a/voice.mp3" alt=""><img src="r2:a/map.webp" alt="Map"></p>', 'notes/demo/n.md');
    expect(html).toContain('<video src="/r2-assets/a/clip.mp4?note=notes%2Fdemo%2Fn.md" controls="" preload="metadata"');
    expect(html).toContain('<audio src="/r2-assets/a/voice.mp3?note=notes%2Fdemo%2Fn.md"');
    expect(html).toContain('<img src="/r2-assets/a/map.webp?note=notes%2Fdemo%2Fn.md" alt="Map"');
  });

  it('turns an r2 link into a new-tab asset link', () => {
    const html = renderNote('<p>See <a href="r2:docs/sheet.xlsx">sheet</a></p>', 'notes/demo/n.md');
    expect(html).toContain('href="/r2-assets/docs/sheet.xlsx?note=notes%2Fdemo%2Fn.md"');
    expect(html).toContain('target="_blank"');
  });

  it('keeps the Referer on a new-tab asset link of this site, so a demo page’s asset is asked for as the demo', () => {
    vi.stubGlobal('window', { location: { href: 'https://app.example/demo/x', origin: 'https://app.example' } });
    try {
      const html = renderNote('<p>See <a href="r2:docs/sheet.xlsx">sheet</a></p>', 'notes/demo/n.md');
      expect(html).toContain('rel="noopener"');
      expect(html).not.toContain('noreferrer');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('renders images using @/ alias without removing them', () => {
    const notebooks = [{ id: 'blog', title: 'Blog', root: 'blog/src/content/posts', pathAliases: { '@/*': 'blog/src/*' } }];
    setWorkspaceNotebooks(notebooks);
    const html = renderNote('<p><img src="@/assets/images/diag.png" alt="Diagram"></p>', 'blog/src/content/posts/tech/note.md');
    expect(html).toContain('src="/raw-assets/blog/src/assets/images/diag.png"');
    expect(html).toContain('alt="Diagram"');
  });

  it('names the note notebook in asset URLs, since notebook roots may repeat across repositories', () => {
    const html = renderNote('![Map](assets/map.png)', 'notes/life/note.md', undefined, undefined, 'trpg');
    expect(html).toContain('src="/raw-assets/notes/life/assets/map.png?notebook=trpg"');
  });
});

describe('renderNote generic directives and MDX Layer 2', () => {
  it('renders generic directives in standard notes', () => {
    const markdown = `:::info[系統通知]\n這是系統重要訊息\n:::\n\n:::optional[點擊展開]\n細節說明\n:::`;
    const html = renderNote(markdown, 'notes/demo/note.md');
    expect(html).toContain('class="custom-directive info-directive"');
    expect(html).toContain('data-type="info"');
    expect(html).toContain('系統通知');
    expect(html).toContain('<details class="custom-directive optional-directive"');
    expect(html).toContain('點擊展開');
  });

  it('renders the directives and icons after a code fence opened on a list item', () => {
    for (const marker of ['-', '1.', '> -']) {
      const indent = ' '.repeat(marker.length + 1);
      const lines = [`${marker} \`\`\`js`, `${indent}const a = 1;`, `${indent}\`\`\``].map(line => (marker.startsWith('>') && !line.startsWith('>') ? `> ${line.slice(2)}` : line));
      const html = renderNote(`${lines.join('\n')}\n\n:::info\nhello\n:::\n\ntext :icon{name="Heart"}`, 'notes/demo/note.md');
      expect(html).toContain('class="custom-directive info-directive"');
      expect(html).not.toContain(':::info');
      expect(html).not.toContain(':icon{');
    }
  });

  it('renders MDX files with stripped imports and converted JSX components', () => {
    const mdx = `import YouTubeEmbed from "@/components/YouTubeEmbed.astro";\nimport { Card } from "@/components/ui";\n\n# 標題\n\n<YouTubeEmbed id="abc12345678" />\n\n<ProtectedContent title="密件">機密內容</ProtectedContent>`;
    const html = renderNote(mdx, 'blog/src/content/posts/article.mdx');
    expect(html).not.toContain('import YouTubeEmbed');
    expect(html).toContain('class="note-youtube-embed"');
    expect(html).toContain('data-video-id="abc12345678"');
    expect(html).toContain('class="mdx-protected-content"');
    expect(html).toContain('密件');
    expect(html).toContain('機密內容');
  });
});

describe('renderNote MDX component blocks', () => {
  const BUILT_INS = '# Title\n\n<YouTubeEmbed id="abc12345678" />\n\n<ProtectedContent title="密件">機密內容</ProtectedContent>\n\n<Card title="卡" href="https://example.com">卡片正文</Card>\n\nA <Tag>tag</Tag> and <Badge>badge</Badge>.\n\n<Chart data={[3, 1, 4]} title="π" />\n\n<Box kind="x">\nraw **child**\n</Box>\n';

  it('renders the five built-ins and a non-imported tag byte for byte as before', () => {
    expect(renderNote(BUILT_INS, 'notes/a/n.mdx')).toMatchInlineSnapshot(`
      "<h1 data-heading-slug="title">Title</h1>
      <div class="note-youtube-embed" data-video-id="abc12345678" data-start="0" data-youtube-source-url="https://www.youtube.com/watch?v=abc12345678" data-youtube-session="notes/a/n.mdx:0:abc12345678:0" data-youtube-mode="thumbnail"><div class="note-youtube-mode-control" role="group" aria-label="YouTube display mode"><button type="button" data-t1-label="Thumbnail" aria-label="Thumbnail" aria-pressed="true" data-youtube-mode-option="thumbnail">Thumbnail</button><button type="button" data-t1-label="Medium" aria-label="Medium" aria-pressed="false" data-youtube-mode-option="medium">Medium</button><button type="button" data-t1-label="Theater" aria-label="Theater" aria-pressed="false" data-youtube-mode-option="theater">Theater</button><button type="button" class="note-youtube-copy" aria-label="Copy video URL" data-t1-label="Copy video URL" data-youtube-copy="" data-copy-label="Copy video URL" data-copied-label="Video URL copied" data-copy-failed-label="Could not copy video URL"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg></button></div><button type="button" class="note-youtube-poster" aria-label="Play YouTube video" data-youtube-player-label="YouTube video player"><img src="https://img.youtube.com/vi/abc12345678/hqdefault.jpg" alt="" loading="lazy" /><span class="note-youtube-play-btn" aria-hidden="true"><svg width="48" height="48" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"></path></svg></span></button></div><div class="mdx-protected-content" data-type="protected-content"><div class="mdx-protected-header">🔒 密件</div><div class="mdx-protected-body">機密內容</div></div><div class="mdx-card"><div class="mdx-card-header"><strong class="mdx-card-title">卡</strong><a href="https://example.com" target="_blank" rel="noopener noreferrer" class="mdx-card-link" data-workspace-link="https://example.com" data-source-path="notes/a/n.mdx">↗</a></div><div class="mdx-card-body">卡片正文</div></div><p>A <span class="mdx-badge">tag</span> and <span class="mdx-badge">badge</span>.</p>
      <p><span class="mdx-component-tag" data-component-name="Chart"><span class="mdx-component-icon" aria-hidden="true">⚛</span><span class="mdx-component-name">Chart</span><span class="mdx-component-attrs">1=&quot;&quot; 4=&quot;&quot; data=&quot;{[3,&quot;</span></span></p>
      <box kind="x">
      raw **child**
      </box>
      "
    `);
  });

  it('renders the same bytes when only non-component imports are present', () => {
    const imports = 'import YouTubeEmbed from "@/components/YouTubeEmbed.astro";\nimport { Chart } from "recharts";\nimport Box from "./Box.ts";\n';
    expect(renderNote(imports + BUILT_INS, 'notes/a/n.mdx')).toBe(renderNote(BUILT_INS, 'notes/a/n.mdx'));
  });

  const COMPONENT_NOTE = 'import Chart from \'../components/Chart.tsx\'\nimport { Timeline as T } from \'./parts/Timeline.tsx\'\n\n# Title\n\n<Chart data={[3, 1, 4, 1, 5]} title="π" />\n\n<T start="2026-01">\nMarkdown **children** are allowed.\n</T>\n\nAfter.\n';

  it('turns each component block into a placeholder carrying its name, file, export and open tag', () => {
    const html = renderNote(COMPONENT_NOTE, 'notes/a/n.mdx');
    expect(html).toContain('<div class="mdx-component" data-mdx-name="Chart" data-mdx-file="notes/components/Chart.tsx" data-mdx-export="default" data-mdx-tag="%3CChart%20data%3D%7B%5B3%2C%201%2C%204%2C%201%2C%205%5D%7D%20title%3D%22%CF%80%22%20%2F%3E"><span class="mdx-component-tag" data-component-name="Chart">');
    expect(html).toContain('<div class="mdx-component" data-mdx-name="T" data-mdx-file="notes/a/parts/Timeline.tsx" data-mdx-export="Timeline" data-mdx-tag="%3CT%20start%3D%222026-01%22%3E"><span class="mdx-component-tag" data-component-name="T">');
    expect(html).toContain('<div class="mdx-component-children"><p>Markdown <strong>children</strong> are allowed.</p>\n</div></div>');
    expect(html).toContain('<h1 data-heading-slug="title">Title</h1>');
    expect(html).toContain('<p>After.</p>');
    expect(html).not.toContain('import');
    // A self-closing block passes no children.
    expect(html.match(/mdx-component-children/g)).toHaveLength(1);
  });

  it('renders the children through the note pipeline, directives included, and keeps a nested block a chip', () => {
    const note = 'import Box from \'./Box.tsx\'\n\n<Box>\n:::info\nInside **info**\n:::\n\n<Box inner="1" />\n</Box>\n';
    const html = renderNote(note, 'notes/n.mdx');
    expect(html).toContain('class="custom-directive info-directive"');
    expect(html).toContain('<strong>info</strong>');
    expect(html.match(/data-mdx-file=/g)).toHaveLength(1);
    expect(html).toContain('<div class="mdx-component-inert"><span class="mdx-component-tag" data-component-name="Box">');
  });

  it('lets an imported Card shadow the built-in card', () => {
    const html = renderNote('import Card from \'./Card.tsx\'\n\n<Card title="x">\nbody\n</Card>\n', 'notes/n.mdx');
    expect(html).not.toContain('mdx-card');
    expect(html).toContain('data-mdx-name="Card"');
  });

  it('marks a block whose file leaves the repository as an error', () => {
    const html = renderNote("import C from '../../C.tsx'\n\n<C />\n", 'notes/n.mdx');
    expect(html).toContain('<div class="mdx-component" data-mdx-name="C" data-mdx-export="default" data-mdx-error="outside-repository" data-mdx-tag="%3CC%20%2F%3E">');
    expect(html).not.toContain('data-mdx-file');
  });

  it('shows a component chip\'s attributes as JSX, not as directive attributes', () => {
    const html = renderNote(COMPONENT_NOTE, 'notes/a/n.mdx');
    expect(html).toContain('<span class="mdx-component-name">Chart</span><span class="mdx-component-attrs">data={[3, 1, 4, 1, 5]} title=&quot;π&quot;</span>');
    expect(html).toContain('<span class="mdx-component-name">T</span><span class="mdx-component-attrs">start=&quot;2026-01&quot;</span>');
    const inline = renderNote('import Chart from \'./Chart.tsx\'\n\nText <Chart data={[3, 1]} on /> here.\n', 'notes/n.mdx');
    expect(inline).toContain('<span class="mdx-component-attrs">data={[3, 1]} on</span>');
  });

  it('keeps a component tag inside a paragraph line a chip', () => {
    const html = renderNote('import Chart from \'./Chart.tsx\'\n\nText <Chart a="1" /> here.\n', 'notes/n.mdx');
    expect(html).toContain('<p>Text <span class="mdx-component-tag" data-component-name="Chart">');
    expect(html).not.toContain('mdx-component"');
  });

  it('renders a .md note with a component import unchanged', () => {
    const note = 'import Chart from \'./Chart.tsx\'\n\n<Chart a="1" />\n';
    expect(renderNote(note, 'notes/a/n.md')).toMatchInlineSnapshot(`
      "<p>import Chart from &#39;./Chart.tsx&#39;</p>
      <p><span class="mdx-component-tag" data-component-name="Chart"><span class="mdx-component-icon" aria-hidden="true">⚛</span><span class="mdx-component-name">Chart</span><span class="mdx-component-attrs">a=&quot;1&quot;</span></span></p>
      "
    `);
  });
});

describe('renderNote mermaid diagrams', () => {
  it('turns a mermaid fence into a placeholder that holds the diagram source as text', () => {
    const html = renderNote('# Plan\n\n```mermaid\nflowchart TB\n  A["起點 & <終點>"] --> B\n```\n', 'notes/demo/n.md');
    expect(html).toContain('class="note-mermaid"');
    expect(html).toContain('<pre>flowchart TB\n  A[&quot;起點 &amp; &lt;終點&gt;&quot;] --&gt; B</pre>');
    expect(html).not.toContain('language-mermaid');
  });

  it('recognises the tilde fence and a case-insensitive info string', () => {
    expect(renderNote('~~~Mermaid\ngraph LR\n~~~\n', 'n.md')).toContain('class="note-mermaid"');
  });

  it('leaves other fenced blocks as code', () => {
    const html = renderNote('```js\nconst a = 1;\n```\n', 'n.md');
    expect(html).not.toContain('note-mermaid');
    expect(html).toContain('language-js');
  });
});
