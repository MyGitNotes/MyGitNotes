// @vitest-environment jsdom
import { type ChangeEvent, createElement, forwardRef, useEffect, useImperativeHandle } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { EditorModeRouteProvider } from '../app/editor-mode-route.js';
import { PanelProvider } from '../lib/panel-context.js';
import { UNSEATED } from '../lib/document-panel/rail.js';
import { NoteEditor } from './NoteEditor.js';
import type { MarkdownEditorHandle } from './MarkdownEditor.js';

/** The lines the section's editor was asked to go to. */
const goToLine = vi.hoisted(() => vi.fn());
vi.mock('./MarkdownEditor.js', () => ({
  MarkdownEditor: forwardRef<MarkdownEditorHandle, { content: string; mode: string; readOnly: boolean; continuous?: boolean; showLineNumbers?: boolean; onChange: (content: string) => void; }>(({ content, mode, readOnly, continuous, showLineNumbers, onChange }, ref) => {
    useImperativeHandle(ref, () => ({ insert() {}, insertAnnotated() {}, revealRange() {}, goToLine, getCurrentLine: () => 1, getSelection: () => null, ready: () => true, focus() {} }), []);
    return createElement('textarea', { 'aria-label': 'Note content', value: content, readOnly, 'data-continuous': continuous ? 'true' : undefined, 'data-line-numbers': String(showLineNumbers), 'data-mode': mode, onChange: (event: ChangeEvent<HTMLTextAreaElement>) => onChange(event.target.value) });
  }),
}));

/** The targets the editor names to the agent panel, while it does. */
const published = vi.hoisted(() => new Set<{ path: string; compilation?: string; rank?: string; caret?: unknown; lineNumberOffset?: number; }>());
vi.mock('../lib/pi-agent/session.js', async importOriginal => {
  const { useEffect: effect } = await import('react');
  return {
    ...await importOriginal<typeof import('../lib/pi-agent/session.js')>(),
    usePublishAgentTarget: (target: never, active: boolean) =>
      effect(() => {
        if (!active || !target) return;
        published.add(target);
        return () => void published.delete(target);
      }, [target, active]),
  };
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  goToLine.mockClear();
  document.body.replaceChildren();
});

const note = { id: 'a', path: 'notes/a/a.md', notebookId: 'a', title: 'Alpha', tags: [], metadata: { title: 'Alpha' }, content: '# Alpha\n' };
const editor = (extra: object = {}) => createElement(PanelProvider, null, createElement(NoteEditor, { note, frame: 'inline', active: false, documentPanel: UNSEATED, statuses: [], onSave: async () => note, onRestoreFile: async () => null, branch: 'main', draftScope: 'src:main', ...extra }));

it('shows neither save state nor action controls inside a section', () => {
  const { container } = render(editor());
  expect(container.querySelector('.note-editor')).toHaveAttribute('data-frame', 'inline');
  // Actions belong in the shared header, never inside the continuous editor.
  expect(screen.getByLabelText('Note content')).toHaveAttribute('data-continuous', 'true');
  expect(screen.getByLabelText('Note content')).toHaveAttribute('data-mode', 'live');
  for (const chrome of ['.note-toolbar', '.note-footer', '[data-mode-toggle]', '.note-document-panel', '.note-format-toolbar', 'button']) expect(container.querySelector(chrome)).toBeNull();
  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.queryByText(/uncommitted|saved/i)).toBeNull();

  fireEvent.change(screen.getByLabelText('Note content'), { target: { value: '# Alpha\nMore.' } });
  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.queryByText(/uncommitted|saved/i)).toBeNull();
});

it('portals the Focus actions for the bound section and saves that section when autosave is off', () => {
  const header = document.createElement('header');
  const save = vi.fn(async () => note);
  const open = vi.fn(async () => true);
  const { rerender } = render(editor({ actionsSlot: header, autoSave: false, onSave: save, zoomNavigation: { open } }));
  const actions = within(header);
  fireEvent.click(actions.getByRole('button', { name: 'Zoom note' }));
  expect(open).toHaveBeenCalledWith('live');
  expect(actions.getByRole('button', { name: 'Line Numbers' })).toBeTruthy();
  expect(actions.getByRole('button', { name: 'More actions' })).toBeTruthy();
  const toggle = actions.getByRole('button', { name: 'Formatting toolbar' });
  expect(toggle).toHaveAttribute('aria-pressed', 'false');
  expect(document.querySelector('.note-format-toolbar')).toBeNull();
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-pressed', 'true');
  fireEvent.change(screen.getByLabelText('Note content'), { target: { value: 'Edited' } });
  fireEvent.click(actions.getByRole('button', { name: 'Save to remote repository' }));
  expect(save).toHaveBeenCalledOnce();
  expect(actions.queryByRole('status')).toBeNull();
  rerender(editor({ actionsSlot: null }));
  expect(header).toBeEmptyDOMElement();
});

// Owner report (0.51.0): 「窗格顯示模式不見了，只剩下 live preview/source code，連續捲動和分頁居然跑去和 live preview 和 source code 放在同一個選擇組件」.
it("offers the Focus pane's mode group unchanged, split included, and nothing else in it; the mode follows the page as a Focus pane's does", () => {
  const header = document.createElement('header');
  const urls: string[] = [];
  function Url({ onUrl }: { onUrl: (url: string) => void; }) {
    const location = useLocation();
    useEffect(() => onUrl(location.pathname + location.search), [location, onUrl]);
    return null;
  }
  render(createElement(MemoryRouter, { initialEntries: ['/notebooks/a/notes/a.md'] }, createElement(EditorModeRouteProvider, null, createElement(Url, { onUrl: url => void urls.push(url) }), editor({ actionsSlot: header }))));
  const group = within(header).getByRole('group', { name: 'Editor mode' });
  expect(within(group).getAllByRole('button').map(button => button.getAttribute('aria-label'))).toEqual(['Live Preview', 'Source', 'Split view']);
  fireEvent.click(within(group).getByRole('button', { name: 'Split view' }));
  expect(urls.at(-1)).toBe('/notebooks/a/notes/a.md?mode=split');
  expect(screen.getByLabelText('Note content')).toHaveAttribute('data-mode', 'split');
  expect(within(group).getByRole('button', { name: 'Split view' })).toHaveAttribute('aria-pressed', 'true');
});

// Owner request (0.61.0): 「合輯右側，如果我正在 edit 某篇，右邊能不能保留有 note editor 的 pane btn」.
it("shows its document tools in the rail while its book section owns the rail, as a Focus pane does: the rail's section, its outline going to the section's own lines, its keys while the rail shows them, and nothing while another host owns it", () => {
  const rail = document.body.appendChild(document.createElement('div'));
  const onChange = vi.fn();
  const twoHeadings = { ...note, content: '# Alpha\n\nText.\n\n## Beta\n' };
  const seated = (mode: 'outline' | 'find' | null) => editor({ note: twoHeadings, documentPanel: { owns: true, target: rail, mode, onChange } });
  const { container, rerender } = render(seated('outline'));
  // The tools are the rail's, never inside the continuous section.
  expect(container.querySelector('.note-document-panel')).toBeNull();
  expect(rail.querySelector('.note-document-panel')).toHaveAttribute('data-panel', 'outline');
  fireEvent.click(rail.querySelector<HTMLButtonElement>('[data-outline-index="1"]')!);
  expect(goToLine).toHaveBeenCalledWith(5, expect.anything());
  rerender(seated('find'));
  expect(rail.querySelector('.note-document-panel')).toHaveAttribute('data-panel', 'find');
  // Escape closes the rail's section, though a section is never the active editor: pressed in the section or in the rail.
  fireEvent.keyDown(screen.getByLabelText('Note content'), { key: 'Escape' });
  expect(onChange).toHaveBeenLastCalledWith(null);
  onChange.mockClear();
  fireEvent.keyDown(rail.querySelector('.note-document-panel')!, { key: 'Escape' });
  expect(onChange).toHaveBeenLastCalledWith(null);
  // Review F002: pressed elsewhere on the page (the book's chapter field, its contents drawer), Escape is theirs.
  onChange.mockClear();
  const field = document.body.appendChild(document.createElement('input'));
  const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  field.dispatchEvent(escape);
  expect(escape.defaultPrevented).toBe(false);
  expect(onChange).not.toHaveBeenCalled();
  rerender(seated(null));
  expect(rail).toBeEmptyDOMElement();
  // Another section or the note panel owns the rail: this one shows nothing there and leaves its keys alone.
  onChange.mockClear();
  rerender(editor({ note: twoHeadings, documentPanel: { owns: false, target: null, mode: null, onChange } }));
  expect(rail).toBeEmptyDOMElement();
  expect(container.querySelector('.note-document-panel')).toBeNull();
  fireEvent.keyDown(document.body, { key: 'Escape' });
  expect(onChange).not.toHaveBeenCalled();
});

it("keeps the editor's own notices: a conflict still shows above the note, and the note cannot be edited meanwhile", () => {
  const { container } = render(editor({ conflictReason: 'editor.remoteConflict', onMarkConflict: vi.fn() }));
  // One calm notice: the draft is kept, so nothing is at risk that an alarm would warn of.
  expect(container.querySelectorAll('.editor-notice')).toHaveLength(1);
  expect(container.querySelector('.editor-notice')).toHaveTextContent('Remote changes conflict with your draft.');
  expect(container.querySelector('.editor-notice-error')).toBeNull();
  expect(screen.getByLabelText('Note content')).toHaveAttribute('readonly');
});

it("names its note to the agent panel only while its book names it, with the compilation, and its caret, counted past the note's frontmatter, once the person put it there", () => {
  const framed = { ...note, metadata: { title: 'Alpha' }, content: '---\ntitle: Alpha\n---\n# Alpha\nBody.\n', lineNumberOffset: 3 };
  const { rerender } = render(editor({ note: framed }));
  expect(published.size).toBe(0);
  rerender(editor({ note: framed, agentSection: { compilation: 'notes/a/book.compilation.yml', caret: false } }));
  expect([...published]).toEqual([{ notebookId: 'a', path: 'notes/a/a.md', compilation: 'notes/a/book.compilation.yml', rank: 'section' }]);
  rerender(editor({ note: framed, agentSection: { compilation: 'notes/a/book.compilation.yml', caret: true } }));
  const [target] = [...published];
  expect(target).toMatchObject({ notebookId: 'a', path: 'notes/a/a.md', compilation: 'notes/a/book.compilation.yml', rank: 'section' });
  expect(target.caret).toBeDefined();
  expect(target.lineNumberOffset).toBe(framed.lineNumberOffset);
  rerender(editor({ note: framed }));
  expect(published.size).toBe(0);
});
