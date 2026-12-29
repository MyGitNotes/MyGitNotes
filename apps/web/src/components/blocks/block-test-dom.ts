import { vi } from 'vitest';

/** What pi-better-show's elements need of a browser that jsdom lacks. Call before the first block is drawn. */
export function stubBlockDom() {
  CSSStyleSheet.prototype.replaceSync = () => {};
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
}

/** The first match for `selector` inside the shadow root of the page's first `tag`. */
export const inBlock = <T extends HTMLElement = HTMLElement>(tag: string, selector: string) => document.querySelector(tag)?.shadowRoot?.querySelector<T>(selector) ?? null;
export const allInBlock = (tag: string, selector: string) => [...document.querySelector(tag)?.shadowRoot?.querySelectorAll<HTMLElement>(selector) ?? []];
