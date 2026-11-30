// @vitest-environment jsdom
import * as React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FrameBoot } from '../lib/mdx-components/protocol.js';
import { startFrame } from './runtime.js';

type Module = { default: (children: React.ReactNode) => React.ReactNode; };

/** A ResizeObserver stand-in that records what the root held when measuring started. */
const observed: string[] = [];
class RecordingObserver {
  constructor(private readonly callback: ResizeObserverCallback) {}
  observe() {
    observed.push(document.getElementById('root')?.textContent ?? '');
    this.callback([], this as unknown as ResizeObserver);
  }
  unobserve() {}
  disconnect() {}
}

function boot(post: FrameBoot['post']): FrameBoot {
  return { nonce: 'n', frame: 'f', post, init: { mgn: 'mdx', v: 1, frame: 'f', type: 'init', runtime: '', component: 'export default () => null;', instance: '', exported: 'default', children: null, theme: { mode: 'light', vars: {} }, lang: 'en' } };
}

afterEach(() => {
  document.body.replaceChildren();
  observed.length = 0;
  vi.unstubAllGlobals();
});

describe('startFrame', () => {
  it('reports no size until the component has drawn, so the parent keeps the chip and children showing', async () => {
    vi.stubGlobal('ResizeObserver', RecordingObserver);
    URL.createObjectURL ??= () => 'blob:stub';
    document.body.innerHTML = '<div id="root"></div>';
    Object.defineProperty(document.documentElement, 'getBoundingClientRect', { configurable: true, value: () => ({ height: document.getElementById('root')!.textContent ? 120 : 0 }) });
    const post = vi.fn<FrameBoot['post']>();
    let load!: (module: Module) => void;
    startFrame(boot(post), () => new Promise<Module>(resolve => (load = resolve)));
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(observed).toEqual([]);
    expect(post.mock.calls.filter(([type]) => type === 'size')).toEqual([]);
    load({ default: () => React.createElement('p', null, 'drawn') });
    await vi.waitFor(() => expect(post).toHaveBeenCalledWith('size', { height: 120 }));
    expect(observed).toEqual(['drawn']);
    expect(post.mock.calls.filter(([type]) => type === 'size')).toEqual([['size', { height: 120 }]]);
  });
});
