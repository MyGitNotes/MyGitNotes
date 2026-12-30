// @vitest-environment jsdom
import { type ReactNode, useEffect } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, type NavigateFunction, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { TransactionSpec } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { AddressedNoteContext } from '../lib/addressed-note.js';
import { I18nProvider } from '../lib/i18n/context.js';
import { LiveMarkdownEditor } from './LiveMarkdownEditor.js';

const TEXT = '# Top\n\ntext\n\n## Part\n\nmore';
let scrolled: { note: string; at: number; }[];
const nav: { go?: NavigateFunction; } = {};

beforeEach(() => {
  if (!Range.prototype.getClientRects) Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  if (!Range.prototype.getBoundingClientRect) Range.prototype.getBoundingClientRect = () => new DOMRect();
  scrolled = [];
  const scroll = EditorView.scrollIntoView;
  let last = 0;
  vi.spyOn(EditorView, 'scrollIntoView').mockImplementation((at, options) => {
    last = typeof at === 'number' ? at : at.from;
    return scroll(at, options);
  });
  const dispatch = EditorView.prototype.dispatch;
  vi.spyOn(EditorView.prototype, 'dispatch').mockImplementation(function(this: EditorView, ...specs: TransactionSpec[]) {
    const calls = vi.mocked(EditorView.scrollIntoView).mock.calls.length;
    if (calls > scrolled.length) scrolled.push({ note: this.contentDOM.getAttribute('aria-label')!, at: last });
    return (dispatch as (...args: TransactionSpec[]) => void).apply(this, specs);
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function Go() {
  const navigate = useNavigate();
  useEffect(() => {
    nav.go = navigate;
  });
  return null;
}
const editor = (path: string, content = TEXT) => <LiveMarkdownEditor content={content} notePath={path} readOnly={false} onChange={() => {}} ariaLabel={path} />;
const page = (addressed: string | null, first = TEXT) => (
  <AddressedNoteContext.Provider value={addressed}>
    {editor('notes/a.md', first)}
    {editor('notes/b.md')}
    <Go />
  </AddressedNoteContext.Provider>
);
const frame = () => act(() => new Promise(resolve => setTimeout(resolve, 40)));
async function open(addressed: string | null, state: unknown = null) {
  const client = new QueryClient();
  const wrap = (child: ReactNode) => (
    <QueryClientProvider client={client}>
      <I18nProvider>
        <MemoryRouter initialEntries={[{ pathname: '/notebooks/life/notes/a.md', hash: '#part', state }]}>{child}</MemoryRouter>
      </I18nProvider>
    </QueryClientProvider>
  );
  const view = render(wrap(page(addressed)));
  await frame();
  return { edit: (text: string) => view.rerender(wrap(page(addressed, text))) };
}

it('goes to the heading in the note the address names, not to one of the same name in another pane', async () => {
  await open('notes/a.md');
  expect(screen.getAllByRole('textbox')).toHaveLength(2);
  expect(scrolled).toEqual([{ note: 'notes/a.md', at: TEXT.indexOf('## Part') }]);
});

it('leaves the reader in place through edits and address changes, and goes there again for the link followed again', async () => {
  const { edit } = await open('notes/a.md', { focusNote: true, headingJump: 1 });
  expect(scrolled).toHaveLength(1);
  edit(`${TEXT}\n\nedited`);
  await frame();
  await act(async () => nav.go!('/notebooks/life/notes/a.md?mode=live#part', { replace: true, state: { focusNote: true } }));
  await frame();
  expect(scrolled).toHaveLength(1);
  await act(async () => nav.go!('/notebooks/life/notes/a.md?mode=live#part', { replace: true, state: { focusNote: true, headingJump: 2 } }));
  await frame();
  expect(scrolled.map(entry => entry.note)).toEqual(['notes/a.md', 'notes/a.md']);
});
