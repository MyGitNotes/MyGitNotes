// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { publishMdxComponents } from '../lib/mdx-components/availability.js';
import type { ComponentFrameOptions } from '../lib/mdx-components/frame.js';
import type { ComponentSource } from '../lib/mdx-components/source.js';
import { filesRoute } from '../lib/routes.js';

const { stop, hydrate, hydratePdf, mount, frames, sources, navigate } = vi.hoisted(() => {
  const stop = vi.fn();
  const frames: { placeholder: HTMLElement; options: ComponentFrameOptions; reload: ReturnType<typeof vi.fn>; destroy: ReturnType<typeof vi.fn>; }[] = [];
  const mount = vi.fn((placeholder: HTMLElement, options: ComponentFrameOptions) => {
    const frame = { placeholder, options, reload: vi.fn(), destroy: vi.fn() };
    frames.push(frame);
    return frame;
  });
  /** What each component file reads as, by `revision:file`; a file not named answers its first hash. */
  const sources = new Map<string, ComponentSource>();
  return { stop, hydrate: vi.fn(() => stop), hydratePdf: vi.fn(() => () => {}), mount, frames, sources, navigate: vi.fn() };
});
vi.mock('../lib/mermaid.js', () => ({ hydrateMermaid: hydrate }));
vi.mock('../lib/annotations/pdf-figure.js', () => ({ hydratePdfFigures: hydratePdf }));
vi.mock('../lib/i18n/index.js', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../lib/mdx-components/frame.js', () => ({ mountComponentFrame: mount }));
vi.mock('../lib/mdx-components/source.js', () => ({ componentSource: vi.fn(async (_notebookId: string, file: string, revision: string) => sources.get(`${revision}:${file}`) ?? { content: 'v1', hash: 'h1' }) }));
vi.mock('react-router-dom', async importOriginal => ({ ...await importOriginal<typeof import('react-router-dom')>(), useNavigate: () => navigate }));

import { NoteHtml } from './NoteHtml.js';
import { WorkspaceLinks } from './WorkspaceLinks.js';

const CHART = 'notes/nb1/components/Chart.tsx';
/** A component block's placeholder as `renderNote` writes it, with its chip. */
const block = (name = 'Chart', file = CHART) => `<div class="mdx-component" data-mdx-name="${name}" data-mdx-file="${file}" data-mdx-export="default" data-mdx-tag="%3C${name}%20%2F%3E"><span class="mdx-component-tag">⚛ ${name}</span></div>`;
const NOTE = `<p>Before</p>${block()}<p>After</p>`;

beforeEach(() => {
  frames.length = 0;
  sources.clear();
  publishMdxComponents({ on: true, revision: 'r1' });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  publishMdxComponents({ on: false, revision: '' });
});

it('draws the diagrams in the mounted HTML and again when the HTML changes', () => {
  const html = '<div class="note-mermaid"><pre>graph LR</pre></div>';
  const { container, rerender, unmount } = render(<NoteHtml className='prose-custom' html={html} />);
  expect(hydrate).toHaveBeenCalledTimes(1);
  expect(hydrate).toHaveBeenLastCalledWith(container.querySelector('[data-markdown-view]'), { errorLabel: 'mermaid.error' });
  rerender(<NoteHtml className='prose-custom' html={html + '<p>more</p>'} />);
  expect(hydrate).toHaveBeenCalledTimes(2);
  expect(stop).toHaveBeenCalledTimes(1);
  unmount();
  expect(stop).toHaveBeenCalledTimes(2);
});

it('draws nothing in untrusted HTML, whatever classes it carries', () => {
  render(<NoteHtml className='prose-custom' html={'<section class="note-mermaid"><pre>graph LR</pre></section><figure class="ann-pdf"><div class="ann-pages"></div></figure>' + block()} notebookId='nb1' components untrusted />);
  expect(hydrate).not.toHaveBeenCalled();
  expect(hydratePdf).not.toHaveBeenCalled();
  expect(mount).not.toHaveBeenCalled();
});

it('runs component blocks only where the surface asks for them and the deployment has them on; elsewhere the chip stays', () => {
  const { container, rerender } = render(<NoteHtml className='prose-custom' html={NOTE} notebookId='nb1' />);
  expect(mount).not.toHaveBeenCalled();
  expect(container.querySelector('.mdx-component-tag')).toHaveProperty('textContent', '⚛ Chart');
  act(() => publishMdxComponents({ on: false, revision: 'r1' }));
  rerender(<NoteHtml className='prose-custom' html={NOTE} notebookId='nb1' components />);
  expect(mount).not.toHaveBeenCalled();
  act(() => publishMdxComponents({ on: true, revision: 'r1' }));
  expect(mount).toHaveBeenCalledTimes(1);
  expect(frames[0].placeholder).toBe(container.querySelector('.mdx-component'));
  expect(frames[0].options.notebookId).toBe('nb1');
  // Turned off again, the frame goes and the chip is back.
  act(() => publishMdxComponents({ on: false, revision: 'r1' }));
  expect(frames[0].destroy).toHaveBeenCalledTimes(1);
});

it("runs nothing without the note's notebook, and leaves a placeholder written inside another one's children as it is", () => {
  render(<NoteHtml className='prose-custom' html={NOTE} components />);
  expect(mount).not.toHaveBeenCalled();
  cleanup();
  const nested = `<div class="mdx-component" data-mdx-name="Outer" data-mdx-file="${CHART}" data-mdx-export="default" data-mdx-tag="%3COuter%3E"><div class="mdx-component-children">${block('Inner')}</div></div>`;
  render(<NoteHtml className='prose-custom' html={nested} notebookId='nb1' components />);
  expect(frames.map(frame => frame.placeholder.dataset.mdxName)).toEqual(['Outer']);
});

it('mounts a frame once its block comes within a screen of view, and takes every frame down when the HTML changes or the view goes', () => {
  const observed: { target: Element; margin?: string; notify: (near: boolean) => void; }[] = [];
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(private callback: IntersectionObserverCallback, private options: IntersectionObserverInit = {}) {}
      observe(target: Element) {
        observed.push({ target, margin: this.options.rootMargin, notify: near => this.callback([{ target, isIntersecting: near } as unknown as IntersectionObserverEntry], this as unknown as IntersectionObserver) });
      }
      unobserve() {}
      disconnect() {}
    },
  );
  const { container, rerender, unmount } = render(<NoteHtml className='prose-custom' html={NOTE + block('Other')} notebookId='nb1' components />);
  expect(observed.map(entry => (entry.target as HTMLElement).dataset.mdxName)).toEqual(['Chart', 'Other']);
  expect(observed[0].margin).toBe('100% 100% 100% 100%');
  expect(mount).not.toHaveBeenCalled();
  act(() => observed[1].notify(true));
  expect(frames.map(frame => frame.placeholder.dataset.mdxName)).toEqual(['Other']);
  // Leaving view and coming back keeps the one frame.
  act(() => observed[1].notify(false));
  act(() => observed[1].notify(true));
  expect(mount).toHaveBeenCalledTimes(1);
  rerender(<NoteHtml className='prose-custom' html={NOTE + block('Other') + '<p>more</p>'} notebookId='nb1' components />);
  expect(frames[0].destroy).toHaveBeenCalledTimes(1);
  expect(container.querySelectorAll('.mdx-component')).toHaveLength(2);
  act(() => observed.at(-2)!.notify(true));
  expect(mount).toHaveBeenCalledTimes(2);
  unmount();
  expect(frames[1].destroy).toHaveBeenCalledTimes(1);
});

it('builds a frame again on a new workspace revision only when its own file changed there', async () => {
  render(<NoteHtml className='prose-custom' html={block() + block('Table', 'notes/nb1/components/Table.tsx')} notebookId='nb1' components />);
  expect(mount).toHaveBeenCalledTimes(2);
  sources.set('r2:notes/nb1/components/Table.tsx', { content: 'v2', hash: 'h2' });
  await act(async () => publishMdxComponents({ on: true, revision: 'r2' }));
  await vi.waitFor(() => expect(mount).toHaveBeenCalledTimes(3));
  expect(frames[0].destroy).not.toHaveBeenCalled();
  expect(frames[1].destroy).toHaveBeenCalledTimes(1);
  expect(frames[2].placeholder.dataset.mdxName).toBe('Table');
  // A file that was missing and now reads builds its frame again too; one still the same does not.
  sources.set('r3:notes/nb1/components/Table.tsx', { content: 'v2', hash: 'h2' });
  sources.set('r3:' + CHART, { error: 'missing' });
  await act(async () => publishMdxComponents({ on: true, revision: 'r3' }));
  await vi.waitFor(() => expect(mount).toHaveBeenCalledTimes(4));
  expect(frames[3].placeholder.dataset.mdxName).toBe('Chart');
  expect(frames[2].destroy).not.toHaveBeenCalled();
});

it('keeps the height a block last drew at while the same block is drawn again, until its new frame draws', async () => {
  const { container, rerender } = render(<NoteHtml className='prose-custom' html={NOTE} notebookId='nb1' components />);
  // The frame drew at 240px.
  const drawn = frames[0].placeholder;
  drawn.insertAdjacentHTML('beforeend', '<div class="mdx-component-host"><iframe class="mdx-component-frame" style="height: 240px"></iframe></div>');
  drawn.setAttribute('data-mdx-state', 'ready');
  rerender(<NoteHtml className='prose-custom' html={NOTE + '<p>typed</p>'} notebookId='nb1' components />);
  const again = container.querySelector<HTMLElement>('.mdx-component')!;
  expect(frames[1].placeholder).toBe(again);
  expect(again.style.minHeight).toBe('240px');
  again.setAttribute('data-mdx-state', 'loading');
  await act(async () => {});
  expect(again.style.minHeight).toBe('240px');
  again.setAttribute('data-mdx-state', 'ready');
  await act(async () => {});
  expect(again.style.minHeight).toBe('');
});

it('opens the component file in Files from the error box, once the open editors have saved', async () => {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode; }) => (
    <QueryClientProvider client={client}>
      <WorkspaceLinks notebooks={[]} folders={[]} onOpenNote={() => {}}>{children}</WorkspaceLinks>
    </QueryClientProvider>
  );
  render(<NoteHtml className='prose-custom' html={NOTE} notebookId='nb1' components />, { wrapper });
  await act(async () => frames[0].options.openFile!(CHART));
  expect(navigate).toHaveBeenCalledWith(filesRoute('nb1', { asset: CHART }));
});
