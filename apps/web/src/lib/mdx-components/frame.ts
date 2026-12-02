/**
 * One component block's frame: an `<iframe srcdoc>` whose origin is opaque, under a fixed CSP and a per-frame nonce. The parent reads the
 * placeholder, reads and compiles the component file and the instance module, and only then makes the frame; it sends `init` when the
 * frame's bootstrap says `ready`, sets the height it reports, resends the theme, and replaces the frame with an error box on any failure.
 * The read surfaces (slice 4) and the editor widget (slice 5) share {@link mountComponentFrame}.
 */
import { translateNow } from '../i18n/context.js';
import type { TranslationKey } from '../i18n/en.js';
import { mdxComponentsOn, mdxComponentsRevision } from './availability.js';
import type { CompileFailure, CompileResult } from './compile.js';
import type { LinkResult, NpmFailure, ReadDependencies } from './npm.js';
import { type ComponentPlaceholder, readPlaceholder } from './placeholder.js';
import type { FrameMessage, FrameTheme, InitMessage, ParentMessage } from './protocol.js';
import { type ComponentSource, componentSource, forgetComponentSource, forgetPackageDependencies, type PackageDependencies, packageDependencies } from './source.js';

declare const __MDX_FRAME_RUNTIME__: string | undefined;

/** The frame's sandbox: scripts and new tabs only. Never `allow-same-origin`, which would give the frame the app's origin. */
export const FRAME_SANDBOX = 'allow-scripts allow-popups allow-popups-to-escape-sandbox';
/** How long a loaded frame has to say `ready` before it is the error 「元件沒有回應」. */
export const FRAME_TIMEOUT_MS = 10_000;
/** The tallest a frame is drawn, whatever height it reports. */
export const MAX_FRAME_HEIGHT = 20_000;

/** The frame's Content Security Policy: its bootstrap by nonce, blob modules of its own origin, and `https:` for URL and npm (esm.sh) imports, stylesheets and data. */
export function frameCsp(nonce: string): string {
  return `default-src 'none'; script-src 'nonce-${nonce}' blob: https:; style-src 'unsafe-inline' https:; img-src https: data: blob:; font-src https: data:; media-src https: data: blob:; connect-src https:; frame-src 'none'; form-action 'none'; base-uri 'none'`;
}

/**
 * The app's colours under the names shadcn and Tailwind components read (`--background`, `--foreground`, `--border`, …), so a component
 * written for such a site follows the note's theme without changes. A component's own sheet may set them again.
 */
const SHADCN_TOKENS: [string, string][] = [['background', 'bg'], ['foreground', 'text'], ['card', 'surface'], ['card-foreground', 'text'], ['popover', 'surface'], ['popover-foreground', 'text'], ['primary', 'primary'], ['primary-foreground', 'on-primary'], ['secondary', 'surface'], ['secondary-foreground', 'text'], ['muted', 'surface'], ['muted-foreground', 'muted'], ['accent', 'primary'], ['accent-foreground', 'on-primary'], ['destructive', 'danger'], ['destructive-foreground', 'on-danger'], ['border', 'border'], ['input', 'border'], ['ring', 'primary']];

/** The frame's base style: a transparent page in the theme's colours and the note's font, the shadcn names of those colours, and a small prose sheet for its children. */
const BASE_STYLE = [`:root{${SHADCN_TOKENS.map(([name, token]) => `--${name}:var(--color-${token});`).join('')}}`, 'html,body{margin:0;padding:0;background:transparent}', 'html{overflow:hidden}', 'body{display:flow-root;color:var(--color-text);font-family:var(--mgn-font-family,system-ui,sans-serif);font-size:var(--mgn-font-size,16px);line-height:1.6}', '.mgn-markdown a{color:var(--color-primary)}', '.mgn-markdown code{background:var(--color-code-bg);border-radius:4px;padding:.1em .3em;font-size:.9em}', '.mgn-markdown pre{background:var(--color-code-bg);border-radius:6px;padding:.75em 1em;overflow:auto}', '.mgn-markdown pre code{background:none;padding:0}', '.mgn-markdown blockquote{margin:0;padding-inline-start:1em;border-inline-start:3px solid var(--color-border);color:var(--color-muted)}', '.mgn-markdown img{max-width:100%}', '.mgn-markdown table{border-collapse:collapse}', '.mgn-markdown th,.mgn-markdown td{border:1px solid var(--color-border);padding:.25em .5em}', '.mgn-markdown>:first-child{margin-top:0}', '.mgn-markdown>:last-child{margin-bottom:0}'].join('');

/**
 * The bootstrap, the frame's one inline script: it accepts messages from `window.parent` only, runs the runtime from a blob URL on the
 * first `init`, hands later themes to it, and says `ready`. `FRAME` is replaced with the frame's id.
 */
const BOOTSTRAP = `(() => {
  const nonce = document.currentScript.nonce;
  const frame = FRAME;
  const post = (type, body) => parent.postMessage(Object.assign({ mgn: 'mdx', v: 1, frame, type }, body || {}), '*');
  let boot = null;
  addEventListener('message', event => {
    const data = event.data;
    if (event.source !== parent || !data || data.mgn !== 'mdx' || data.v !== 1 || data.frame !== frame) return;
    if (data.type === 'init' && !boot) {
      boot = window.__mgnFrame = { nonce, frame, post, init: data };
      const script = document.createElement('script');
      script.setAttribute('nonce', nonce);
      script.src = URL.createObjectURL(new Blob([data.runtime], { type: 'text/javascript' }));
      script.onerror = () => post('error', { phase: 'import', message: 'The component runtime did not load.', stack: '' });
      document.head.append(script);
    } else if (data.type === 'theme' && boot) {
      if (boot.onTheme) boot.onTheme(data.theme);
      else boot.init.theme = data.theme;
    }
  });
  post('ready');
})();`;

/**
 * The frame's whole document: the CSP first, the base style, the bootstrap under `nonce`, and the root the component renders into. It
 * starts in the page's colour scheme `mode`, which the iframe element also carries: where the two differ the browser paints the frame
 * an opaque backdrop instead of keeping it transparent.
 */
export function frameSrcdoc({ nonce, frame, lang, mode }: { nonce: string; frame: string; lang: string; mode: FrameTheme['mode']; }): string {
  const safeLang = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/.test(lang) ? lang : 'en';
  const scheme = mode === 'dark' ? 'dark' : 'light';
  return `<!doctype html><html lang="${safeLang}" style="color-scheme:${scheme}" data-theme="${scheme}"${scheme === 'dark' ? ' class="dark"' : ''}><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${frameCsp(nonce)}"><style>${BASE_STYLE}</style><script nonce="${nonce}">${BOOTSTRAP.replace('FRAME', JSON.stringify(frame))}</script></head><body><div id="root"></div></body></html>`;
}

/** A random token for a nonce or a frame id: 128 bits as hex. */
function token(): string {
  return [...crypto.getRandomValues(new Uint8Array(16))].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

/** The theme a frame is sent: the page's light or dark mode, the app's `--color-*` values, and the font of the text around `element`. */
export function frameTheme(element: Element): FrameTheme {
  const root = document.documentElement;
  const computed = getComputedStyle(root);
  const names = new Set<string>();
  for (const style of [root.style, computed]) for (let index = 0; index < style.length; index++) if (style[index].startsWith('--color-')) names.add(style[index]);
  const vars: Record<string, string> = {};
  for (const name of names) {
    const value = computed.getPropertyValue(name).trim() || root.style.getPropertyValue(name).trim();
    if (value) vars[name] = value;
  }
  const text = getComputedStyle(element);
  if (text.fontFamily) vars['--mgn-font-family'] = text.fontFamily;
  if (text.fontSize) vars['--mgn-font-size'] = text.fontSize;
  return { mode: root.getAttribute('data-theme-mode') === 'dark' ? 'dark' : 'light', vars };
}

let runtimeText: Promise<string> | undefined;

/** The runtime's text, fetched same-origin once from the URL the build gave (`__MDX_FRAME_RUNTIME__`); a failed fetch is tried again next time. */
export function loadFrameRuntime(): Promise<string> {
  if (typeof __MDX_FRAME_RUNTIME__ !== 'string') return Promise.reject(new Error('This build has no component frame runtime.'));
  runtimeText ??= fetch(__MDX_FRAME_RUNTIME__, { credentials: 'same-origin' }).then(response => {
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.text();
  });
  runtimeText.catch(() => {
    runtimeText = undefined;
  });
  return runtimeText;
}

type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;

/** What a frame needs besides the placeholder; the defaults are the app's own, and a test passes its own. */
export interface ComponentFrameOptions {
  /** The notebook of the note the block is in; the component file is read through this notebook only. */
  notebookId: string;
  /** Opens the component file in Files; without it the error box has no 「開啟」 button. */
  openFile?: (file: string) => void;
  translate?: Translate;
  timeoutMs?: number;
  readSource?: (notebookId: string, file: string, revision: string) => Promise<ComponentSource>;
  /** Reads the package versions above the component file for its npm imports, for a reader of the notebook. */
  readDependencies?: (notebookId: string, file: string, revision: string) => Promise<PackageDependencies>;
  compile?: () => Promise<{ compileComponent: (notebookId: string, file: string, source: { content: string; hash: string; }) => Promise<CompileResult>; compileInstance: (openTag: string, name: string, exported: string) => Promise<CompileResult>; linkComponent: (code: string, file: string, read: ReadDependencies) => Promise<LinkResult>; }>;
  runtime?: () => Promise<string>;
}

/** A mounted frame: `reload` builds it again from the file, `destroy` takes it out and leaves the chip view. */
export interface ComponentFrame {
  reload(): void;
  destroy(): void;
}

/** What the error box says: its message and, folded, the stack. */
interface FrameError {
  message: string;
  stack?: string;
}

function compileMessage(failure: CompileFailure | NpmFailure, translate: Translate): string {
  if (failure.error === 'npm-missing') return translate('mdxComponent.error.npmMissing', { package: failure.package, packageJson: failure.packageJson });
  if (failure.error === 'npm-none') return translate('mdxComponent.error.npmNone', { package: failure.package, searched: failure.searched.join(', ') });
  if (failure.error === 'npm-spec') return translate('mdxComponent.error.npmSpec', { package: failure.package, spec: failure.spec, packageJson: failure.packageJson });
  if (failure.error === 'package-json') return translate('mdxComponent.error.packageJson', { packageJson: failure.packageJson });
  if (failure.error === 'npm-read') return translate('mdxComponent.error.npmRead', { message: failure.message });
  if (failure.error === 'imports') return translate('mdxComponent.error.imports', { specifiers: failure.specifiers.join(', ') });
  if (failure.error === 'tag') return translate('mdxComponent.error.tag');
  return translate('mdxComponent.error.compile', { message: failure.message });
}

function sourceMessage(source: Exclude<ComponentSource, { content: string; }>, file: string, translate: Translate): string {
  if (source.error === 'missing') return translate('mdxComponent.error.missing', { file });
  if (source.error === 'outside-notebook') return translate('mdxComponent.error.outsideNotebook');
  return translate('mdxComponent.error.unreadable', { message: source.message });
}

/** A frame's own error as the box says it: a URL that did not load names that URL, and React's "Invalid hook call" gets the `?external` hint. */
function frameMessage(phase: string, message: string, translate: Translate): string {
  const url = phase === 'import' ? /https:\/\/[^\s'"]+/.exec(message)?.[0] : undefined;
  const lines = [url ? translate('mdxComponent.error.urlImport', { url }) : '', message, /Invalid hook call/i.test(message) ? translate('mdxComponent.error.hooks') : ''];
  return lines.filter(Boolean).join('\n');
}

const text = (value: unknown, limit: number) => String(value ?? '').slice(0, limit);

function isFrameMessage(data: unknown, frame: string): data is FrameMessage {
  const message = data as Partial<FrameMessage> | null;
  return typeof message === 'object' && message !== null && message.mgn === 'mdx' && message.v === 1 && message.frame === frame && typeof message.type === 'string';
}

/**
 * Runs the component block of `placeholder` (a `.mdx-component` element) in a frame inside it. Until the frame first reports its height
 * the chip and children show; a failure anywhere replaces them with the error box. Nothing a frame sends is evaluated: the parent only
 * sets a height or shows text.
 */
export function mountComponentFrame(placeholder: HTMLElement, options: ComponentFrameOptions): ComponentFrame {
  // The callers check the switch too; this is the last guard, so no frame runs where the deployment has it off. The chip stays.
  if (!mdxComponentsOn()) return { reload() {}, destroy() {} };
  const translate = options.translate ?? translateNow;
  const readSource = options.readSource ?? componentSource;
  const readDependencies = options.readDependencies ?? packageDependencies;
  const compile = options.compile ?? (() => Promise.all([import('./compile.js'), import('./npm.js')]).then(([compiler, npm]) => ({ ...compiler, linkComponent: npm.linkComponent })));
  const runtime = options.runtime ?? loadFrameRuntime;
  const timeoutMs = options.timeoutMs ?? FRAME_TIMEOUT_MS;
  const host = document.createElement('div');
  host.className = 'mdx-component-host';
  placeholder.append(host);
  let generation = 0;
  let teardown = () => {};

  const setState = (state: 'loading' | 'ready' | 'error') => placeholder.setAttribute('data-mdx-state', state);

  const showError = (block: Pick<ComponentPlaceholder, 'name'> & { file?: string; }, error: FrameError) => {
    teardown();
    teardown = () => {};
    setState('error');
    const box = document.createElement('div');
    box.className = 'mdx-component-error';
    box.setAttribute('role', 'alert');
    const title = document.createElement('div');
    title.className = 'mdx-component-error-title';
    const icon = document.createElement('span');
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = '⚛';
    const name = document.createElement('span');
    name.textContent = block.name;
    title.append(icon, name);
    const message = document.createElement('p');
    message.className = 'mdx-component-error-message';
    message.textContent = error.message;
    const actions = document.createElement('div');
    actions.className = 'mdx-component-error-actions';
    const file = block.file;
    if (file && options.openFile) {
      const open = document.createElement('button');
      open.type = 'button';
      open.textContent = translate('mdxComponent.open', { file });
      open.addEventListener('click', () => options.openFile!(file));
      actions.append(open);
    }
    const reload = document.createElement('button');
    reload.type = 'button';
    reload.textContent = translate('mdxComponent.reload');
    reload.addEventListener('click', () => frame.reload());
    actions.append(reload);
    box.append(title, message, actions);
    if (error.stack) {
      const details = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = translate('mdxComponent.stack');
      const stack = document.createElement('pre');
      stack.textContent = error.stack;
      details.append(summary, stack);
      box.append(details);
    }
    host.replaceChildren(box);
  };

  const makeFrame = (block: Extract<ComponentPlaceholder, { file: string; }>, init: Omit<InitMessage, 'mgn' | 'v' | 'frame' | 'type' | 'theme' | 'lang'>) => {
    const id = token();
    const iframe = document.createElement('iframe');
    iframe.className = 'mdx-component-frame';
    iframe.setAttribute('sandbox', FRAME_SANDBOX);
    iframe.setAttribute('referrerpolicy', 'no-referrer');
    iframe.setAttribute('loading', 'lazy');
    iframe.title = block.name;
    const lang = document.documentElement.lang || 'en';
    // The element's colour scheme follows the mode the frame is sent, so the frame's document and its element always agree.
    const sendTheme = () => {
      const theme = frameTheme(placeholder);
      iframe.style.colorScheme = theme.mode;
      return theme;
    };
    const mode = sendTheme().mode;
    iframe.srcdoc = frameSrcdoc({ nonce: token(), frame: id, lang, mode });
    let ready = false;
    let loads = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const send = (message: ParentMessage) => iframe.contentWindow?.postMessage(message, '*');
    const onMessage = (event: MessageEvent) => {
      const own = iframe.contentWindow;
      if (!own || event.source !== own || !isFrameMessage(event.data, id)) return;
      const data = event.data;
      if (data.type === 'ready') {
        // A frame says `ready` once; a document it navigated to that says it again gets nothing.
        if (ready) return;
        ready = true;
        clearTimeout(timer);
        send({ mgn: 'mdx', v: 1, frame: id, type: 'init', theme: sendTheme(), lang, ...init });
      } else if (data.type === 'size') {
        const height = Number(data.height);
        if (!Number.isFinite(height)) return;
        iframe.style.height = `${Math.min(MAX_FRAME_HEIGHT, Math.max(0, Math.ceil(height)))}px`;
        if (placeholder.getAttribute('data-mdx-state') === 'loading') setState('ready');
      } else if (data.type === 'error') {
        showError(block, { message: frameMessage(text(data.phase, 16), text(data.message, 2_000), translate), stack: text(data.stack, 20_000) });
      }
    };
    window.addEventListener('message', onMessage);
    // The watchdog starts when the frame's document has loaded, so a lazy frame far below the view is not timed out before it loads. The
    // srcdoc document loads once; a later load once it is ready is a document the frame navigated to, which is not the component.
    const onLoad = () => {
      loads++;
      if (ready && loads > 1) return showError(block, { message: translate('mdxComponent.error.navigated') });
      if (!ready && timer === undefined) timer = setTimeout(() => showError(block, { message: translate('mdxComponent.error.noResponse') }), timeoutMs);
    };
    iframe.addEventListener('load', onLoad);
    const observer = new MutationObserver(() => {
      if (ready) send({ mgn: 'mdx', v: 1, frame: id, type: 'theme', theme: sendTheme() });
      else sendTheme();
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-theme-mode'] });
    teardown = () => {
      window.removeEventListener('message', onMessage);
      iframe.removeEventListener('load', onLoad);
      observer.disconnect();
      clearTimeout(timer);
      iframe.remove();
    };
    host.replaceChildren(iframe);
  };

  const run = async () => {
    const current = ++generation;
    teardown();
    teardown = () => {};
    host.replaceChildren();
    setState('loading');
    const stale = () => current !== generation;
    const block = readPlaceholder(placeholder);
    if ('error' in block) return showError(block, { message: translate(block.error === 'outside-repository' ? 'mdxComponent.error.outsideRepository' : 'mdxComponent.error.tag') });
    try {
      const source = await readSource(options.notebookId, block.file, mdxComponentsRevision());
      if (stale()) return;
      if ('error' in source) return showError(block, { message: sourceMessage(source, block.file, translate) });
      const { compileComponent, compileInstance, linkComponent } = await compile();
      const [component, instance] = await Promise.all([compileComponent(options.notebookId, block.file, source), compileInstance(block.openTag, block.name, block.exported)]);
      if (stale()) return;
      if ('error' in component) return showError(block, { message: compileMessage(component, translate) });
      if ('error' in instance) return showError(block, { message: compileMessage(instance, translate) });
      const revision = mdxComponentsRevision();
      const linked = await linkComponent(component.code, block.file, () => readDependencies(options.notebookId, block.file, revision));
      if (stale()) return;
      if ('error' in linked) return showError(block, { message: compileMessage(linked, translate) });
      let runtimeCode: string;
      try {
        runtimeCode = await runtime();
      } catch (error) {
        if (!stale()) showError(block, { message: translate('mdxComponent.error.runtime'), stack: error instanceof Error ? error.message : String(error) });
        return;
      }
      if (stale()) return;
      makeFrame(block, { runtime: runtimeCode, component: linked.code, stylesheets: linked.stylesheets, instance: instance.code, exported: block.exported, children: block.children });
    } catch (error) {
      if (!stale()) showError(block, { message: error instanceof Error ? error.message : String(error), stack: error instanceof Error ? error.stack : undefined });
    }
  };

  const frame: ComponentFrame = {
    reload() {
      const block = readPlaceholder(placeholder);
      if (!('error' in block)) {
        forgetComponentSource(options.notebookId, block.file);
        forgetPackageDependencies(options.notebookId, block.file);
      }
      void run();
    },
    destroy() {
      generation++;
      teardown();
      teardown = () => {};
      host.remove();
      placeholder.removeAttribute('data-mdx-state');
    },
  };
  void run();
  return frame;
}
