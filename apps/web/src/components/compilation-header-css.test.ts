import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const css = fs.readFileSync(path.resolve(__dirname, '../workspace.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({ selector: selector!.trim(), body: body!.trim() }));
const rule = (selector: string) => rules.filter(candidate => candidate.selector === selector).map(candidate => candidate.body).join('; ');

// Owner (0.51.0): 「editor toolbar 的 close btn 靠右對齊」. In a lone Focus pane the compilation header ends with the pane's menu and its ✕,
// as the note toolbar does; once the header wrapped its actions under the title they sat left, the ✕ in the middle of the row.
describe("the compilation header's actions", () => {
  it('take the rest of their row and end at its right edge, so the last of them, the ✕, sits flush right as in the note toolbar', () => {
    const actions = rule('.screen-lane-actions');
    expect(actions).toMatch(/flex:\s*1 1 auto/);
    expect(actions).toMatch(/justify-content:\s*flex-end/);
  });
});

// Spec slice 4 and the owner's frames A1/B1: the title row holds the compilation's own properties, the second row only the note toolbar.
describe('the compilation header rows', () => {
  it('gives the title row the whole first line, its properties at its right end', () => {
    expect(rule('.screen-lane-heading')).toMatch(/flex:\s*1 1 100%/);
    expect(rule('.screen-lane-properties')).toMatch(/margin-left:\s*auto/);
  });

  it('starts the note toolbar at the left edge of the second row, as in a Focus pane, leaving only the ✕ at the right', () => {
    expect(rule('.screen-lane-header .screen-lane-actions > .focus-pane-note-actions:not(:empty)')).toMatch(/margin-right:\s*auto/);
  });
});
