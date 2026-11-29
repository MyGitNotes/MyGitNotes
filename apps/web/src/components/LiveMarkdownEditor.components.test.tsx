// @vitest-environment jsdom
import { createElement, type ReactNode, useEffect } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { EditorView } from '@codemirror/view';
import { I18nProvider } from '../lib/i18n/context.js';
import { LiveMarkdownEditor } from './LiveMarkdownEditor.js';
import { componentFileOpener } from './LiveMarkdownComponent.js';
import { useWorkspaceLinks, WorkspaceLinks } from './WorkspaceLinks.js';

beforeEach(() => {
  window.localStorage.setItem('github-notes:language', 'en');
  if (!Range.prototype.getClientRects) Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  if (!Range.prototype.getBoundingClientRect) Range.prototype.getBoundingClientRect = () => new DOMRect();
});
afterEach(cleanup);

/** An open editor that saves before the workspace navigates: it holds navigation until `save` is called. */
let save: (() => void) | undefined;
function SavingEditor() {
  const { registerBeforeNavigate } = useWorkspaceLinks();
  useEffect(() => registerBeforeNavigate(() => new Promise<boolean>(resolve => (save = () => resolve(true)))), [registerBeforeNavigate]);
  return null;
}

function Where() {
  const location = useLocation();
  return createElement('output', { 'data-testid': 'where' }, `${location.pathname}${location.search}`);
}

const editor = (children: ReactNode) => createElement(QueryClientProvider, { client: new QueryClient() }, createElement(I18nProvider, null, createElement(MemoryRouter, { initialEntries: ['/n'] }, children)));
const liveEditor = () => createElement(LiveMarkdownEditor, { content: "import Chart from './Chart.tsx'\n\n<Chart />\n", notePath: 'notes/n.mdx', notebookId: 'nb', readOnly: false, onChange: () => {}, ariaLabel: 'Note content' });
const viewOf = () => EditorView.findFromDOM(screen.getByRole('textbox', { name: 'Note content' }))!;

it('opens a component file through the workspace opener, after the open editors have saved', async () => {
  render(editor(
    <>
      <WorkspaceLinks notebooks={[]} folders={[]} onOpenNote={() => {}}>
        <SavingEditor />
        {liveEditor()}
      </WorkspaceLinks>
      <Where />
    </>,
  ));
  const open = viewOf().state.facet(componentFileOpener);
  expect(open).toBeDefined();
  await act(async () => open!('nb', 'notes/Chart.tsx'));
  expect(screen.getByTestId('where').textContent).toBe('/n');
  await act(async () => save!());
  expect(screen.getByTestId('where').textContent).toBe('/settings?section=files&notebook=nb&asset=notes%2FChart.tsx');
});

it('has no component file opener outside the workspace', () => {
  render(editor(liveEditor()));
  expect(viewOf().state.facet(componentFileOpener)).toBeUndefined();
});
