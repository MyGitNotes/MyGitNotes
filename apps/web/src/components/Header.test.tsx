// @vitest-environment jsdom
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Header } from './Header.js';
import { I18nProvider } from '../lib/i18n/index.js';
import type { WorkspaceTab } from '../lib/routes.js';

// Pin the platform: the tooltip and aria-keyshortcuts follow it.
vi.mock('../lib/keyboard/platform.js', async original => ({ ...await original<typeof import('../lib/keyboard/platform.js')>(), keyEnvironment: { platform: 'other', browser: 'chrome' } }));
vi.mock('./Select.js', () => ({ Select: ({ options, groups }: { options: { value: string; }[]; groups?: { label: string; values: string[]; }[]; }) => createElement('output', { 'data-options': options.map(option => option.value).join(','), 'data-groups': groups?.map(group => `${group.label}:${group.values.join('+')}`).join(',') }) }));

describe('Header notebook selector', () => {
  it.each(['compilations', 'agent', 'settings'] as WorkspaceTab[])('lists only notebooks on %s', activeTab => {
    const html = renderToStaticMarkup(createElement(Header, { workspaceTitle: 'Notes', activeTab, setActiveTab: () => {}, selectedNotebookId: 'work', notebooks: ['work', 'reading'].map(id => ({ id, title: id, root: `notes/${id}` })), onSelectNotebook: () => {}, onCreateNote: () => {}, onOpenCommands: () => {} }));
    expect(html).toContain('data-options="work,reading"');
  });

  it('leaves the switcher out on the Notes page, whose notebooks column switches notebooks', () => {
    const html = renderToStaticMarkup(createElement(Header, { workspaceTitle: 'Notes', activeTab: 'notes', setActiveTab: () => {}, selectedNotebookId: 'work', notebooks: ['work', 'reading'].map(id => ({ id, title: id, root: `notes/${id}` })), onSelectNotebook: () => {}, onCreateNote: () => {}, onOpenCommands: () => {} }));
    expect(html).not.toContain('data-options=');
  });

  it("lists notebooks under each repository's title when given groups, and shows the title it is given", () => {
    const html = renderToStaticMarkup(createElement(Header, { workspaceTitle: 'Campaign', notebookGroups: [{ label: 'Knowledge base', notebooks: ['kb~work'] }, { label: 'Campaign', notebooks: ['campaign~trpg'] }], activeTab: 'compilations', setActiveTab: () => {}, selectedNotebookId: 'campaign~trpg', notebooks: ['kb~work', 'campaign~trpg'].map(id => ({ id, title: id, root: `notes/${id}` })), onSelectNotebook: () => {}, onCreateNote: () => {}, onOpenCommands: () => {} }));
    expect(html).toContain('data-groups="Knowledge base:kb~work,Campaign:campaign~trpg"');
    expect(html).toContain('<h1>Campaign</h1>');
  });

  it('names the quick open chord in the tooltip and in aria-keyshortcuts', () => {
    const html = renderToStaticMarkup(createElement(Header, { workspaceTitle: 'Notes', activeTab: 'notes', setActiveTab: () => {}, selectedNotebookId: 'work', notebooks: [], onSelectNotebook: () => {}, onCreateNote: () => {}, onOpenCommands: () => {} }));
    const button = html.match(/<button[^>]*data-header-command[^>]*>/)![0];
    expect(button).toContain('aria-keyshortcuts="Control+P"');
    expect(button).toContain('data-t1-trigger');
    expect(button).not.toContain('title=');
  });

  it("names the notebooks column's toggle and its chord in a tooltip, not a native title", () => {
    const html = renderToStaticMarkup(createElement(Header, { workspaceTitle: 'Notes', activeTab: 'notes', setActiveTab: () => {}, selectedNotebookId: 'work', notebooks: [], onSelectNotebook: () => {}, onCreateNote: () => {}, onOpenCommands: () => {}, notebooksToggle: { open: true, controls: 'browse-notebooks', onToggle: () => {} } }));
    const button = html.match(/<button[^>]*header-notebooks-toggle[^>]*>/)![0];
    expect(button).toContain('aria-label="Collapse notebooks"');
    expect(button).not.toContain('title=');
  });
});

describe('Header pages', () => {
  // The top bar's pages read 筆記・合輯・設定: the 合輯 page took the 白板 page's place.
  it.each([['zh-TW', ['筆記', '合輯', '設定']], ['en', ['Notes', 'Compilations', 'Settings']]] as const)('names the pages in %s', (language, pages) => {
    window.localStorage.setItem('github-notes:language', language);
    try {
      const html = renderToStaticMarkup(createElement(I18nProvider, null, createElement(Header, { workspaceTitle: 'Notes', activeTab: 'compilations', setActiveTab: () => {}, selectedNotebookId: 'work', notebooks: [], onSelectNotebook: () => {}, onOpenCommands: () => {} })));
      const nav = html.match(/<nav aria-label="Main navigation"[^]*?<\/nav>/)![0];
      expect([...nav.matchAll(/<button[^>]*aria-label="([^"]+)"/g)].map(match => match[1])).toEqual(pages);
      expect(nav.match(/<button[^>]*aria-current="page"[^>]*>/)![0]).toContain(`aria-label="${pages[1]}"`);
    } finally {
      window.localStorage.clear();
    }
  });
});

describe("the phone bar's centre ＋", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });
  const bar = (props: { onCreateNote?: () => void; onQuickCard?: () => void; }) => {
    render(createElement(Header, { workspaceTitle: 'Notes', activeTab: 'notes', setActiveTab: () => {}, selectedNotebookId: 'work', notebooks: [], onSelectNotebook: () => {}, onOpenCommands: () => {}, navOnly: true, ...props }));
    return document.querySelector<HTMLButtonElement>('.mobile-nav-create');
  };

  it('opens the quick card sheet on a tap, and names the press that makes a full note', () => {
    const onQuickCard = vi.fn(), onCreateNote = vi.fn();
    const plus = bar({ onQuickCard, onCreateNote })!;
    expect(plus.getAttribute('aria-label')).toBe('Quick card');
    expect(plus.getAttribute('aria-description')).toBe('Press and hold for a full note');
    fireEvent.click(plus);
    expect(onQuickCard).toHaveBeenCalledTimes(1);
    expect(onCreateNote).not.toHaveBeenCalled();
  });

  it('makes a full note on a 500 ms press, and the tap that ends it does not open the sheet', () => {
    vi.useFakeTimers();
    const onQuickCard = vi.fn(), onCreateNote = vi.fn();
    const plus = bar({ onQuickCard, onCreateNote })!;
    fireEvent.touchStart(plus, { touches: [{ clientX: 10, clientY: 10 }] });
    act(() => void vi.advanceTimersByTime(499));
    expect(onCreateNote).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(1));
    expect(onCreateNote).toHaveBeenCalledTimes(1);
    // A phone sends its context menu as the press goes on: the note is made once.
    expect(fireEvent.contextMenu(plus)).toBe(false);
    fireEvent.touchEnd(plus);
    fireEvent.click(plus);
    expect(onCreateNote).toHaveBeenCalledTimes(1);
    expect(onQuickCard).not.toHaveBeenCalled();
  });

  it('makes a full note on a context menu (a right click), without the browser menu', () => {
    const onQuickCard = vi.fn(), onCreateNote = vi.fn();
    const plus = bar({ onQuickCard, onCreateNote })!;
    expect(fireEvent.contextMenu(plus)).toBe(false);
    expect(onCreateNote).toHaveBeenCalledTimes(1);
    expect(onQuickCard).not.toHaveBeenCalled();
  });

  it('a short touch is a tap', () => {
    vi.useFakeTimers();
    const onQuickCard = vi.fn(), onCreateNote = vi.fn();
    const plus = bar({ onQuickCard, onCreateNote })!;
    fireEvent.touchStart(plus, { touches: [{ clientX: 10, clientY: 10 }] });
    act(() => void vi.advanceTimersByTime(200));
    fireEvent.touchEnd(plus);
    fireEvent.click(plus);
    act(() => void vi.advanceTimersByTime(600));
    expect(onQuickCard).toHaveBeenCalledTimes(1);
    expect(onCreateNote).not.toHaveBeenCalled();
  });

  it('is absent for a reader', () => {
    expect(bar({})).toBeNull();
  });
});
