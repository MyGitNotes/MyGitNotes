import { describe, expect, it } from 'vitest';
import { componentBlocks } from './blocks.js';

const spans = (source: string, names: string[]) => componentBlocks(source, names).map(block => ({ ...block, source: source.slice(block.from, block.to) }));

describe('componentBlocks', () => {
  it('finds a self-closing block and one with children', () => {
    const source = 'Intro\n\n<Chart data={[3, 1, 4]} title="π" />\n\n<T start="2026-01">\nMarkdown **children**.\n</T>\n\nEnd\n';
    const blocks = spans(source, ['Chart', 'T']);
    expect(blocks).toEqual([{ from: source.indexOf('<Chart'), to: source.indexOf('/>') + 2, name: 'Chart', openTag: '<Chart data={[3, 1, 4]} title="π" />', children: null, source: '<Chart data={[3, 1, 4]} title="π" />' }, { from: source.indexOf('<T '), to: source.indexOf('</T>') + 4, name: 'T', openTag: '<T start="2026-01">', children: '\nMarkdown **children**.\n', source: '<T start="2026-01">\nMarkdown **children**.\n</T>' }]);
  });

  it('reads attributes over several lines', () => {
    const source = '<Chart\n  data={[1, 2]}\n  title="multi"\n/>\n';
    expect(spans(source, ['Chart'])).toMatchObject([{ name: 'Chart', openTag: '<Chart\n  data={[1, 2]}\n  title="multi"\n/>', children: null }]);
  });

  it('does not end the tag at `>` or `=>` inside braces and quotes', () => {
    const source = '<Chart format={(v) => v > 1 ? "a>b" : `x>y`} label="a > b" note=\'c>d\' />\n';
    expect(spans(source, ['Chart'])).toMatchObject([{ openTag: source.trimEnd(), children: null }]);
    const nested = '<Chart on={() => { return { a: 1 }; }}>\nkid\n</Chart>\n';
    expect(spans(nested, ['Chart'])).toMatchObject([{ openTag: '<Chart on={() => { return { a: 1 }; }}>', children: '\nkid\n' }]);
  });

  it('matches nested elements of the same name', () => {
    const source = '<Box a="1">\n<Box a="2">\ninner\n</Box>\n<Box a="3" />\nafter\n</Box>\n\nnext\n';
    const blocks = spans(source, ['Box']);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].source).toBe('<Box a="1">\n<Box a="2">\ninner\n</Box>\n<Box a="3" />\nafter\n</Box>');
    expect(blocks[0].children).toBe('\n<Box a="2">\ninner\n</Box>\n<Box a="3" />\nafter\n');
  });

  it('skips fenced, indented and inline code, HTML comments and tags inside a paragraph line', () => {
    const source = ['```mdx', '<Chart a="1" />', '```', '', '    <Chart a="2" />', '', '`<Chart a="3" />`', '', '<!--', '<Chart a="4" />', '-->', '', 'Text <Chart a="5" /> inline.', '', '<Chart a="6" /> trailing text', '', '   <Chart a="7" />'].join('\n');
    expect(spans(source, ['Chart']).map(block => block.openTag)).toEqual(['<Chart a="7" />']);
  });

  it('finds only imported names', () => {
    const source = '<Chart />\n\n<Other />\n\n<Charts />\n';
    expect(spans(source, ['Chart']).map(block => block.name)).toEqual(['Chart']);
  });

  it('takes an imported Card, which shadows the built-in', () => {
    const source = '<Card title="x">\nbody\n</Card>\n';
    expect(spans(source, ['Card'])).toMatchObject([{ name: 'Card', openTag: '<Card title="x">', children: '\nbody\n' }]);
  });

  it('does not close the block at a close tag inside fenced code, a code span or an HTML comment of its children', () => {
    const fenced = '<T>\n```\n</T>\n```\n</T>\n\n# After heading\n';
    expect(spans(fenced, ['T'])).toMatchObject([{ source: '<T>\n```\n</T>\n```\n</T>', children: '\n```\n</T>\n```\n' }]);
    const span = '<T>\nUse `</T>` to close.\n</T>\n';
    expect(spans(span, ['T'])).toMatchObject([{ children: '\nUse `</T>` to close.\n' }]);
    const long = '<T>\nA ``code ` </T>`` span.\n</T>\n';
    expect(spans(long, ['T'])).toMatchObject([{ children: '\nA ``code ` </T>`` span.\n' }]);
    const comment = '<T>\n<!-- </T>\n-->\nkid\n</T>\n';
    expect(spans(comment, ['T'])).toMatchObject([{ children: '\n<!-- </T>\n-->\nkid\n' }]);
    const nested = '<T>\n```\n<T>\n```\n</T>\n';
    expect(spans(nested, ['T'])).toMatchObject([{ children: '\n```\n<T>\n```\n' }]);
    // A lone backtick opens no code span.
    expect(spans('<T>\na ` b\n</T>\n', ['T'])).toMatchObject([{ children: '\na ` b\n' }]);
  });

  it('skips comments inside braces of the open tag', () => {
    for (const source of ["<C a={/* don't */ 1} />\n", '<C a={/* } > */ 1} />\n', "<C b={2 // it's\n} />\n", '<C b={2 // } >\n} />\n']) expect(spans(source, ['C']), source).toMatchObject([{ openTag: source.trimEnd(), children: null }]);
  });

  it('leaves an unclosed tag alone', () => {
    expect(spans('<Box a="1">\nno end\n', ['Box'])).toEqual([]);
    expect(spans('<Chart a={1\n', ['Chart'])).toEqual([]);
  });
});
