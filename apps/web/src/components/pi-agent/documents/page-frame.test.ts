// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { localReference, PAGE_SANDBOX, pageDocument, pageMessage } from './page-frame.js';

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
