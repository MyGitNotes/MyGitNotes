// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { framedPage, localReference, PAGE_SANDBOX, pageDocument, pageMessage } from './page-frame.js';

const encoded = (text: string) => btoa(text);
const folder: Record<string, { mime: string; data: string; }> = { 'img/a.png': { mime: 'image/png', data: encoded('png') }, 'css/style.css': { mime: 'text/css', data: encoded('@import "more.css" print; p { background: url(../img/a.png) } i::after { content: "</style><script>1</script>" }') }, 'css/more.css': { mime: 'text/css', data: encoded('b { color: red }') }, 'app.js': { mime: 'text/javascript', data: encoded('run()') } };
const read = () => vi.fn(async (path: string) => folder[path.replace('css/../', '')] ?? Promise.reject(new Error('refused')));
const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');

it('gives a page a policy that loads nothing from elsewhere, before anything of its own', async () => {
  const page = parse(await pageDocument({ kind: 'html', text: '<!doctype html><title>T</title><script>own()</script><p>Hello' }, read()));
  const [policy, hook] = page.head.children;
  expect(policy.getAttribute('http-equiv')).toBe('Content-Security-Policy');
  expect(policy.getAttribute('content')).toContain("connect-src 'none'");
  expect(policy.getAttribute('content')).not.toMatch(/https?:|\*|'self'/);
  expect(hook.getAttribute('src')).toMatch(/^data:text\/javascript/);
  expect(page.body.textContent).toContain('Hello');
  expect(PAGE_SANDBOX).not.toMatch(/same-origin|popups|top-navigation/);
});

it("writes the files of the page's folder in, and leaves other addresses to the policy", async () => {
  const asset = read();
  const page = parse(await pageDocument({ kind: 'html', text: '<link rel="stylesheet" href="css/style.css"><img src="./img/a.png?v=1"><img src="https://x.example/a.png"><img src="/etc/a.png"><script src="app.js"></script><img src="none.png">' }, asset));
  const images = [...page.querySelectorAll('img')].map(image => image.getAttribute('src'));
  expect(images).toEqual([null, 'https://x.example/a.png', '/etc/a.png', 'none.png'].map(source => source ?? images[0]));
  expect(asset.mock.calls.map(([path]) => path)).toContain('./img/a.png');
  expect(asset.mock.calls.flat().some(path => path.includes('etc') || path.includes('x.example'))).toBe(false);
  expect(page.querySelector('script[src]:not(head script)')?.getAttribute('src')).toBe(`data:text/javascript;base64,${encoded('run()')}`);
  const style = page.querySelector('style')!.textContent!;
  expect(style).toContain('@media print {b { color: red }}');
  expect(style).toContain(`url("data:image/png;base64,${encoded('png')}")`);
  // What the sheet holds cannot leave its element and become markup.
  expect(page.querySelectorAll('script:not([src])')).toHaveLength(0);
});

it('runs a React page from the bundle alone', async () => {
  const page = parse(await pageDocument({ kind: 'react', script: 'const a = "</script>寫"' }, read()));
  expect(page.querySelector('#pbs-root')).not.toBeNull();
  const source = page.body.querySelector('script')!.getAttribute('src')!;
  expect(new TextDecoder().decode(Uint8Array.from(atob(source.split(',')[1]), c => c.charCodeAt(0)))).toBe('const a = "</script>寫"');
});

it.each([['a b.png', 'a b.png'], ['a%20b.png#x', 'a b.png'], ['/a.png', undefined], ['//h/a.png', undefined], ['data:x', undefined], ['HTTPS://h/a', undefined], ['#top', undefined], ['100%.png', '100%.png']])('reads %s as a file beside the page', (reference, path) => {
  expect(localReference(reference)).toBe(path);
});

it('hears only its own frame, and only the shapes the hook sends', () => {
  const frame = {};
  const say = (data: unknown, source: unknown = frame, origin = 'null') => pageMessage({ source: source as Window, origin, data }, frame);
  const answer = { source: 'pbs-frame', type: 'answer', answerId: '1', answer: { kind: 'form', fields: [['a', 'b']] } };
  expect(say(answer)).toEqual({ answer: { answerId: '1', kind: 'form', fields: [['a', 'b']] } });
  expect(say({ source: 'pbs-frame', type: 'selection', text: 'x'.repeat(5000) })).toEqual({ selection: 'x'.repeat(2000) });
  expect(say(answer, {})).toBeUndefined();
  expect(say(answer, frame, 'https://app.example')).toBeUndefined();
  for (const data of [null, 'x', { ...answer, source: 'other' }, { ...answer, answerId: 1 }, { ...answer, answer: { kind: 'form', fields: [['a', 1]] } }, { ...answer, answer: { kind: 'form', fields: 'a' } }]) expect(say(data)).toBeUndefined();
});

/** Runs the hook of a page in this window, which is its own parent here; answers what it says to the app. */
async function hooked(body: string) {
  const page = parse(await pageDocument({ kind: 'html', text: body }, read()));
  const hook = page.querySelector('script[src^="data:"]')!.getAttribute('src')!;
  document.body.innerHTML = page.body.innerHTML;
  const said = vi.spyOn(window, 'postMessage').mockImplementation(() => {});
  new Function(atob(hook.split(',')[1]))();
  return () => said.mock.calls.map(([message]) => message as unknown);
}

it('scrolls to the target of a link inside the page, and hands any other link to the app', async () => {
  const says = await hooked('<a id="in" href="#costs%20now"><b>Costs</b></a><a id="out" href="https://example.com/a">Out</a><a id="own" href="x.html">Own</a><h2 id="costs now">Costs</h2>');
  const target = document.getElementById('costs now')!;
  target.scrollIntoView = vi.fn();
  const press = (selector: string) => document.querySelector(selector)!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));
  expect(press('#in b')).toBe(false);
  expect(target.scrollIntoView).toHaveBeenCalledTimes(1);
  expect(press('#out')).toBe(false);
  document.querySelector('#own')!.addEventListener('click', event => event.preventDefault());
  expect(press('#own')).toBe(false);
  // The page took the last click itself.
  expect(says()).toEqual([{ source: 'pbs-frame', type: 'link', href: 'https://example.com/a' }]);
});

it('tells the app of a load the page did not report, as when a script sends it away before it has loaded', () => {
  vi.useFakeTimers();
  try {
    const script = parse(framedPage('<p>x</p>')).querySelector('script')!.textContent!;
    const parent = { postMessage: vi.fn() }, page = {};
    let hear: (event: object) => void = () => {};
    const loaded = new Function('parent', 'frames', 'addEventListener', `${script}; return loaded;`)(parent, [page], (_: string, listener: typeof hear) => hear = listener) as () => void;
    const report = (source: object) => hear({ source, data: { source: 'pbs-frame', type: 'loaded' } });
    loaded();
    report(page);
    vi.runAllTimers();
    expect(parent.postMessage).not.toHaveBeenCalled();
    report({});
    loaded();
    vi.runAllTimers();
    expect(parent.postMessage).toHaveBeenCalledWith({ source: 'mygitnotes-frame', type: 'left' }, '*');
  } finally {
    vi.useRealTimers();
  }
});

it('hears no answer of a kind it does not know', () => {
  const frame = {};
  const say = (kind: string) => pageMessage({ source: frame as Window, origin: 'null', data: { source: 'pbs-frame', type: 'answer', answerId: '1', answer: { kind, fields: [['a', 'b']] } } }, frame);
  expect(['form', 'review', 'feedback', 'pick', 'suggest', 'checklist'].map(kind => say(kind) !== undefined)).toEqual(Array(6).fill(true));
  expect(['other', '', 'constructor'].map(say)).toEqual([undefined, undefined, undefined]);
});
