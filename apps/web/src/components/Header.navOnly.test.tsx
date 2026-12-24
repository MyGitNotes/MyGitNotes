// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../lib/i18n/index.js';
import { Header } from './Header.js';

beforeEach(() => window.localStorage.setItem('github-notes:language', 'en'));
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

const header = (navOnly: boolean, readOnly = false, sidebarToggle?: { open: boolean; controls: string; onToggle: () => void; }) => render(createElement(I18nProvider, null, createElement(Header, { workspaceTitle: 'Work', activeTab: 'notes', setActiveTab: vi.fn(), notebooks: [{ id: 'a', title: 'Alpha' }] as never, selectedNotebookId: 'a', onSelectNotebook: vi.fn(), onCreateNote: readOnly ? undefined : vi.fn(), onOpenCommands: vi.fn(), navOnly, sidebarToggle })));

it('keeps only the bottom navigation when a phone draws its own bars', () => {
  header(true);
  const nav = screen.getByRole('navigation', { name: 'Main navigation' });
  expect(screen.queryByRole('button', { name: 'Files' })).toBeNull();
  expect(nav.querySelectorAll('button')).toHaveLength(4);
  expect(screen.getByRole('button', { name: 'New Note' })).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Work' })).toBeNull();
  expect(screen.queryByRole('combobox', { name: 'Notebooks' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Quick open' })).toBeNull();
});

it('leaves the New Note button out of the bottom navigation when the notebook is read-only', () => {
  header(true, true);
  const nav = screen.getByRole('navigation', { name: 'Main navigation' });
  expect(screen.queryByRole('button', { name: 'New Note' })).toBeNull();
  expect(nav.querySelectorAll('button')).toHaveLength(3);
});

it('shows the brand and the utilities wider than a phone, the sidebar holding the switcher on the Notes page', () => {
  header(false);
  expect(screen.queryByRole('button', { name: 'Files' })).toBeNull();
  expect(screen.getByRole('heading', { name: 'Work' })).toBeInTheDocument();
  expect(screen.queryByRole('combobox', { name: 'Notebooks' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Quick open' })).toBeInTheDocument();
});

// Boss (0.31.1 review): the toggle moves left of the logo, like a desktop app's sidebar button.
it("puts the sidebar's toggle left of the logo on the Notes page", () => {
  const onToggle = vi.fn();
  const { rerender } = header(false, false, { open: true, controls: 'browse-sidebar', onToggle });
  const toggle = screen.getByRole('button', { name: 'Collapse sidebar' });
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  expect(toggle).toHaveAttribute('aria-controls', 'browse-sidebar');
  expect(toggle).toHaveAttribute('data-sidebar-toggle');
  expect(toggle.compareDocumentPosition(screen.getByRole('img', { name: 'MyGitNotes' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.click(toggle);
  expect(onToggle).toHaveBeenCalledOnce();
  rerender(createElement(I18nProvider, null, createElement(Header, { workspaceTitle: 'Work', activeTab: 'notes', setActiveTab: vi.fn(), notebooks: [] as never, selectedNotebookId: 'a', onSelectNotebook: vi.fn(), onOpenCommands: vi.fn(), sidebarToggle: { open: false, controls: 'browse-sidebar', onToggle } })));
  expect(screen.getByRole('button', { name: 'Expand sidebar' })).toHaveAttribute('aria-expanded', 'false');
});

it('shows no sidebar toggle where the page has no sidebar', () => {
  header(false);
  expect(screen.queryByRole('button', { name: /sidebar$/ })).toBeNull();
});
