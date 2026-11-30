// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { BrowseColumns } from './useBrowseColumns.js';
import { useNoteSearchFocus } from './useNoteSearchFocus.js';

type Props = Parameters<typeof useNoteSearchFocus>[0];
const columns = { layout: { notebooks: 'open' }, toggleNotebooks: vi.fn() } as unknown as BrowseColumns;
const setup = (props: Partial<Props>) => {
  const setActiveTab = vi.fn();
  const setFocusNarrowView = vi.fn();
  const initial: Props = { notesColumns: false, columns, activeTab: 'notes', phoneNoteScreen: false, setActiveTab, setFocusNarrowView, ...props };
  const hook = renderHook((current: Props) => useNoteSearchFocus(current), { initialProps: initial });
  return { ...hook, initial, setActiveTab, setFocusNarrowView };
};

// The phone bar's Search on a note screen: the page is already Notes, so asking for it again changed nothing and the note stayed.
it("goes back to a phone's list from its note screen, then focuses the list's search", () => {
  const { result, rerender, initial, setActiveTab, setFocusNarrowView } = setup({ phoneNoteScreen: true });
  act(() => result.current.focusNoteSearch());
  expect(setFocusNarrowView).toHaveBeenCalledWith('browse');
  expect(setActiveTab).not.toHaveBeenCalled();
  const focus = vi.fn();
  Object.assign(result.current.noteSearch, { current: { focus } });
  rerender({ ...initial, phoneNoteScreen: false });
  expect(focus).toHaveBeenCalledOnce();
});

it('opens the Notes page from another page, then focuses its search', () => {
  const { result, rerender, initial, setActiveTab } = setup({ activeTab: 'settings' });
  act(() => result.current.focusNoteSearch());
  expect(setActiveTab).toHaveBeenCalledWith('notes');
  const focus = vi.fn();
  Object.assign(result.current.noteSearch, { current: { focus } });
  rerender({ ...initial, activeTab: 'notes' });
  expect(focus).toHaveBeenCalledOnce();
});
