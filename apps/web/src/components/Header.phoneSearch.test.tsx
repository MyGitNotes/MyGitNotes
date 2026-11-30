// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../lib/i18n/index.js';
import { Header } from './Header.js';

beforeEach(() => window.localStorage.setItem('github-notes:language', 'zh-TW'));
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

const header = ({ navOnly = false, onSearch, activeTab = 'notes' }: { navOnly?: boolean; onSearch?: () => void; activeTab?: 'notes' | 'settings'; }) => render(createElement(I18nProvider, null, createElement(Header, { workspaceTitle: 'Work', activeTab, setActiveTab: vi.fn(), notebooks: [{ id: 'a', title: 'Alpha' }] as never, selectedNotebookId: 'a', onSelectNotebook: vi.fn(), onCreateNote: vi.fn(), onSearch, onOpenCommands: vi.fn(), navOnly })));
const navLabels = () => within(screen.getByRole('navigation', { name: 'Main navigation' })).getAllByRole('button').map(button => button.getAttribute('aria-label'));

// Boss (0.53.x): with Files gone into Settings the bar had four slots and ＋新增 sat off-centre; 搜尋 takes the fourth so ＋新增 is the middle of five.
it.each([true, false])("lays a phone's bar out as 筆記、白板、＋新增、搜尋、設定 (navOnly %s)", navOnly => {
  header({ navOnly, onSearch: vi.fn() });
  expect(navLabels()).toEqual(['筆記', '白板', '新增筆記', '搜尋', '設定']);
});

it('puts the cursor in the note search when Search is pressed, and never marks it the current page', () => {
  const onSearch = vi.fn();
  header({ navOnly: false, onSearch, activeTab: 'settings' });
  const search = screen.getByRole('button', { name: '搜尋' });
  expect(search).not.toHaveAttribute('aria-current');
  expect(search).toHaveClass('phone-only');
  fireEvent.click(search);
  expect(onSearch).toHaveBeenCalledOnce();
});

it('leaves Search out of a wider screen, which searches from the notebooks column', () => {
  header({});
  expect(screen.queryByRole('button', { name: '搜尋' })).toBeNull();
  expect(navLabels()).toEqual(['筆記', '白板', '新增筆記', '設定']);
});
