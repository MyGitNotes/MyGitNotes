// @vitest-environment jsdom
import { createElement, type ReactNode } from 'react';
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DocumentPanelProvider, useDocumentPanelRail } from '../lib/document-panel/rail.js';
import { PanelProvider } from '../lib/panel-context.js';
import { parseWorkspaceRoute } from '../lib/routes.js';
import { useFocusPanes } from './useFocusPanes.js';

/** The tab the Focus's active pane shows, as `displayedPanes` keys it: `note:<path>`. */
const shown = vi.hoisted(() => ({ key: 'note:notes/nb/a.md' }));
vi.mock('../lib/use-note-focus.js', () => ({ useNoteFocus: () => ({ layout: {}, entry: { activePane: 'p1' }, shown: 'current', view: { last: 'current' }, compilationAt: () => undefined, notebookOf: () => 'nb' }) }));
vi.mock('../lib/focus-view.js', async importOriginal => ({ ...await importOriginal<typeof import('../lib/focus-view.js')>(), displayedPanes: () => ({ root: {}, panes: [{ key: shown.key, panes: ['p1'] }] }) }));
vi.mock('../lib/use-named-focus-files.js', () => ({ useNamedFocusFiles: () => ({}) }));
vi.mock('../components/FocusArea.js', () => ({ usePaneCapacity: () => 'all' }));

afterEach(cleanup);

const wrapper = ({ children }: { children: ReactNode; }) => createElement(PanelProvider, null, createElement(DocumentPanelProvider, null, children));
const route = parseWorkspaceRoute('/notebooks/nb', '');
const params = { selectedNotebookId: 'nb', notebookRepository: 'repo', focusPage: {} as never, remote: false, sourceId: '', repoRoot: '/repo', activeTab: 'notes' as const, route, canWrite: true, editorRegistry: { flushEditors: async () => true, register: () => () => {} } as never, location: { pathname: '/notebooks/nb', search: '', hash: '', state: null, key: 'k' }, navigate: vi.fn(), editorRoute: route, resolveBareNotebook: () => null, focusNoteRoute: false, notebooks: [], sameRepository: () => false, compilationActions: {} as never };

// Review F006: the Notes page's Focus offers the rail its active pane's document tools, enabled while that pane shows a note.
it("offers the active pane's document tools while the Notes page shows a Focus: enabled for a note, disabled for a compilation, none on another page", () => {
  const { result, rerender } = renderHook(({ tab }) => ({ focus: useFocusPanes({ ...params, activeTab: tab }), rail: useDocumentPanelRail() }), { wrapper, initialProps: { tab: 'notes' as 'notes' | 'compilations' } });
  expect(result.current.rail?.enabled).toBe(true);
  expect(result.current.focus.focusDocumentPanel.owns).toBe(true);

  shown.key = 'note:notes/nb/reading.compilation.yml';
  rerender({ tab: 'notes' });
  expect(result.current.rail?.enabled).toBe(false);
  expect(result.current.focus.focusDocumentPanel.owns).toBe(true);

  shown.key = 'note:notes/nb/a.md';
  rerender({ tab: 'compilations' });
  expect(result.current.rail).toBeUndefined();
  expect(result.current.focus.focusDocumentPanel.owns).toBe(false);
});
