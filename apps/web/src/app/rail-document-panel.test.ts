// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import { railDocumentPanel, useRailClaims } from './rail-document-panel.js';

const page = { phone: false, focusShown: false, activePaneNote: false, notePanel: false, claimed: false };

it("offers the Notes page's Focus the active pane's tools, enabled only while that pane shows a note", () => {
  expect(railDocumentPanel({ ...page, tab: 'notes', focusShown: true, activePaneNote: true })).toEqual({ enabled: true });
  expect(railDocumentPanel({ ...page, tab: 'notes', focusShown: true })).toEqual({ enabled: false });
  expect(railDocumentPanel({ ...page, tab: 'notes' })).toBeUndefined();
});

// Owner request (0.61.0): 「合輯右側，如果我正在 edit 某篇，右邊能不能保留有 note editor 的 pane btn」.
it('offers the 合輯 page the tools of its note panel or of the book section an editor claimed the rail for, and nothing on a phone or with neither', () => {
  expect(railDocumentPanel({ ...page, tab: 'compilations', notePanel: true })).toEqual({ enabled: true });
  expect(railDocumentPanel({ ...page, tab: 'compilations', claimed: true })).toEqual({ enabled: true });
  expect(railDocumentPanel({ ...page, tab: 'compilations' })).toBeUndefined();
  expect(railDocumentPanel({ ...page, tab: 'compilations', phone: true, notePanel: true, claimed: true })).toBeUndefined();
  expect(railDocumentPanel({ ...page, tab: 'settings', claimed: true })).toBeUndefined();
});

it('counts the editors that claim the rail, so a section handing it to the next one never leaves it unclaimed between them', () => {
  const { result } = renderHook(() => useRailClaims());
  expect(result.current.claimed).toBe(false);
  const claim = result.current.claim;
  let first = () => {};
  act(() => void (first = result.current.claim()));
  expect(result.current.claimed).toBe(true);
  let second = () => {};
  act(() => {
    second = result.current.claim();
    first();
  });
  expect(result.current.claimed).toBe(true);
  // A release runs once, however often it is called.
  act(() => first());
  expect(result.current.claimed).toBe(true);
  act(() => second());
  expect(result.current.claimed).toBe(false);
  expect(result.current.claim).toBe(claim);
});
