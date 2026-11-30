import { expect, it } from 'vitest';
import { isListedNamedFocus } from './board/listing.js';
import { stagedNoteFields } from './staged-note.js';
import type { NoteItem } from './types.js';

const broken = '---\ntitle: C\nstatus: draft\n----\n# C\n';
const original: NoteItem = { id: 'notes/c.md', path: 'notes/c.md', notebookId: 'life', title: 'C', tags: [], metadata: {}, content: broken, frontmatterInvalid: true };

it('derives the unreadable mark of a staged note from its staged text, not from the note it was copied from', () => {
  const fixed = stagedNoteFields({ ...original, metadata: { status: 'done' }, content: '# C\n' });
  expect(fixed).toMatchObject({ status: 'done' });
  expect(fixed).not.toHaveProperty('frontmatterInvalid');
  expect(stagedNoteFields({ ...original })).toMatchObject({ frontmatterInvalid: true, status: undefined });
  const { frontmatterInvalid: _, ...readable } = original;
  expect(stagedNoteFields({ ...readable, content: broken })).toMatchObject({ frontmatterInvalid: true });
});

// Spec 2026-11-29-focus-compilation, release C online: a compilation draft lists as its committed file would, so a hosted
// 命名, 重新命名, 轉成合輯 or 轉成 Focus keeps the file on its page (the Focus menu, or the 合輯 page) before the commit.
const compilation = (arrangement: string, metadata: Record<string, unknown>): NoteItem => ({ id: 'notes/f.compilation.yml', path: 'notes/f.compilation.yml', notebookId: 'life', title: 'F', tags: [], metadata, content: `version: 1\nid: f1\ntitle: Desk\narrangement: ${arrangement}\nitems:\n  - { id: n1, kind: note, path: notes/a.md }\nfocus:\n  root: { kind: pane, id: p1, tabs: [{ item: n1 }] }\n` });

it('gives a compilation draft the listing fields its text names, as a committed file lists them', () => {
  const named = stagedNoteFields(compilation('focus', { title: 'Desk', tags: ['work'] }));
  expect(named.metadata).toMatchObject({ id: 'f1', title: 'Desk', arrangement: 'focus', itemCount: 1, tags: ['work'] });
  expect(isListedNamedFocus(named.metadata)).toBe(true);
  expect(named).toMatchObject({ title: 'Desk', tags: ['work'] });
  // 轉成合輯 rewrites only the arrangement: the draft then lists on the 合輯 page, whatever the metadata it was saved with said.
  const book = stagedNoteFields(compilation('book', { title: 'Desk', tags: [], arrangement: 'focus' }));
  expect(book.metadata).toMatchObject({ arrangement: 'book' });
  expect(isListedNamedFocus(book.metadata)).toBe(false);
  // The tags and status the save names are the ones the commit writes.
  const drafted = stagedNoteFields(compilation('focus', { title: 'Desk', tags: [], status: 'draft' })).metadata;
  expect(drafted).toMatchObject({ status: 'draft' });
  // Review R-C005: no tags are left out, as the committed file's fields leave them out, so a draft back at its base equals it.
  expect(drafted).not.toHaveProperty('tags');
});
