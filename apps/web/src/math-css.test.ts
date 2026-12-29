import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import katex from 'katex';
import { describe, expect, it } from 'vitest';

const read = (file: string) => fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const css = read(path.resolve(__dirname, 'math.css'));
const katexCss = read(createRequire(import.meta.url).resolve('katex/dist/katex.css'));
const declarations = (selector: string) => [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter(([, name]) => name.trim() === selector).map(match => match[2]).join(';');

/** KaTeX hangs a formula's number at the right edge, and a table it lays out there (`.vlist-t2`) ends 2px past its own box. */
describe('display math with a \\tag', () => {
  it('is drawn by KaTeX with the 2px overhang at the right edge', () => {
    const html = katex.renderToString('\\begin{align} a&=b \\tag{1} \\end{align}', { displayMode: true, output: 'html' });
    expect(html).toContain('<span class="katex-tag"><span class="vlist-t vlist-t2">');
    expect(katexCss).toMatch(/\.katex \.vlist-t2\s*\{\s*margin-right:\s*-2px/);
  });

  it('gives the overhang room inside the box that scrolls, which still scrolls a formula that is too wide', () => {
    const rule = declarations('.note-math .katex-display');
    expect(rule).toMatch(/padding-inline:\s*2px/);
    expect(rule).toMatch(/overflow-x:\s*auto/);
  });
});
