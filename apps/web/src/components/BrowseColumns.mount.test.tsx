// @vitest-environment jsdom
import { useEffect } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../lib/i18n/index.js';
import { zhTW } from '../lib/i18n/zh-TW.js';
import { BrowseColumns, type BrowseColumnsProps, LIST_COLUMN_ID, SIDEBAR_ID } from './BrowseColumns.js';

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem('github-notes:language', 'en');
});
afterEach(cleanup);

/** Counts its mounts, as a Focus's editors would notice a remount. */
function Note({ mounts, unmounts }: { mounts: () => void; unmounts: () => void; }) {
  useEffect(() => {
    mounts();
    return unmounts;
  }, [mounts, unmounts]);
  return <div data-testid='note'>note</div>;
}

type State = Pick<BrowseColumnsProps, 'collapsed' | 'available' | 'stage' | 'peeking' | 'presentation' | 'focusOpen'>;
const NOTES: State = { collapsed: false, available: true, stage: 'notes', peeking: false, presentation: 'list', focusOpen: true };
const FOLDERS: State = { ...NOTES, stage: 'folders' };
const TABLE: State = { ...FOLDERS, available: false, focusOpen: false };

const page = (state: State, note: JSX.Element = <p>note</p>) => (
  <I18nProvider>
    <BrowseColumns {...state} sidebar={<p>folders</p>} list={<p>list</p>} note={note} restore={<button type='button'>dot</button>} />
  </I18nProvider>
);
const sidebar = () => document.getElementById(SIDEBAR_ID)!;
const list = () => document.getElementById(LIST_COLUMN_ID)!;
const root = () => document.querySelector('.browse-columns')!;

it('keeps the note mounted, not remounted, while the stage switches, the sidebar collapses, and the list turns into the table or a board', () => {
  const mounts = vi.fn();
  const unmounts = vi.fn();
  const note = <Note mounts={mounts} unmounts={unmounts} />;
  const { rerender } = render(page(NOTES, note));
  const shown = screen.getByTestId('note');
  const kept = [sidebar(), list()];
  const steps: State[] = [FOLDERS, NOTES, { ...NOTES, collapsed: true }, NOTES, { ...FOLDERS, peeking: true }, NOTES, { ...NOTES, presentation: 'kanban' }, { ...TABLE, presentation: 'kanban', focusOpen: true }, TABLE, { ...TABLE, collapsed: true }, NOTES];
  for (const step of steps) {
    rerender(page(step, note));
    expect(screen.getByTestId('note')).toBe(shown);
    expect([sidebar(), list()]).toEqual(kept);
  }
  expect(mounts).toHaveBeenCalledTimes(1);
  expect(unmounts).not.toHaveBeenCalled();
});

// display: none would drop the list's scroll position, so a stage that does not show stays laid out and only leaves the keyboard.
it('takes the stage that does not show out of reach without removing its box', () => {
  const { rerender } = render(page(NOTES));
  expect(list()).not.toHaveAttribute('inert');
  rerender(page(FOLDERS));
  expect(list()).toHaveAttribute('inert');
  expect(list()).not.toHaveAttribute('hidden');
  expect(sidebar()).not.toHaveAttribute('inert');
  expect(screen.getByText('note').closest('[inert], [hidden]')).toBeNull();
});

it('hides the whole sidebar when collapsed, the table staying in reach', () => {
  const { rerender } = render(page({ ...NOTES, collapsed: true }));
  expect(root()).toHaveAttribute('data-collapsed', 'true');
  expect(sidebar()).toHaveAttribute('inert');
  expect(list()).toHaveAttribute('inert');
  rerender(page({ ...TABLE, collapsed: true }));
  expect(sidebar()).toHaveAttribute('inert');
  expect(list()).not.toHaveAttribute('inert');
});

// What stands there may ask for the list itself (a folded board's dots), so it must not be mounted otherwise.
it('mounts what stands at the note’s edge only while the sidebar is collapsed beside a list that is its stage', () => {
  const dot = () => screen.queryByRole('button', { name: 'dot' });
  const { rerender } = render(page(NOTES));
  expect(dot()).toBeNull();
  rerender(page({ ...NOTES, collapsed: true }));
  expect(dot()).not.toBeNull();
  rerender(page({ ...TABLE, collapsed: true }));
  expect(dot()).toBeNull();
});

it('slides only when the stage switches in an open sidebar', () => {
  const { rerender } = render(page(NOTES));
  expect(root()).not.toHaveAttribute('data-slide');
  rerender(page(FOLDERS));
  expect(root()).toHaveAttribute('data-slide', 'true');
  // Closing the note turns the list into the table: a change of presentation, not of stage.
  rerender(page(TABLE));
  expect(root()).not.toHaveAttribute('data-slide');
  rerender(page(NOTES));
  expect(root()).not.toHaveAttribute('data-slide');
  rerender(page({ ...NOTES, collapsed: true }));
  rerender(page(NOTES));
  expect(root()).not.toHaveAttribute('data-slide');
});

it('names the sidebar and the note list as landmarks, in English and Traditional Chinese', () => {
  render(page(NOTES));
  expect(screen.getByRole('complementary', { name: 'Sidebar' })).toHaveAttribute('id', SIDEBAR_ID);
  expect(screen.getByRole('region', { name: 'Note list' })).toHaveAttribute('id', LIST_COLUMN_ID);
  expect([zhTW['browse.sidebar'], zhTW['browse.listColumn']]).toEqual(['側欄', '筆記清單']);
});
