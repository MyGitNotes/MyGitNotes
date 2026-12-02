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

function boot(post: FrameBoot['post'], stylesheets: string[] = []): FrameBoot {
  return { nonce: 'n', frame: 'f', post, init: { mgn: 'mdx', v: 1, frame: 'f', type: 'init', runtime: '', component: 'export default () => null;', instance: '', exported: 'default', children: null, stylesheets, theme: { mode: 'light', vars: {} }, lang: 'en' } };
}

afterEach(() => {
  document.body.replaceChildren();
  document.head.replaceChildren();
  observed.length = 0;
  vi.unstubAllGlobals();
});

describe('startFrame', () => {
  it('marks the root with the mode as shadcn and Tailwind components read it, data-theme and the dark class, and follows a new theme', () => {
    vi.stubGlobal('ResizeObserver', RecordingObserver);
    URL.createObjectURL ??= () => 'blob:stub';
    document.body.innerHTML = '<div id="root"></div>';
    const frame = boot(vi.fn<FrameBoot['post']>());
    frame.init.theme = { mode: 'dark', vars: { '--color-text': '#eee' } };
    startFrame(frame, () => new Promise<Module>(() => {}));
    const root = document.documentElement;
    expect([root.getAttribute('data-theme'), root.classList.contains('dark'), root.style.getPropertyValue('--color-text')]).toEqual(['dark', true, '#eee']);
    frame.onTheme!({ mode: 'light', vars: {} });
    expect([root.getAttribute('data-theme'), root.classList.contains('dark')]).toEqual(['light', false]);
  });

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

  it("links the component's stylesheets and imports the instance once they have loaded", async () => {
    vi.stubGlobal('ResizeObserver', RecordingObserver);
    URL.createObjectURL ??= () => 'blob:stub';
    document.body.innerHTML = '<div id="root"></div>';
    const post = vi.fn<FrameBoot['post']>();
    const importModule = vi.fn(async (): Promise<Module> => ({ default: () => React.createElement('p', null, 'drawn') }));
    startFrame(boot(post, ['https://esm.sh/logic-atlas@0.27.0/causal/style.css', 'https://esm.sh/logic-atlas@0.27.0/ground/style.css']), importModule);
    const links = [...document.head.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')];
    expect(links.map(link => link.getAttribute('href'))).toEqual(['https://esm.sh/logic-atlas@0.27.0/causal/style.css', 'https://esm.sh/logic-atlas@0.27.0/ground/style.css']);
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(importModule).not.toHaveBeenCalled();
    links[0].dispatchEvent(new Event('load'));
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(importModule).not.toHaveBeenCalled();
    links[1].dispatchEvent(new Event('load'));
    await vi.waitFor(() => expect(importModule).toHaveBeenCalledTimes(1));
  });

  it('reports a stylesheet that did not load as an import error naming its URL', async () => {
    vi.stubGlobal('ResizeObserver', RecordingObserver);
    URL.createObjectURL ??= () => 'blob:stub';
    document.body.innerHTML = '<div id="root"></div>';
    const post = vi.fn<FrameBoot['post']>();
    const importModule = vi.fn(async (): Promise<Module> => ({ default: () => null }));
    startFrame(boot(post, ['https://esm.sh/gone@1/a.css']), importModule);
    document.head.querySelector('link')!.dispatchEvent(new Event('error'));
    await vi.waitFor(() => expect(post).toHaveBeenCalledWith('error', expect.objectContaining({ phase: 'import', message: expect.stringContaining('https://esm.sh/gone@1/a.css') })));
    expect(importModule).not.toHaveBeenCalled();
  });
});
