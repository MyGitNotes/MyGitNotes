import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api.js';
import type { FileRead } from '../files-api.js';
import { componentSource, forgetComponentSources, packageDependencies, type ReadComponentFile, type ReadPackageDependencies } from './source.js';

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

describe('packageDependencies', () => {
  it('asks the server for the dependency maps above a component file only, and keeps the answer until the revision changes', async () => {
    const fetch = vi.fn<ReadPackageDependencies>(async () => ({ packages: [{ path: 'package.json', dependencies: { a: '1' } }] }));
    for (const file of ['../a.tsx', 'notes/../a.tsx', 'notes/package.json', '']) expect(await packageDependencies('nb', file, 'r', fetch)).toMatchObject({ error: 'unreadable' });
    expect(await packageDependencies('', 'notes/A.tsx', 'r', fetch)).toMatchObject({ error: 'unreadable' });
    expect(fetch).not.toHaveBeenCalled();
    expect(await packageDependencies('nb', 'notes/A.tsx', 'r', fetch)).toEqual({ packages: [{ path: 'package.json', dependencies: { a: '1' } }] });
    await packageDependencies('nb', 'notes/A.tsx', 'r', fetch);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith('nb', 'notes/A.tsx');
    await packageDependencies('nb', 'notes/A.tsx', 'r2', fetch);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('says a refused or failed answer, and asks again next time', async () => {
    const refuse = vi.fn<ReadPackageDependencies>(async () => Promise.reject(new ApiError('Path is outside this notebook.', 403)));
    expect(await packageDependencies('nb', 'notes/B.tsx', 'r', refuse)).toEqual({ error: 'unreadable', message: 'Path is outside this notebook.' });
    await packageDependencies('nb', 'notes/B.tsx', 'r', refuse);
    expect(refuse).toHaveBeenCalledTimes(2);
  });
});
