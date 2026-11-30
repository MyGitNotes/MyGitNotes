// @vitest-environment jsdom
import { createElement, createRef, type RefObject, useState } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { EditorView } from '@codemirror/view';
import { MarkdownEditor, type MarkdownEditorHandle } from './MarkdownEditor.js';

beforeEach(() => {
  if (!Range.prototype.getClientRects) Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  if (!Range.prototype.getBoundingClientRect) Range.prototype.getBoundingClientRect = () => new DOMRect();
});
afterEach(cleanup);

const written: string[] = [];
function Editor({ initial, mode, handle }: { initial: string; mode: 'raw' | 'live'; handle: RefObject<MarkdownEditorHandle>; }) {
  const [content, setContent] = useState(initial);
  const onChange = (next: string) => {
    written.push(next);
    setContent(next);
  };
  return createElement(MarkdownEditor, { ref: handle, content, path: 'notes/a.md', mode, readOnly: false, onChange, ariaLabel: 'Note content' });
}
const mount = (initial: string, mode: 'raw' | 'live') => {
  const handle = createRef<MarkdownEditorHandle>();
  render(createElement(QueryClientProvider, { client: new QueryClient() }, createElement(MemoryRouter, {}, createElement(Editor, { initial, mode, handle }))));
  return handle;
};

it('puts text in place of a range of the body in the source editor', () => {
  const handle = mount('讀了卡片盒筆記法。', 'raw');
  act(() => handle.current!.insert('[卡片盒筆記法](card.md)', 2, 8));
  expect(written.at(-1)).toBe('讀了[卡片盒筆記法](card.md)。');
});

it('puts text in place of a range of the body in the live editor', async () => {
  const body = '# a\n\n讀了卡片盒筆記法。';
  const handle = mount(body, 'live');
  const view = EditorView.findFromDOM(await screen.findByRole('textbox', { name: 'Note content' }, { timeout: 5000 }))!;
  const from = body.indexOf('卡'), to = from + '卡片盒筆記法'.length;
  act(() => handle.current!.insert('[卡片盒筆記法](card.md)', from, to));
  expect(view.state.doc.toString()).toBe('# a\n\n讀了[卡片盒筆記法](card.md)。');
});
