import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const css = fs.readFileSync(path.resolve(__dirname, '../workspace.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({ selector: selector!.trim(), body: body!.trim() }));
/** Every declaration of the rules whose selector names the editor of a Book section or card. */
const inline = rules.filter(rule => rule.selector.includes('[data-live-markdown][data-continuous]'));
const declarations = (property: RegExp) => inline.flatMap(rule => rule.body.split(';').map(declaration => declaration.trim()).filter(declaration => property.test(declaration)).map(declaration => `${rule.selector} { ${declaration} }`));

// Owner report (0.51.0): with line numbers on, a Book section's gutter started at 18 beside the line after its heading, and its numbers
// drifted off wrapped lines and list items. The gutter's numbers take their line box from the Focus editor's type (the note font size at a
// 1.8 line height, a heading's size, top padding and 1.4 line height); a section whose text was set in other type put each number beside
// another place than its line. The section's editor is the Focus pane's editor: it keeps that type, and only its frame differs.
describe("a Book section's editor", () => {
  it("keeps the Focus editor's type, which the line numbers are drawn for", () => {
    expect(inline.length).toBeGreaterThan(0);
    expect(declarations(/^(font-size|line-height|font)\s*:/)).toEqual([]);
  });

  it("keeps a line's top and bottom padding, which a heading's number sits beside", () => {
    expect(declarations(/^padding(-top|-bottom|-block(-start|-end)?)?\s*:/).filter(declaration => declaration.includes('.cm-line'))).toEqual([]);
  });
});
