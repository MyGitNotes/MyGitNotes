// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';

const renderNote = vi.hoisted(() => vi.fn((content: string, path: string) => `<p>${content}@${path}</p>`));
vi.mock('./markdown.js', () => ({ renderNote }));

const { RENDERED_NOTE_LIMIT, renderNoteKept } = await import('./rendered-note-cache.js');

beforeEach(() => renderNote.mockClear());

// Owner report (0.51.0): switching a long book to its lane and back was very slow; every switch rendered every note again.
it('renders a note once for the same arguments and again when any of them changes', () => {
  expect(renderNoteKept('a', 'n.md', 'table', undefined, 'nb', { sourceLines: true })).toBe('<p>a@n.md</p>');
  expect(renderNoteKept('a', 'n.md', 'table', undefined, 'nb', { sourceLines: true })).toBe('<p>a@n.md</p>');
  expect(renderNote).toHaveBeenCalledOnce();
  renderNoteKept('a', 'n.md', 'table', undefined, 'nb', { sourceLines: false });
  renderNoteKept('b', 'n.md', 'table', undefined, 'nb', { sourceLines: true });
  renderNoteKept('a', 'm.md', 'table', undefined, 'nb', { sourceLines: true });
  expect(renderNote).toHaveBeenCalledTimes(4);
});

it('keeps a bounded number of renderings, dropping the least recently used first', () => {
  renderNoteKept('first', 'x.md');
  for (let index = 0; index < RENDERED_NOTE_LIMIT - 1; index += 1) renderNoteKept(`fill ${index}`, 'x.md');
  // Used again, the first is now the most recent; the next one past the limit pushes out the oldest of the fill.
  renderNoteKept('first', 'x.md');
  renderNoteKept('one more', 'x.md');
  renderNote.mockClear();
  renderNoteKept('first', 'x.md');
  expect(renderNote).not.toHaveBeenCalled();
  renderNoteKept('fill 0', 'x.md');
  expect(renderNote).toHaveBeenCalledOnce();
});
