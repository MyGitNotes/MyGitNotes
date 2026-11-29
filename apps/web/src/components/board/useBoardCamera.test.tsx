// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readBoardCamera, saveBoardCamera } from '../../lib/board/storage.js';
import { screenToBoard } from '../../lib/board/zoom.js';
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

it.each([['mouse notch', { deltaY: -100 }], ['line wheel', { deltaY: -3, deltaMode: 1 }], ['page wheel', { deltaY: -1, deltaMode: 2 }], ['Alt+wheel in a pane', { deltaY: -120, altKey: true }], ['trackpad pinch', { deltaY: -2.5, ctrlKey: true }], ['Mod+wheel', { deltaY: -3, metaKey: true }]] as const)('zooms a %s around the pointer without scrolling the enclosing page', (_label, init) => {
  render(<Board phone={false} />);
  const viewport = latest!.viewport.current!;
  vi.spyOn(viewport, 'getBoundingClientRect').mockReturnValue(new DOMRect(80, 40, 740, 760));
  const anchor = { x: 70, y: 160 };
  const before = latest!.camera;
  const wheel = new WheelEvent('wheel', { ...init, clientX: 150, clientY: 200, bubbles: true, cancelable: true });
  fireEvent(viewport, wheel);
  expect(wheel.defaultPrevented).toBe(true);
  const after = latest!.camera;
  expect(after.zoom).toBeGreaterThan(before.zoom);
  expect(screenToBoard(after, anchor).x).toBeCloseTo(screenToBoard(before, anchor).x);
  expect(screenToBoard(after, anchor).y).toBeCloseTo(screenToBoard(before, anchor).y);
});

it.each([[0, 7], [0, 18.5], [2, 120]])('pans a pixel trackpad scroll (%s, %s) without zooming', (deltaX, deltaY) => {
  render(<Board phone={false} />);
  const before = latest!.camera;
  expect(fireEvent.wheel(latest!.viewport.current!, { deltaX, deltaY })).toBe(false);
  expect(latest!.camera).toEqual({ zoom: before.zoom, x: before.x - deltaX, y: before.y - deltaY });
});

it('keeps the faster vertical ticks of a trackpad pan in the same gesture', () => {
  render(<Board phone={false} />);
  const before = latest!.camera;
  for (const deltaY of [4, 36, 100, 50, 7]) fireEvent.wheel(latest!.viewport.current!, { deltaY });
  expect(latest!.camera).toEqual({ ...before, y: before.y - 197 });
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
