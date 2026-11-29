// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NEAR_MARGIN, useNearViewport, useSlotInView } from './near-viewport.js';

interface FakeObserver {
  callback: IntersectionObserverCallback;
  options: IntersectionObserverInit | undefined;
  targets: Set<Element>;
  disconnected: boolean;
}
let observers: FakeObserver[];

beforeEach(() => {
  observers = [];
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      state: FakeObserver;
      constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
        this.state = { callback, options, targets: new Set(), disconnected: false };
        observers.push(this.state);
      }
      observe(target: Element) {
        this.state.targets.add(target);
      }
      unobserve(target: Element) {
        this.state.targets.delete(target);
      }
      disconnect() {
        this.state.disconnected = true;
      }
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

/** A scroller with two slots in it. */
function book() {
  const scroller = document.body.appendChild(document.createElement('div'));
  scroller.style.overflowY = 'auto';
  const [first, second] = ['a', 'b'].map(slot => {
    const element = scroller.appendChild(document.createElement('section'));
    element.dataset.inlineSlot = slot;
    return element;
  });
  return { scroller, first, second };
}
const report = (observer: FakeObserver, target: Element, isIntersecting: boolean) => act(() => observer.callback([{ target, isIntersecting } as IntersectionObserverEntry], {} as IntersectionObserver));

it('says an element is near once its scroller, grown by its own size on every side, reaches it, with one observer for the scroller', () => {
  const { scroller, first, second } = book();
  const a = renderHook(() => useNearViewport(first));
  const b = renderHook(() => useNearViewport(second));
  expect(a.result.current).toBe(false);
  expect(observers).toHaveLength(1);
  expect(observers[0].options).toEqual({ root: scroller, rootMargin: NEAR_MARGIN });
  expect([...observers[0].targets]).toEqual([first, second]);
  report(observers[0], first, true);
  expect(a.result.current).toBe(true);
  expect(b.result.current).toBe(false);
  report(observers[0], first, false);
  expect(a.result.current).toBe(false);
  a.unmount();
  expect(observers[0].disconnected).toBe(false);
  b.unmount();
  expect(observers[0].disconnected).toBe(true);
});

it('counts everything as near where the browser has no observer', () => {
  vi.stubGlobal('IntersectionObserver', undefined);
  const { first } = book();
  expect(renderHook(() => useNearViewport(first)).result.current).toBe(true);
});

it('names the first slot its scroller shows, and measures again as it scrolls', async () => {
  const { scroller, first, second } = book();
  scroller.getBoundingClientRect = () => ({ top: 0, bottom: 600, left: 0, right: 800, width: 800, height: 600 }) as DOMRect;
  let firstTop = 0;
  first.getBoundingClientRect = () => ({ top: firstTop, bottom: firstTop + 500, left: 0, right: 800 }) as DOMRect;
  second.getBoundingClientRect = () => ({ top: firstTop + 500, bottom: firstTop + 1000, left: 0, right: 800 }) as DOMRect;
  const { result } = renderHook(() => useSlotInView(scroller));
  expect(result.current).toBe('a');
  firstTop = -480;
  await act(async () => {
    scroller.dispatchEvent(new Event('scroll'));
    await new Promise(resolve => requestAnimationFrame(resolve));
  });
  expect(result.current).toBe('b');
});
