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
  const { onPointerDown, onPointerMove, onPointerUp } = camera.handlers;
  return <div ref={camera.viewport} onPointerDown={event => onPointerDown(event)} onPointerMove={onPointerMove} onPointerUp={onPointerUp} />;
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

it.each([[0, 7], [2, 120]])('pans a pixel trackpad scroll (%s, %s) without zooming', (deltaX, deltaY) => {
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

/** Replays wheel events as a browser sends them, with the legacy `wheelDeltaY` jsdom lacks, `gap` ms apart, starting after an idle second. */
function replay(events: readonly WheelEventInit[], { wheelDeltaY, gap = 16 }: { wheelDeltaY?: (deltaY: number) => number; gap?: number; } = {}): void {
  const viewport = latest!.viewport.current!;
  let at = 1000;
  for (const init of events) {
    const event = new WheelEvent('wheel', { clientX: 150, clientY: 200, bubbles: true, cancelable: true, ...init });
    if (wheelDeltaY) Object.defineProperty(event, 'wheelDeltaY', { value: wheelDeltaY(init.deltaY ?? 0) });
    Object.defineProperty(event, 'timeStamp', { value: at += gap });
    fireEvent(viewport, event);
    expect(event.defaultPrevented).toBe(true);
  }
}
function renderAt() {
  render(<Board phone={false} />);
  vi.spyOn(latest!.viewport.current!, 'getBoundingClientRect').mockReturnValue(new DOMRect(80, 40, 740, 760));
  return { before: latest!.camera, anchor: { x: 70, y: 160 } };
}
const expectZoomedAround = (before: BoardCamera['camera'], anchor: { x: number; y: number; }) => {
  const after = latest!.camera;
  expect(screenToBoard(after, anchor).x).toBeCloseTo(screenToBoard(before, anchor).x);
  expect(screenToBoard(after, anchor).y).toBeCloseTo(screenToBoard(before, anchor).y);
};

// Review of 0.53 board gestures: on macOS Chrome and Safari a mouse notch arrives as a fractional pixel delta, so the wheel panned.
it.each([['Chrome, one slow notch', [-4.000244140625], () => 120], ['Chrome, accelerated notches', [-4.000244140625, -21.4019775390625, -52.030029296875, -72.42431640625, -89.267578125], () => 120], ['Chrome, a retina notch', [-8.00048828125], () => 240], ['Safari, slow notches', [-4.000244140625, -4.000244140625], (deltaY: number) => Math.trunc(-3 * deltaY)], ['Safari, accelerated notches', [-4.000244140625, -21.4019775390625, -52.030029296875], (deltaY: number) => Math.trunc(-3 * deltaY)]] as const)('zooms a macOS mouse wheel at the pointer: %s', (_label, deltas, wheelDeltaY) => {
  const { before, anchor } = renderAt();
  replay(deltas.map(deltaY => ({ deltaY })), { wheelDeltaY });
  expect(latest!.camera.zoom).toBeGreaterThan(before.zoom * 1.2);
  expectZoomedAround(before, anchor);
});

it.each([['in', -100, 120, 1], ['out', 100, -120, -1], ['in, Chrome reporting two notches at once', -200, 240, 1]] as const)('zooms a Windows mouse notch %s', (_label, deltaY, legacy, direction) => {
  const { before, anchor } = renderAt();
  replay([{ deltaY }], { wheelDeltaY: () => legacy });
  expect(Math.sign(latest!.camera.zoom - before.zoom)).toBe(direction);
  expectZoomedAround(before, anchor);
});

it.each([['slow', [2, 5, 9, 14, 6, 1]], ['a fast flick', [60, 90, 120, 80, 40, 12, 3]], ['whole wheel units', [40, 80, 120, 40]]] as const)('pans a macOS trackpad scroll, whose legacy delta is three times its pixels: %s', (_label, deltas) => {
  const { before } = renderAt();
  replay(deltas.map(deltaY => ({ deltaY })), { wheelDeltaY: deltaY => -3 * deltaY });
  expect(latest!.camera).toEqual({ ...before, y: before.y - deltas.reduce((sum, delta) => sum + delta, 0) });
});

it('never leaves a trackpad flick zoomed when nothing tells a mouse from a trackpad', () => {
  const { before } = renderAt();
  replay([60, 90, 120, 80, 40, 12, 3].map(deltaY => ({ deltaY })));
  expect(latest!.camera).toEqual({ ...before, y: before.y - 405 });
});

it('keeps zooming through the notches of one fast mouse spin when nothing tells a mouse from a trackpad', () => {
  const { before, anchor } = renderAt();
  replay([-100, -100, -200, -100].map(deltaY => ({ deltaY })));
  expect(latest!.camera.zoom).toBeGreaterThan(before.zoom * 2);
  expectZoomedAround(before, anchor);
});

it.each([['Windows', { deltaY: 100 }, -120, 100], ['macOS, which turns it sideways', { deltaX: 40 }, 0, 40]] as const)('pans sideways on Shift + mouse wheel (%s)', (_label, init, legacy, dx) => {
  const { before } = renderAt();
  replay([{ ...init, shiftKey: true }], { wheelDeltaY: () => legacy });
  expect(latest!.camera).toEqual({ ...before, x: before.x - dx });
});

it('zooms a Safari trackpad pinch around the gesture point without zooming the page', () => {
  const { before, anchor } = renderAt();
  const viewport = latest!.viewport.current!;
  const gesture = (type: string, scale: number) => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.assign(event, { scale, clientX: 150, clientY: 200 });
    fireEvent(viewport, event);
    expect(event.defaultPrevented).toBe(true);
  };
  gesture('gesturestart', 1);
  gesture('gesturechange', 1.2);
  gesture('gesturechange', 1.5);
  expect(latest!.camera.zoom).toBeCloseTo(before.zoom * 1.5);
  expectZoomedAround(before, anchor);
  // Safari's Ctrl+wheel during its own pinch is not counted twice.
  replay([{ deltaY: -10, ctrlKey: true }]);
  expect(latest!.camera.zoom).toBeCloseTo(before.zoom * 1.5);
  gesture('gestureend', 1.5);
  expect(latest!.camera.zoom).toBeCloseTo(before.zoom * 1.5);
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

// iOS and iPadOS Safari send a two-finger pinch as touch pointers and gesture events both: the pointers zoom, once.
it('zooms a touch pinch once though Safari also sends its gesture events', () => {
  const { before } = renderAt();
  const viewport = latest!.viewport.current!;
  const gesture = (type: string, scale: number) => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.assign(event, { scale, clientX: 200, clientY: 300 });
    fireEvent(viewport, event);
    return event;
  };
  fireEvent.pointerDown(viewport, { pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: 200, clientY: 300 });
  fireEvent.pointerDown(viewport, { pointerId: 2, pointerType: 'touch', isPrimary: false, clientX: 300, clientY: 300 });
  gesture('gesturestart', 1);
  fireEvent.pointerMove(viewport, { pointerId: 2, pointerType: 'touch', clientX: 350, clientY: 300 });
  expect(gesture('gesturechange', 1.5).defaultPrevented).toBe(false);
  gesture('gestureend', 1.5);
  expect(latest!.camera.zoom).toBeCloseTo(before.zoom * 1.5);
});
