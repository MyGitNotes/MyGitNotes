// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

// A hand-written lane: quotes, comments and no `size`.
const content = `# Seminar reading
version: 1
id: "seminar"
title: 'Seminar: week 3'   # shown in the header
arrangement: lane
items:
  - {id: a, kind: note, path: "notes/life/a.md"}
`;
const note = { path: 'notes/life/seminar.compilation.yml', notebookId: 'life', title: 'Seminar: week 3', content };
const save = vi.fn(async () => ({}));
vi.mock('./compilation-actions.js', () => ({ useCompilationActions: () => ({ canWrite: () => true, create: vi.fn(), save, remove: vi.fn() }) }));
vi.mock('./note-editing.js', () => ({ useEditorRegistry: () => () => () => {} }));
vi.mock('./use-note-queries.js', () => ({ useNoteLookup: () => ({ notes: [note], committed: [note], loading: false, error: '' }) }));
const { useCompilation } = await import('./use-compilation.js');

it('writes a display switch over the stored text, changing only the arrangement line', async () => {
  const { result } = renderHook(() => useCompilation({ notebookId: 'life', path: note.path }, [{ id: 'life', title: 'Life', root: 'notes/life' }] as never));
  const row = result.current.page.rows[0];
  act(() => void result.current.change({ rows: [{ ...row, view: 'book' }] }));
  await act(async () => expect(await result.current.save()).toBe(true));
  expect(save).toHaveBeenCalledWith({ path: note.path, notebookId: 'life' }, content.replace('arrangement: lane\n', 'arrangement: book\n'), { title: 'Seminar: week 3', tags: [] });
});
