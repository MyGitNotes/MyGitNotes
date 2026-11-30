import { expect, it } from 'vitest';
import { followWheel, readWheelTick, type WheelBurst, type WheelTick, wheelZoomExponent } from './wheel.js';

const tick = (deltaY: number, wheelDeltaY?: number, more: Partial<WheelTick> = {}): WheelTick => ({ deltaX: 0, deltaY, deltaMode: 0, timeStamp: 0, wheelDeltaY, ...more });

it.each([['a Chrome macOS mouse notch', tick(-4.000244140625, 120), 'mouse'], ['a Chrome macOS accelerated notch', tick(316.588134765625, -120), 'mouse'], ['a Chrome Windows notch', tick(100, -120), 'mouse'], ['a Firefox Windows notch', tick(-102, 120), 'mouse'], ['a Safari macOS mouse notch', tick(4.000244140625, -12), 'mouse'], ['a line tick', tick(3, -120, { deltaMode: 1 }), 'mouse'], ['a macOS trackpad tick', tick(14, -42), 'trackpad'], ['a macOS trackpad tick of whole wheel units', tick(40, -120), 'trackpad'], ['a Safari Magic Mouse tick', tick(1, -3), 'trackpad'], ['a sideways tick', tick(0, 0, { deltaX: 6 }), 'trackpad'], ['a fine fractional tick with no legacy delta', tick(18.5), 'trackpad'], ['a coarse whole tick with no legacy delta', tick(100), 'guess']] as const)('reads %s', (_label, sample, device) => {
  expect(readWheelTick(sample)).toBe(device);
});

it('keeps a burst its first device, and lets a guessed wheel turn out a trackpad at an uneven tick', () => {
  const run = (ticks: readonly WheelTick[]) => ticks.reduce<WheelBurst | undefined>((burst, next, index) => followWheel(burst, { ...next, timeStamp: index * 16 }), undefined)?.device;
  expect(run([tick(4, -12), tick(100, -300), tick(30, -90)])).toBe('trackpad');
  expect(run([tick(-4.000244140625, 120), tick(-40, 120)])).toBe('mouse');
  expect(run([tick(100), tick(200), tick(100)])).toBe('guess');
  expect(run([tick(60), tick(90)])).toBe('trackpad');
  expect(run([tick(60), tick(10)])).toBe('trackpad');
  expect(followWheel({ device: 'trackpad', start: 0, last: 0, base: 4 }, { ...tick(-100, 120), timeStamp: 500 }).device).toBe('mouse');
});

it('zooms each notch by the same step, Chrome reporting coalesced notches, at most e^0.5 a tick', () => {
  expect(wheelZoomExponent(tick(-4.000244140625, 120), 1)).toBeCloseTo(.2);
  expect(wheelZoomExponent(tick(100, -120), 1)).toBeCloseTo(-.2);
  expect(wheelZoomExponent(tick(-8.00048828125, 240), 1)).toBeCloseTo(.4);
  expect(wheelZoomExponent(tick(-1, 0, { deltaMode: 2 }), 760)).toBeCloseTo(.5);
});
