import type { DocumentContent } from '../../../lib/pi-agent/documents.js';
import { visibleText } from '../../../lib/pi-agent/document-feedback.js';
import { MAX_QUOTE } from './anchors.js';

/**
 * An HTML or React page Pi wrote, as one document for a sandboxed `<iframe srcdoc>`. The frame has an opaque origin and a policy that
 * loads nothing from anywhere, so the files beside the page are read through the bridge and written into it as `data:` URLs.
 */

/** Scripts and forms, as pi-better-show's own frame. Never `allow-same-origin`, which would give the page the app's origin. */
export const PAGE_SANDBOX = 'allow-scripts allow-forms';
const PAGE_CSP = "default-src data: blob:; script-src 'unsafe-inline' data: blob:; style-src 'unsafe-inline' data:; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'";
/** The most files a page may load from its folder. */
const MAX_FILES = 100;
const MAX_IMPORT_DEPTH = 4;

type ReadAsset = (path: string) => Promise<{ mime: string; data: string; }>;

/**
 * What pi-better-show gives a page in its own frame (its `client/frame.ts`): `piBetterShow.send`, forms whose action is
 * `cgi-bin:pi-answer`, and the selected text reported to the page around it, with the same messages. A pressed link stays in the
 * page: one to a place in it scrolls there, which the browser would take for the app's address, and the app is told of any other.
 */
const HOOK = `(() => {
  const app = parent.parent;
  addEventListener('load', () => parent.postMessage({ source: 'pbs-frame', type: 'loaded' }, '*'));
  const waiting = new Map();
  let count = 0;
  addEventListener('message', event => {
    const data = event.data;
    if (event.source !== app || !data || data.source !== 'pbs-host' || data.type !== 'answer-result') return;
    const resolve = waiting.get(data.answerId);
    waiting.delete(data.answerId);
    if (resolve) resolve({ accepted: data.accepted === true, ...(typeof data.reason === 'string' ? { reason: data.reason } : {}) });
  });
  const answerOf = input => {
    if (input && typeof input === 'object' && 'kind' in input && 'fields' in input) return input;
    const pairs = Symbol.iterator in input ? [...input] : Object.entries(input);
    return { kind: 'form', fields: pairs.filter(pair => typeof pair[1] === 'string') };
  };
  const send = input => new Promise(resolve => {
    const answerId = String(++count);
    waiting.set(answerId, resolve);
    app.postMessage({ source: 'pbs-frame', type: 'answer', answerId, answer: answerOf(input) }, '*');
  });
  window.piBetterShow = { send };
  document.addEventListener('submit', event => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || form.getAttribute('action') !== 'cgi-bin:pi-answer') return;
    event.preventDefault();
    send(new FormData(form, event.submitter));
  }, true);
  let reported = '';
  document.addEventListener('selectionchange', () => {
    const selection = getSelection(), active = document.activeElement;
    const field = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement;
    const text = !selection || selection.isCollapsed || field ? '' : selection.toString().trim().slice(0, ${MAX_QUOTE});
    if (text === reported) return;
    reported = text;
    app.postMessage({ source: 'pbs-frame', type: 'selection', text }, '*');
  });
  addEventListener('click', event => {
    const link = event.composedPath().find(node => node instanceof Element && node.matches('a[href], area[href]'));
    if (!link || event.defaultPrevented) return;
    event.preventDefault();
    const href = link.getAttribute('href').trim();
    if (!href.startsWith('#')) return void app.postMessage({ source: 'pbs-frame', type: 'link', href }, '*');
    let name = href.slice(1);
    try { name = decodeURIComponent(name); } catch {}
    const target = document.getElementById(name) || document.getElementsByName(name)[0];
    if (target) target.scrollIntoView();
    else if (!name || name === 'top') scrollTo(0, 0);
  });
})();`;

const base64 = (bytes: Uint8Array) => {
  let binary = '';
  for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(binary);
};
const scriptUrl = (script: string) => `data:text/javascript;charset=utf-8;base64,${base64(new TextEncoder().encode(script))}`;
const decode = (data: string) => new TextDecoder().decode(Uint8Array.from(atob(data), character => character.charCodeAt(0)));

/** `reference` as a path from the page's folder; nothing for one that names another place (a scheme, a host, the site's root) or the page itself. */
export function localReference(reference: string, folder = ''): string | undefined {
  const [path] = reference.trim().split(/[?#]/);
  if (!path || path.startsWith('/') || path.startsWith('\\') || /^[a-z][a-z0-9+.-]*:/i.test(path)) return undefined;
  try {
    return folder + decodeURIComponent(path);
  } catch {
    return folder + path;
  }
}

/** Reads each file once; one the bridge refuses is left out, so the page shows it as missing. */
function reader(read: ReadAsset) {
  const files = new Map<string, Promise<{ mime: string; data: string; } | undefined>>();
  return (path: string) => {
    const known = files.get(path);
    if (known) return known;
    const file = files.size < MAX_FILES ? read(path).catch(() => undefined) : Promise.resolve(undefined);
    files.set(path, file);
    return file;
  };
}
type Reader = ReturnType<typeof reader>;
/** What would end the `<style>` a sheet is written into. */
const CLOSING_STYLE = /<\/(style)/gi;

async function replaceAll(text: string, pattern: RegExp, replacement: (match: RegExpExecArray) => Promise<string>): Promise<string> {
  let result = '', from = 0;
  for (const match of text.matchAll(pattern)) {
    result += text.slice(from, match.index) + await replacement(match as RegExpExecArray);
    from = match.index + match[0].length;
  }
  return result + text.slice(from);
}

/** A style sheet with its local imports and files written in; `folder` is the sheet's own, from the page's. */
async function inlineCss(css: string, folder: string, file: Reader, depth = 0): Promise<string> {
  const imported = await replaceAll(css, /@import\s+(?:url\(\s*)?(["']?)([^"')\s;]+)\1\s*\)?([^;]*);/gi, async ([whole, , reference, media]) => {
    const path = localReference(reference, folder), found = path && depth < MAX_IMPORT_DEPTH ? await file(path) : undefined;
    if (!path || !found) return path ? '' : whole;
    const sheet = await inlineCss(decode(found.data), path.slice(0, path.lastIndexOf('/') + 1), file, depth + 1);
    return media.trim() ? `@media ${media.trim()} {${sheet}}` : sheet;
  });
  return replaceAll(imported, /url\(\s*(["']?)([^"')]+)\1\s*\)/gi, async ([whole, , reference]) => {
    const path = localReference(reference, folder), found = path ? await file(path) : undefined;
    return found ? `url("data:${found.mime};base64,${found.data}")` : whole;
  });
}

/** The page's HTML with its policy and the hook first, and the files of its folder written in. */
async function htmlPage(text: string, read: ReadAsset): Promise<string> {
  const file = reader(read);
  const page = new DOMParser().parseFromString(text, 'text/html');
  const jobs: Promise<unknown>[] = [];
  const dataUrl = async (reference: string) => {
    const path = localReference(reference), found = path ? await file(path) : undefined;
    return found && `data:${found.mime};base64,${found.data}`;
  };
  for (const element of page.querySelectorAll('img[src], source[src], input[type="image"][src], script[src]')) {
    jobs.push(
      dataUrl(element.getAttribute('src')!).then(url => {
        if (url) element.setAttribute('src', url);
      }),
    );
  }
  for (const element of page.querySelectorAll('image')) {
    for (const name of ['href', 'xlink:href']) {
      const reference = element.getAttribute(name);
      if (reference) jobs.push(dataUrl(reference).then(url => url && element.setAttribute(name, url)));
    }
  }
  for (const element of page.querySelectorAll('[srcset]')) {
    jobs.push(
      Promise.all(
        element.getAttribute('srcset')!.split(/,\s+/).map(async candidate => {
          const [reference, ...size] = candidate.trim().split(/\s+/);
          return [await dataUrl(reference) ?? reference, ...size].join(' ');
        }),
      ).then(candidates => element.setAttribute('srcset', candidates.join(', '))),
    );
  }
  for (const link of page.querySelectorAll('link[rel~="stylesheet" i][href]')) {
    const path = localReference(link.getAttribute('href')!);
    if (!path) continue;
    jobs.push(
      file(path).then(async found => {
        if (!found) return;
        const style = page.createElement('style');
        const media = link.getAttribute('media');
        if (media) style.setAttribute('media', media);
        style.textContent = (await inlineCss(decode(found.data), path.slice(0, path.lastIndexOf('/') + 1), file)).replaceAll(CLOSING_STYLE, '<\\/$1');
        link.replaceWith(style);
      }),
    );
  }
  for (const style of page.querySelectorAll('style')) {
    jobs.push(
      inlineCss(style.textContent ?? '', '', file).then(css => {
        style.textContent = css.replaceAll(CLOSING_STYLE, '<\\/$1');
      }),
    );
  }
  for (const element of page.querySelectorAll('[style*="url(" i]')) jobs.push(inlineCss(element.getAttribute('style')!, '', file).then(css => element.setAttribute('style', css)));
  await Promise.all(jobs);
  const policy = page.createElement('meta');
  policy.setAttribute('http-equiv', 'Content-Security-Policy');
  policy.setAttribute('content', PAGE_CSP);
  const hook = page.createElement('script');
  hook.setAttribute('src', scriptUrl(HOOK));
  page.head.prepend(policy, hook);
  return `${page.doctype || !text.trim() ? '<!doctype html>' : ''}${page.documentElement.outerHTML}`;
}

/** The `srcdoc` of a page: an HTML document, or the bundle pi-better-show built of a React one. */
export function pageDocument({ kind, text = '', script }: Pick<DocumentContent, 'kind' | 'text' | 'script'>, read: ReadAsset): Promise<string> {
  if (kind === 'html') return htmlPage(text, read);
  return Promise.resolve(`<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${PAGE_CSP}"><meta charset="utf-8"><script src="${scriptUrl(HOOK)}"></script></head><body><div id="pbs-root"></div><script src="${scriptUrl(script ?? '')}"></script></body></html>`);
}

const attribute = (text: string) => text.replaceAll('&', '&amp;').replaceAll('"', '&quot;');

/**
 * The document of the outer frame, which holds the page in a frame of its own. A page may always send its own frame to another address,
 * and nothing in the page's own policy stops that; the policy of the document around it does (`frame-src`), before any request leaves.
 * The outer script tells the app of a second load, or a first one that the page's hook does not report, which is the browser's notice in place of the page.
 */
export function framedPage(page: string): string {
  return `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${PAGE_CSP}"><style>html, body { height: 100%; margin: 0; overflow: hidden; } iframe { display: block; width: 100%; height: 100%; border: 0; }</style><script>let loads = 0, reported = 0; addEventListener('message', event => { if (event.source === frames[0] && event.data?.source === 'pbs-frame' && event.data.type === 'loaded') reported++; }); const loaded = () => { const load = ++loads; setTimeout(() => { if (load > 1 || reported < load) parent.postMessage({ source: 'mygitnotes-frame', type: 'left' }, '*'); }, 1000); };</script></head><body><iframe sandbox="${PAGE_SANDBOX}" referrerpolicy="no-referrer" onload="loaded()" srcdoc="${attribute(page)}"></iframe></body></html>`;
}

/** The page's own window, inside the outer frame's. */
export const pageWindow = (outer: Window | null | undefined): Window | undefined => outer?.length ? outer[0] : undefined;

/** Whether the outer frame says that its page has gone elsewhere. */
export const pageLeft = (event: Pick<MessageEvent, 'source' | 'data'>, outer: unknown): boolean => {
  const data = event.data as Record<string, unknown> | null;
  return Boolean(outer) && event.source === outer && typeof data === 'object' && data?.source === 'mygitnotes-frame' && data.type === 'left';
};

export interface PageAnswer {
  answerId: string;
  kind: string;
  fields: [string, string][];
}

/** The kinds pi-better-show puts into words. Another would come out without any, so the person could not see what they send. */
const ANSWER_KINDS: readonly string[] = ['form', 'review', 'feedback', 'pick', 'suggest', 'checklist'];
const MAX_FIELDS = 200;
const MAX_FIELD_LENGTH = 20_000;
const MAX_LINK = 2048;

/** What a message from the page says, in the shape the hook sends; anything else is nothing, as the page itself can post what it likes. */
export function pageMessage(event: Pick<MessageEvent, 'source' | 'origin' | 'data'>, frame: unknown): { selection: string; } | { link: string; } | { answer: PageAnswer; } | undefined {
  if (!frame || event.source !== frame || event.origin !== 'null') return undefined;
  const data = event.data as Record<string, unknown> | null;
  if (typeof data !== 'object' || data?.source !== 'pbs-frame') return undefined;
  if (data.type === 'selection') return typeof data.text === 'string' ? { selection: visibleText(data.text.slice(0, MAX_QUOTE)) } : undefined;
  if (data.type === 'link') return typeof data.href === 'string' && data.href && data.href.length <= MAX_LINK ? { link: visibleText(data.href) } : undefined;
  if (data.type !== 'answer' || typeof data.answerId !== 'string' || typeof data.answer !== 'object' || data.answer === null) return undefined;
  const { kind, fields } = data.answer as { kind?: unknown; fields?: unknown; };
  if (typeof kind !== 'string' || !ANSWER_KINDS.includes(kind) || !Array.isArray(fields) || fields.length > MAX_FIELDS) return undefined;
  const sound = fields.every((field): field is [string, string] => Array.isArray(field) && field.length === 2 && field.every(part => typeof part === 'string' && part.length <= MAX_FIELD_LENGTH));
  return sound ? { answer: { answerId: data.answerId, kind, fields: fields.map(([name, value]) => [visibleText(name), visibleText(value)]) } } : undefined;
}
