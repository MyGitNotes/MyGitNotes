import { afterEach, describe, expect, it, vi } from 'vitest';
import { blockInsertion, DIRECTIVE_TEMPLATES, findDirectiveBlocks, GRID_COLUMN_OPTIONS, gridColumnCount, localizedDirectiveLabel, localizedDirectiveSnippet, parseDirectiveModel, serializeDirectiveModel, setGridColumns, updateDirectiveType, updateDirectiveVariant } from './directive-editing.js';
import { fencedCodeLines, indentedCodeLines, leafBookPage, localizedHandoutVariants, parseDirectiveAttributes, parseDirectiveOpen, parseDirectiveTitle, stripMdxImports, transformDirectives, transformMdxComponents } from './directives.js';
import { en, type TranslationKey } from './i18n/en.js';
import { marked } from 'marked';

const enT = (key: TranslationKey, params?: Record<string, string | number>): string => {
  let text = en[key] ?? key;
  for (const [name, value] of Object.entries(params ?? {})) text = text.replaceAll(`{${name}}`, String(value));
  return text;
};

/** `doc` with `|` marking the cursor, or `[` `]` a selection, after inserting `B`; `^` marks the resulting cursor. */
function inserted(marked: string, block = ':::info\nB\n:::') {
  const from = marked.includes('[') ? marked.indexOf('[') : marked.indexOf('|');
  const doc = marked.replace(/[|[\]]/g, '');
  const to = marked.includes(']') ? marked.indexOf(']') - 1 : from;
  const edit = blockInsertion(doc, from, to, block);
  const result = doc.slice(0, edit.from) + edit.insert + doc.slice(edit.to);
  return result.slice(0, edit.cursor) + '^' + result.slice(edit.cursor);
}

describe('block insertion', () => {
  const B = ':::info\nB\n:::';
  it('leaves exactly one blank line on either side, whatever was there', () => {
    expect(inserted('a\n|b')).toBe(`a\n\n${B}\n^\nb`);
    expect(inserted('a\n\n\n\n|\n\n\nb')).toBe(`a\n\n${B}\n^\nb`);
    expect(inserted('a\n  \n|  \n\t\nb')).toBe(`a\n\n${B}\n^\nb`);
    expect(inserted('ab|cd')).toBe(`ab\n\n${B}\n^\ncd`);
    expect(inserted('a\n[selected]\nb')).toBe(`a\n\n${B}\n^\nb`);
  });
  it('adds nothing before the block at the start of the document and one newline after it at the end', () => {
    expect(inserted('|a')).toBe(`${B}\n^\na`);
    expect(inserted('\n\n|a')).toBe(`${B}\n^\na`);
    expect(inserted('a|')).toBe(`a\n\n${B}\n^`);
    expect(inserted('a\n\n\n|')).toBe(`a\n\n${B}\n^`);
    expect(inserted('|')).toBe(`${B}\n^`);
  });
  it('keeps one blank line between blocks inserted one after another', () => {
    const first = blockInsertion('a\n', 2, 2, B);
    const doc = 'a\n'.slice(0, first.from) + first.insert;
    const second = blockInsertion(doc, first.cursor, first.cursor, `\n${B}\n\n`);
    expect(doc.slice(0, second.from) + second.insert + doc.slice(second.to)).toBe(`a\n\n${B}\n\n${B}\n`);
  });
});

describe('directive templates', () => {
  it('uses domain-neutral labels and starter content in the notes editor', () => {
    const visibleCopy = DIRECTIVE_TEMPLATES.map(template => `${template.label}\n${template.defaultSnippet}`).join('\n');

    expect(visibleCopy).toContain('文件卡片 (Document)');
    expect(visibleCopy).toContain('屬性資料卡 (Stats)');
    expect(visibleCopy).not.toMatch(/TRPG|CoC|調查員|守密人|道具/);
  });

  it('keeps every default snippet in zh-TW when no translator is supplied', () => {
    expect(localizedDirectiveSnippet('info')).toBe(DIRECTIVE_TEMPLATES[0].defaultSnippet);
    expect(localizedDirectiveLabel('info')).toBe('資訊 (Info)');
    expect(localizedHandoutVariants()).toEqual({ report: '文件', newspaper: '剪報', letter: '信件', journal: '日誌', note: '紙條', scripture: '經文' });
  });

  it('inserts the info block placeholder in English under the English locale', () => {
    const snippet = localizedDirectiveSnippet('info', enT);
    expect(snippet).toContain('Enter your info content here');
    expect(snippet).not.toContain('在此輸入資訊內容');
  });

  it('labels the type select and handout variant select in English under the English locale', () => {
    expect(localizedDirectiveLabel('info', enT)).toBe('Info');
    expect(localizedHandoutVariants(enT).report).toBe('Document');
  });
});

describe('grid directive columns', () => {
  const cells = (text: string) => findDirectiveBlocks(parseDirectiveModel(text).body).filter(block => block.type === 'cell').length;

  it('is no longer labelled as a two-column grid, in either locale', () => {
    expect(localizedDirectiveLabel('grid')).toBe('多欄網格 (Grid)');
    expect(localizedDirectiveLabel('grid', enT)).toBe('Multi-column grid');
    expect(DIRECTIVE_TEMPLATES.find(template => template.type === 'grid')?.label).not.toContain('雙欄');
  });

  it('offers two to four columns and inserts a grid with that many cells', () => {
    expect(GRID_COLUMN_OPTIONS).toEqual([2, 3, 4]);
    for (const cols of GRID_COLUMN_OPTIONS) {
      const snippet = localizedDirectiveSnippet('grid', undefined, { cols });
      expect(findDirectiveBlocks(snippet)[0].attrs.cols).toBe(String(cols));
      expect(cells(snippet)).toBe(cols);
    }
  });

  it('keeps the two-column starter unchanged and names the extra cells in the note language', () => {
    expect(localizedDirectiveSnippet('grid')).toBe(DIRECTIVE_TEMPLATES.find(template => template.type === 'grid')!.defaultSnippet);
    const english = localizedDirectiveSnippet('grid', enT, { cols: 3 });
    expect(english).toContain('Column 1 content');
    expect(english).toContain('Column 3 content');
    expect(localizedDirectiveSnippet('grid', enT)).toContain('Left content');
    expect(english).not.toMatch(/[\u4e00-\u9fff]/);
  });

  it('reads the column count of an existing grid, tolerating missing and odd values', () => {
    expect(gridColumnCount({ cols: '3' })).toBe(3);
    expect(gridColumnCount({})).toBe(2);
    expect(gridColumnCount({ cols: 'x' })).toBe(2);
    expect(gridColumnCount({ cols: '0' })).toBe(2);
  });

  it('changes the column count of an existing grid, adding the cells it lacks and never removing one', () => {
    const grid = parseDirectiveModel(localizedDirectiveSnippet('grid'));
    const wider = setGridColumns(grid, 4, n => `第 ${n} 欄`);
    expect(wider.attrs.cols).toBe('4');
    expect(wider.attrs.gap).toBe('1rem');
    expect(wider.fenceLength).toBe(4);
    const text = serializeDirectiveModel(wider);
    expect(cells(text)).toBe(4);
    expect(text).toContain('第 3 欄');
    expect(text).toContain('第 4 欄');
    expect(text).toContain('左側內容');
    const narrower = serializeDirectiveModel(setGridColumns(parseDirectiveModel(text), 2, n => `第 ${n} 欄`));
    expect(narrower).toContain('cols="2"');
    expect(cells(narrower)).toBe(4);
  });
});

describe('directives and MDX Layer 2 preprocessor', () => {
  describe('stripMdxImports', () => {
    it('strips ESM import statements', () => {
      const input = `import YouTubeEmbed from "@/components/YouTubeEmbed.astro";\nimport { Card } from "@/components/ui/card";\nimport 'some-style.css';\n\n# Heading\n\nParagraph text.`;
      const output = stripMdxImports(input);
      expect(output).not.toContain('import YouTubeEmbed');
      expect(output).not.toContain('import { Card }');
      expect(output).not.toContain("import 'some-style.css'");
      expect(output).toContain('# Heading');
      expect(output).toContain('Paragraph text.');
    });
  });

  describe('transformMdxComponents', () => {
    it('transforms YouTubeEmbed to interactive preview element', () => {
      const input = `<YouTubeEmbed id="dQw4w9WgXcQ" start="10" />`;
      const output = transformMdxComponents(input);
      expect(output).toContain('class="note-youtube-embed"');
      expect(output).toContain('data-video-id="dQw4w9WgXcQ"');
      expect(output).toContain('data-start="10"');
      expect(output).toContain('data-youtube-source-url="https://www.youtube.com/watch?v=dQw4w9WgXcQ&amp;t=10s"');
    });

    it('transforms ProtectedContent component', () => {
      const input = `<ProtectedContent title="機密文件">機密內文</ProtectedContent>`;
      const output = transformMdxComponents(input);
      expect(output).toContain('class="mdx-protected-content"');
      expect(output).toContain('機密文件');
      expect(output).toContain('機密內文');
    });

    it('transforms Card, Tag, Badge components', () => {
      const card = `<Card title="卡片標題" href="https://example.com">卡片正文</Card>`;
      expect(transformMdxComponents(card)).toContain('class="mdx-card"');
      expect(transformMdxComponents(card)).toContain('卡片標題');

      const badge = `<Badge>標籤內容</Badge>`;
      expect(transformMdxComponents(badge)).toContain('class="mdx-badge"');
      expect(transformMdxComponents(badge)).toContain('標籤內容');
    });

    it('transforms generic custom self-closing components', () => {
      const custom = `<UnknownWidget prop="val" />`;
      const output = transformMdxComponents(custom);
      expect(output).toContain('class="mdx-component-tag"');
      expect(output).toContain('data-component-name="UnknownWidget"');
      expect(output).toContain('prop=&quot;val&quot;');
    });
  });

  describe('parseDirectiveAttributes', () => {
    it('parses unquoted, double-quoted, and single-quoted attributes', () => {
      const raw = 'id="H-01" variant=\'newspaper\' cols=3 title="標題"';
      const attrs = parseDirectiveAttributes(raw);
      expect(attrs.id).toBe('H-01');
      expect(attrs.variant).toBe('newspaper');
      expect(attrs.cols).toBe('3');
      expect(attrs.title).toBe('標題');
    });
  });

  describe('parseDirectiveTitle', () => {
    it('extracts custom title with markdown headings', () => {
      const res = parseDirectiveTitle({ title: '## 自訂標題' }, undefined, 'DEFAULT');
      expect(res.isDefault).toBe(false);
      expect(res.label).toBe('自訂標題');
      expect(res.depth).toBe(2);
    });

    it('falls back to default title when no title is provided', () => {
      const res = parseDirectiveTitle({}, undefined, 'INFO');
      expect(res.isDefault).toBe(true);
      expect(res.label).toBe('INFO');
    });
  });

  describe('transformDirectives container rendering', () => {
    const dummyRender = (md: string) => `<p>${md.trim()}</p>`;

    it('renders :::info directive with default title', () => {
      const input = `:::info\n重要資訊說明\n:::`;
      const output = transformDirectives(input, dummyRender);
      expect(output).toContain('class="custom-directive info-directive"');
      expect(output).toContain('data-type="info"');
      expect(output).toContain('<p class="directive-title directive-title-default">Info</p>');
      expect(output).toContain('<p>重要資訊說明</p>');
    });

    it('renders :::sidebar with custom label', () => {
      const input = `:::sidebar[重點整理]\n側欄要點\n:::`;
      const output = transformDirectives(input, dummyRender);
      expect(output).toContain('class="custom-directive sidebar-directive"');
      expect(output).toContain('重點整理');
    });

    it('renders :::optional as details summary, open by default', () => {
      const input = `:::optional[展開看詳情]\n詳細內容\n:::`;
      const output = transformDirectives(input, dummyRender);
      expect(output).toMatch(/<details class="custom-directive optional-directive" data-type="optional" open[ >]/);
      expect(output).toContain('<summary class="optional-summary');
      expect(output).toContain('展開看詳情');
    });

    it('renders :::comment as aside', () => {
      const input = `:::comment\n筆者眉批\n:::`;
      const output = transformDirectives(input, dummyRender);
      expect(output).toContain('<aside class="comment-directive"');
      expect(output).toContain('<p class="comment-title directive-title-default">Comment</p>');
      expect(output).toContain('筆者眉批');
    });

    it('renders :::coc-stat character block', () => {
      const input = `:::coc-stat{name="亞伯特" str=60 dex=70 int=80 san=50 hp=12}\n背景介紹\n:::`;
      const output = transformDirectives(input, dummyRender);
      expect(output).toContain('class="coc-stat-block"');
      expect(output).toContain('亞伯特');
      expect(output).toContain('STR');
      expect(output).toContain('60');
      expect(output).toContain('DEX');
      expect(output).toContain('70');
    });

    it('renders :::handout document with variant', () => {
      const input = `:::handout{id="H-02" title="古老日記" variant="journal" keeper="在閣樓發現"}\n第一頁寫著秘密...\n:::`;
      const output = transformDirectives(input, dummyRender, undefined, 'zh-TW');
      expect(output).toContain('class="handout-block handout-variant-journal"');
      expect(output).toContain('H-02');
      expect(output).toContain('古老日記');
      expect(output).toContain('日誌');
      expect(output).not.toContain('守密人');
    });

    describe('the handout editor note label', () => {
      const handout = `:::handout{id="H-02" title="Diary" keeper="Found in the attic"}\nBody\n:::`;
      const pageLanguage = (lang: string) => vi.stubGlobal('document', { documentElement: { lang } });
      afterEach(() => vi.unstubAllGlobals());

      it('reads 編輯備註 on a zh-TW page', () => {
        pageLanguage('zh-TW');
        expect(transformDirectives(handout, dummyRender)).toContain('<p class="handout-keeper-kicker">編輯備註</p>');
      });

      it('reads Editor note on an English page and where no page is, so English pages show no Chinese there', () => {
        pageLanguage('en');
        expect(transformDirectives(handout, dummyRender)).toContain('<p class="handout-keeper-kicker">Editor note</p>');
        vi.unstubAllGlobals();
        expect(transformDirectives(handout, dummyRender)).toContain('<p class="handout-keeper-kicker">Editor note</p>');
      });
    });

    /** The words a directive adds around the note's own text follow the page's language, as the editor note label does. */
    describe("the labels directives write around a note's text", () => {
      const CJK = /[\u3000-\u9fff\uff00-\uffef]/;
      const handout = ':::handout{id="H-02" variant="journal"}\nBody\n:::';
      const coc = ':::coc-stat{role="Scholar" str=60 dex=70 san=50 hp=12 db="+1D4" build=1 move=8}\nNotes\n:::';
      const quote = ':::parallel-quote{author="Plato" source="Republic"}\n:::original\nThe text\n:::\n:::translation\nIts translation\n:::\n:::';
      const protectedContent = '<ProtectedContent>Secret</ProtectedContent>';
      const render = (note: string, language?: 'en' | 'zh-TW') => transformMdxComponents(transformDirectives(note, dummyRender, undefined, language), language);

      it("read in English, with no Chinese left, when the note's language is English", () => {
        for (const note of [handout, coc, quote, protectedContent]) expect(render(note, 'en'), note).not.toMatch(CJK);
      });

      it('read in English where no language is named and no page is', () => {
        for (const note of [handout, coc, quote, protectedContent]) expect(render(note), note).not.toMatch(CJK);
      });

      it('follow the page language where none is named', () => {
        vi.stubGlobal('document', { documentElement: { lang: 'zh-TW' } });
        try {
          expect(render(quote)).toContain('展開原文');
          expect(render(handout)).toContain('日誌');
        } finally {
          vi.unstubAllGlobals();
        }
      });

      it('name the handout, its variant, the default title and the stat block in English', () => {
        const out = render(handout, 'en');
        expect(out).toContain('<span class="handout-variant-label">Journal</span>');
        expect(out).toContain('aria-label="Document H-02: Document title"');
        const stats = render(coc, 'en');
        expect(stats).toContain('<span class="coc-stat-label-name">Strength</span>');
        expect(stats).toContain('<span class="coc-stat-label-name">Damage bonus</span>');
        expect(stats).toContain('<h3 class="coc-stat-name">Character</h3>');
        expect(stats).toContain('aria-label="Character: CoC stats"');
        expect(stats).toContain('aria-label="Characteristics and status"');
        expect(render(protectedContent, 'en')).toContain('Protected content');
      });

      it("name them in Traditional Chinese as before when the note's language is zh-TW", () => {
        expect(render(handout, 'zh-TW')).toContain('<span class="handout-variant-label">日誌</span>');
        expect(render(handout, 'zh-TW')).toContain('aria-label="文件 H-02：文件標題"');
        const stats = render(coc, 'zh-TW');
        expect(stats).toContain('<span class="coc-stat-label-name">力量</span>');
        expect(stats).toContain('<span class="coc-stat-label-name">傷害加值</span>');
        expect(stats).toContain('<h3 class="coc-stat-name">人物資料</h3>');
        expect(stats).toContain('aria-label="人物資料的 CoC 數值"');
        expect(stats).toContain('COC 7E · 人物數值');
        expect(render(protectedContent, 'zh-TW')).toContain('受保護內容');
      });

      it("hand the parallel quote's toggle and block labels to the stylesheet as attributes, in the language", () => {
        const english = render(quote, 'en');
        expect(english).toContain('data-collapse-label="Hide original −"');
        expect(english).toContain('data-expand-label="Show original +"');
        expect(english).toContain('aria-label="Toggle original"');
        expect(english).toContain('data-label="Original"');
        expect(english).toContain('data-label="Translation"');
        const chinese = render(quote, 'zh-TW');
        expect(chinese).toContain('data-collapse-label="收合原文 −"');
        expect(chinese).toContain('data-expand-label="展開原文 +"');
        expect(chinese).toContain('data-label="原文"');
        expect(chinese).toContain('data-label="譯文"');
      });

      it("title an untitled callout in the note's language", () => {
        const callouts = (language: 'en' | 'zh-TW') => ['info', 'sidebar', 'optional', 'comment'].map(name => render(`:::${name}\nbody\n:::`, language).match(/directive-title-default">([^<]*)</)?.[1]);
        expect(callouts('en')).toEqual(['Info', 'Important', 'Details', 'Comment']);
        expect(callouts('zh-TW')).toEqual(['資訊', '重點', '詳細內容', '旁註']);
      });

      it('put the handout reference inside the document, above its title', () => {
        expect(render(handout, 'en')).toMatch(/<header class="handout-document-header"><div class="handout-reference"><span class="handout-code">H-02<\/span><span class="handout-variant-label">Journal<\/span><\/div><h4 class="handout-title">/);
      });
    });

    it('handles nested container directives like ::::grid wrapping :::cell', () => {
      const input = `::::grid{cols="2"}\n:::cell\n左邊\n:::\n:::cell\n右邊\n:::\n::::`;
      const output = transformDirectives(input, dummyRender);
      expect(output).toContain('class="slide-grid grid-cols-2"');
      expect(output).toContain('class="slide-cell"');
      expect(output).toContain('左邊');
      expect(output).toContain('右邊');
    });
  });

  describe('findDirectiveBlocks, updateDirectiveType, updateDirectiveVariant', () => {
    it('finds top-level directive blocks in markdown text', () => {
      const text = `# Title\n\n:::info\n一些內容\n:::\n\n文字段落\n\n:::sidebar[側欄]\n側欄文字\n:::`;
      const blocks = findDirectiveBlocks(text);
      expect(blocks).toHaveLength(2);
      expect(blocks[0].type).toBe('info');
      expect(blocks[0].rawBody).toBe('一些內容');
      expect(blocks[1].type).toBe('sidebar');
      expect(blocks[1].label).toBe('側欄');
    });

    it('updates directive type in raw text', () => {
      const raw = `:::info[提示]\n內文\n:::`;
      const updated = updateDirectiveType(raw, 'sidebar');
      expect(updated).toBe(`:::sidebar[提示]\n內文\n:::`);
    });

    it('keeps the infographic kinds out of the generic block formats and out of type switching', () => {
      const kinds = ['key-numbers', 'bars', 'parts', 'line', 'timeline', 'status-board', 'map'];
      expect(DIRECTIVE_TEMPLATES.map(template => template.type).filter(type => kinds.includes(type))).toEqual([]);
      const raw = `:::info\n內文\n:::`;
      for (const kind of kinds) expect(updateDirectiveType(raw, kind)).toBe(raw);
      const bars = `::::bars\n- a｜1\n::::`;
      expect(updateDirectiveType(bars, 'info')).toBe(bars);
    });

    it('updates directive variant in raw text for handout', () => {
      const raw = `:::handout{id="H-01" variant="report"}\n內文\n:::`;
      const updated = updateDirectiveVariant(raw, 'newspaper');
      expect(updated).toContain('variant="newspaper"');
    });

    it('reads a code fence opened on a list item as code, and finds the block after it', () => {
      for (const fence of ['- ```js\n  const a = 1;\n  ```', '1. ```md\n   :::info\n   ```', '> * ~~~\n>   x\n>   ~~~']) {
        const text = `${fence}\n\n:::info\nhello\n:::\n`;
        expect(findDirectiveBlocks(text).map(block => block.rawText)).toEqual([':::info\nhello\n:::']);
        expect(transformDirectives(text, md => `<p>${md.trim()}</p>`)).toContain('class="custom-directive info-directive"');
      }
    });

    it('ends a code fence opened on a list item where the item ends, as Markdown does', () => {
      // The next item ends the first, and its unclosed fence with it: the block after them is a block.
      const ended = '- ```js\n  code\n- next\n\n:::info\nhello\n:::\n';
      expect(findDirectiveBlocks(ended).map(block => block.rawText)).toEqual([':::info\nhello\n:::']);
      expect(transformDirectives(ended, md => `<p>${md.trim()}</p>`)).toContain('class="custom-directive info-directive"');
      // A fence at the margin ends the item, then opens a fence of its own, which holds the rest of the note.
      const reopened = '- ```js\n  code\n```\n\n:::info\nhello\n:::\n';
      expect(findDirectiveBlocks(reopened)).toEqual([]);
      expect(transformDirectives(reopened, md => `<p>${md.trim()}</p>`)).not.toContain('custom-directive');
    });

    it('measures a list item fence by columns, so tab-indented code and its closing fence stay in the item, as Markdown does', () => {
      for (const fence of ['- ```js\n\tconst x = 1;\n\t```', '- a\n\t- ```js\n\t  x\n\t  ```']) {
        const text = `${fence}\n\n:::note\nhi\n:::\n`;
        // marked closes the fence, so the directive after it is not code.
        expect(marked.lexer(text).some(token => token.type === 'paragraph' && token.raw.startsWith(':::note'))).toBe(true);
        expect(findDirectiveBlocks(text).map(block => block.rawText)).toEqual([':::note\nhi\n:::']);
        expect(transformDirectives(text, md => `<p>${md.trim()}</p>`)).toContain('custom-directive');
      }
    });

    it('ends a fence opened in a quote at a lazy line without a quote marker, as Markdown does', () => {
      const text = '> - ```js\n> x\n> ```\n\n:::note\nhi\n:::\n';
      expect(marked.lexer(text).some(token => token.type === 'paragraph' && token.raw.startsWith(':::note'))).toBe(true);
      expect(findDirectiveBlocks(text).map(block => block.rawText)).toEqual([':::note\nhi\n:::']);
      expect(transformDirectives(text, md => `<p>${md.trim()}</p>`)).toContain('custom-directive');
    });

    it('reads no directive in an indented code block, as Markdown does', () => {
      const text = 'intro\n\n    :::info\n    hello\n    :::\n\n    ::vertical\n\n:::info\nafter\n:::\n';
      expect(findDirectiveBlocks(text).map(block => block.rawText)).toEqual([':::info\nafter\n:::']);
      const html = transformDirectives(text, md => `<p>${md.trim()}</p>`);
      expect(html.match(/custom-directive info-directive/g)).toHaveLength(1);
      expect(html).toContain('    :::info\n    hello\n    :::');
      expect(html).not.toContain('vertical-slide-break');
    });

    it('finds no block inside a fenced code block, and lets no fence line of one close a block', () => {
      const text = 'intro\n\n```md\n:::info\nan example\n:::\n```\n\n:::info\n~~~\n:::\n~~~\nbody\n:::\n';
      const blocks = findDirectiveBlocks(text);
      expect(blocks).toHaveLength(1);
      expect(blocks[0].rawText).toBe(':::info\n~~~\n:::\n~~~\nbody\n:::');
    });

    it('supports blockquote > prefixes for closing and opening fences', () => {
      const text = `:::sidebar{title="導入"}\n嗨，調查員\n> 註：相關說明\n> :::\n\n後續內容`;
      const blocks = findDirectiveBlocks(text);
      expect(blocks).toHaveLength(1);
      expect(blocks[0].type).toBe('sidebar');
      expect(blocks[0].attrs.title).toBe('導入');
      expect(blocks[0].rawBody).toContain('> 註：相關說明');

      const model = parseDirectiveModel(blocks[0].rawText);
      expect(model.type).toBe('sidebar');
      expect(model.title).toBe('導入');
      expect(model.body).toBe('嗨，調查員\n> 註：相關說明');

      const html = transformDirectives(text, md => md);
      expect(html).toContain('sidebar-directive');
      expect(html).toContain('導入');
    });

    it('supports inline trailing closing fence without a standalone line', () => {
      const text = `:::info{title="提示"}\n內容文字 > :::\n\n正常文字`;
      const blocks = findDirectiveBlocks(text);
      expect(blocks).toHaveLength(1);
      expect(blocks[0].type).toBe('info');
      expect(blocks[0].rawBody).toBe('內容文字 >');
    });

    it('has default template presets with info as default', () => {
      expect(DIRECTIVE_TEMPLATES[0].type).toBe('info');
      expect(DIRECTIVE_TEMPLATES[0].defaultSnippet).toContain(':::info');
    });
  });
});

describe('fenced code lines', () => {
  // Each probe word P1, P2, … marks a line; it is code when marked puts it in a code token.
  const markedCode = (text: string) => {
    const texts: string[] = [];
    const walk = (tokens: unknown[]) => {
      for (const token of tokens as Record<string, unknown>[]) {
        if (token.type === 'code') texts.push(String(token.text));
        for (const key of ['tokens', 'items']) if (Array.isArray(token[key])) walk(token[key]);
      }
    };
    walk(marked.lexer(text));
    return (probe: string) => texts.some(code => new RegExp(`\\b${probe}\\b`).test(code));
  };
  const ourCode = (text: string) => {
    const fenced = fencedCodeLines(), indented = indentedCodeLines(), code = new Map<string, boolean>();
    for (const line of text.split('\n')) {
      let inCode = fenced(line);
      if (inCode) indented.interrupt();
      else inCode = indented.line(line);
      const probe = /P\d/.exec(line)?.[0];
      if (probe) code.set(probe, inCode);
    }
    return code;
  };

  it.each([['a line with more quote markers than the fence stays code', '> ```\n> > P1\n> > ```\n> P2\n> ```\nP3'], ['a quoted line in a list item fence stays code', '- ```md\n  > P1\n  ```\n\nP2'], ['a quoted line in a quoted list item fence stays code', '> - ```md\n>   > P1\n>   ```\n\nP2'], ['a quoted closing fence inside a fence stays code', '```md\n> ```\nP1\n```\n\nP2'], ['a closing fence indented four columns stays code', '```\nP1\n    ```\nP2\n```\n\nP3'], ['a deeper quoted closing fence inside a quoted fence stays code', '> ```\n> > ```\n> P1\n> ```\n\nP2'], ['a tab after a quote marker counts only to its tab stop', '> 1. ```\n>\tP1\n\nP2'], ['a fence indented four columns opens none', 'para\n    ```\nP1\n\nP2'], ['a fence indented four columns under a list item opens one', '- a\n    ```\n    P1\n    ```\n\nP2'], ['a fence in a later paragraph of a list item opens one', '1. a\n\n     ```\n     P1\n     ```\n\nP2']])('%s, as Markdown does', (_name, text) => {
    const isCode = markedCode(text);
    for (const [probe, code] of ourCode(text)) expect([probe, code]).toEqual([probe, isCode(probe)]);
  });

  it.each([['an ordered marker not numbered 1 under a paragraph', 'para\n2. foo\n   ```\nP1\n```\nP2'], ['a numbered step under a paragraph', 'Steps:\n3. run\n   ```sh\nP1\n```\nP2'], ['an empty marker under a paragraph', 'para\n-\n  ```\nP1\n```\nP2']])('%s continues the paragraph and starts no list, as Markdown does', (_name, text) => {
    const isCode = markedCode(text);
    for (const [probe, code] of ourCode(text)) expect([probe, code]).toEqual([probe, isCode(probe)]);
    const note = `${text}\n\n:::note\nhi\n:::\n`;
    expect(marked.lexer(note).some(token => token.type === 'paragraph' && token.raw.startsWith(':::note'))).toBe(true);
    expect(findDirectiveBlocks(note).map(block => block.rawText)).toEqual([':::note\nhi\n:::']);
    expect(transformDirectives(note, md => `<p>${md.trim()}</p>`)).toContain('custom-directive');
  });

  it('keeps a later item of a tight ordered list in the list, so a directive shown in its code block stays code, as Markdown does', () => {
    const note = '1. Open settings\n2. Paste this:\n    ```md\n    :::note\n    hi\n    :::\n    ```\n3. Save\n';
    expect(marked.lexer(note).some(token => token.type === 'paragraph' && token.raw.includes(':::note'))).toBe(false);
    expect(findDirectiveBlocks(note)).toEqual([]);
    expect(transformDirectives(note, md => `<p>${md.trim()}</p>`)).not.toContain('custom-directive');
  });

  it.each([['a thematic break', '- a\n***\n  ```\nP1\n```\nP2\n\nP3'], ['a dash break', '- a\n---\n  ```\nP1\n```\nP2\n\nP3'], ['a setext heading before a numbered line', 'text\n---\n2. foo\n   ```\nP1\n```\nP2'], ['a setext title before a numbered line', 'text\n===\n2. foo\n   ```\nP1\n```\nP2']])('%s ends the paragraph and the list item before it, as Markdown does', (_name, text) => {
    const isCode = markedCode(text);
    for (const [probe, code] of ourCode(text)) expect([probe, code]).toEqual([probe, isCode(probe)]);
  });

  it('ends a list item at an HTML line, so a directive after the fence below it still renders', () => {
    const note = '- a\n<div>x</div>\n  ```\nP1\n```\nP2\n\nP3\n\n:::note\nhi\n:::\n';
    expect(findDirectiveBlocks(note).map(block => block.rawText)).toEqual([':::note\nhi\n:::']);
    expect(transformDirectives(note, md => `<p>${md.trim()}</p>`)).toContain('custom-directive');
  });

  it.each([['a comment', '<!--\n```\nP1\n-->\nP2'], ['a comment across a blank line', '<!--\n```\n\nP1\n-->\n\nP2'], ['a pre block across a blank line', '<pre>\n```\n\nP1\n</pre>\nP2'], ['a script block', '<script>\n```\nP1\n</script>\nP2'], ['a processing instruction', '<?\n```\nP1\n?>\nP2'], ['an unclosed div', '<div>\n```\nP1\n\nP2'], ['a div right under a paragraph', 'text\n<div>\n```\nP1\n\nP2'], ['a tag alone on its line', '<span>\n```\nP1\n\nP2'], ['a quoted comment', '> <!--\n> ```\n> P1\n> -->\n\nP2'], ['a comment in a list item', '- a\n\n  <!--\n  ```\n  P1\n  -->\n\nP2']])('a fence line in %s is HTML, and the lines after it are not code, as Markdown reads them', (_name, text) => {
    const isCode = markedCode(text);
    for (const [probe, code] of ourCode(text)) expect([probe, code]).toEqual([probe, isCode(probe)]);
  });

  it.each([['a comment closed on its line', '<!-- note -->\n```\nP1\n```\nP2'], ['a tag alone on its line under a paragraph', 'text\n<span>\n```\nP1\n```\nP2'], ['a block after a blank line ends a div', '<div>\n\n```\nP1\n```\n\nP2'], ['a comment that holds a line starting with a quote marker', '<!--\n> q\n<pre>\n-->\n```\nP1\n```\nP2']])('a fence after %s still opens code, as Markdown reads it', (_name, text) => {
    const isCode = markedCode(text);
    for (const [probe, code] of ourCode(text)) expect([probe, code]).toEqual([probe, isCode(probe)]);
  });

  it.each([['an uppercase div under a paragraph', 'text\n<DIV>\n```\nP1\n\nP2\n```\nP3'], ['an uppercase pre under a paragraph', 'text\n<PRE>\n```\nP1\n\nP2\n```\nP3'], ['a mixed-case details under a paragraph', 'text\n<Details>\n```\nP1\n```\nP2'], ['a mixed-case script under a paragraph', 'text\n<Script>\n```\nP1\n```\nP2'], ['a tag with a tab before its attribute', '<span\tclass="a">\n```\nP1\n```\nP2'], ['a tag with a tab before its end', '<span\t>\n```\nP1\n```\nP2'], ['a tag name with an underscore', '<my_tag>\n```\nP1\n```\nP2']])('%s is text, not HTML, so the fence after it opens code, as Markdown reads it', (_name, text) => {
    const isCode = markedCode(text);
    for (const [probe, code] of ourCode(text)) expect([probe, code]).toEqual([probe, isCode(probe)]);
  });

  it('keeps the directives after a code block commented out with an HTML comment', () => {
    const note = 'Intro\n\n<!--\n```js\nold();\n-->\n\n:::note\nhi\n:::\n';
    expect(findDirectiveBlocks(note).map(block => block.rawText)).toEqual([':::note\nhi\n:::']);
    expect(transformDirectives(note, md => `<p>${md.trim()}</p>`)).toContain('custom-directive');
  });

  it('keeps a fence after a lazy line in its list item, so a blank line and an unindented line end it, as Markdown does', () => {
    const text = '- a\nlazy\n  ```\n  P1\n\nP2', isCode = markedCode(text);
    for (const [probe, code] of ourCode(text)) expect([probe, code]).toEqual([probe, isCode(probe)]);
    const note = `${text}\n\n:::note\nhi\n:::\n`;
    expect(findDirectiveBlocks(note).map(block => block.rawText)).toEqual([':::note\nhi\n:::']);
  });

  it.each([['a plain fence', '```\nP1\n```\nP2'], ['a list item fence', '- ```js\n  P1\n  ```\n\nP2'], ['a quoted fence', '> ```\n> P1\n> ```\n\nP2']])('%s with CRLF line endings is code, as Markdown reads it', (_name, text) => {
    const crlf = text.replace(/\n/g, '\r\n'), isCode = markedCode(crlf), ours = ourCode(crlf);
    expect(ours.get('P1')).toBe(true);
    for (const [probe, code] of ours) expect([probe, code]).toEqual([probe, isCode(probe)]);
  });

  it('reads a line of 32,000 quote markers in linear time', () => {
    const fenced = fencedCodeLines(), started = performance.now();
    fenced(`${'>'.repeat(32000)} \`\`\``);
    for (let i = 0; i < 5; i++) fenced(`${'>'.repeat(32000)} x`);
    expect(performance.now() - started).toBeLessThan(250);
  });
});

describe('directive opening fences', () => {
  // The parser before quoted values could hold `}` (cb95f12a): every line it accepted must parse the same way.
  const legacy = (line: string) => {
    const match = /^(\s*(?:>\s*)*)(:{3,})([a-zA-Z0-9_-]+)(?:\[([^\]]*)\])?(?:\{([^}]*)\})?\s*$/.exec(line);
    return match ? { fenceLength: match[2].length, name: match[3], label: match[4], attrs: parseDirectiveAttributes(match[5]), rawAttrs: match[5] } : null;
  };

  it.each([':::note', '::::ladder', ':::note ', '> > :::tip[Title]{a=b}', ':::x{}', ':::x[]{}', ':::x{a="b" c=\'d\' e=f g}', ':::x{t="unbal}', ":::x{title=it's}", ':::x{a="b" c=\'d}', ':::x[l}]{a=b}', ':::x[label]{a="x\' y"}  ', ':::x{a=b}}', ':::x{a={b}', ':::x{a="{b"}', ':::x{a=b} trailing', ':::x{a="b"', '::x{a=b}', ':::rung{title="第三層" formula="已知 x′，求 P(y_x)" note="要知道"}', ':::grid{columns="3"}', ':::handout{variant=exercise title="練習"}'])('parses %s as the earlier parser did', line => {
    expect(parseDirectiveOpen(line)).toEqual(legacy(line));
  });

  it.each([[':::rung{title="一" formula="P(y_{xz})"}', 'title="一" formula="P(y_{xz})"', { title: '一', formula: 'P(y_{xz})' }], [':::x{a=\'}\' b="{c}"}', 'a=\'}\' b="{c}"', { a: '}', b: '{c}' }], [':::x[l}]{a="}"}', 'a="}"', { a: '}' }]])('keeps a } inside quotes in %s', (line, rawAttrs, attrs) => {
    expect(parseDirectiveOpen(line)).toMatchObject({ rawAttrs, attrs });
  });

  it('reads long quoted attribute lists in linear time', () => {
    const attrs = Array.from({ length: 40 }, (_, i) => `k${i}="v"`).join(' ');
    const started = performance.now();
    expect(parseDirectiveOpen(`:::note{${attrs}} trailing`)).toBeNull();
    expect(parseDirectiveOpen(`:::note{${attrs}`)).toBeNull();
    expect(parseDirectiveOpen(`:::note{${'"" '.repeat(40)}}x`)).toBeNull();
    expect(parseDirectiveOpen(`:::note{${attrs}}`)?.attrs.k39).toBe('v');
    expect(performance.now() - started).toBeLessThan(50);
  });
});

describe('the ::page book folio', () => {
  const render = (md: string) => `<p>${md.trim()}</p>`;
  it('marks where a printed page begins, linkable by #p-<n>, in the language asked for', () => {
    expect(transformDirectives('a\n::page{n="12"}\nb', render, undefined, 'zh-TW')).toBe('a\n\n<p id="p-12" class="book-page-marker"><small>書頁 12</small></p>\n\nb');
    expect(transformDirectives('::page{n="12"}', render, undefined, 'en')).toContain('<small>Page 12</small>');
  });
  it('takes a capital letter and a lower-case Roman numeral, printing the numeral in capitals but keeping it in the fragment', () => {
    expect(transformDirectives('::page{n="A"}', render, undefined, 'zh-TW')).toContain('<p id="p-A" class="book-page-marker"><small>書頁 A</small></p>');
    expect(transformDirectives('::page{n="xxvii"}', render, undefined, 'zh-TW')).toContain('<p id="p-xxvii" class="book-page-marker"><small>書頁 XXVII</small></p>');
  });
  it('says a full-page illustration is one', () => {
    expect(transformDirectives('::page{n="12" kind="illustration"}', render, undefined, 'zh-TW')).toContain('<small>書頁 12（全頁插圖）</small>');
    expect(transformDirectives('::page{n="12" kind="illustration"}', render, undefined, 'en')).toContain('<small>Page 12 (full-page illustration)</small>');
  });
  it('leaves a folio or kind it does not take as written', () => {
    for (const line of ['::page{n="0"}', '::page{n="AB"}', '::page{n="iiii"}', '::page{n=""}', '::page{}', '::page{n="3" kind="map"}', '::page[3]']) {
      expect(leafBookPage(line)).toBeNull();
      expect(transformDirectives(line, render)).toBe(line);
    }
  });
  it('marks a page inside a container, and never one in a code block', () => {
    expect(transformDirectives(':::info\n::page{n="4"}\n:::', render, undefined, 'en')).toContain('id="p-4"');
    expect(transformDirectives('```\n::page{n="4"}\n```', render)).toBe('```\n::page{n="4"}\n```');
  });
});

describe('directive titles the blog shows', () => {
  const render = (source: string) => transformDirectives(source, md => `<p>${md.trim()}</p>`);
  const text = (source: string) => render(source).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

  it('shows a definition label alone', () => {
    expect(text(':::definition{label="定義 1"}\nbody\n:::')).toBe('定義 1 body');
  });

  it('shows a definition label and title together in the head', () => {
    const html = render(':::definition{label="定義 1" title="樣本"}\nbody\n:::');
    expect(html).toContain('<p class="definition-head"><span class="definition-label">定義 1</span> <span class="definition-title">樣本</span></p>');
    expect(render(':::definition{label="定義 1" title="### 樣本"}\nbody\n:::')).toMatch(/<div class="definition-head"><span class="definition-label">定義 1<\/span> <h3 class="definition-title">.*樣本.*<\/h3><\/div>/);
  });

  it('keeps a definition title as an attribute when the live editor writes the block', () => {
    for (const header of [':::definition{label="定義 1" title="樣本"}', ':::info{title="樣本"}']) {
      expect(serializeDirectiveModel(parseDirectiveModel(`${header}\nbody\n:::`)).split('\n')[0]).toContain('title="樣本"');
    }
    const named = { ...parseDirectiveModel(':::definition{label="定義 1"}\nbody\n:::'), title: 'a "b"' };
    expect(parseDirectiveModel(serializeDirectiveModel(named)).title).toBe('a "b"');
  });

  it('keeps a block whose title holds a brace and whose attribute holds a quote', () => {
    for (const [header, attrs] of [[`:::definition{title="x_{1}" label='5" gun'}`, { title: 'x_{1}', label: '5" gun' }], [`:::info{title="A}B" note='5"'}`, { title: 'A}B', note: '5"' }]] as const) {
      const written = serializeDirectiveModel(parseDirectiveModel(`${header}\nbody\n:::`));
      expect(parseDirectiveOpen(written.split('\n')[0])?.attrs).toEqual(attrs);
    }
    const both = serializeDirectiveModel({ ...parseDirectiveModel(':::definition[x_{1}]\nbody\n:::'), attrs: { label: `5" 'gun'` } });
    expect(parseDirectiveModel(both.trimEnd())).toMatchObject({ type: 'definition', title: 'x_{1}', body: 'body' });
  });

  it('shows a parallel quote page', () => {
    const html = render('::::parallel-quote{source="Book" page="19"}\n:::original\nText\n:::\n::::');
    expect(html).toContain('<span class="parallel-quote-page" data-label="PAGE">19</span>');
  });
});
