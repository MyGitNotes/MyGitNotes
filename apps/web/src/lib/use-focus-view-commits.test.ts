// @vitest-environment jsdom
import { createElement, type ReactNode, useEffect, useState } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { namedFocusRow, staticCompilations } from './testing/no-compilations.js';
import type { CompilationRow } from '@mygitnotes/core/compilation';
import { emptyFocusPage } from '@mygitnotes/core/focus-page';
import { useNoteFocus } from './use-note-focus.js';
import { focusDocumentClient, type FocusPageController } from './use-focus-page.js';
import type { WorkspaceDocumentClient } from './use-workspace-document.js';
vi.mock('./i18n/index.js', () => {
  const t = (key: string) => key;
  return { useTranslation: () => ({ t }) };
});

const SCOPE = 'use-focus-view-commits-test', REPOSITORY = 'github:owner/kb@main', NOTEBOOK = 'kb~life';
const storageKey = `github-notes:focus-view:${REPOSITORY}:${NOTEBOOK}`;
const legacy: FocusPageController = { client: focusDocumentClient as WorkspaceDocumentClient<unknown>, repository: 'local:/workspace', file: '.github-notes-focus.yaml', device: false, page: emptyFocusPage(), latest: emptyFocusPage, change: () => true, save: async () => {}, reload: async () => {}, refresh: async () => {}, loading: false, saving: false, dirty: false, error: '', writable: true, setError: () => {}, diff: '' };

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode; }) => createElement(QueryClientProvider, { client }, children);
beforeEach(() => {
  localStorage.clear();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => localStorage.clear());

/** Renders a named Focus file p1 [a, b] showing b, its controller rerendering on change, recording the tab p1 shows at every commit. */
async function renderNamed() {
  const initial = [namedFocusRow('f1', NOTEBOOK, 'notes/reading.compilation.yml', [{ id: 'n1', path: 'notes/a.md' }, { id: 'n2', path: 'notes/b.md' }], { root: { kind: 'pane', id: 'p1', tabs: [{ item: 'n1' }, { item: 'n2' }] } })];
  localStorage.setItem(storageKey, JSON.stringify({ current: { root: { kind: 'pane', id: 'p1', tabs: [] } }, entries: { f1: { shown: { p1: 'note:notes/b.md' }, activePane: 'p1', recent: ['p1'], history: { p1: ['note:notes/b.md'] }, ratios: {}, hideToolbar: {} } }, last: 'f1', dock: { left: 320, bottom: 280, collapsed: false } }));
  const commits: (string | null | undefined)[] = [];
  const { result } = renderHook(() => {
    const [rows, setRows] = useState<CompilationRow[]>(initial);
    const compilations = staticCompilations(rows, {
      change: next => {
        setRows(next.rows);
        return true;
      },
    });
    const focus = useNoteFocus({ compilations, page: legacy, notebookId: NOTEBOOK, repository: REPOSITORY, scope: SCOPE, focusKey: 'f1', writable: true, flushEditors: async () => true });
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
