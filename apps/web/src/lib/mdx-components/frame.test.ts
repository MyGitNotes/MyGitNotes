// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderNote } from '../markdown.js';
import { publishMdxComponents } from './availability.js';
import { type ComponentFrameOptions, FRAME_SANDBOX, frameCsp, mountComponentFrame } from './frame.js';
import type { ComponentSource } from './source.js';

const NOTE = 'import Chart from \'../components/Chart.tsx\'\n\n<Chart data={[3, 1, 4]} title="π" />\n\n<Chart title="kids">\nSome **bold** text.\n</Chart>\n';

/** The placeholders of `note` as the app renders them, in the document. */
function placeholders(note = NOTE, path = 'notes/a/n.mdx'): HTMLElement[] {
  const article = document.createElement('article');
  article.className = 'prose-custom';
  article.innerHTML = renderNote(note, path);
  document.body.append(article);
  return [...article.querySelectorAll<HTMLElement>('.mdx-component')];
}

const translate = (key: string, params?: Record<string, string | number>) => `${key}${params ? ` ${JSON.stringify(params)}` : ''}`;
const source = async (): Promise<ComponentSource> => ({ content: 'export default () => null;', hash: 'h' });
const linkComponent = async (code: string) => ({ code, stylesheets: [] as string[] });
const compile: ComponentFrameOptions['compile'] = async () => ({ compileComponent: async () => ({ code: 'COMPONENT' }), compileInstance: async (openTag: string) => ({ code: `INSTANCE ${openTag}` }), linkComponent });

function mount(placeholder: HTMLElement, options: Partial<ComponentFrameOptions> = {}) {
  return mountComponentFrame(placeholder, { notebookId: 'nb', translate, readSource: source, compile, runtime: async () => 'RUNTIME', ...options });
}

async function frameOf(placeholder: HTMLElement): Promise<HTMLIFrameElement> {
  await vi.waitFor(() => expect(placeholder.querySelector('iframe')).not.toBeNull());
  return placeholder.querySelector('iframe')!;
}

function idOf(iframe: HTMLIFrameElement): string {
  return JSON.parse(/const frame = ("[0-9a-f]+");/.exec(iframe.srcdoc)![1]) as string;
}

function fromFrame(iframe: HTMLIFrameElement, body: Record<string, unknown>, source: MessageEventSource | null = iframe.contentWindow) {
  window.dispatchEvent(new MessageEvent('message', { data: { mgn: 'mdx', v: 1, frame: idOf(iframe), ...body }, source }));
}

beforeEach(() => publishMdxComponents({ on: true, revision: 'r1' }));

afterEach(() => {
  publishMdxComponents({ on: false, revision: '' });
  document.body.replaceChildren();
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.removeAttribute('data-theme-mode');
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('mountComponentFrame', () => {
  it('makes a frame sandboxed to scripts and new tabs only, never the same origin', async () => {
    const iframe = await frameOf((mount(placeholders()[0]), document.querySelector<HTMLElement>('.mdx-component')!));
    expect(iframe.getAttribute('sandbox')).toBe('allow-scripts allow-popups allow-popups-to-escape-sandbox');
    expect(FRAME_SANDBOX.split(' ').sort()).toEqual(['allow-popups', 'allow-popups-to-escape-sandbox', 'allow-scripts']);
    expect(iframe.getAttribute('sandbox')).not.toContain('allow-same-origin');
    expect(iframe.hasAttribute('allow')).toBe(false);
    expect(iframe.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(iframe.getAttribute('loading')).toBe('lazy');
    expect(iframe.title).toBe('Chart');
  });

  it('writes the exact CSP into the srcdoc with a fresh nonce for each frame, and runs only the nonced bootstrap', async () => {
    const [first, second] = placeholders();
    mount(first);
    mount(second);
    const docs = [(await frameOf(first)).srcdoc, (await frameOf(second)).srcdoc];
    const nonces = docs.map(doc => /'nonce-([0-9a-f]{32})'/.exec(doc)![1]);
    expect(nonces[0]).not.toBe(nonces[1]);
    docs.forEach((doc, index) => {
      const csp = `default-src 'none'; script-src 'nonce-${nonces[index]}' blob: https:; style-src 'unsafe-inline' https:; img-src https: data: blob:; font-src https: data:; media-src https: data: blob:; connect-src https:; frame-src 'none'; form-action 'none'; base-uri 'none'`;
      expect(frameCsp(nonces[index])).toBe(csp);
      expect(doc).toContain(`<meta http-equiv="Content-Security-Policy" content="${csp}">`);
      expect(doc.indexOf('Content-Security-Policy')).toBeLessThan(doc.indexOf('<script'));
      expect(doc.match(/<script/g)).toHaveLength(1);
      expect(doc).toContain(`<script nonce="${nonces[index]}">`);
    });
  });

  it('sends init only to its own frame once it is ready, and ignores a message from any other source', async () => {
    const [placeholder] = placeholders();
    mount(placeholder);
    const iframe = await frameOf(placeholder);
    const post = vi.spyOn(iframe.contentWindow!, 'postMessage');
    fromFrame(iframe, { type: 'ready' }, window);
    fromFrame(iframe, { type: 'ready' }, null);
    fromFrame(iframe, { type: 'size', height: 300 }, window);
    window.dispatchEvent(new MessageEvent('message', { data: { mgn: 'mdx', v: 1, frame: 'another', type: 'ready' }, source: iframe.contentWindow }));
    expect(post).not.toHaveBeenCalled();
    expect(iframe.style.height).toBe('');
    fromFrame(iframe, { type: 'ready' });
    expect(post).toHaveBeenCalledTimes(1);
    const [message, target] = post.mock.calls[0] as unknown as [Record<string, unknown>, string];
    expect(target).toBe('*');
    expect(message).toMatchObject({ mgn: 'mdx', v: 1, frame: idOf(iframe), type: 'init', runtime: 'RUNTIME', component: 'COMPONENT', instance: 'INSTANCE <Chart data={[3, 1, 4]} title="π" />', exported: 'default', children: null, lang: expect.any(String), theme: { mode: 'light', vars: expect.any(Object) } });
    // A second `ready`, as from a document the frame navigated to, gets nothing.
    fromFrame(iframe, { type: 'ready' });
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('passes the children HTML of a block that has them', async () => {
    const [, placeholder] = placeholders();
    mount(placeholder);
    const iframe = await frameOf(placeholder);
    const post = vi.spyOn(iframe.contentWindow!, 'postMessage');
    fromFrame(iframe, { type: 'ready' });
    expect((post.mock.calls[0][0] as { children: string; }).children).toContain('<strong>bold</strong>');
  });

  it('sets the height the frame reports, clamped to 0–20 000 px, and shows the frame in place of the chip', async () => {
    const [placeholder] = placeholders();
    mount(placeholder);
    const iframe = await frameOf(placeholder);
    expect(placeholder.getAttribute('data-mdx-state')).toBe('loading');
    fromFrame(iframe, { type: 'ready' });
    fromFrame(iframe, { type: 'size', height: 321.4 });
    expect(iframe.style.height).toBe('322px');
    expect(placeholder.getAttribute('data-mdx-state')).toBe('ready');
    fromFrame(iframe, { type: 'size', height: 1e9 });
    expect(iframe.style.height).toBe('20000px');
    fromFrame(iframe, { type: 'size', height: -40 });
    expect(iframe.style.height).toBe('0px');
    fromFrame(iframe, { type: 'size', height: 'tall' });
    expect(iframe.style.height).toBe('0px');
  });

  it('replaces the frame with the error box on an error, its stack folded, and builds a new frame on reload', async () => {
    const [placeholder] = placeholders();
    const openFile = vi.fn();
    mount(placeholder, { openFile });
    const iframe = await frameOf(placeholder);
    fromFrame(iframe, { type: 'ready' });
    fromFrame(iframe, { type: 'error', phase: 'render', message: 'Invalid hook call. <b>x</b>', stack: 'at Chart' });
    expect(placeholder.querySelector('iframe')).toBeNull();
    expect(placeholder.getAttribute('data-mdx-state')).toBe('error');
    const box = placeholder.querySelector('.mdx-component-error')!;
    expect(box.getAttribute('role')).toBe('alert');
    expect(box.querySelector('.mdx-component-error-title')!.textContent).toBe('⚛Chart');
    expect(box.querySelector('.mdx-component-error-message')!.textContent).toBe('Invalid hook call. <b>x</b>\nmdxComponent.error.hooks');
    expect(box.querySelector('b')).toBeNull();
    expect(box.querySelector('details pre')!.textContent).toBe('at Chart');
    const [open, reload] = [...box.querySelectorAll('button')];
    expect(open.textContent).toBe('mdxComponent.open {"file":"notes/components/Chart.tsx"}');
    open.click();
    expect(openFile).toHaveBeenCalledWith('notes/components/Chart.tsx');
    expect(reload.textContent).toBe('mdxComponent.reload');
    reload.click();
    const next = await frameOf(placeholder);
    expect(next).not.toBe(iframe);
    expect(placeholder.getAttribute('data-mdx-state')).toBe('loading');
  });

  it('names the URL an import could not load', async () => {
    const [placeholder] = placeholders();
    mount(placeholder);
    const iframe = await frameOf(placeholder);
    fromFrame(iframe, { type: 'ready' });
    fromFrame(iframe, { type: 'error', phase: 'import', message: 'Failed to fetch dynamically imported module: https://esm.sh/x@1', stack: '' });
    expect(placeholder.querySelector('.mdx-component-error-message')!.textContent).toBe('mdxComponent.error.urlImport {"url":"https://esm.sh/x@1"}\nFailed to fetch dynamically imported module: https://esm.sh/x@1');
    expect(placeholder.querySelector('.mdx-component-error details')).toBeNull();
  });

  it('shows 「元件沒有回應」 when a loaded frame is not ready within 10 s', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const [placeholder] = placeholders();
    mount(placeholder);
    const iframe = await frameOf(placeholder);
    // The watchdog starts on the frame's load (jsdom may have loaded it already), so a lazy frame below the view is not timed out.
    iframe.dispatchEvent(new Event('load'));
    vi.advanceTimersByTime(9_000);
    expect(placeholder.querySelector('.mdx-component-error')).toBeNull();
    vi.advanceTimersByTime(1_000);
    expect(placeholder.querySelector('.mdx-component-error-message')!.textContent).toBe('mdxComponent.error.noResponse');
  });

  it('does not time out a frame that became ready', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const [placeholder] = placeholders();
    mount(placeholder);
    const iframe = await frameOf(placeholder);
    iframe.dispatchEvent(new Event('load'));
    fromFrame(iframe, { type: 'ready' });
    vi.advanceTimersByTime(60_000);
    expect(placeholder.querySelector('.mdx-component-error')).toBeNull();
  });

  it('replaces a frame that loads another document once it is ready with the error box', async () => {
    const [placeholder] = placeholders();
    mount(placeholder);
    const iframe = await frameOf(placeholder);
    // jsdom loads the srcdoc document on its own; wait for that load, the frame's first.
    await new Promise(resolve => setTimeout(resolve, 50));
    fromFrame(iframe, { type: 'ready' });
    fromFrame(iframe, { type: 'size', height: 100 });
    expect(placeholder.querySelector('.mdx-component-error')).toBeNull();
    iframe.dispatchEvent(new Event('load'));
    expect(placeholder.querySelector('iframe')).toBeNull();
    expect(placeholder.querySelector('.mdx-component-error-message')!.textContent).toBe('mdxComponent.error.navigated');
  });

  it('runs nothing and leaves the chip where the deployment has the switch off', async () => {
    publishMdxComponents({ on: false, revision: 'r1' });
    const [placeholder] = placeholders();
    const read = vi.fn(source);
    const frame = mount(placeholder, { readSource: read });
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(placeholder.querySelector('iframe, .mdx-component-host, .mdx-component-error')).toBeNull();
    expect(placeholder.hasAttribute('data-mdx-state')).toBe(false);
    expect(placeholder.querySelector('.mdx-component-tag')).not.toBeNull();
    expect(read).not.toHaveBeenCalled();
    expect(() => (frame.reload(), frame.destroy())).not.toThrow();
    expect(placeholder.querySelector('iframe')).toBeNull();
  });

  it('gives the iframe element the colour scheme of the frame document, so the frame stays transparent in either theme', async () => {
    document.documentElement.setAttribute('data-theme-mode', 'dark');
    const [first, second] = placeholders();
    mount(first);
    const dark = await frameOf(first);
    expect(dark.srcdoc).toContain('<html lang="en" style="color-scheme:dark" data-theme="dark" class="dark">');
    expect(dark.srcdoc).toContain(':root{--background:var(--color-bg);--foreground:var(--color-text);');
    expect(dark.srcdoc).toContain('--border:var(--color-border);');
    expect(dark.srcdoc).toContain('--muted-foreground:var(--color-muted);');
    expect(dark.style.colorScheme).toBe('dark');
    document.documentElement.setAttribute('data-theme-mode', 'light');
    await vi.waitFor(() => expect(dark.style.colorScheme).toBe('light'));
    mount(second);
    const light = await frameOf(second);
    expect(light.srcdoc).toContain('style="color-scheme:light" data-theme="light">');
    expect(light.style.colorScheme).toBe('light');
  });

  it('resends the theme when the page changes its palette or mode', async () => {
    const [placeholder] = placeholders();
    document.documentElement.style.setProperty('--color-text', 'var(--ink)');
    mount(placeholder);
    const iframe = await frameOf(placeholder);
    const post = vi.spyOn(iframe.contentWindow!, 'postMessage');
    fromFrame(iframe, { type: 'ready' });
    expect((post.mock.calls[0][0] as { theme: { vars: Record<string, string>; }; }).theme.vars['--color-text']).toBe('var(--ink)');
    document.documentElement.setAttribute('data-theme-mode', 'dark');
    await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(post.mock.calls[1][0]).toMatchObject({ type: 'theme', frame: idOf(iframe), theme: { mode: 'dark' } });
    document.documentElement.setAttribute('data-theme', 'other');
    await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(3));
    document.documentElement.style.removeProperty('--color-text');
  });

  it('shows an error in place, without a frame, for a missing or undecodable open tag and a hand-written file outside the rules', async () => {
    const [placeholder] = placeholders();
    const read = vi.fn(source);
    for (const [attribute, value] of [['data-mdx-tag', '%E0%A4%A'], ['data-mdx-tag', ''], ['data-mdx-file', '../secret.tsx'], ['data-mdx-file', 'notes/.env'], ['data-mdx-export', 'a-b']] as const) {
      const copy = placeholder.cloneNode(true) as HTMLElement;
      document.body.append(copy);
      copy.setAttribute(attribute, value);
      expect(() => mount(copy, { readSource: read })).not.toThrow();
      await vi.waitFor(() => expect(copy.querySelector('.mdx-component-error-message')?.textContent).toBe('mdxComponent.error.tag'));
      expect(copy.querySelector('iframe')).toBeNull();
    }
    expect(read).not.toHaveBeenCalled();
  });

  it('shows the reason a file gave no text, or the compile error, before any frame is made', async () => {
    const cases: [Partial<ComponentFrameOptions>, string][] = [[{ readSource: async () => ({ error: 'outside-notebook' }) }, 'mdxComponent.error.outsideNotebook'], [{ readSource: async () => ({ error: 'missing' }) }, 'mdxComponent.error.missing {"file":"notes/components/Chart.tsx"}'], [{ compile: async () => ({ compileComponent: async () => ({ error: 'imports', specifiers: ['node:fs', './x.tsx'] }), compileInstance: async () => ({ code: '' }), linkComponent }) }, 'mdxComponent.error.imports {"specifiers":"node:fs, ./x.tsx"}'], [{ runtime: async () => Promise.reject(new Error('offline')) }, 'mdxComponent.error.runtime']];
    for (const [options, message] of cases) {
      const [placeholder] = placeholders();
      mount(placeholder, options);
      await vi.waitFor(() => expect(placeholder.querySelector('.mdx-component-error-message')?.textContent).toBe(message));
      expect(placeholder.querySelector('iframe')).toBeNull();
    }
  });

  it("links the compiled component against the package versions the server reads for the component's file, and sends its stylesheets", async () => {
    const [placeholder] = placeholders();
    const readDependencies = vi.fn(async () => ({ packages: [] }));
    const link = vi.fn(async (code: string, file: string, read: () => Promise<unknown>) => {
      await read();
      return { code: `LINKED ${code} ${file}`, stylesheets: ['https://esm.sh/logic-atlas@0.27.0/ground/style.css'] };
    });
    mount(placeholder, { readDependencies, compile: async () => ({ ...(await compile!()), linkComponent: link }) });
    const iframe = await frameOf(placeholder);
    expect(readDependencies).toHaveBeenCalledWith('nb', 'notes/components/Chart.tsx', 'r1');
    const post = vi.spyOn(iframe.contentWindow!, 'postMessage');
    fromFrame(iframe, { type: 'ready' });
    expect(post.mock.calls[0][0]).toMatchObject({ type: 'init', component: 'LINKED COMPONENT notes/components/Chart.tsx', stylesheets: ['https://esm.sh/logic-atlas@0.27.0/ground/style.css'] });
  });

  it('names the package and the package.json an npm import could not be found in, before any frame is made', async () => {
    const failing = (failure: Awaited<ReturnType<typeof linkComponent>> | Record<string, unknown>): Partial<ComponentFrameOptions> => ({ compile: async () => ({ ...(await compile!()), linkComponent: async () => failure as never }) });
    const cases: [Partial<ComponentFrameOptions>, string][] = [[failing({ error: 'npm-missing', package: 'recharts', packageJson: 'notes/package.json' }), 'mdxComponent.error.npmMissing {"package":"recharts","packageJson":"notes/package.json"}'], [failing({ error: 'npm-none', package: 'recharts', searched: ['notes/components/package.json', 'notes/package.json', 'package.json'] }), 'mdxComponent.error.npmNone {"package":"recharts","searched":"notes/components/package.json, notes/package.json, package.json"}'], [failing({ error: 'npm-spec', package: 'w', spec: 'workspace:*', packageJson: 'notes/package.json' }), 'mdxComponent.error.npmSpec {"package":"w","spec":"workspace:*","packageJson":"notes/package.json"}'], [failing({ error: 'package-json', packageJson: 'notes/package.json' }), 'mdxComponent.error.packageJson {"packageJson":"notes/package.json"}'], [failing({ error: 'npm-read', message: 'HTTP 500' }), 'mdxComponent.error.npmRead {"message":"HTTP 500"}'], [failing({ error: 'imports', specifiers: ['./a.tsx'] }), 'mdxComponent.error.imports {"specifiers":"./a.tsx"}']];
    for (const [options, message] of cases) {
      const [placeholder] = placeholders();
      mount(placeholder, options);
      await vi.waitFor(() => expect(placeholder.querySelector('.mdx-component-error-message')?.textContent).toBe(message));
      expect(placeholder.querySelector('iframe')).toBeNull();
    }
  });

  it('shows the error for an import that leaves the repository', async () => {
    const [placeholder] = placeholders("import C from '../../C.tsx'\n\n<C />\n", 'notes/n.mdx');
    mount(placeholder);
    await vi.waitFor(() => expect(placeholder.querySelector('.mdx-component-error-message')?.textContent).toBe('mdxComponent.error.outsideRepository'));
  });

  it('takes the frame out on destroy and leaves the chip view', async () => {
    const [placeholder] = placeholders();
    const frame = mount(placeholder);
    const iframe = await frameOf(placeholder);
    frame.destroy();
    expect(placeholder.querySelector('iframe, .mdx-component-host')).toBeNull();
    expect(placeholder.hasAttribute('data-mdx-state')).toBe(false);
    const post = vi.spyOn(iframe.contentWindow ?? window, 'postMessage');
    fromFrame(iframe, { type: 'ready' });
    expect(post).not.toHaveBeenCalled();
  });
});
