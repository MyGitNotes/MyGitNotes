import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const css = fs.readFileSync(path.resolve(__dirname, 'compilations.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const motion = [...css.matchAll(/@media \(prefers-reduced-motion: no-preference\) \{(?:[^{}]|\{[^{}]*\})*\}/g)].map(match => match[0]).join('\n');
const still = css.replace(/@media \(prefers-reduced-motion: no-preference\) \{(?:[^{}]|\{[^{}]*\})*\}/g, '');
const rule = (selector: string) => [...still.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find(([, candidate]) => candidate!.trim() === selector)?.[2] ?? '';

describe('the 合輯 page’s sidebar', () => {
  it('takes the Notes page’s width, and none when collapsed', () => {
    expect(rule(".compilations-page[data-contents='column']")).toContain('grid-template-columns: var(--browse-sidebar-width) auto minmax(0, 1fr)');
    expect(rule(".compilations-page[data-contents='column'][data-collapsed]")).toContain('grid-template-columns: 0 auto minmax(0, 1fr)');
  });

  it('lays both stages in one cell and hides the other without dropping its box, which would lose its scroll', () => {
    expect(rule('.compilations-stage')).toMatch(/grid-area:\s*1 \/ 1/);
    const hidden = rule(".compilations-page[data-stage='contents'] [data-list-stage], .compilations-page[data-stage='list'] [data-contents-stage]");
    expect(hidden).toMatch(/visibility:\s*hidden/);
    expect(hidden).not.toMatch(/display:\s*none/);
  });

  it('slides only where motion is welcome', () => {
    expect(motion).toContain('animation: browse-stage-from-right 160ms');
    expect(motion).toContain('transition: grid-template-columns 160ms ease');
    expect(still).not.toMatch(/animation:|transition:/);
  });
});
