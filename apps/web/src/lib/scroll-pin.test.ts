// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { pinScroll } from './scroll-pin.js';

/** The resize observers made, to report a size change of what they observe. */
let observers: { callback: ResizeObserverCallback; observed: Element[]; }[] = [];
const resize = () => {
  for (const observer of observers) observer.callback([], observer as unknown as ResizeObserver);
};

beforeEach(() => {
  vi.useFakeTimers();
  observers = [];
  vi.stubGlobal(
    'ResizeObserver',
    class {
      entry: { callback: ResizeObserverCallback; observed: Element[]; };
      constructor(callback: ResizeObserverCallback) {
        this.entry = { callback, observed: [] };
        observers.push(this.entry);
      }
      observe(element: Element) {
        this.entry.observed.push(element);
      }
      unobserve() {}
      disconnect() {
        observers = observers.filter(observer => observer !== this.entry);
      }
    },
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

/**
 * A scroller of three sections, the target the third, with the target `at` px below the scroller's top as laid out now (the sections
 * above it settling change that), and every scrollTo recorded.
 */
function book() {
  const scroller = document.createElement('div');
  for (const name of ['one', 'two', 'three']) {
    const section = document.createElement('section');
    section.id = name;
    scroller.append(section);
  }
  document.body.append(scroller);
  const target = scroller.querySelector<HTMLElement>('#three')!;
  const layout = { at: 5000 };
  const rect = (top: number) => ({ top, bottom: top + 100, left: 0, right: 0, width: 0, height: 100, x: 0, y: top, toJSON: () => ({}) });
  scroller.getBoundingClientRect = () => rect(0);
  // The target's place moves with the scroll position: what the scroller scrolled is no longer below its top.
  target.getBoundingClientRect = () => rect(layout.at - scroller.scrollTop);
  const scrolls: ScrollToOptions[] = [];
  scroller.scrollTo = ((options: ScrollToOptions) => {
    scrolls.push(options);
    scroller.scrollTop = options.top ?? scroller.scrollTop;
  }) as typeof scroller.scrollTo;
  return { scroller, target, layout, scrolls };
}

it('scrolls the target to the top of the scroller, and back to it each time the sections settle a different height', () => {
  const { scroller, target, layout, scrolls } = book();
  pinScroll(scroller, () => target, { behavior: 'auto' });
  expect(scrolls).toEqual([{ top: 5000, behavior: 'auto' }]);
  // The sections above were laid out shorter than their placeholders: the target now starts 350px higher.
  layout.at = 4650;
  resize();
  expect(scrolls.at(-1)).toEqual({ top: 4650, behavior: 'auto' });
  layout.at = 4700;
  resize();
  expect(scrolls.at(-1)).toEqual({ top: 4700, behavior: 'auto' });
  expect(scroller.scrollTop).toBe(4700);
});

it('lets a glide run undisturbed, then puts the target back where it settled', () => {
  const { scroller, target, layout, scrolls } = book();
  pinScroll(scroller, () => target, { behavior: 'smooth' });
  expect(scrolls).toEqual([{ top: 5000, behavior: 'smooth' }]);
  layout.at = 4650;
  resize();
  expect(scrolls).toHaveLength(1);
  scroller.dispatchEvent(new Event('scrollend'));
  expect(scrolls.at(-1)).toEqual({ top: 4650, behavior: 'auto' });
});

it('puts the target back at the top at once when the glide stopped short of it, and after each later size change', () => {
  const { scroller, target, layout, scrolls } = book();
  pinScroll(scroller, () => target, { behavior: 'smooth' });
  // The glide was cut short 2000px before the target.
  scroller.scrollTop = 3000;
  scroller.dispatchEvent(new Event('scrollend'));
  expect(scrolls.at(-1)).toEqual({ top: 5000, behavior: 'auto' });
  layout.at = 4800;
  resize();
  expect(scrolls.at(-1)).toEqual({ top: 4800, behavior: 'auto' });
  // Where the target already is at the top, nothing scrolls.
  resize();
  expect(scrolls).toHaveLength(3);
});

it('puts the target back when the browser moves the scroll position itself (scroll anchoring), the person having done nothing', () => {
  const { scroller, target, scrolls } = book();
  pinScroll(scroller, () => target, { behavior: 'auto' });
  scroller.scrollTop += 49;
  scroller.dispatchEvent(new Event('scroll'));
  expect(scrolls.at(-1)).toEqual({ top: 5000, behavior: 'auto' });
  expect(scrolls).toHaveLength(2);
});

it('counts a glide that never says it ended as ended after a while', () => {
  const { scroller, target, scrolls } = book();
  pinScroll(scroller, () => target, { behavior: 'smooth' });
  scroller.scrollTop = 4000;
  vi.advanceTimersByTime(1500);
  expect(scrolls.at(-1)).toEqual({ top: 5000, behavior: 'auto' });
});

it('watches every section of the scroller, those added later too', async () => {
  const { scroller, target, layout, scrolls } = book();
  pinScroll(scroller, () => target, { behavior: 'auto' });
  expect(observers.flatMap(observer => observer.observed)).toEqual(expect.arrayContaining([...scroller.children]));
  const late = document.createElement('section');
  scroller.prepend(late);
  await vi.advanceTimersByTimeAsync(0);
  expect(observers.flatMap(observer => observer.observed)).toContain(late);
  layout.at = 5200;
  resize();
  expect(scrolls.at(-1)).toEqual({ top: 5200, behavior: 'auto' });
});

it.each([['wheel', () => new WheelEvent('wheel')], ['touch', () => new Event('touchstart')], ['pointer press', () => new Event('pointerdown')], ['key', () => new KeyboardEvent('keydown', { key: 'ArrowDown' })]])('lets go once the person scrolls or acts (%s)', (_, event) => {
  const { scroller, target, layout, scrolls } = book();
  pinScroll(scroller, () => target, { behavior: 'smooth' });
  scroller.dispatchEvent(event());
  layout.at = 4650;
  resize();
  expect(scrolls).toHaveLength(1);
});

it('lets go once the sections have kept their height for a while, or at the latest after a few seconds', () => {
  const { scroller, target, layout, scrolls } = book();
  pinScroll(scroller, () => target, { behavior: 'auto' });
  vi.advanceTimersByTime(900);
  layout.at = 4650;
  resize();
  expect(scrolls).toHaveLength(2);
  // Each change keeps the pin a while longer.
  vi.advanceTimersByTime(900);
  layout.at = 4600;
  resize();
  expect(scrolls).toHaveLength(3);
  vi.advanceTimersByTime(1500);
  layout.at = 4500;
  resize();
  expect(scrolls).toHaveLength(3);
  expect(observers).toHaveLength(0);

  const again = book();
  pinScroll(again.scroller, () => again.target, { behavior: 'auto' });
  for (let step = 0; step < 20; step++) {
    vi.advanceTimersByTime(500);
    again.layout.at -= 10;
    resize();
  }
  expect(again.scrolls.length).toBeLessThan(20);
  expect(observers).toHaveLength(0);
});

it('lets go when released, or when the target is gone', () => {
  const { scroller, target, layout, scrolls } = book();
  const release = pinScroll(scroller, () => target, { behavior: 'auto' });
  release();
  layout.at = 4650;
  resize();
  expect(scrolls).toHaveLength(1);
  expect(observers).toHaveLength(0);

  const other = book();
  let shown: HTMLElement | null = other.target;
  pinScroll(other.scroller, () => shown, { behavior: 'auto' });
  shown = null;
  resize();
  expect(other.scrolls).toHaveLength(1);
  expect(observers).toHaveLength(0);
});
