/**
 * Telling a mouse wheel from a trackpad scroll. A WheelEvent names no device, so a wheel event is read from what
 * browsers send each device (verified against Chromium's macOS event builder and reports from Safari and Firefox):
 * - A trackpad (or Magic Mouse) scrolls by whole pixels, and its legacy `wheelDeltaY` is exactly −3 × deltaY:
 *   Chromium counts one wheel unit of 120 per 40 px, Safari and Firefox the same.
 * - A notched mouse wheel in Chromium counts 120 per physical notch in `wheelDeltaY`, whatever its accelerated,
 *   fractional pixels on macOS (4.000244140625, 21.40…) or its 100 px on Windows.
 * - A mouse wheel in Safari scrolls by fractional pixels, at least 4.000244140625 a notch, with `wheelDeltaY` the
 *   truncated −3 × deltaY: a fraction no trackpad sends.
 * - Line and page deltas come from a wheel.
 * Where none of these holds (no legacy delta, a HiDPI or zoomed page), a whole-pixel tick of 48 px or more is only a
 * guess at a wheel. A burst of ticks keeps the device its first tick read as; a guessed wheel turns out a trackpad at
 * its first tick no notched wheel sends (a small, fractional or uneven delta), so a trackpad flick never stays zoomed.
 */
export type WheelDevice = 'mouse' | 'trackpad' | 'guess';

export interface WheelTick {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  timeStamp: number;
  /** The legacy delta: 120 a notch, opposite in sign to deltaY; absent outside browsers that keep it. */
  wheelDeltaY?: number;
}

/** One run of wheel ticks without a pause: a spin of the wheel, or a trackpad scroll with its momentum. */
export interface WheelBurst {
  readonly device: WheelDevice;
  /** When its first and its latest tick came, in the events' ms. */
  readonly start: number;
  readonly last: number;
  /** The first tick's vertical pixels, which every later notch of a guessed wheel is a whole multiple of. */
  readonly base: number;
}

/** Ticks closer than this, in ms, belong to one burst. */
export const WHEEL_BURST_MS = 180;
const LEGACY_NOTCH = 120, LEGACY_PER_PX = 3, SAFARI_NOTCH_PX = 4, GUESS_NOTCH_PX = 48;

/** What one tick alone says about its device. */
export function readWheelTick(tick: WheelTick): WheelDevice {
  if (tick.deltaX) return 'trackpad';
  if (tick.deltaMode !== 0) return 'mouse';
  const legacy = tick.wheelDeltaY ?? 0, pixels = tick.deltaY;
  if (legacy && legacy === -LEGACY_PER_PX * pixels) return 'trackpad';
  if (legacy && legacy % LEGACY_NOTCH === 0) return 'mouse';
  if (legacy && !Number.isInteger(pixels) && Math.abs(pixels) >= SAFARI_NOTCH_PX && Math.abs(legacy + LEGACY_PER_PX * pixels) < 1) return 'mouse';
  return Number.isInteger(pixels) && Math.abs(pixels) >= GUESS_NOTCH_PX ? 'guess' : 'trackpad';
}

const wholeMultiple = (a: number, b: number) => a > 0 && b > 0 && Number.isInteger(Math.max(a, b) / Math.min(a, b));

/** The burst a tick belongs to: a new one after a pause, else the current one, which a guessed wheel may leave as a trackpad. */
export function followWheel(burst: WheelBurst | undefined, tick: WheelTick): WheelBurst {
  const read = readWheelTick(tick), pixels = Math.abs(tick.deltaY);
  if (!burst || tick.timeStamp - burst.last > WHEEL_BURST_MS) return { device: read, start: tick.timeStamp, last: tick.timeStamp, base: pixels };
  const device = burst.device !== 'guess' ? burst.device : read === 'trackpad' || (read === 'guess' && !wholeMultiple(pixels, burst.base)) ? 'trackpad' : read;
  return { ...burst, device, last: tick.timeStamp };
}

/** Each notch of a wheel zooms by e^0.2, about 22%; a page tick or a long pixel scroll by more, at most e^0.5 a tick. */
const NOTCH_ZOOM = .2, ZOOM_PER_PX = .002, MAX_TICK_ZOOM = .5;

/** The zoom exponent of one wheel tick, positive to zoom in; `unit` is the CSS px of one delta unit. */
export function wheelZoomExponent(tick: WheelTick, unit: number): number {
  const legacy = tick.wheelDeltaY ?? 0;
  const notches = legacy && legacy % LEGACY_NOTCH === 0 && tick.deltaMode === 0 ? Math.abs(legacy) / LEGACY_NOTCH : 1;
  return -Math.sign(tick.deltaY) * Math.min(MAX_TICK_ZOOM, Math.max(NOTCH_ZOOM * notches, Math.abs(tick.deltaY * unit) * ZOOM_PER_PX));
}
