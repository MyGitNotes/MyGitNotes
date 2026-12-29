// @vitest-environment jsdom
import { createElement, type ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import type { NotebookConfig } from '../lib/types.js';
import { HOVER_CARD_CLOSE_MS, HOVER_CARD_OPEN_MS } from '../lib/use-hover-card.js';
import { setNoteQueryScope } from '../lib/use-note-queries.js';
import { linkCardPosition } from './LinkPreviewCard.js';
import { WorkspaceLinks } from './WorkspaceLinks.js';

const navigate = vi.fn();
vi.mock('react-router-dom', async importOriginal => ({ ...(await importOriginal<typeof import('react-router-dom')>()), useNavigate: () => navigate }));

const notebooks: NotebookConfig[] = [{ id: 'n', title: 'Notes', root: 'notes', pathAliases: { '/posts/*': 'notes/posts/*' } }];
const BODY = '# Target\n\nThe body with $x^2$ and 中文。\n\n## Part two\n\nMore text, and [the same note](target.md).';
let client: QueryClient;
let fetcher: ReturnType<typeof vi.fn>;
/** The status the linked note `notes/posts/target.md` has; none unless a test sets it. */
let targetStatus: string | undefined;
beforeAll(() => {
  // The asset preview is a native dialog, which jsdom does not open.
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  window.localStorage.setItem('github-notes:language', 'en');
  vi.useFakeTimers();
  targetStatus = undefined;
  setNoteQueryScope({ sourceId: 'test:preview', revisions: {}, repositories: {}, drafts: {} });
  // The lookup answers the notes that exist: `notes/posts/target.md`, which a site URL names without its extension.
  fetcher = vi.fn(async (url: string, init?: RequestInit) => String(url).includes('/api/files/read') ? { ok: false, status: 404, headers: new Headers(), json: async () => ({ error: 'Not found' }) } : ({ ok: true, json: async () => String(url).includes('/assets') ? { assets: [{ name: 'pic.png', path: 'notes/posts/pic.png', rawUrl: '/raw/pic.png', hash: 'h' }] } : String(url).includes('/notes/lookup') ? { revisions: {}, notes: JSON.parse(init!.body as string).notes.filter((note: { path: string; }) => note.path === 'notes/posts/target.md').map((note: { path: string; }) => ({ ...note, id: note.path, notebookId: 'n', title: 'Target', tags: [], metadata: {}, content: BODY, ...(targetStatus ? { status: targetStatus } : {}) })) } : { revisions: {}, notes: [], total: 0 } }));
  vi.stubGlobal('fetch', fetcher);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

const link = (href: string, testId = 'link', source = 'notes/a.md') => createElement('a', { href, 'data-testid': testId, 'data-workspace-link': href, 'data-source-path': source }, 'Link text');
function mount(children: ReactNode, props: Record<string, unknown> = {}) {
  const handlers = { onOpenNote: vi.fn(), onZoomNote: vi.fn(), addToFocus: vi.fn(() => vi.fn()), ...props };
  /* eslint-disable-next-line react/no-children-prop -- The test passes the surface's children as a prop. */
  render(createElement(QueryClientProvider, { client }, createElement(WorkspaceLinks, { notebooks, folders: [], children, ...handlers })));
  return handlers;
}
const hover = async (element: HTMLElement) => {
  fireEvent.pointerOver(element, { pointerType: 'mouse' });
  await act(async () => {
    vi.advanceTimersByTime(HOVER_CARD_OPEN_MS);
  });
  // The card reads its target once it opens.
  await act(async () => {
    await vi.runOnlyPendingTimersAsync();
  });
};
const card = () => screen.queryByRole('group', { name: /^Preview of/ });

/**
 * jsdom lays nothing out: puts the link at `linkTop` and draws the card as tall as what it holds (a loading line of 40px, then the
 * note) under the stylesheet's 60vh and the `max-height` it is held to at that moment.
 */
function layOut(linkTop: () => number, noteHeight = 1000) {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function(this: HTMLElement) {
    if (this.matches('[data-testid="link"]')) return new DOMRect(100, linkTop(), 80, 20);
    if (!this.matches('[data-link-preview]')) return new DOMRect();
    const held = Number(/([\d.]+)px/.exec(this.style.maxHeight)?.[1] ?? Infinity);
    return new DOMRect(0, 0, 480, Math.min(this.querySelector('.link-preview-body') ? noteHeight : 40, window.innerHeight * 0.6, held));
  });
}

it('opens a card after the pointer rests on an internal link, with the note title and its body as the read view renders it', async () => {
  mount(link('/posts/target/'));
  fireEvent.pointerOver(screen.getByTestId('link'), { pointerType: 'mouse' });
  act(() => vi.advanceTimersByTime(HOVER_CARD_OPEN_MS - 1));
  expect(card()).toBeNull();
  await hover(screen.getByTestId('link'));
  const shown = card()!;
  expect(shown).toBeInTheDocument();
  expect(within(shown).getByRole('button', { name: 'Target' })).toBeInTheDocument();
  expect(shown.querySelector('.link-preview-body [data-markdown-view] .katex')).not.toBeNull();
  expect(shown.querySelector('.link-preview-body')).toHaveTextContent('中文');
  expect(within(shown).getByRole('button', { name: 'Open in zoom' })).toBeInTheDocument();
  // Outside a Focus pane there is no Focus to add to.
  expect(within(shown).queryByRole('button', { name: 'Add to Focus' })).toBeNull();
});

it("shows the note with this browser's draft over it, as the note's own views do", async () => {
  const committed = { id: 'notes/posts/target.md', path: 'notes/posts/target.md', notebookId: 'n', title: 'Target', tags: [], metadata: {}, content: BODY };
  const note = { ...committed, title: 'Target (draft)', content: '# Target\n\nThe draft says 尚未簽入。' };
  setNoteQueryScope({ sourceId: 'test:preview', revisions: {}, repositories: {}, drafts: { 'n:notes/posts/target.md': { note, base: committed } } });
  mount(link('/posts/target/'));
  await hover(screen.getByTestId('link'));
  expect(within(card()!).getByRole('button', { name: 'Target (draft)' })).toBeInTheDocument();
  expect(card()!.querySelector('.link-preview-body')).toHaveTextContent('尚未簽入');
});

it('opens the card inside a modal dialog that holds the link, so it is not hidden under the dialog', async () => {
  mount([createElement('dialog', { key: 'd', open: true, 'data-testid': 'dialog' }, link('/posts/target/', 'in-dialog')), link('/posts/target/', 'outside')]);
  await hover(screen.getByTestId('in-dialog'));
  expect(card()!.parentElement).toBe(screen.getByTestId('dialog'));
  fireEvent.keyDown(document.body, { key: 'Escape' });
  fireEvent.pointerOut(screen.getByTestId('in-dialog'));
  await hover(screen.getByTestId('outside'));
  expect(card()!.parentElement).toBe(document.body);
});

it('gives a web link no card and keeps a touch from opening one', async () => {
  mount([link('https://example.com/a', 'web'), link('/posts/target/', 'internal')]);
  await hover(screen.getByTestId('web'));
  expect(card()).toBeNull();
  fireEvent.pointerOver(screen.getByTestId('internal'), { pointerType: 'touch' });
  await act(async () => {
    vi.advanceTimersByTime(HOVER_CARD_OPEN_MS * 2);
  });
  expect(card()).toBeNull();
});

it('follows the link from the title as clicking it would, and opens zoom from its action', async () => {
  const handlers = mount(link('/posts/target/#part-two'));
  await hover(screen.getByTestId('link'));
  await act(async () => {
    fireEvent.click(within(card()!).getByRole('button', { name: 'Target' }));
  });
  expect(handlers.onOpenNote).toHaveBeenCalledWith(expect.objectContaining({ path: 'notes/posts/target.md', content: undefined }), 'part-two', screen.getByTestId('link'));
  expect(card()).toBeNull();
  fireEvent.pointerOut(screen.getByTestId('link'));
  await hover(screen.getByTestId('link'));
  await act(async () => {
    fireEvent.click(within(card()!).getByRole('button', { name: 'Open in zoom' }));
  });
  expect(handlers.onZoomNote).toHaveBeenCalledWith(expect.objectContaining({ path: 'notes/posts/target.md', content: undefined }), 'part-two');
});

it("follows a link inside the card as links follow, from where the card's own link is, and opens no card for it", async () => {
  const handlers = mount(link('/posts/target/'));
  await hover(screen.getByTestId('link'));
  const inner = card()!.querySelector<HTMLElement>('.link-preview-body [data-workspace-link]')!;
  expect(inner).toHaveTextContent('the same note');
  await hover(inner);
  expect(screen.getAllByRole('group', { name: /^Preview of/ })).toHaveLength(1);
  await act(async () => {
    fireEvent.click(inner);
  });
  expect(handlers.onOpenNote).toHaveBeenCalledWith(expect.objectContaining({ path: 'notes/posts/target.md' }), '', screen.getByTestId('link'));
  expect(card()).toBeNull();
});

it('follows the link in a new tab from the title on a Cmd or Ctrl click, as the link itself does', async () => {
  const windowOpen = vi.fn();
  vi.stubGlobal('open', windowOpen);
  const handlers = mount(link('/posts/target/#part-two'));
  await hover(screen.getByTestId('link'));
  await act(async () => {
    fireEvent.click(within(card()!).getByRole('button', { name: 'Target' }), { metaKey: true });
  });
  expect(windowOpen).toHaveBeenCalledWith('/notebooks/n/notes/posts/target.md#part-two', '_blank', 'noopener,noreferrer');
  expect(handlers.onOpenNote).not.toHaveBeenCalled();
});

it('offers Add to Focus only for a link inside a Focus pane, through the Focus flow', async () => {
  const add = vi.fn();
  const handlers = mount(createElement('div', { 'data-focus-pane': '0' }, link('/posts/target/')), { addToFocus: vi.fn(() => add) });
  await hover(screen.getByTestId('link'));
  await act(async () => {
    fireEvent.click(within(card()!).getByRole('button', { name: 'Add to Focus' }));
  });
  expect(handlers.addToFocus).toHaveBeenCalledWith(expect.objectContaining({ path: 'notes/posts/target.md', content: BODY }));
  expect(add).toHaveBeenCalledTimes(1);
});

it('says a missing target is missing, and opens a card from keyboard focus and closes it on Escape', async () => {
  mount(link('/elsewhere/nowhere/'));
  fireEvent.focusIn(screen.getByTestId('link'));
  await act(async () => {
    vi.advanceTimersByTime(HOVER_CARD_OPEN_MS);
  });
  await act(async () => {
    await vi.runOnlyPendingTimersAsync();
  });
  expect(within(card()!).getByRole('alert')).toHaveTextContent('The linked item or heading was not found.');
  fireEvent.keyDown(document.body, { key: 'Escape' });
  expect(card()).toBeNull();
});

it('says what a file is without reading it', async () => {
  mount(link('/posts/notes.bin'));
  await hover(screen.getByTestId('link'));
  expect(card()).toHaveTextContent('File');
  expect(card()).toHaveTextContent('notes/posts/notes.bin');
  expect(fetcher.mock.calls.some(([url]) => String(url).includes('/api/files/read'))).toBe(false);
});

it('says a link to a note that is not there is missing, not a file', async () => {
  mount(link('/posts/gone.md'));
  await hover(screen.getByTestId('link'));
  expect(within(card()!).getByRole('alert')).toHaveTextContent('The linked item or heading was not found.');
  expect(card()).not.toHaveTextContent('File');
});

it('says a broken extensionless link inside a notebook is missing, not a file', async () => {
  mount(link('/posts/old-short-slug'));
  await hover(screen.getByTestId('link'));
  expect(within(card()!).getByRole('alert')).toHaveTextContent('The linked item or heading was not found.');
  expect(card()).not.toHaveTextContent('File');
});

it("lists a notebook's assets once for a link's card and its click", async () => {
  // Kept as the app keeps it; a collected query would only stand for the fake clock's jump to its collection.
  client.setDefaultOptions({ queries: { retry: false, gcTime: Infinity } });
  mount(link('/posts/pic.png'));
  await hover(screen.getByTestId('link'));
  expect(card()).toHaveTextContent('Asset');
  const listings = () => fetcher.mock.calls.filter(([url]) => String(url).includes('/assets?')).length;
  expect(listings()).toBe(1);
  await act(async () => {
    fireEvent.click(screen.getByTestId('link'));
  });
  expect(screen.getByText('Open original')).toBeInTheDocument();
  expect(listings()).toBe(1);
});

it('keeps the card while the pointer crosses into it and closes it after leaving both', async () => {
  mount(link('/posts/target/'));
  await hover(screen.getByTestId('link'));
  const shown = card()!;
  fireEvent.pointerOut(screen.getByTestId('link'), { relatedTarget: shown });
  fireEvent.pointerEnter(shown);
  act(() => vi.advanceTimersByTime(HOVER_CARD_CLOSE_MS * 3));
  expect(card()).toBeInTheDocument();
  fireEvent.pointerLeave(shown);
  act(() => vi.advanceTimersByTime(HOVER_CARD_CLOSE_MS));
  expect(card()).toBeNull();
});

describe('a link in a notebook published as a site', () => {
  // A notebook is published as a site when a site path alias maps onto its root.
  const site: NotebookConfig = { id: 'n', title: 'Notes', root: 'notes', pathAliases: { '/posts/*': 'notes/*' }, statuses: ['draft', { name: 'published', label: { en: 'Live' } }, 'archived'], published_statuses: ['published'] };
  const warning = (shown: HTMLElement) => shown.querySelector('.link-preview-warning');

  it('warns above the actions that a target whose status is not published will not be reachable', async () => {
    targetStatus = 'draft';
    mount(link('/posts/posts/target/'), { notebooks: [site] });
    await hover(screen.getByTestId('link'));
    expect(warning(card()!)).toHaveTextContent('Not reachable once published: the target is draft');
    expect(warning(card()!)!.nextElementSibling).toHaveClass('note-hover-actions');
  });

  it('says nothing of a published target', async () => {
    targetStatus = 'published';
    mount(link('/posts/posts/target/'), { notebooks: [site] });
    await hover(screen.getByTestId('link'));
    expect(within(card()!).getByRole('button', { name: 'Target' })).toBeInTheDocument();
    expect(warning(card()!)).toBeNull();
  });

  it('warns that a target in another notebook is not on the site', async () => {
    targetStatus = 'published';
    const blog: NotebookConfig = { id: 'blog', title: 'Blog', root: 'blog', pathAliases: { '/posts/*': 'blog/*' }, statuses: ['draft', 'published'], published_statuses: ['published'] };
    mount(link('../notes/posts/target.md', 'link', 'blog/a.md'), { notebooks: [blog, { id: 'n', title: 'Notes', root: 'notes' }] });
    await hover(screen.getByTestId('link'));
    expect(warning(card()!)).toHaveTextContent('Not reachable once published: the target is not in a notebook of this site');
  });

  it('warns that a link written as an app address is not reachable once published', async () => {
    mount(link('/notebooks/n/notes/posts/target.md'), { notebooks: [site] });
    await hover(screen.getByTestId('link'));
    expect(warning(card()!)).toHaveTextContent('Not reachable once published: this is a MyGitNotes app address');
    cleanup();
    mount(link('/assets'), { notebooks: [site] });
    await hover(screen.getByTestId('link'));
    expect(warning(card()!)).toHaveTextContent('Not reachable once published: this is a MyGitNotes app address');
    cleanup();
    mount(link('/notebooks/n/notes/posts/target.md'), { notebooks: [{ id: 'n', title: 'Notes', root: 'notes' }] });
    await hover(screen.getByTestId('link'));
    expect(warning(card()!)).toBeNull();
  });

  it('warns that a relative file link is not converted by the site', async () => {
    targetStatus = 'published';
    mount(link('posts/target.md'), { notebooks: [site] });
    await hover(screen.getByTestId('link'));
    expect(warning(card()!)).toHaveTextContent('Not reachable once published: relative file link, the site does not convert it');
    cleanup();
    mount(link('/posts/posts/target/'), { notebooks: [site] });
    await hover(screen.getByTestId('link'));
    expect(within(card()!).getByRole('button', { name: 'Target' })).toBeInTheDocument();
    expect(warning(card()!)).toBeNull();
  });

  it('warns of nothing in a notebook without published statuses', async () => {
    targetStatus = 'draft';
    mount(link('/posts/target/'));
    await hover(screen.getByTestId('link'));
    expect(within(card()!).getByRole('button', { name: 'Target' })).toBeInTheDocument();
    expect(warning(card()!)).toBeNull();
  });
});

describe('where the card goes', () => {
  // The window is jsdom's 768px tall.
  it('holds a card above its link by its bottom edge, so a diagram or image drawing later grows it away from the link', async () => {
    // 34px below the link: not even the loading line fits there.
    layOut(() => 700);
    mount(link('/posts/target/'));
    await hover(screen.getByTestId('link'));
    expect(card()!.querySelector('.link-preview-body')).not.toBeNull();
    expect(card()!.style.bottom).toBe('74px');
    expect(card()!.style.top).toBe('');
  });

  it("takes the side from the note's own height, though the loading line fitted below and the card was held to that room", async () => {
    // 314px below the link, 406px above it.
    layOut(() => 420);
    mount(link('/posts/target/'));
    await hover(screen.getByTestId('link'));
    expect(card()!.style.maxHeight).toBe('min(60vh, 406px)');
  });

  it('keeps the card it has when the pointer comes back to its link from it, and follows a link that has moved', async () => {
    let linkTop = 420;
    layOut(() => linkTop);
    mount(link('/posts/target/'));
    const surfaceLink = screen.getByTestId('link');
    await hover(surfaceLink);
    const shown = card()!;
    const toCardAndBack = async () => {
      fireEvent.pointerOut(surfaceLink, { relatedTarget: shown });
      fireEvent.pointerOver(card()!, { pointerType: 'mouse' });
      fireEvent.pointerOut(card()!, { relatedTarget: surfaceLink });
      await hover(surfaceLink);
    };
    await toCardAndBack();
    expect(card()).toBe(shown);
    linkTop = 100;
    await toCardAndBack();
    expect(card()).not.toBe(shown);
    expect(card()!.style.top).toBe('126px');
  });
});

it('places the card below the link, above it when there is no room below, and on the roomier side, no taller than it, when neither fits', () => {
  const viewport = { width: 1200, height: 800 };
  expect(linkCardPosition({ left: 100, top: 200, bottom: 220 }, { width: 480, height: 300 }, viewport)).toEqual({ left: 100, top: 226, maxHeight: 566 });
  // Above, it is held by its bottom edge, 6px over the link.
  expect(linkCardPosition({ left: 100, top: 600, bottom: 620 }, { width: 480, height: 300 }, viewport)).toEqual({ left: 100, bottom: 206, maxHeight: 586 });
  expect(linkCardPosition({ left: 1000, top: 200, bottom: 220 }, { width: 480, height: 300 }, viewport).left).toBe(712);
  // 480 tall between a link at 350 and the window's edges: 416 below, 336 above; it goes below, held to 416.
  expect(linkCardPosition({ left: 100, top: 350, bottom: 370 }, { width: 480, height: 480 }, viewport)).toEqual({ left: 100, top: 376, maxHeight: 416 });
  // Lower down, above is roomier.
  expect(linkCardPosition({ left: 100, top: 500, bottom: 520 }, { width: 480, height: 600 }, viewport)).toEqual({ left: 100, bottom: 306, maxHeight: 486 });
});
