// @vitest-environment jsdom
import { DEFAULT_WORKSPACE_PREFERENCES } from '@mygitnotes/core/workspace-preferences';
import { renderHook } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { registerDemoRepositories } from '../lib/demo-storage.js';
import { appendLocalCommit } from '../lib/local-commits.js';
import { draftScope, type WorkspaceRepository } from '../lib/workspace-repositories.js';
import { useCompilationActionsValue } from './useCompilationActionsValue.js';

const HEAD = 'a'.repeat(40), NOTEBOOK = 'demo~trpg';
const demo: WorkspaceRepository = { id: 'edition:demo:scenarios@main', alias: 'demo', type: 'edition', branch: 'main', revision: HEAD, write: false, demo: true, notebooks: [NOTEBOOK], title: 'Demo', defaultNotebook: null, preferences: DEFAULT_WORKSPACE_PREFERENCES, config: null, configRevision: '' };
afterEach(() => localStorage.clear());

it('counts a compilation committed in a demo as held here, by its path and its id, until a commit deletes it', async () => {
  registerDemoRepositories([demo]);
  const path = 'notes/trpg/desk.compilation.yml', scope = draftScope(demo);
  const { drafted, draftedIds } = renderHook(() => useCompilationActionsValue({ remote: true, draftsFor: () => ({}) } as never)).result.current;
  expect([drafted!(NOTEBOOK, path), draftedIds!(NOTEBOOK)]).toEqual([false, []]);
  await appendLocalCommit(scope, HEAD, { message: 'Add', author: 'Visitor', documents: {}, notes: { [path]: { notebookId: NOTEBOOK, server: null, raw: 'version: 1\nid: desk\ntitle: Desk\narrangement: board\nitems: []\n' } } });
  expect([drafted!(NOTEBOOK, path), draftedIds!(NOTEBOOK)]).toEqual([true, ['desk']]);
  await appendLocalCommit(scope, HEAD, { message: 'Remove', author: 'Visitor', documents: {}, notes: { [path]: { notebookId: NOTEBOOK, server: null, deleted: true } } });
  expect([drafted!(NOTEBOOK, path), draftedIds!(NOTEBOOK)]).toEqual([false, []]);
});
