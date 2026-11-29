// @vitest-environment jsdom
import { createElement, type ReactNode, useEffect, useState } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyFocusPage, type FocusPage } from '@mygitnotes/core/focus-page';
import { useNoteFocus } from './use-note-focus.js';
import { focusDocumentClient, type FocusPageController } from './use-focus-page.js';
import type { WorkspaceDocumentClient } from './use-workspace-document.js';
vi.mock('./i18n/index.js', () => {
  const t = (key: string) => key;
  return { useTranslation: () => ({ t }) };
});

const SCOPE = 'use-focus-view-commits-test', REPOSITORY = 'github:owner/kb@main', NOTEBOOK = 'kb~life';
const storageKey = `github-notes:focus-view:${REPOSITORY}:${NOTEBOOK}`;
const note = (path: string) => ({ kind: 'note' as const, path });

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode; }) => createElement(QueryClientProvider, { client }, children);
beforeEach(() => {
  localStorage.clear();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => localStorage.clear());

/** Renders a named Focus p1 [a, b] showing b on a device page that rerenders on change, recording the tab p1 shows at every commit. */
async function renderNamed() {
  const initial: FocusPage = { ...emptyFocusPage(), version: 2, focuses: [{ id: 'f1', notebookId: NOTEBOOK, name: 'Reading', root: { kind: 'pane', id: 'p1', tabs: [note('notes/a.md'), note('notes/b.md')] } }] } as FocusPage;
  localStorage.setItem(storageKey, JSON.stringify({ current: { root: { kind: 'pane', id: 'p1', tabs: [] } }, entries: { f1: { shown: { p1: 'note:notes/b.md' }, activePane: 'p1', recent: ['p1'], history: { p1: ['note:notes/b.md'] }, ratios: {}, hideToolbar: {} } }, last: 'f1', dock: { left: 320, bottom: 280, collapsed: false } }));
  const commits: (string | null | undefined)[] = [];
  let latest = initial;
  const { result } = renderHook(() => {
    const [page, setPage] = useState(initial);
    const controller: FocusPageController = {
      client: focusDocumentClient as WorkspaceDocumentClient<unknown>,
      repository: 'local:/workspace',
      file: '.github-notes-focus.yaml',
      device: true,
      page,
      latest: () => latest,
      change: next => {
        latest = next as FocusPage;
        setPage(latest);
        return true;
      },
      save: async () => {},
      reload: async () => {},
      refresh: async () => {},
      loading: false,
      saving: false,
      dirty: false,
      error: '',
      writable: true,
      setError: () => {},
      diff: '',
    };
    const focus = useNoteFocus({ page: controller, notebookId: NOTEBOOK, repository: REPOSITORY, scope: SCOPE, focusKey: 'f1', writable: true, flushEditors: async () => true });
    const shown = focus.entry?.shown.p1;
    useEffect(() => {
      commits.push(shown);
    });
    return focus;
  }, { wrapper });
  await waitFor(() => expect(result.current.entry?.shown.p1).toBe('note:notes/b.md'));
  commits.length = 0;
  return { result, commits };
}

describe('a named Focus commits a tab change once', () => {
  it('opens a note in one commit that never shows another tab', async () => {
    const { result, commits } = await renderNamed();
    await act(async () => {
      await result.current.openNote('notes/c.md');
    });
    expect(result.current.entry?.shown.p1).toBe('note:notes/c.md');
    expect(commits).toEqual(['note:notes/c.md']);
  });

  it('follows a moved shown note in one commit that never shows another tab', async () => {
    const { result, commits } = await renderNamed();
    act(() => result.current.relocatePaths(NOTEBOOK, path => path === 'notes/b.md' ? 'notes/b2.md' : path));
    expect(result.current.entry?.shown.p1).toBe('note:notes/b2.md');
    expect(commits).toEqual(['note:notes/b2.md']);
  });
});
