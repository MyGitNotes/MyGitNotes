import { describe, expect, it } from 'vitest';
import { noteFrontmatterSpan } from '../src/frontmatter.js';
import { rebaseNoteText } from '../src/live-note-merge.js';

const [T0, T1, T2] = ['2026-11-01T08:00:00.000Z', '2026-11-02T08:00:00.000Z', '2026-11-03T08:00:00.000Z'];
const note = (yaml: string, body = 'one\n\ntwo\n') => `---\n${yaml}\n---\n\n${body}`;

describe('rebaseNoteText', () => {
  it('takes the later stamp of the two sides, whichever it is, where the live note has it and as it is quoted there', () => {
    const base = note(`title: A\n# saved\nupdated: '${T0}' # by the app\n# sorted\ntags: [x]`);
    const live = (at: string, body: string) => note(`title: A\n# saved\nupdated: '${at}' # by the app\n# sorted\ntags: [x]`, body);
    const sent = (at: string, body: string) => note(`title: A\nupdated: "${at}"\ntags:\n  - x`, body);
    expect(rebaseNoteText(base, live(T1, 'ONE\n\ntwo\n'), base.replace(T0, T2).replace('two', 'TWO'))).toBe(live(T2, 'ONE\n\nTWO\n'));
    expect(rebaseNoteText(base, live(T2, 'ONE\n\ntwo\n'), base.replace(T0, T1).replace('two', 'TWO'))).toBe(live(T2, 'ONE\n\nTWO\n'));
    // A save renders the whole block anew.
    expect(rebaseNoteText(base, sent(T1, 'ONE\n\ntwo\n'), sent(T2, 'one\n\nTWO\n'))).toBe(sent(T2, 'ONE\n\nTWO\n'));
    expect(rebaseNoteText(note('title: A'), note(`title: A\nupdated: someday`), note(`title: A\nupdated: "${T1}"`, 'one\n\nTWO\n'))).toBe(note(`title: A\nupdated: "${T1}"`, 'one\n\nTWO\n'));
  });

  it('leaves the live note as it is where the text brings nothing but its stamp', () => {
    const live = note(`title: B\nupdated: ${T1}`);
    for (const base of [note('title: A'), note(`title: A\nupdated: ${T0}`)]) expect(rebaseNoteText(base, live, note(`title: A\nupdated: "${T2}"`))).toBe(live);
    expect(rebaseNoteText('one\n', 'one\n', `---\nupdated: "${T2}"\n---\n\none\n`)).toBe('one\n');
    expect(rebaseNoteText('---\n---\none\n', '---\n---\none\n', `---\nupdated: "${T2}"\n---\none\n`)).toBe('---\n---\none\n');
  });

  it('gives a note without a block the one of the stamp alone, and merges the keys two sides added beside it', () => {
    const only = (at: string, body: string) => `---\nupdated: "${at}"\n---\n\n${body}`;
    expect(rebaseNoteText('one\n\ntwo\n', only(T1, 'ONE\n\ntwo\n'), only(T2, 'one\n\nTWO\n'))).toBe(only(T2, 'ONE\n\nTWO\n'));
    expect(rebaseNoteText('one\n', 'one\nmore\n', only(T1, 'ONE\n'))).toBe(only(T1, 'ONE\nmore\n'));
    expect(rebaseNoteText('---\nrule, not a block\n', only(T1, '---\nrule, not a block\nmore\n'), only(T2, '---\nRULE, not a block\n'))).toBe(only(T2, '---\nRULE, not a block\nmore\n'));
    expect(rebaseNoteText(note('title: A'), note(`title: A\nupdated: "${T1}"`), note(`title: A\ntags: [x]\nupdated: "${T2}"`))).toBe(note(`title: A\ntags: [x]\nupdated: "${T2}"`));
  });

  it('is a conflict, and no note whose frontmatter cannot be read or has a key twice, of three that can be read', () => {
    expect(rebaseNoteText(note('title: A'), note('title: A\nstatus: inbox'), note('title: A\nstatus: done'))).toBeNull();
    expect(rebaseNoteText(note('a: {b: 1}'), note('a: {b: 1, c: 1}'), note('a: {b: 1, c: 2}'))).toBeNull();
    expect(rebaseNoteText(note('x: &a 1\ny: 1'), note('x: 1\ny: 1'), note('x: &a 1\ny: *a'))).toBeNull();
    expect(rebaseNoteText('one\n', note('title: A', 'one\n'), note('tags: [x]', 'one\n'))).toBeNull();
    // One that could not be read before is merged as text, as it was.
    expect(rebaseNoteText(note('title: A\ntitle: B'), note('title: A\ntitle: B\nc: 1'), note('title: A2\ntitle: B'))).toBe(note('title: A2\ntitle: B\nc: 1'));
    expect(rebaseNoteText(note('title: A'), '---\ntitle: A\none\n\ntwo\n', note('title: A', 'one\n\nTWO\n'))).toBe('---\ntitle: A\none\n\nTWO\n');
  });

  // P5R3-F001, P5R3-F002, P5R3-F004
  it('merges as text what the app cannot read as frontmatter, so a repair of its `updated` line and what stands between two rules stay', () => {
    const broken = note(`title: A\nupdated: "${T1}`), twice = note(`title: A\nupdated: "${T0}"${T1}"`), fixed = note(`title: A\nupdated: "${T1}"`);
    for (const base of [broken, twice]) {
      expect(rebaseNoteText(base, base, fixed)).toBe(fixed);
      expect(rebaseNoteText(base, `${base}more\n`, fixed)).toBe(`${fixed}more\n`);
      expect(rebaseNoteText(base, base, note('title: A'))).toBe(note('title: A'));
    }
    const ruled = '---\nFirst.\nupdated: in May\n---\nSecond.\n';
    expect(rebaseNoteText(ruled, `${ruled}more\n`, ruled.replace('May', 'June'))).toBe(`${ruled.replace('May', 'June')}more\n`);
    // One side closes what was a lone rule.
    const rule = '---\nFirst.\n\nSecond.\n', stamp = `---\nupdated: "${T1}"\n---\n\n`;
    expect(rebaseNoteText(rule, `${rule}\n---\nThird.\n`, `${stamp}${rule.replace('First', 'FIRST')}`)).toBe(`${stamp}${rule.replace('First', 'FIRST')}\n---\nThird.\n`);
    expect(rebaseNoteText(rule, `${rule}\n---\nThird.\n`, rule.replace('First', 'FIRST'), { written: true })).toBe(`${rule.replace('First', 'FIRST')}\n---\nThird.\n`);
    const dated = '---\n**Date**: Monday\n\none\n', only = (at: string, body: string) => `---\nupdated: "${at}"\n---\n\n${body}`;
    expect(rebaseNoteText(dated, only(T1, dated.replace('Monday', 'Tuesday')), only(T2, dated.replace('one', 'ONE')))).toBe(only(T2, '---\n**Date**: Tuesday\n\nONE\n'));
  });

  it('takes the `updated` of a text written in the note itself as the edit it is', () => {
    const base = note(`title: A\nupdated: ${T1}`), written = { written: true };
    expect(rebaseNoteText(base, base, base.replace(T1, T0), written)).toBe(base.replace(T1, T0));
    expect(rebaseNoteText(base, `${base}more\n`, base.replace(T1, T0), written)).toBe(`${base.replace(T1, T0)}more\n`);
    expect(rebaseNoteText(base, `${base}more\n`, note('title: A'), written)).toBe(`${note('title: A')}more\n`);
    // Both changed it: the later one.
    expect(rebaseNoteText(base, base.replace(T1, T2), `${base.replace(T1, T0)}more\n`, written)).toBe(`${base.replace(T1, T2)}more\n`);
  });

  it('merges a note of 5 MiB in seconds, whatever its frontmatter holds', { timeout: 120_000 }, () => {
    const size = 5 * 1024 * 1024, line = 'a line of a long note\n', long = line.repeat(Math.floor(size / line.length));
    const keys = Array.from({ length: 300_000 }, (_, index) => `key${index}: value`).join('\n');
    const timed = (run: () => unknown) => {
      const started = performance.now();
      run();
      return performance.now() - started;
    };
    const stamped = (at: string, body: string) => note(`title: A\nupdated: "${at}"`, body);
    expect(timed(() => expect(rebaseNoteText(stamped(T0, long), stamped(T1, `first\n${long}`), stamped(T2, `${long}last\n`))).toBe(stamped(T2, `first\n${long}last\n`)))).toBeLessThan(10_000);
    expect(timed(() => expect(noteFrontmatterSpan(rebaseNoteText(note('k: 1'), note('k: 1\na: 1'), note('b: 1\nk: 1'))!)).toMatchObject({ metadata: { a: 1, b: 1 } }))).toBeLessThan(10_000);
    expect(timed(() => expect(rebaseNoteText(note(keys), note(`${keys}\na: 1`), note(`b: 1\n${keys}`))).toBe(note(`b: 1\n${keys}\na: 1`)))).toBeLessThan(40_000);
    for (const odd of ['---\n'.repeat(size / 4), `---\n${' '.repeat(size)}`, `---\nx${' '.repeat(size)}`, `---\n${'-'.repeat(size)}`]) expect(timed(() => rebaseNoteText(odd, `${odd}a`, `b${odd}`)), odd.slice(0, 12)).toBeLessThan(10_000);
  });
});
