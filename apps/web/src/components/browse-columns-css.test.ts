import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const css = fs.readFileSync(path.resolve(__dirname, 'browse-columns.css'), 'utf8');
const split = fs.readFileSync(path.resolve(__dirname, 'kanban-focus-split.css'), 'utf8');
const rules = [...(css + split).matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({ selector: selector!.replace(/\/\*[\s\S]*?\*\//g, '').trim(), body: body!.trim() }));
const rule = (selector: string) => rules.find(candidate => candidate.selector === selector)?.body ?? '';
/** What the stylesheet says only where motion is welcome. */
const motion = [...css.matchAll(/@media \(prefers-reduced-motion: no-preference\) \{((?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*)\}/g)].map(match => match[1]).join('\n');

describe('the one sidebar', () => {
  it('is 296px wide in both stages, and nothing wide when collapsed', () => {
    expect(rule('.browse-columns')).toContain('--browse-sidebar-width: 296px');
    expect(rule('.browse-columns')).toContain('grid-template-columns: var(--browse-sidebar-width) minmax(0, 1fr)');
    expect(rule('.browse-columns[data-collapsed]')).toContain('grid-template-columns: 0 minmax(0, 1fr)');
  });

  it('sets the folders and the note list in the same cell, under the search', () => {
    expect(rule('.browse-column-sidebar')).toMatch(/grid-column:\s*1;\s*grid-row:\s*1 \/ -1/);
    expect(rule(".browse-columns[data-list='sidebar'] .kanban-focus-split > .browse-column-list")).toMatch(/grid-column:\s*1;\s*grid-row:\s*2/);
    expect(rule(".browse-columns[data-list='main'] .kanban-focus-split:not([data-board]) > .browse-column-list")).toMatch(/grid-column:\s*2;\s*grid-row:\s*1 \/ -1/);
  });

  it('keeps one background and one right border for both stages', () => {
    const surface = /background:\s*var\(--color-surface\)/, border = /border-right:\s*1px solid var\(--workspace-divider\)/;
    for (const selector of ['.browse-column-sidebar', ".browse-columns[data-list='sidebar'] .kanban-focus-split > .browse-column-list"]) {
      expect(rule(selector)).toMatch(surface);
      expect(rule(selector)).toMatch(border);
    }
    expect(css).not.toContain('--workspace-rail');
  });

  it('hides the stage that does not show without dropping its box, which would lose the list its scroll', () => {
    const list = rule(".browse-columns[data-list='sidebar'][data-stage='folders'] .browse-column-list:not([data-peek])");
    expect(list).toMatch(/visibility:\s*hidden/);
    expect(list).not.toMatch(/display:\s*none/);
    expect(rule(".browse-columns[data-stage='notes'] .browse-stage-folders")).toMatch(/visibility:\s*hidden/);
  });

  it('keeps a dragged row drawn but out of the way while its drag shows the folders', () => {
    expect(rule('.browse-column-list[data-peek]')).toMatch(/opacity:\s*0;\s*pointer-events:\s*none/);
  });

  it('slides the stages and the collapse only where motion is welcome', () => {
    expect(motion).toContain('animation: browse-stage-from-right 160ms');
    expect(motion).toContain('animation: browse-stage-to-left 160ms');
    expect(motion).toContain('transition: grid-template-columns 160ms ease');
    const outside = css.replace(/@media \(prefers-reduced-motion: no-preference\) \{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\}/g, '');
    expect(outside).not.toMatch(/animation:\s*browse-stage|transition:\s*grid-template-columns/);
  });
});

describe('the board beside the Focus', () => {
  it('takes the space beside the sidebar at full height, with zero width reserved for an absent Focus', () => {
    const board = rule('.kanban-focus-split[data-board]');
    expect(board).toMatch(/grid-column:\s*2;\s*grid-row:\s*1 \/ -1/);
    expect(board).toContain('grid-template-columns: minmax(0, 100fr) 0px minmax(0, 0fr)');
    expect(board).toContain('grid-template-rows: minmax(0, 1fr)');
    expect(rule('.kanban-focus-split[data-split]')).toContain('grid-template-columns: minmax(0, var(--kanban-board-share)) 8px minmax(0, var(--kanban-focus-share))');
    expect(rule('.kanban-focus-split[data-board] > .browse-column-note')).toMatch(/grid-column:\s*3/);
    expect(rule('.kanban-focus-divider')).toMatch(/cursor:\s*col-resize/);
    expect(rule('.browse-column[hidden]')).toMatch(/display:\s*none/);
  });

  it('keeps the count beside the notebook in the main header but hides it in the narrow board toolbar', () => {
    const narrow = '.kanban-focus-split:not([data-board])';
    expect(rule(`${narrow} .browse-list-count`)).toMatch(/margin-right:\s*auto/);
    expect(rule(`${narrow} .browse-list-count`)).not.toMatch(/display:\s*none/);
  });

  it('lets a lone notebook use the whole path and shrinks folders before the notebook', () => {
    expect(rule('.kanban-focus-split:not([data-board]) .browse-list-path > span:only-child')).toMatch(/max-width:\s*100%/);
    expect(rule('.browse-list-path > span:first-child')).toMatch(/flex:\s*0 0 auto;\s*max-width:\s*60%/);
    expect(rule('.browse-list-path > .browse-list-segment')).toMatch(/flex:\s*0 100 auto/);
  });
});
