import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const css = fs.readFileSync(path.resolve(__dirname, '../workspace.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({ selector: selector!.trim(), body: body!.trim() }));
const rule = (selector: string) => rules.filter(candidate => candidate.selector === selector).map(candidate => candidate.body).join('; ');

// Owner (0.51.0): 「editor toolbar 的 close btn 靠右對齊」; owner (0.62.2): the header's two half-empty rows waste space, so they are one.
describe('the compilation header row', () => {
  it("is one line, the title first and its properties with the pane's ✕ at the right end; a narrow one wraps the toolbar under the title", () => {
    expect(rule('.screen-lane-heading')).toMatch(/flex:\s*1 1 100%/);
    expect(rule('.screen-lane-heading')).toMatch(/flex-wrap:\s*wrap/);
    expect(rule('.screen-lane-properties')).toMatch(/margin-left:\s*auto/);
    expect(rules.some(candidate => candidate.selector.includes('.screen-lane-actions'))).toBe(false);
  });
});
