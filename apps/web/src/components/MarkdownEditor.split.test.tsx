// @vitest-environment jsdom
import { tooltipText } from './tooltip-test-helpers.js';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createElement, useState } from 'react';
import { MemoryRouter } from 'react-router-dom';
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { I18nProvider } from '../lib/i18n/index.js';
import { MarkdownEditor } from './MarkdownEditor.js';
import { sourceLayout } from '../lib/source-layout.js';

beforeEach(() => sessionStorage.clear());
afterEach(cleanup);

function Editor({ initial }: { initial: string; }) {
  const [content, setContent] = useState(initial);
  return createElement(MarkdownEditor, { content, path: 'notes/a.md', mode: 'split', readOnly: false, onChange: setContent, ariaLabel: 'Note content' });
}
const open = (initial: string) => render(createElement(I18nProvider, null, createElement(QueryClientProvider, { client: new QueryClient() }, createElement(MemoryRouter, {}, createElement(Editor, { initial })))));

describe('split view', () => {
  it('shows the source editor beside the note rendered by the app pipeline, which follows the typing', async () => {
    const { container } = open('# Title\n\n:::info\nInside\n:::\n');
    const source = screen.getByLabelText<HTMLTextAreaElement>('Note content');
    expect(source.tagName).toBe('TEXTAREA');
    const preview = container.querySelector<HTMLElement>('[data-split-preview]')!;
    expect(preview).not.toBeNull();
    await waitFor(() => expect(preview.querySelector('h1')?.textContent).toBe('Title'));
    expect(preview.querySelector('.custom-directive.info-directive')).not.toBeNull();
    expect(preview.querySelector('h1')).toHaveAttribute('data-source-line', '1');
    // The source comes first, the preview second, with the divider between them.
    const panes = [...container.querySelector('[data-split-view]')!.children].map(child => child.getAttribute('data-split-part'));
    expect(panes).toEqual(['source', 'divider', 'preview']);

    fireEvent.change(source, { target: { value: '# Renamed\n\nBody' } });
    await waitFor(() => expect(preview.querySelector('h1')?.textContent).toBe('Renamed'));
    expect(preview.querySelector('p')).toHaveAttribute('data-source-line', '3');
  });

  it('wraps without inserting newlines and keeps syntax, active line and numbers on logical lines', () => {
    const initial = `# Title\r\n\r\n[Visit](a.md) ${'words '.repeat(100)}\r\n`;
    const { container } = open(initial);
    const source = screen.getByLabelText<HTMLTextAreaElement>('Note content');
    expect(source.wrap).toBe('soft');
    expect(source).toHaveAttribute('wrap', 'soft');
    expect(source.value).toBe(initial.replaceAll('\r\n', '\n'));
    const lines = container.querySelectorAll<HTMLElement>('.source-text-line');
    expect(lines).toHaveLength(4);
    expect(lines[0].closest('[aria-hidden="true"]')).not.toBeNull();
    expect(lines[0].querySelector('.source-heading:not(.source-mark)')).toHaveTextContent('Title');
    expect(lines[2].querySelector('.source-link:not(.source-mark)')).toHaveTextContent('Visit');
    act(() => {
      source.focus();
      source.setSelectionRange(16, 16);
      fireEvent.select(source);
    });
    expect(lines[2]).toHaveAttribute('data-active-line');
    expect(container.querySelector('[data-line-number][data-active-line]')).toHaveTextContent('3');
  });

  it('maps a wrapped continuation to its logical source line for scrolling and gutter gestures', () => {
    const { container } = open('short\na long line that wraps\nend');
    const source = screen.getByLabelText<HTMLTextAreaElement>('Note content');
    const lines = container.querySelectorAll('.source-text-line');
    // jsdom has no layout. Give the middle line three visual rows instead of one.
    for (const [index, top] of [20, 46, 124].entries()) {
      Object.defineProperties(lines[index], { offsetTop: { value: top }, offsetHeight: { value: index === 1 ? 78 : 26 } });
    }
    const layout = sourceLayout(source);
    expect(layout.extent(2)).toEqual({ top: 46, bottom: 124 });
    expect(layout.lineAt(123)).toBe(2);
    expect(layout.lineAt(124)).toBe(3);
    expect(layout.top(3)).toBe(124);
  });

  it('draws the source pane on the page ground, apart from the preview on the surface', () => {
    const { container } = open('# Title\n');
    const pane = container.querySelector<HTMLElement>('[data-split-part="source"]')!;
    // The source editor leaves its own surface fill off in split, so the pane's ground shows through it.
    expect(pane.querySelector('.bg-surface')).toBeNull();
    const css = readFileSync(resolve(__dirname, '../index.css'), 'utf8');
    expect(css).toMatch(/\.note-split-pane\[data-split-part='source'\]\s*\{[^}]*background:\s*var\(--color-bg\)/);
    expect(css).toMatch(/\.note-split-preview\s*\{[^}]*background:\s*var\(--color-surface\)/);
  });

  it('turns scroll sync on and off from a button on the divider, linked by default and kept for the session', () => {
    const { container, unmount } = open('# Title\n');
    const divider = container.querySelector('[data-split-part="divider"]')!;
    const sync = screen.getByRole('button', { name: 'Sync scrolling' });
    expect(divider.contains(sync)).toBe(true);
    expect(sync).toHaveAttribute('aria-pressed', 'true');
    expect(tooltipText(sync)).toEqual('Scrolling is linked: click to unlink');
    act(() => fireEvent.click(sync));
    expect(sync).toHaveAttribute('aria-pressed', 'false');
    expect(tooltipText(sync)).toEqual('Scrolling is unlinked: click to link');
    unmount();
    // Another split view in the same session starts unlinked, and the choice is no part of the URL.
    open('# Title\n');
    expect(screen.getByRole('button', { name: 'Sync scrolling' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('names the sync button in Traditional Chinese', () => {
    localStorage.setItem('github-notes:language', 'zh-TW');
    try {
      open('# Title\n');
      const sync = screen.getByRole('button', { name: '同步捲動' });
      expect(tooltipText(sync)).toEqual('捲動已連動：按一下解除');
    } finally {
      localStorage.removeItem('github-notes:language');
    }
  });
});
