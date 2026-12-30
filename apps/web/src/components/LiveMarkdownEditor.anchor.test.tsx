// @vitest-environment jsdom
import { type ReactNode, useEffect } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, type NavigateFunction, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { TransactionSpec } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { AddressedHeadingProvider, HeadingViewContext } from '../lib/addressed-heading.js';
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
const editor = (path: string, content = TEXT, name = path) => <LiveMarkdownEditor key={name} content={content} notePath={path} readOnly={false} onChange={() => {}} ariaLabel={name} />;
const frame = () => act(() => new Promise(resolve => setTimeout(resolve, 40)));
/** The page at `a.md#part`, whose address names the note `named`. */
async function open(views: ReactNode, { named = 'notes/a.md', state = null }: { named?: string | null; state?: unknown; } = {}) {
  const client = new QueryClient();
  const page = (child: ReactNode) => (
    <QueryClientProvider client={client}>
      <I18nProvider>
        <MemoryRouter initialEntries={[{ pathname: '/notebooks/life/notes/a.md', hash: '#part', state }]}>
          <AddressedHeadingProvider note={named}>
            {child}
            <Go />
          </AddressedHeadingProvider>
        </MemoryRouter>
      </I18nProvider>
    </QueryClientProvider>
  );
  const view = render(page(views));
  await frame();
  return async (next: ReactNode) => {
    view.rerender(page(next));
    await frame();
  };
}
const PART = TEXT.indexOf('## Part');

it('goes to the heading in the note the address names, not to one of the same name in another pane', async () => {
  await open([editor('notes/a.md'), editor('notes/b.md')]);
  expect(screen.getAllByRole('textbox')).toHaveLength(2);
  expect(scrolled).toEqual([{ note: 'notes/a.md', at: PART }]);
});

it('goes there in the pane the person is in, and leaves another pane of the note where it is, also once that one is active', async () => {
  const views = (beside: boolean) => [<HeadingViewContext.Provider key='1' value={beside}>{editor('notes/a.md', TEXT, 'beside')}</HeadingViewContext.Provider>, <HeadingViewContext.Provider key='2' value={!beside}>{editor('notes/a.md', TEXT, 'active')}</HeadingViewContext.Provider>];
  const show = await open(views(false));
  await show(views(true));
  expect(scrolled).toEqual([{ note: 'active', at: PART }]);
});

it('leaves the reader in place through edits and address changes, and goes there again for the link followed again', async () => {
  const show = await open(editor('notes/a.md'), { state: { focusNote: true, headingJump: 1 } });
  expect(scrolled).toHaveLength(1);
  await show(editor('notes/a.md', `${TEXT}\n\nedited`));
  await act(async () => nav.go!('/notebooks/life/notes/a.md?mode=live#part', { replace: true, state: { focusNote: true } }));
  expect(scrolled).toHaveLength(1);
  await act(async () => nav.go!('/notebooks/life/notes/a.md?mode=live#part', { replace: true, state: { focusNote: true, headingJump: 2 } }));
  await frame();
  expect(scrolled.map(entry => entry.note)).toEqual(['notes/a.md', 'notes/a.md']);
  // The live editor of a note checked out takes the place of the one that went there first.
  await show(editor('notes/a.md', TEXT, 'checked out'));
  expect(scrolled.at(-1)).toEqual({ note: 'checked out', at: PART });
});

it('goes to a heading that comes with the note’s text, not to one the person types', async () => {
  const show = await open(editor('notes/a.md', '# Top\n'));
  await show(editor('notes/a.md'));
  expect(scrolled).toHaveLength(1);
  cleanup();
  scrolled = [];
  const typing = await open(editor('notes/a.md', '# Top\n'));
  const view = EditorView.findFromDOM(screen.getByRole('textbox'))!;
  act(() => view.dispatch({ changes: { from: 6, insert: '\n## Part' }, userEvent: 'input.type' }));
  scrolled = [];
  await typing(editor('notes/a.md', '# Top\n\n## Part'));
  expect(scrolled.filter(entry => entry.at === 7)).toEqual([]);
});
