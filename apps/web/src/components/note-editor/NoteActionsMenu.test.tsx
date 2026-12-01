// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { openMenu } from '../compilation-test-helpers.js';
import { NoteActionsMenu } from './NoteActionsMenu.js';

afterEach(cleanup);

const menu = (onReadAsBook?: () => void) => render(<NoteActionsMenu path='notes/thesis/plan.outline.md' notebookId='thesis' title='論文計畫' content='- 一' copyState='idle' onCopy={() => {}} locked={false} onReadAsBook={onReadAsBook} className='menu' />);

it('offers 當成書本讀 in an outline’s ⋯, which shows it as a book on the 合輯 page', async () => {
  const onReadAsBook = vi.fn();
  menu(onReadAsBook);
  openMenu(screen.getByRole('button', { name: 'More actions' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Read as a book' }));
  expect(onReadAsBook).toHaveBeenCalledOnce();
});

it('offers no 當成書本讀 where the note is no outline', async () => {
  menu();
  openMenu(screen.getByRole('button', { name: 'More actions' }));
  await screen.findByRole('menu');
  expect(screen.queryByRole('menuitem', { name: 'Read as a book' })).toBeNull();
});
