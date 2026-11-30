// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LAID_OUT_ATTRIBUTE, useLaidOut } from './laid-out.js';

const observers: { callback: ResizeObserverCallback; disconnect: ReturnType<typeof vi.fn>; observed: Element[]; }[] = [];
class FakeResizeObserver {
  observed: Element[] = [];
  disconnect = vi.fn();
  constructor(public callback: ResizeObserverCallback) {
    observers.push(this);
  }
  observe(element: Element) {
    this.observed.push(element);
  }
  unobserve() {}
}

afterEach(() => {
  observers.length = 0;
  vi.unstubAllGlobals();
});

function Probe({ element, on }: { element: HTMLElement | null; on?: boolean; }) {
  useLaidOut(element, on);
  return null;
}

describe('a Book section laid out once', () => {
  it('is marked only once the browser has given it a size, and is not watched after', () => {
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
    const element = document.createElement('div');
    render(<Probe element={element} />);
    expect(observers).toHaveLength(1);
    expect(observers[0].observed).toEqual([element]);
    // Before its first layout it has no height to keep while it is skipped.
    expect(element.hasAttribute(LAID_OUT_ATTRIBUTE)).toBe(false);
    observers[0].callback([], observers[0] as unknown as ResizeObserver);
    expect(element.hasAttribute(LAID_OUT_ATTRIBUTE)).toBe(true);
    expect(observers[0].disconnect).toHaveBeenCalled();
  });

  it('is never marked where it is not a Book section, or where the browser cannot say', () => {
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
    const element = document.createElement('div');
    render(<Probe element={element} on={false} />);
    expect(observers).toHaveLength(0);
    vi.stubGlobal('ResizeObserver', undefined);
    render(<Probe element={element} />);
    expect(element.hasAttribute(LAID_OUT_ATTRIBUTE)).toBe(false);
  });

  it('skips its layout and painting while far from view, keeping the height it was laid out at', () => {
    const css = fs.readFileSync(path.resolve(__dirname, '../workspace.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const rule = (selector: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, found]) => found!.trim() === selector).map(([, , body]) => body).join(';');
    const reading = ".compilation-inline-body[data-layout='grow'] > .compilation-inline-reading";
    expect(rule(reading)).toMatch(/contain-intrinsic-block-size:\s*auto none/);
    expect(rule(reading)).not.toMatch(/content-visibility/);
    expect(rule(`${reading}[data-laid-out]`)).toMatch(/content-visibility:\s*auto/);
  });
});
