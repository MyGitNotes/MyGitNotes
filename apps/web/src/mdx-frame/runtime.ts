/**
 * The runtime of a component frame, built into one classic script (`assets/mdx-frame-<hash>.js`, pwa/mdx-frame-plugin.ts). The frame's
 * bootstrap runs it from a blob URL after `init` and leaves `window.__mgnFrame` for it. It carries React and ReactDOM, maps the bare
 * React imports and `@mgn/component` to blob modules through an import map, links the component's stylesheets, imports the block's
 * instance module once they have loaded, and renders it under an error boundary; it reports the frame's height and every error to the parent and applies each theme it is sent.
 */
import * as React from 'react';
import * as ReactDOM from 'react-dom';
import * as ReactDOMClient from 'react-dom/client';
import * as JsxRuntime from 'react/jsx-runtime';
import type { FrameBoot, FrameTheme } from '../lib/mdx-components/protocol.js';

declare global {
  interface Window {
    __mgnFrame?: FrameBoot;
    __mgnReact?: Record<string, object>;
  }
}

const boot = window.__mgnFrame;
if (boot) startFrame(boot);

/** How the runtime loads a module by URL; a test passes its own, as jsdom cannot import a blob URL. */
type ImportModule = (url: string) => Promise<{ default: (children: React.ReactNode) => React.ReactNode; }>;

/** Runs the frame described by `boot`: the theme, the import map, the block's instance under an error boundary, and its size reports. */
export function startFrame(boot: FrameBoot, importModule: ImportModule = url => import(/* @vite-ignore */ url)) {
  const { init, post, nonce } = boot;
  const fail = (phase: 'import' | 'render' | 'runtime', error: unknown, extra = '') => {
    const message = error instanceof Error ? error.message : String(error);
    const stack = `${error instanceof Error ? error.stack ?? '' : ''}${extra}`;
    post('error', { phase, message, stack });
  };
  window.addEventListener('error', event => fail('runtime', event.error ?? event.message));
  window.addEventListener('unhandledrejection', event => fail('runtime', event.reason));

  const applyTheme = (theme: FrameTheme) => {
    const root = document.documentElement;
    for (const [name, value] of Object.entries(theme.vars)) if (name.startsWith('--')) root.style.setProperty(name, value);
    root.style.colorScheme = theme.mode;
    root.setAttribute('data-theme-mode', theme.mode);
    // shadcn and Tailwind components switch to their dark colours on these two.
    root.setAttribute('data-theme', theme.mode);
    root.classList.toggle('dark', theme.mode === 'dark');
  };
  applyTheme(init.theme);
  boot.onTheme = applyTheme;
  document.documentElement.lang = init.lang;

  let height = -1;
  // The root element's own box, not its scrollHeight: once the parent sets the frame's height, scrollHeight never reports less than it,
  // so a component that shrinks would keep its old height.
  const measure = () => {
    const next = Math.ceil(document.documentElement.getBoundingClientRect().height);
    if (next === height) return;
    height = next;
    post('size', { height });
  };
  // The first size report hides the chip and children in the parent, so measuring starts only once the component has drawn: until then
  // the root is empty and would report 0.
  let observer: ResizeObserver | undefined;
  const startMeasuring = () => {
    if (observer) return;
    observer = new ResizeObserver(measure);
    observer.observe(document.documentElement);
    requestAnimationFrame(measure);
  };

  // Each bare React import is a blob module re-exporting the runtime's own objects, so the component, the instance module and URL
  // imports built with `?external=react,react-dom` share one React.
  const modules: Record<string, object> = { 'react': React, 'react/jsx-runtime': JsxRuntime, 'react-dom': ReactDOM, 'react-dom/client': ReactDOMClient };
  window.__mgnReact = modules;
  const blob = (code: string) => URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
  const shim = (specifier: string) => {
    const module = modules[specifier] as Record<string, unknown>;
    const names = Object.keys(module).filter(name => name !== 'default' && /^[A-Za-z_$][\w$]*$/.test(name));
    const source = `const m = window.__mgnReact[${JSON.stringify(specifier)}];\nexport default m.default ?? m;\n${names.map(name => `export const ${name} = m[${JSON.stringify(name)}];`).join('\n')}\n`;
    return blob(source);
  };
  const imports: Record<string, string> = Object.fromEntries(Object.keys(modules).map(specifier => [specifier, shim(specifier)]));
  imports['@mgn/component'] = blob(init.component);
  const map = document.createElement('script');
  map.type = 'importmap';
  map.setAttribute('nonce', nonce);
  map.textContent = JSON.stringify({ imports });
  document.head.append(map);

  const container = document.getElementById('root') ?? document.body.appendChild(document.createElement('div'));
  const children = init.children === null ? undefined : React.createElement('div', { className: 'mgn-markdown', dangerouslySetInnerHTML: { __html: init.children } });

  class Boundary extends React.Component<{ children: React.ReactNode; }, { failed: boolean; }> {
    override state = { failed: false };
    static getDerivedStateFromError() {
      return { failed: true };
    }
    override componentDidCatch(error: unknown, info: React.ErrorInfo) {
      fail('render', error, info.componentStack ?? '');
    }
    override render() {
      return this.state.failed ? null : this.props.children;
    }
  }

  // Starts measuring when React has committed the first draw, after the component's own layout effects.
  const Drawn = ({ children: drawn }: { children: React.ReactNode; }) => {
    React.useLayoutEffect(startMeasuring, []);
    return drawn;
  };

  // Each stylesheet a CSS import named is linked first (the CSP's `style-src https:` allows it), so the component draws styled and is
  // measured at its styled height; one that does not load is an import error naming its URL.
  const stylesheets = (init.stylesheets ?? []).map(href =>
    new Promise<void>((resolve, reject) => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = href;
      link.addEventListener('load', () => resolve(), { once: true });
      link.addEventListener('error', () => reject(new Error(`The stylesheet ${href} did not load.`)), { once: true });
      document.head.append(link);
    })
  );

  Promise.all(stylesheets).then(() => importModule(blob(init.instance))).then(module => {
    const Instance = () => module.default(children);
    ReactDOMClient.createRoot(container).render(React.createElement(Drawn, null, React.createElement(Boundary, null, React.createElement(Instance))));
  }, error => fail('import', error));
}
