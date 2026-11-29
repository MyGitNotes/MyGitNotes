// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readBoardCamera, saveBoardCamera } from '../../lib/board/storage.js';
import { type BoardCamera, useBoardCamera } from './useBoardCamera.js';

const BOARD = 'nb:notes/book.compilation.yml';
let latest: BoardCamera | undefined;
function Board({ phone }: { phone: boolean; }) {
  const camera = useBoardCamera({ board: BOARD, bounds: { x: 0, y: 0, w: 9000, h: 4000 }, loaded: true, phone });
  /* eslint-disable react/globals, react/refs -- The test probe captures the camera for assertions after React commits, and hands the viewport its ref as the board does. */
  latest = camera;
  return <div ref={camera.viewport} />;
  /* eslint-enable react/globals, react/refs */
}

beforeEach(() => {
  localStorage.clear();
  latest = undefined;
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(740);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(760);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// Owner report (0.51.0): 「在頁面很多的時候 書本切換白板非常奇怪」 — the board of a long book in a Focus pane opened at 9%, and kept that camera.
it('opens a board in a narrow desktop pane readable, and fits again over a camera below the smallest zoom a person can choose', () => {
  saveBoardCamera(BOARD, { x: 4500, y: 2000, zoom: .09 });
  render(<Board phone={false} />);
  expect(latest?.camera.zoom).toBe(.6);
});

it('keeps a camera the person chose, and on a phone opens with the whole board in view', () => {
  saveBoardCamera(BOARD, { x: 100, y: 100, zoom: .3 });
  render(<Board phone={false} />);
  expect(latest?.camera.zoom).toBe(.3);
  cleanup();
  localStorage.clear();
  render(<Board phone />);
  expect(latest!.camera.zoom).toBeLessThan(.1);
  expect(readBoardCamera(BOARD)).toBeUndefined();
});
