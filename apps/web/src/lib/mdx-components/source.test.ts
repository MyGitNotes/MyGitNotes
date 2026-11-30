import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api.js';
import type { FileRead } from '../files-api.js';
import { componentSource, forgetComponentSources, packageJsonSource, type ReadComponentFile } from './source.js';

const answer = (path: string, content: string | null, hash = 'h1'): FileRead => ({ path, content, hash, revision: 'r' });

afterEach(() => forgetComponentSources());

describe('componentSource', () => {
  it('reads only a .tsx or .jsx path without . or .. segments, through the notebook-scoped route', async () => {
    const read = vi.fn<ReadComponentFile>(async (_notebook, path) => answer(path, 'x'));
    for (const file of ['../a.tsx', 'notes/../a.tsx', '/notes/a.tsx', 'notes/./a.tsx', 'notes//a.tsx', 'notes/.env', 'notes/a.ts', 'notes\\a.tsx']) expect(await componentSource('nb', file, 'r', read)).toEqual({ error: 'outside-notebook' });
    expect(await componentSource('', 'notes/a.tsx', 'r', read)).toEqual({ error: 'outside-notebook' });
    expect(read).not.toHaveBeenCalled();
    expect(await componentSource('nb', 'notes/components/A.tsx', 'r', read)).toEqual({ content: 'x', hash: 'h1' });
    expect(read).toHaveBeenCalledWith('nb', 'notes/components/A.tsx');
  });

  it('says a file outside the notebook, a missing one, and one that is not text', async () => {
    const refuse = (status: number): ReadComponentFile => async () => Promise.reject(new ApiError('no', status));
    expect(await componentSource('nb', 'other/A.tsx', 'r', refuse(403))).toEqual({ error: 'outside-notebook' });
    expect(await componentSource('nb', 'notes/Gone.tsx', 'r', refuse(404))).toEqual({ error: 'missing' });
    expect(await componentSource('nb', 'notes/Bin.tsx', 'r', async () => answer('notes/Bin.tsx', null))).toMatchObject({ error: 'unreadable' });
    expect(await componentSource('nb', 'notes/Other.tsx', 'r', async () => answer('notes/Else.tsx', 'x'))).toMatchObject({ error: 'unreadable' });
  });

  it('keeps a source until the revision changes, and reads a failed one again', async () => {
    let reads = 0;
    const read = vi.fn<ReadComponentFile>(async () => answer('notes/A.tsx', String(++reads)));
    expect(await componentSource('nb', 'notes/A.tsx', 'r1', read)).toEqual({ content: '1', hash: 'h1' });
    expect(await componentSource('nb', 'notes/A.tsx', 'r1', read)).toEqual({ content: '1', hash: 'h1' });
    expect(await componentSource('nb', 'notes/A.tsx', 'r2', read)).toEqual({ content: '2', hash: 'h1' });
    const missing = vi.fn<ReadComponentFile>(async () => Promise.reject(new ApiError('no', 404)));
    await componentSource('nb', 'notes/B.tsx', 'r1', missing);
    await componentSource('nb', 'notes/B.tsx', 'r1', missing);
    expect(missing).toHaveBeenCalledTimes(2);
  });
});

describe('packageJsonSource', () => {
  it('reads only a package.json path without . or .. segments, through the notebook-scoped route, and keeps it until the revision changes', async () => {
    const read = vi.fn<ReadComponentFile>(async (_notebook, path) => answer(path, '{}'));
    for (const file of ['../package.json', 'notes/../package.json', '/package.json', 'notes/a.json', 'notes/package.json5', 'notes\\package.json']) expect(await packageJsonSource('nb', file, 'r', read)).toEqual({ error: 'outside-notebook' });
    expect(read).not.toHaveBeenCalled();
    expect(await packageJsonSource('nb', 'notes/package.json', 'r', read)).toEqual({ content: '{}', hash: 'h1' });
    expect(await packageJsonSource('nb', 'package.json', 'r', read)).toEqual({ content: '{}', hash: 'h1' });
    await packageJsonSource('nb', 'notes/package.json', 'r', read);
    expect(read).toHaveBeenCalledTimes(2);
    expect(await packageJsonSource('nb', 'notes/x/package.json', 'r', async () => Promise.reject(new ApiError('no', 403)))).toEqual({ error: 'outside-notebook' });
  });
});
