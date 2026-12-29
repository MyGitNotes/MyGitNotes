import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseCompilation } from '@mygitnotes/core/compilation';
import type { CompilationRow } from '@mygitnotes/core/compilation';

const lookup = vi.fn();
vi.mock('./notes-api.js', () => ({ lookupNotes: (refs: unknown) => lookup(refs) }));
const { planNewCompilation } = await import('./compilation-create.js');

const notebook = { id: 'life', title: 'Life', root: 'notes/life' };
const row: CompilationRow = { id: 'c1', path: '', notebookId: 'life', name: 'Reading list', view: 'small', kind: 'custom', items: [] };

afterEach(() => lookup.mockReset());

describe('planNewCompilation', () => {
  it('writes <slug>.compilation.yml in the selected folder with the title and tags the listings show', async () => {
    lookup.mockResolvedValue({ notes: [] });
    const plan = await planNewCompilation({ ...row, tags: ['read'] }, notebook, 'projects');
    expect(plan.path).toBe('notes/life/projects/reading-list.compilation.yml');
    expect(plan.metadata).toMatchObject({ title: 'Reading list', tags: ['read'] });
    expect(parseCompilation(plan.content, [notebook.root])).toMatchObject({ id: 'c1', title: 'Reading list' });
  });

  it('takes no path this page holds an uncommitted compilation at, which the server does not know', async () => {
    lookup.mockResolvedValue({ notes: [{ path: 'notes/life/reading-list.compilation.yml' }] });
    const plan = await planNewCompilation(row, notebook, '', row.name, undefined, path => path === 'notes/life/reading-list-2.compilation.yml');
    expect(plan.path).toBe('notes/life/reading-list-3.compilation.yml');
  });

  it('starts with the initial status, unless the row names one', async () => {
    lookup.mockResolvedValue({ notes: [] });
    const started = await planNewCompilation(row, notebook, '', row.name, 'inbox');
    expect(started.metadata).toMatchObject({ status: 'inbox' });
    expect(parseCompilation(started.content, [notebook.root]).status).toBe('inbox');
    const named = await planNewCompilation({ ...row, status: 'doing' }, notebook, '', row.name, 'inbox');
    expect(parseCompilation(named.content, [notebook.root]).status).toBe('doing');
    const none = await planNewCompilation(row, notebook, '');
    expect(none.metadata).not.toHaveProperty('status');
    expect(parseCompilation(none.content, [notebook.root]).status).toBeUndefined();
  });

  it('creates a board as a board, keeping its board', async () => {
    lookup.mockResolvedValue({ notes: [] });
    const plan = await planNewCompilation({ ...row, view: 'board', board: { texts: [{ id: 't1', x: 0, y: 0, text: 'T' }] } }, notebook, '');
    expect(parseCompilation(plan.content, [notebook.root])).toMatchObject({ arrangement: 'board', board: { texts: [{ id: 't1' }] } });
  });

  it('skips names that exist and gives up when every candidate is taken', async () => {
    lookup.mockImplementationOnce(async (refs: { path: string; }[]) => ({ notes: refs.slice(0, 1).map(ref => ({ path: ref.path })) }));
    expect((await planNewCompilation(row, notebook, '')).path).toBe('notes/life/reading-list-2.compilation.yml');
    lookup.mockImplementationOnce(async (refs: { path: string; }[]) => ({ notes: refs.map(ref => ({ path: ref.path })) }));
    await expect(planNewCompilation(row, notebook, '')).rejects.toThrow('Too many');
  });
});
