// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { noteSummary } from './compilation-content.js';
import { directiveContainers, directiveHeadings } from './directives.js';
import { renderNote } from './markdown.js';
import { noteSection } from './note-navigation.js';

const lines = (...parts: string[]) => parts.join('\n');
const titled = (title: string, text: string) => lines(`:::sidebar{title="## ${title}"}`, text, ':::');

/** The section `anchor` names, which must draw without a raw fence: a container cut open shows its `:::` lines. */
function section(note: string, anchor: string): string {
  const body = noteSection(note, anchor)!.body;
  const drawn = document.createElement('div');
  drawn.innerHTML = renderNote(body, 'notes/a.md');
  expect(drawn.textContent).not.toContain(':::');
  return body;
}
/** `note` from the first `from` to the first `to` after it, or its end. */
const part = (note: string, from: string, to?: string) => note.slice(note.indexOf(from), to === undefined ? note.length : note.indexOf(to)).trim();

describe('a section of an ordinary heading, past a block title nested in a container', () => {
  it('holds the container whole and what follows it, as before the title was a heading', () => {
    const grid = lines('## Methods', '', 'Intro.', '', ':::::grid{cols="2"}', '::::cell', 'Left text.', '', titled('Utility', 'vv'), '::::', '::::cell', 'Right text.', '::::', ':::::', '', 'After.', '', '## End', 'b');
    expect(section(grid, 'Methods')).toBe(part(grid, 'Intro.', '## End'));
    const info = lines('## M', '', '::::info', 'lead', '', titled('U', 'uu'), '', 'tail', '::::', '', 'after', '', '## End');
    expect(section(info, 'M')).toBe(part(info, '::::info', '## End'));
    const deep = lines('## M', '', '::::::grid', ':::::cell', '::::info', titled('U', 'uu'), '', titled('V', 'vv'), '::::', ':::::', '::::::', '', 'after', '', '## End');
    expect(section(deep, 'M')).toBe(part(deep, '::::::grid', '## End'));
  });
});

describe('a section of a block title', () => {
  const cells = lines('## A', '', 'intro', '', ':::::grid{cols="2"}', '::::cell', 'left', titled('V', 'vv'), '::::', '::::cell', titled('W', 'ww'), '::::', ':::::', '', 'after', '', '## B', 'b');

  it('stops before the closing line of the container that holds it, with no neighbour’s text', () => {
    expect(section(cells, 'V')).toBe(titled('V', 'vv'));
    expect(section(cells, 'W')).toBe(titled('W', 'ww'));
    const info = lines('## A', '', '::::info', 'lead', '', ':::definition{title="### U"}', 'uu', ':::', '', 'tail of outer', '::::', '', '## B');
    expect(section(info, 'U')).toBe(lines(':::definition{title="### U"}', 'uu', ':::', '', 'tail of outer'));
    // A closing line may carry the container's last words.
    const trailing = lines('::::info', titled('U', 'uu'), 'last words ::::', '', 'after');
    expect(noteSection(trailing, 'U')!.body).toBe(lines(titled('U', 'uu'), 'last words'));
  });

  it('ends at the next title of its level in the same container', () => {
    const pair = lines('::::info', titled('V', 'vv'), '', 'between', '', titled('W', 'ww'), '::::');
    expect(section(pair, 'V')).toBe(lines(titled('V', 'vv'), '', 'between'));
  });

  it('holds a later container whole, whatever heading of its level that one holds', () => {
    const then = lines(titled('U', 'uu'), '', 'text', '', ':::::grid', '::::cell', 'lead', titled('V', 'vv'), '::::', ':::::', '', 'after', '', '## End');
    expect(section(then, 'U')).toBe(part(then, ':::sidebar{title="## U"}', '## End'));
    const ordinary = lines(titled('U', 'uu'), '', ':::info', 'lead', '## Y', 'yy', ':::', '', '## End');
    expect(section(ordinary, 'U')).toBe(part(ordinary, ':::sidebar', '## End'));
  });

  it('keeps a titled block that holds titles whole', () => {
    const outer = lines('::::definition{title="## P"}', 'pp', '', titled('Q', 'qq'), '', 'rest P', '::::', '', 'after');
    expect(section(outer, 'P')).toBe(part(outer, '::::definition', 'after'));
    expect(section(outer, 'Q')).toBe(lines(titled('Q', 'qq'), '', 'rest P'));
  });
});

describe('an ordinary heading inside a block', () => {
  it('bounds and is bounded as before', () => {
    const note = lines('## A', 'a', '', ':::info', 'lead', '### X', 'xx', '## Y', 'yy', ':::', '', 'after');
    expect(noteSection(note, 'A')!.body).toBe(lines('a', '', ':::info', 'lead', '### X', 'xx'));
    expect(noteSection(note, 'Y')!.body).toBe(lines('yy', ':::', '', 'after'));
  });
});

describe('the words a thumbnail card shows of a section', () => {
  it('leaves the fence lines of containers out', () => {
    expect(noteSummary(noteSection(titled('Utility', 'Defined here.'), 'Utility')!.body)).toBe('Defined here.');
    expect(noteSummary(lines('::::grid{cols="2"}', ':::cell', 'Left.', ':::', '> :::info', '> Quoted.', '> :::', 'last words ::::'))).toBe('Left. Quoted. last words');
    // Code shows as written.
    expect(noteSummary(lines('```', ':::info', '```'))).toContain(':::info');
    expect(noteSummary(lines('x', '', '    :::info', '    code', '    :::', '', 'y'))).toBe('x :::info code ::: y');
  });
});

describe('reading a note’s blocks', () => {
  it('answers the same note from the last read, with or without containers', () => {
    for (const note of [titled('U', 'uu'), '## Plain\n\ntext']) {
      expect(directiveHeadings(note)).toBe(directiveHeadings(note));
      expect(directiveContainers(note)).toBe(directiveContainers(note));
    }
    expect(directiveHeadings(titled('Other', 'x')).map(heading => heading.title)).toEqual(['Other']);
  });
});
