// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { type DirectiveModel, localizedDirectiveSnippet, parseDirectiveModel, serializeDirectiveModel } from './directive-editing.js';
import { en, type TranslationKey } from './i18n/en.js';
import { renderNote } from './markdown.js';

function rendered(content: string): HTMLElement {
  const root = document.createElement('div');
  root.innerHTML = renderNote(content, 'notes/a.md');
  return root;
}

describe('directive insert templates', () => {
  const t = (key: TranslationKey) => en[key] ?? key;

  it('write their title as title="…", which the blog reads', () => {
    expect(localizedDirectiveSnippet('sidebar')).toBe(':::sidebar{title="重要提示"}\n在此輸入重點內容\n:::\n');
    expect(localizedDirectiveSnippet('optional')).toBe(':::optional{title="點擊展開詳細內容"}\n收合的細節說明...\n:::\n');
    expect(localizedDirectiveSnippet('sidebar', t)).toBe(`:::sidebar{title="${en['directive.sidebar.label']}"}\n${en['directive.sidebar.body']}\n:::\n`);
  });

  it('leave a title written as [label] working', () => {
    expect(rendered(':::sidebar[Old form]\nx\n:::').querySelector('p.directive-title')?.textContent).toBe('Old form');
  });
});

const retitled = (source: string, changes: Partial<DirectiveModel>) => serializeDirectiveModel({ ...parseDirectiveModel(source), ...changes });
const header = (written: string) => written.split('\n')[0];

describe('a title typed in the block editor', () => {
  it('is written as title="…" on a block that had none, for every block whose title the blog reads from there', () => {
    for (const name of ['info', 'sidebar', 'optional', 'comment', 'definition']) expect(header(retitled(`:::${name}\nbody\n:::`, { title: '### Utility' }))).toBe(`:::${name}{title="### Utility"}`);
    expect(header(retitled(':::embed-card{url="https://a.b"}\nbody\n:::', { title: 'Card' }))).toBe(':::embed-card{title="Card" url="https://a.b"}');
    expect(header(retitled(':::definition{label="Def 1"}\nbody\n:::', { title: 'Term' }))).toBe(':::definition{title="Term" label="Def 1"}');
    expect(header(retitled(':::info[]\nbody\n:::', { title: 'New' }))).toBe(':::info{title="New"}');
  });

  it('keeps its quotation marks', () => {
    const written = retitled(':::sidebar\nbody\n:::', { title: 'a "b" c' });
    expect(header(written)).toBe(':::sidebar{title=\'a "b" c\'}');
    expect(parseDirectiveModel(written.trimEnd()).title).toBe('a "b" c');
  });

  it('stays [x] on a block written that way, whatever else of the block changes', () => {
    for (const name of ['info', 'sidebar']) {
      expect(retitled(`:::${name}[Old]\nbody\n:::`, { body: 'new body' })).toBe(`:::${name}[Old]\nnew body\n:::\n`);
      expect(header(retitled(`:::${name}[Old]\nbody\n:::`, { title: 'Newer' }))).toBe(`:::${name}[Newer]`);
    }
    expect(header(retitled(':::definition[Old]\nbody\n:::', { body: 'new body' }))).toBe(':::definition{title="Old"}');
  });

  it('is written as before for a block whose title the blog does not read', () => {
    for (const name of ['aside', 'github-repo', 'grid']) expect(header(retitled(`:::${name}\nbody\n:::`, { title: 'T' }))).toBe(`:::${name}[T]`);
  });
});

describe('a title holding ], which [x] cannot', () => {
  const reread = (source: string, changes: Partial<DirectiveModel>) => {
    const written = retitled(source, changes);
    const model = parseDirectiveModel(written.trimEnd());
    return { header: header(written), type: model.type, title: model.title, body: model.body };
  };

  it('is written as title="…", on every block', () => {
    for (const name of ['info', 'sidebar', 'definition', 'aside']) expect(reread(`:::${name}[Old]\nbody\n:::`, { title: 'see [1] here' })).toEqual({ header: `:::${name}{title="see [1] here"}`, type: name, title: 'see [1] here', body: 'body' });
    expect(reread(':::aside\nbody\n:::', { title: 'a ] "b"' }).header).toBe(':::aside{title=\'a ] "b"\'}');
  });

  it('keeps the block and all its words where the quotes rule that out', () => {
    // Both kinds of quote fit neither braces nor brackets: the double quotes are written typographic.
    expect(reread(':::info[Old]\nbody\n:::', { title: `"a" ] it's` })).toEqual({ header: `:::info{title="“a” ] it's"}`, type: 'info', title: `“a” ] it's`, body: 'body' });
    // Another attribute's quotes leave the braces unpaired, where a } would end them: the title stays [x], with a full-width bracket.
    expect(reread(`:::info[Old]{note=a"b'c}\nbody\n:::`, { title: '{x} ] y' })).toMatchObject({ type: 'info', title: '{x} ］ y', body: 'body' });
  });
});
