import fs from 'node:fs';
import path from 'node:path';
import postcss, { type AtRule, type Rule } from 'postcss';
import { describe, expect, it } from 'vitest';

const root = postcss.parse(fs.readFileSync(path.resolve(__dirname, '../file-manager.css'), 'utf8'));

/** The at-rules around a rule, outermost first, as `@name params`. */
const context = (rule: Rule) => {
  const chain: string[] = [];
  for (let node = rule.parent; node && node.type !== 'root'; node = node.parent) if (node.type === 'atrule') chain.unshift(`@${(node as AtRule).name} ${(node as AtRule).params}`);
  return chain;
};
const rulesFor = (selector: string) => {
  const found: { context: string[]; decls: Record<string, string>; }[] = [];
  root.walkRules(rule => {
    if (!rule.selectors.includes(selector)) return;
    const decls: Record<string, string> = {};
    rule.walkDecls(decl => {
      decls[decl.prop] = decl.value;
    });
    found.push({ context: context(rule), decls });
  });
  return found;
};
const px = (value: string) => Number(/^(\d+)px$/.exec(value.trim())?.[1] ?? NaN);

// Boss review: in Settings → 檔案 at 1440×900 the settings nav, the folder tree, the list and a ~540px detail pane shared the row,
// leaving the list ~250px: names broke into 「eveni… / desk.…」 and the 「檔案或目錄名稱」 header wrapped.
describe('the file manager beside an open file', () => {
  it('sizes its columns by its own width, since Settings, the dialog and the note panel give it different room', () => {
    const manager = rulesFor(".file-manager:not([data-layout='panel'])");
    expect(manager.some(({ decls }) => /inline-size/.test(decls['container'] ?? decls['container-type'] ?? ''))).toBe(true);
  });

  it('keeps the list at least 360px wide and the detail pane at most 420px', () => {
    const grids = rulesFor('.file-content.has-selection').filter(({ decls }) => decls['grid-template-columns']);
    expect(grids).not.toHaveLength(0);
    for (const grid of grids) {
      expect(grid.context.some(at => at.startsWith('@container file-manager'))).toBe(true);
      const [list, detail] = grid.decls['grid-template-columns']!.match(/(?:minmax|clamp)\([^)]*\)|\S+/g)!;
      expect(px(/^minmax\(([^,]+),/.exec(list!)?.[1] ?? '')).toBeGreaterThanOrEqual(360);
      expect(px(/,\s*([^,)]+)\)$/.exec(detail!)?.[1] ?? '')).toBeLessThanOrEqual(420);
    }
  });

  it('folds the folder tree behind its toggle when the manager is narrower than 1100px', () => {
    const narrow = (selector: string) => rulesFor(selector).filter(({ context }) => context.some(at => at.startsWith('@container file-manager (max-width: 1099px)')));
    expect(narrow('.file-tree').some(({ decls }) => decls['display'] === 'none')).toBe(true);
    expect(narrow('.file-tree.is-open').some(({ decls }) => decls['display'] === 'block' && decls['position'] === 'absolute')).toBe(true);
    expect(narrow('.file-tree-toggle').some(({ decls }) => /inline-flex/.test(decls['display'] ?? ''))).toBe(true);
  });

  it('keeps names and the column headings on one line on wider screens, cutting only names too long for the column', () => {
    const desktop = (selector: string) => rulesFor(selector).filter(({ context }) => context.includes('@media (min-width: 701px)'));
    expect(desktop('.file-entry-name > span').some(({ decls }) => decls['white-space'] === 'nowrap')).toBe(true);
    expect(desktop('.file-list-columns > span').some(({ decls }) => decls['white-space'] === 'nowrap' && decls['text-overflow'] === 'ellipsis')).toBe(true);
  });
});
