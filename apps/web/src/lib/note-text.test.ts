import { afterEach, expect, it, vi } from 'vitest';
import { noteTextAt, sameNoteText } from './note-text.js';

afterEach(() => vi.unstubAllGlobals());

it('reads a note as a commit holds it, and refuses one too large to show', async () => {
  const answers = [{ blob: 'b', content: '---\ntitle: A\n---\n\nBody\n' }, { blob: 'b', notice: 'too-large' }];
  const fetched = vi.fn(async (_url: string) => Response.json(answers.shift()));
  vi.stubGlobal('fetch', fetched);
  const ref = { notebookId: 'notes~a', path: 'notes/a.md' }, commit = 'a'.repeat(40);
  expect(await noteTextAt(ref, commit)).toMatchObject({ content: 'Body\n', metadata: { title: 'A' } });
  expect(fetched.mock.calls[0]![0]).toContain(`commit=${commit}`);
  await expect(noteTextAt(ref, commit)).rejects.toThrow('cannot be shown');
});

it('takes no notice of the times a save stamps, nor of blank ends', () => {
  const text = { content: 'Body\n', metadata: { title: 'A', updated: '1' } };
  expect(sameNoteText(text, { content: '\nBody', metadata: { title: 'A', updated: '2', created: '0' } })).toBe(true);
  expect(sameNoteText(text, { content: 'Body!', metadata: { title: 'A' } })).toBe(false);
  expect(sameNoteText(text, { content: 'Body', metadata: { title: 'A', publish: 'a' } })).toBe(false);
});
