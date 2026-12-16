// @vitest-environment jsdom
import { tooltipText } from '../tooltip-test-helpers.js';
import { createElement } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, onTestFinished, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { NoteEditorToolbar } from './NoteEditorToolbar.js';

// The real toggle renders nothing without a Pi agent provider; this one stands in for an available agent.
const agent = vi.hoisted(() => ({ available: false }));
vi.mock('../assistant/AssistantDockToggle.js', () => ({ AssistantDockToggle: () => agent.available ? createElement('button', { type: 'button', 'aria-label': 'Agent' }) : null }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const note = { id: 'a', path: 'notes/untitled.md', notebookId: 'a', title: 'Untitled', tags: [], metadata: {}, content: '# Untitled' };
const setMetadata = vi.fn();
const setNotePanel = vi.fn();
const session = { title: 'Untitled', metadata: { title: 'Untitled', tags: ['alpha'] }, setMetadata, locked: false, isSaving: false, hasUnsavedChanges: false, content: note.content, copyState: 'idle', copyNote: vi.fn(), close: vi.fn() };
const toolbar = (onRename?: (title: string) => Promise<void> | void, extra: Record<string, unknown> = {}) => createElement(NoteEditorToolbar, { frame: 'zoom', note, session: session as never, docPanel: { keepsOwnPanel: extra.frame !== 'pane', notePanel: null, showFrontmatter: false, setNotePanel, lastNotePanel: { current: 'find' } } as never, isMarkdown: false, autoSave: true, readOnly: false, editorMode: 'live', setEditorMode: vi.fn(), showLineNumbers: false, toggleLineNumbers: vi.fn(), showFormatToolbar: false, onClose: vi.fn(), onRename, statuses: ['todo', 'done'], availableTags: ['alpha', 'beta'], ...extra });

const startEditing = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Edit title: Untitled' }));
  return screen.getByRole('textbox', { name: 'Name' });
};
const openMore = async () => {
  const trigger = screen.getByRole('button', { name: 'More actions' });
  trigger.focus();
  await act(async () => {
    fireEvent.keyDown(trigger, { key: 'Enter' });
  });
};

it('renames in place: Enter commits the typed title, with the file name it gives shown while editing', () => {
  const onRename = vi.fn();
  render(toolbar(onRename));
  const input = startEditing();
  expect(input).toHaveValue('Untitled');
  fireEvent.change(input, { target: { value: 'Weekly plan' } });
  expect(screen.getByRole('status')).toHaveTextContent('File name: weekly-plan.md');
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(onRename).toHaveBeenCalledExactlyOnceWith('Weekly plan');
  // The new title shows while the rename lands, not an input.
  expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Edit title: Weekly plan' })).toBeDisabled();
});

// Owner decision E3: a card is named by its timestamp alone, so its title changes and its file name stays.
it('shows a card its own timestamp file name while its title is edited, since the title does not rename it', () => {
  const onRename = vi.fn();
  const card = { ...note, path: 'notes/inbox/20261130153012-2.md' };
  render(createElement(NoteEditorToolbar, { ...toolbar(onRename).props, note: card }));
  const input = startEditing();
  expect(screen.getByRole('status')).toHaveTextContent('File name: 20261130153012-2.md');
  fireEvent.change(input, { target: { value: '!!!' } });
  expect(screen.getByRole('status')).toHaveTextContent('File name: 20261130153012-2.md');
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(onRename).toHaveBeenCalledExactlyOnceWith('!!!');
});

it('commits the rename when the title field loses focus, and cancels it on Escape without renaming', () => {
  const onRename = vi.fn();
  render(toolbar(onRename));
  fireEvent.change(startEditing(), { target: { value: 'Blurred title' } });
  fireEvent.blur(screen.getByRole('textbox', { name: 'Name' }));
  expect(onRename).toHaveBeenCalledExactlyOnceWith('Blurred title');
  cleanup();
  onRename.mockClear();

  render(toolbar(onRename));
  const input = startEditing();
  fireEvent.change(input, { target: { value: 'Never saved' } });
  fireEvent.keyDown(input, { key: 'Escape' });
  expect(screen.getByRole('button', { name: 'Edit title: Untitled' })).toBeInTheDocument();
  expect(onRename).not.toHaveBeenCalled();
});

it('does not rename to the same title, and refuses a name with no letter or digit for a file name', () => {
  const onRename = vi.fn();
  render(toolbar(onRename));
  fireEvent.keyDown(startEditing(), { key: 'Enter' });
  expect(onRename).not.toHaveBeenCalled();
  expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull();

  const input = startEditing();
  fireEvent.change(input, { target: { value: '!!!' } });
  expect(screen.getByRole('status')).toHaveTextContent('at least one letter or digit');
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(onRename).not.toHaveBeenCalled();
  expect(screen.getByRole('textbox', { name: 'Name' })).toBeInTheDocument();
  // Leaving the field reverts instead of trapping the focus there.
  fireEvent.blur(screen.getByRole('textbox', { name: 'Name' }));
  expect(onRename).not.toHaveBeenCalled();
  expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull();
});

it('shows the title as plain text when the note cannot be renamed, as in a read-only notebook', () => {
  render(toolbar());
  expect(screen.getByText('Untitled').tagName).toBe('DIV');
  expect(screen.queryByRole('button', { name: /Edit title/ })).toBeNull();
});

it("holds the title, status and tags in the note row, the status and tags changing the note's metadata", () => {
  render(toolbar(vi.fn()));
  const row = screen.getByRole('group', { name: 'Note properties' });
  expect(within(row).getByRole('button', { name: 'Edit title: Untitled' })).toBeInTheDocument();
  expect(within(row).getByRole('combobox', { name: 'Status' })).toBeInTheDocument();
  const tags = within(row).getByRole('group', { name: /Tags/ });
  expect(within(row).getByText(note.path).parentElement).toContainElement(tags);
  expect(within(tags).getByText('alpha')).toBeInTheDocument();
  fireEvent.click(within(tags).getByRole('button', { name: 'Remove tag alpha' }));
  expect(setMetadata).toHaveBeenLastCalledWith({ title: 'Untitled', tags: [] });
  const add = within(tags).getByRole('textbox', { name: 'Add tag' });
  fireEvent.focus(add);
  expect(within(tags).getByRole('option', { name: 'beta' })).toBeInTheDocument();
  expect(within(tags).queryByRole('option', { name: 'alpha' })).toBeNull();
  fireEvent.change(add, { target: { value: 'gamma' } });
  fireEvent.keyDown(add, { key: 'Enter' });
  expect(setMetadata).toHaveBeenLastCalledWith({ title: 'Untitled', tags: ['alpha', 'gamma'] });
});

it('opens the full frontmatter from the { } button at the right of the note row', () => {
  const { container } = render(toolbar(vi.fn()));
  const button = screen.getByRole('button', { name: 'Frontmatter' });
  expect(container.querySelector('.note-row')!.lastElementChild).toBe(button);
  expect(button).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(button);
  expect(setNotePanel).toHaveBeenCalledWith('frontmatter');
});

it('offers Add to outline, Move and the export items in the ⋯ menu, with no button of their own', async () => {
  render(toolbar(undefined, { onAddToOutline: vi.fn(), onMove: vi.fn() }));
  expect(screen.queryByRole('button', { name: 'Move note' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Add to outline' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Export' })).toBeNull();
  await openMore();
  expect(screen.getAllByRole('menuitem').map(item => item.textContent)).toEqual(['Add to outline', 'Move note', 'Copy', 'Download (.md)', 'Download (PDF)']);
});

it('offers 「放進合輯…」 beside Add to outline in a writable workspace, and runs it', async () => {
  const onFileInto = vi.fn();
  render(toolbar(undefined, { onAddToOutline: vi.fn(), onFileInto }));
  await openMore();
  expect(screen.getAllByRole('menuitem').map(item => item.textContent).slice(0, 2)).toEqual(['Add to outline', 'File into compilation…']);
  await act(async () => {
    fireEvent.click(screen.getByRole('menuitem', { name: 'File into compilation…' }));
  });
  expect(onFileInto).toHaveBeenCalledOnce();
});

it('has no 「放進合輯…」 for a reader', async () => {
  render(toolbar(undefined, { onFileInto: vi.fn(), readOnly: true }));
  await openMore();
  expect(screen.queryByRole('menuitem', { name: 'File into compilation…' })).toBeNull();
});

it('offers 「接續這張卡」 after 「放進合輯…」 in a writable workspace, and runs it', async () => {
  const onContinue = vi.fn();
  render(toolbar(undefined, { onFileInto: vi.fn(), onContinue }));
  await openMore();
  expect(screen.getAllByRole('menuitem').map(item => item.textContent).slice(0, 2)).toEqual(['File into compilation…', 'Continue this card']);
  await act(async () => {
    fireEvent.click(screen.getByRole('menuitem', { name: 'Continue this card' }));
  });
  expect(onContinue).toHaveBeenCalledOnce();
});

it('has no 「接續這張卡」 for a reader', async () => {
  render(toolbar(undefined, { onContinue: vi.fn(), readOnly: true }));
  await openMore();
  expect(screen.queryByRole('menuitem', { name: 'Continue this card' })).toBeNull();
});

it('leaves out of the ⋯ menu what the note cannot do', async () => {
  render(toolbar());
  await openMore();
  expect(screen.getAllByRole('menuitem').map(item => item.textContent)).toEqual(['Copy', 'Download (.md)', 'Download (PDF)']);
});

it('runs the menu items: moves the note, adds it to an outline, copies it', async () => {
  const onMove = vi.fn();
  const onAddToOutline = vi.fn();
  render(toolbar(undefined, { onAddToOutline, onMove }));
  await openMore();
  await act(async () => {
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move note' }));
  });
  expect(onMove).toHaveBeenCalledOnce();
  await openMore();
  await act(async () => {
    fireEvent.click(screen.getByRole('menuitem', { name: 'Add to outline' }));
  });
  expect(onAddToOutline).toHaveBeenCalledOnce();
  await openMore();
  await act(async () => {
    fireEvent.click(screen.getByRole('menuitem', { name: 'Copy' }));
  });
  expect(session.copyNote).toHaveBeenCalledOnce();
});

it('puts Refresh first in the zoom controls as a ghost icon button with a tooltip', async () => {
  const onRefresh = vi.fn(async () => {});
  const { container } = render(toolbar(undefined, { onRefresh }));
  const refresh = screen.getByRole('button', { name: 'Refresh' });
  expect(refresh).toHaveClass('ui-icon-button');
  expect(tooltipText(refresh)).toEqual(expect.stringContaining('latest version'));
  expect(refresh.textContent).toBe('');
  expect(container.querySelector('.note-controls')!.firstElementChild).toBe(refresh);
  expect(container.querySelector('.note-row')).not.toContainElement(refresh);
  fireEvent.click(refresh);
  expect(onRefresh).toHaveBeenCalledOnce();
});

it('makes zoom one row with the title first and the close icon after the actions', () => {
  const groups = (isMarkdown: boolean, extra: Record<string, unknown> = {}) => {
    const { container } = render(toolbar(vi.fn(), { isMarkdown, toggleFormatToolbar: vi.fn(), ...extra }));
    const bar = container.querySelector('.note-toolbar')!;
    const names = [...container.querySelectorAll('.note-controls-group')].map(group => group.getAttribute('aria-label'));
    const members = [...container.querySelectorAll('.note-controls-group')].map(group => [...group.querySelectorAll('button')].map(button => button.getAttribute('aria-label')));
    const order = [...bar.children].map(child => child.className.split(' ')[0]);
    cleanup();
    return { names, members, order };
  };
  const { names, members, order } = groups(true);
  expect(order).toEqual(['note-row', 'note-controls']);
  expect(names).toEqual(['View', 'Panels']);
  expect(members).toEqual([['Line Numbers', 'Formatting toolbar', 'More actions'], ['Document tools']]);
  // The mode group leads the view, ahead of its group.
  render(toolbar(vi.fn(), { isMarkdown: true }));
  const controls = [...document.querySelector('.note-controls')!.children].map(child => child.className.split(' ')[0]);
  expect(controls).toEqual(['note-mode-group', 'note-controls-group', 'note-controls-group', 'ui-icon-button']);
  cleanup();
  // A note that is not Markdown has no modes.
  expect(groups(false).members[0]).toEqual(['Line Numbers', 'Formatting toolbar', 'More actions']);
});

it("puts a pane's actions into the tab bar slot it is given, leaving only the note row in the toolbar", () => {
  const slot = document.createElement('div');
  document.body.append(slot);
  const { container } = render(toolbar(vi.fn(), { frame: 'pane', isMarkdown: true, toggleFormatToolbar: vi.fn(), actionsSlot: slot }));
  expect(container.querySelector('.note-controls')).toBeNull();
  expect([...slot.querySelectorAll('button')].map(button => button.getAttribute('aria-label')?.replace(/ \(.+\)$/, ''))).toEqual(['Live Preview', 'Source', 'Line Numbers', 'Formatting toolbar', 'More actions']);
  expect(container.querySelector('.note-toolbar')).toHaveAttribute('data-actions', 'bar');
  expect(screen.getByRole('button', { name: 'Frontmatter' })).toBeInTheDocument();
  slot.remove();
});

it("keeps a pane's actions in one row after the note row where the tab bar gives no slot", () => {
  const { container } = render(toolbar(vi.fn(), { frame: 'pane', isMarkdown: true }));
  const bar = container.querySelector('.note-toolbar')!;
  expect(bar).toHaveAttribute('data-actions', 'row');
  expect([...bar.children].map(child => child.className.split(' ')[0])).toEqual(['note-row', 'note-controls']);
});

it('switches the mode from a group of icon buttons, one per mode offered, the one in use pressed, with the leader key on live and source', () => {
  const setEditorMode = vi.fn();
  const { rerender } = render(toolbar(undefined, { isMarkdown: true, setEditorMode, editorModes: ['live', 'raw', 'split'] }));
  const group = screen.getByRole('group', { name: 'Editor mode' });
  const buttons = within(group).getAllByRole('button');
  expect(buttons.map(button => button.getAttribute('data-mode'))).toEqual(['live', 'raw', 'split']);
  expect(buttons.map(button => button.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false']);
  expect(buttons.map(button => button.textContent)).toEqual(['Live Preview', 'Source', 'Split view']);
  expect(tooltipText(buttons[0])).toEqual(expect.stringMatching(/^Live Preview .+ M$/));
  expect(tooltipText(buttons[1])).toEqual(expect.stringMatching(/^Source .+ M$/));
  expect(tooltipText(buttons[2])).toEqual('Split view');
  fireEvent.click(buttons[2]);
  expect(setEditorMode).toHaveBeenCalledWith('split');
  fireEvent.click(buttons[1]);
  expect(setEditorMode).toHaveBeenLastCalledWith('raw');
  rerender(toolbar(undefined, { isMarkdown: true, setEditorMode, editorMode: 'raw', editorModes: ['live', 'raw'] }));
  expect(within(screen.getByRole('group', { name: 'Editor mode' })).getAllByRole('button').map(button => button.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
  fireEvent.click(screen.getByRole('button', { name: /^Live Preview/ }));
  expect(setEditorMode).toHaveBeenLastCalledWith('live');
  // A Focus pane answers the leader too.
  rerender(toolbar(undefined, { isMarkdown: true, setEditorMode, frame: 'pane', editorModes: ['live', 'raw', 'split'] }));
  expect(tooltipText(screen.getByRole('button', { name: /^Source/ }))).toEqual(expect.stringMatching(/^Source .+ M$/));
});

it('offers the assistant toggle in zoom only, leaving a Focus pane to the header toggle', () => {
  agent.available = true;
  onTestFinished(() => {
    agent.available = false;
  });
  render(toolbar());
  expect(screen.getByRole('button', { name: 'Agent' })).toBeInTheDocument();
  cleanup();
  render(toolbar(undefined, { frame: 'pane' }));
  expect(screen.queryByRole('button', { name: 'Agent' })).toBeNull();
});

it('labels a template file ahead of its title, and offers Save as template only where the note can become one', async () => {
  const onSaveAsTemplate = vi.fn();
  const view = render(toolbar(vi.fn(), { onSaveAsTemplate }));
  expect(screen.queryByText('Template')).toBeNull();
  await openMore();
  fireEvent.click(screen.getByRole('menuitem', { name: 'Save as template' }));
  expect(onSaveAsTemplate).toHaveBeenCalledOnce();

  view.rerender(toolbar(undefined, { template: true }));
  expect(within(screen.getByRole('group', { name: 'Note properties' })).getByText('Template')).toBeInTheDocument();
  // A template is not renamed by its title: its file name is its id.
  expect(screen.queryByRole('button', { name: /Edit title/ })).toBeNull();
  await openMore();
  expect(screen.queryByRole('menuitem', { name: 'Save as template' })).toBeNull();
});
