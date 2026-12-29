import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const css = fs.readFileSync(path.resolve(__dirname, '../workspace.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({ selector: selector!.trim(), body: body!.trim() }));
const rule = (selector: string) => rules.filter(candidate => candidate.selector === selector).map(candidate => candidate.body).join('; ');

// Owner (2026-11-29): 「分頁模式就不需要有頁 container」. The coordinator's review of b7619978: the note's card sat in a darker panel
// that a Focus pane does not have, ending in a band under the card.
describe("a paged book's ground", () => {
  it("is the Focus pane's: the body takes the editor's background, so nothing frames the note's card", () => {
    expect(rule(".compilation-book-view[data-reading='paged'] .compilation-book")).toMatch(/background:\s*var\(--color-bg\)/);
  });

  it("gives a note page no frame and the card the pane's width, the overview rail's room taken once by the body", () => {
    const page = rule('.compilation-book > .compilation-book-section[data-page]');
    expect(page).toMatch(/--overview-rail-space:\s*0px/);
    expect(page).toMatch(/max-width:\s*none/);
    expect(page).toMatch(/border:\s*0/);
    expect(page).toMatch(/background:\s*transparent/);
  });

  it('pins an opaque note row above the scrolling page and reserves its height for anchor jumps', () => {
    const head = rule('.compilation-book-page-head');
    expect(head).toMatch(/position:\s*sticky/);
    expect(head).toMatch(/top:\s*0/);
    expect(head).toMatch(/z-index:\s*[1-9]/);
    expect(head).toMatch(/background:\s*var\(--color-sidebar\)/);
    expect(rule(".compilation-book-view[data-reading='paged'] .compilation-book")).toMatch(/scroll-padding-top:\s*var\(--book-page-head-height/);
  });

  it("shows the note page's title row, never clipped out of sight", () => {
    expect(rule('.compilation-book-page-head')).toMatch(/display:\s*flex/);
    // The title is the Focus row's: its type, not a book heading's.
    const title = rule('.compilation-book-page-head > .compilation-book-heading');
    expect(title).toMatch(/font-family:\s*inherit/);
    expect(title).toMatch(/font-size:\s*14px/);
    expect(css).not.toMatch(/compilation-book-page-title/);
  });
});

// `sr-only` takes a title out of the flow. Placed by a box outside the scrolling page it does not scroll with it, and a jump to it, which
// measures where it stands, lands anywhere.
describe('a title that is not drawn', () => {
  it('is placed by its own row, in a book and on a card', () => {
    for (const selector of ['.compilation-book-heading-row', '.screen-card-header']) expect(rule(selector)).toMatch(/position:\s*relative/);
  });
});
