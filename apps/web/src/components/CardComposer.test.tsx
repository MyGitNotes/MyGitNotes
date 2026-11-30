// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { CardComposer } from './CardComposer.js';

afterEach(cleanup);

const fields = () => ({ title: screen.getByRole('textbox', { name: 'Card title' }), body: screen.getByRole('textbox', { name: 'Card text' }) });

it('saves the title and body on Mod+Enter and clears them for the next card, staying open', async () => {
  const onSave = vi.fn(async () => true);
  const onClose = vi.fn();
  render(<CardComposer onSave={onSave} onClose={onClose} />);
  const { title, body } = fields();
  expect(title).toHaveFocus();
  fireEvent.change(title, { target: { value: 'Habits form slowly' } });
  fireEvent.change(body, { target: { value: 'A first thought.' } });
  fireEvent.keyDown(body, { key: 'Enter', metaKey: true });
  await waitFor(() => expect(onSave).toHaveBeenCalledWith({ title: 'Habits form slowly', body: 'A first thought.' }, false));
  await waitFor(() => expect(title).toHaveValue(''));
  expect(body).toHaveValue('');
  expect(title).toHaveFocus();
  // Ctrl+Enter, the other platforms' Mod, from the title line.
  fireEvent.change(title, { target: { value: 'Second' } });
  fireEvent.keyDown(title, { key: 'Enter', ctrlKey: true });
  await waitFor(() => expect(onSave).toHaveBeenLastCalledWith({ title: 'Second', body: '' }, false));
  expect(onClose).not.toHaveBeenCalled();
});

it('keeps the text when the save fails, and saves nothing while title and body are empty', async () => {
  const onSave = vi.fn(async () => false);
  render(<CardComposer onSave={onSave} onClose={() => {}} />);
  const { title, body } = fields();
  fireEvent.keyDown(body, { key: 'Enter', metaKey: true });
  expect(onSave).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  fireEvent.change(body, { target: { value: 'Kept' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(onSave).toHaveBeenCalledWith({ title: '', body: 'Kept' }, false));
  expect(body).toHaveValue('Kept');
  expect(title).toHaveValue('');
});

it('saves and opens the card with 存檔並打開', async () => {
  const onSave = vi.fn(async () => true);
  render(<CardComposer onSave={onSave} onClose={() => {}} />);
  fireEvent.change(fields().title, { target: { value: 'Open me' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save and open' }));
  await waitFor(() => expect(onSave).toHaveBeenCalledWith({ title: 'Open me', body: '' }, true));
});

it('closes on Escape when nothing is typed, and asks first when typed text would be lost', () => {
  const onClose = vi.fn();
  render(<CardComposer onSave={async () => true} onClose={onClose} />);
  const { title, body } = fields();
  fireEvent.keyDown(title, { key: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(1);
  fireEvent.change(body, { target: { value: 'Unsaved' } });
  fireEvent.keyDown(body, { key: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(1);
  const prompt = screen.getByRole('alertdialog', { name: 'Discard this unsaved card?' });
  expect(prompt).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Keep writing' }));
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(body).toHaveValue('Unsaved');
  fireEvent.keyDown(body, { key: 'Escape' });
  fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
  expect(onClose).toHaveBeenCalledTimes(2);
});

it('takes no Escape or Enter while an input method is composing', () => {
  const onClose = vi.fn();
  const onSave = vi.fn(async () => true);
  render(<CardComposer onSave={onSave} onClose={onClose} />);
  const { body } = fields();
  fireEvent.change(body, { target: { value: '注音' } });
  fireEvent.keyDown(body, { key: 'Enter', metaKey: true, isComposing: true });
  fireEvent.keyDown(body, { key: 'Escape', isComposing: true });
  expect(onSave).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.queryByRole('alertdialog')).toBeNull();
});
