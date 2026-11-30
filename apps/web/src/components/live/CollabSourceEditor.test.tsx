// @vitest-environment jsdom
import { createRef } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import * as Y from 'yjs';
import { Awareness } from 'y-protocols/awareness';
import type { LiveMarkdownHandle } from '../LiveMarkdownEditor.js';
import { CollabSourceEditor } from './CollabSourceEditor.js';

beforeEach(() => {
  if (!Range.prototype.getClientRects) Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  if (!Range.prototype.getBoundingClientRect) Range.prototype.getBoundingClientRect = () => new DOMRect();
});
afterEach(cleanup);

it('puts text in place of a range of the live text, which reaches the shared text (加連結 in Source mode)', () => {
  const doc = new Y.Doc();
  const text = doc.getText('content');
  text.insert(0, '---\ntitle: A\n---\n\nSee Target here.\n');
  const handle = createRef<LiveMarkdownHandle>();
  render(<CollabSourceEditor ref={handle} text={text} awareness={new Awareness(doc)} undoManager={new Y.UndoManager(text)} ariaLabel='Source' />);
  const from = text.toString().indexOf('Target');
  act(() => handle.current!.insert('[Target](target.md)', from, from + 'Target'.length));
  expect(text.toString()).toBe('---\ntitle: A\n---\n\nSee [Target](target.md) here.\n');
});
