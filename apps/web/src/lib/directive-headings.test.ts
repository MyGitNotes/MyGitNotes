// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { noteChangeFacts } from './commit-summary.js';
import { renderNote } from './markdown.js';
import { fragmentOffset, noteSection, parseMarkdownOutline } from './note-navigation.js';
import { headingAt } from './pi-agent/starters.js';
import type { NoteItem } from './types.js';

const block = (name: string, attrs: string, body = 'Text.') => `:::${name}${attrs}\n${body}\n:::`;

function rendered(content: string): HTMLElement {
  const root = document.createElement('div');
  root.innerHTML = renderNote(content, 'notes/a.md');
  return root;
}
const headings = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6')].map(element => [element.tagName, element.textContent, element.dataset.headingSlug]);

describe('a directive title written as a heading, in the rendered note', () => {
  it('is a heading of its level with the slug of any heading, in every block that draws its title', () => {
    const content = [block('info', '{title="## Info"}'), block('sidebar', '{title="### Utility"}'), block('optional', '{title="#### More"}'), block('comment', '{title="### Aside"}'), block('definition', '{label="Def 1" title="### Utility"}'), block('theorem', '{title="##### Other block"}')].join('\n\n');
    expect(headings(rendered(content))).toEqual([['H2', 'Info', 'info'], ['H3', 'Utility', 'utility'], ['H4', 'More', 'more'], ['H3', 'Aside', 'aside'], ['H3', 'Utility', 'utility'], ['H5', 'Other block', 'other-block']]);
  });

  it('keeps the classes of the title and leaves the definition label out of the heading', () => {
    const root = rendered(`${block('sidebar', '{title="### Utility"}')}\n\n${block('optional', '{title="### More"}')}\n\n${block('definition', '{label="Def 1" title="### Term"}')}`);
    expect(root.querySelector('h3.directive-title')?.textContent).toBe('Utility');
    expect(root.querySelector('summary.optional-summary > h3')?.textContent).toBe('More');
    expect(root.querySelector('.definition-head > h3.definition-title')?.textContent).toBe('Term');
    expect(root.querySelector('.definition-head > .definition-label')?.textContent).toBe('Def 1');
  });

  it('reads inline Markdown and math as other headings do', () => {
    const root = rendered(block('sidebar', '{title="### The **bold** `code` of $x^2$"}'));
    const heading = root.querySelector('h3')!;
    expect(heading.querySelector('strong')?.textContent).toBe('bold');
    expect(heading.querySelector('code')?.textContent).toBe('code');
    expect(heading.querySelector('.note-math')?.getAttribute('aria-label')).toBe('x^2');
  });

  it('leaves a title without # marks, and a title no block reads as one, as they are', () => {
    const root = rendered(`${block('sidebar', '{title="Utility"}')}\n\n${block('definition', '{label="Def 1" title="Term"}')}\n\n${block('handout', '{title="### Letter"}')}\n\n\`\`\`\n${block('info', '{title="### In code"}')}\n\`\`\``);
    expect(headings(root).map(([tag, text]) => [tag, text])).toEqual([['H4', '### Letter']]);
    expect(root.querySelector('p.directive-title')?.textContent).toBe('Utility');
    expect(root.querySelector('p.definition-head > span.definition-title')?.textContent).toBe('Term');
  });
});

const note = ['# Top', '', block('sidebar', '{title="### **Utility**"}', 'Inside.\n\n#### Deeper'), '', 'After the block.', '', '```md', block('info', '{title="## In code"}'), '```', '', '::::definition{label="Def" title="## Outer"}', block('info', '{title="### Utility"}'), '::::', '', block('sidebar', '{title="Label only"}'), '', block('handout', '{title="## Letter"}'), '', '## End', '', ':::info{title="## Never closed"}', 'tail'].join('\n');

describe('a directive title written as a heading, in the outline and the lists built from headings', () => {
  it('lists it in document order at its level, and nothing for a label, code, an unclosed block or a printed title', () => {
    expect(parseMarkdownOutline(note).map(({ depth, label, line }) => [depth, label, note.split('\n')[line - 1]])).toEqual([[1, 'Top', '# Top'], [3, 'Utility', ':::sidebar{title="### **Utility**"}'], [4, 'Deeper', '#### Deeper'], [2, 'Outer', '::::definition{label="Def" title="## Outer"}'], [3, 'Utility', ':::info{title="### Utility"}'], [2, 'End', '## End']]);
  });

  it('is where a #fragment link of its slug goes', () => {
    expect(fragmentOffset(note, 'utility')).toBe(note.indexOf(':::sidebar{title="### **Utility**"}'));
    expect(fragmentOffset(note, 'outer')).toBe(note.indexOf('::::definition'));
  });

  it('is the section a heading anchor shows, with its block whole', () => {
    expect(noteSection(note, 'Outer')).toEqual({ heading: 'Outer', depth: 2, titled: true, body: note.slice(note.indexOf('::::definition'), note.indexOf('## End')).trim() });
    // A heading of the same level inside the block does not cut the block open.
    const nested = `${block('info', '{title="### A"}', 'one\n\n### B\n\ntwo')}\n\nafter`;
    expect(noteSection(nested, 'A')?.body).toBe(block('info', '{title="### A"}', 'one\n\n### B\n\ntwo'));
    // The first body line of a block is no setext underline.
    expect(noteSection(block('info', '{title="### Ruled"}', '---\n\nx'), 'ruled')?.body).toBe(block('info', '{title="### Ruled"}', '---\n\nx'));
  });

  it('names the section the caret is in', () => {
    expect(headingAt(note, note.indexOf('Inside.'))).toBe('Utility');
    expect(headingAt(note, note.indexOf('After the block'))).toBe('Deeper');
  });

  it('counts as a section added or removed in a commit summary', () => {
    const item = (content: string): NoteItem => ({ id: 'n', path: 'notes/a.md', notebookId: 'a', title: 'A', tags: [], metadata: {}, content });
    const facts = noteChangeFacts(item(`## Kept\n\n${block('info', '{title="### New"}')}`), item(`## Kept\n\n${block('info', '{title="### Old"}')}`));
    expect(facts.sectionsAdded).toEqual(['New']);
    expect(facts.sectionsRemoved).toEqual(['Old']);
  });
});
