import { act, fireEvent, screen, within } from '@testing-library/react';

/** Radix's Select brings the chosen option into view as it opens, which jsdom cannot do. */
export function stubScrollIntoView() {
  if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};
}

/** Picks `display` (Book, Whiteboard, Cards · Small, …) in the title row's display Select of the compilation named `name`. */
export async function chooseDisplay(name: string, display: string) {
  stubScrollIntoView();
  const select = screen.getByRole('combobox', { name: `Display: ${name}` });
  act(() => select.focus());
  fireEvent.keyDown(select, { key: 'Enter' });
  const option = await screen.findByRole('option', { name: display });
  act(() => option.focus());
  fireEvent.keyDown(option, { key: 'Enter' });
}

/**
 * Opens a Radix menu from its trigger by the keyboard. The trigger takes focus first: in jsdom, focus that moves into the menu from
 * nothing focused blurs the window, which closes a menu as it opens.
 */
export function openMenu(trigger: HTMLElement) {
  act(() => trigger.focus());
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
}

/** Opens the list of the compilation named `name` (its 清單 or 目錄 drawer) and chooses `item` in the list's ⋯. */
export async function chooseListOption(name: string, item: string, list: 'Show list' | 'Show contents' = 'Show list') {
  fireEvent.click(screen.getByRole('button', { name: list }));
  const drawer = screen.getByRole('dialog', { name: list === 'Show list' ? 'List' : 'Contents' });
  openMenu(within(drawer).getByRole('button', { name: `List options: ${name}` }));
  fireEvent.click(await screen.findByRole('menuitem', { name: item }));
}
