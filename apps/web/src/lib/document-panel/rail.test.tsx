// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { PanelProvider, usePanelContext } from '../panel-context.js';
import { RightPanel } from '../../components/RightPanel.js';
import { DocumentPanelProvider, type DocumentPanelRequest, type DocumentPanelSeat, insideDocumentRail, UNSEATED, useDocumentPanelOwner, useDocumentPanelRail } from './rail.js';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const a = { notebookId: 'nb', path: 'notes/a.md' }, b = { notebookId: 'nb', path: 'notes/b.md' };
const seats = new Map<string, DocumentPanelSeat>();
let rail: ReturnType<typeof useDocumentPanelRail>;
let panel: ReturnType<typeof usePanelContext>;

function Host({ name, request }: { name: string; request: DocumentPanelRequest | null; }) {
  seats.set(name, useDocumentPanelOwner(request));
  return null;
}
function Rail() {
  /* eslint-disable react/globals -- The test probe captures the hooks' results for assertions after React commits. */
  rail = useDocumentPanelRail();
  panel = usePanelContext();
  /* eslint-enable react/globals */
  return rail?.enabled ? createElement('div', { ref: rail.onContainer, id: 'rail-target' }) : null;
}
const workspace = (...hosts: ReactNode[]) => createElement(PanelProvider, null, createElement(DocumentPanelProvider, null, createElement(Rail), ...hosts));

it('offers the tools only while a host owns the rail, enabled while it shows a note, and seats that host alone', () => {
  const view = render(workspace(createElement(Host, { key: 'focus', name: 'focus', request: null })));
  expect(rail).toBeUndefined();
  expect(seats.get('focus')).toBe(UNSEATED);

  view.rerender(workspace(createElement(Host, { key: 'focus', name: 'focus', request: { rank: 'focus', note: null } })));
  expect(rail).toEqual({ enabled: false, onContainer: expect.any(Function) });
  expect(seats.get('focus')).toMatchObject({ owns: true, target: null });

  view.rerender(workspace(createElement(Host, { key: 'focus', name: 'focus', request: { rank: 'focus', note: a } }), createElement(Host, { key: 'other', name: 'other', request: null })));
  expect(rail?.enabled).toBe(true);
  act(() => panel.openTool('outline'));
  expect(seats.get('focus')).toMatchObject({ owns: true, target: document.getElementById('rail-target'), mode: 'outline' });
  expect(seats.get('other')).toBe(UNSEATED);

  // The owner's seat opens and closes the rail's sections.
  act(() => seats.get('focus')!.onChange('find'));
  expect(panel).toMatchObject({ isOpen: true, activeTool: 'find' });
  act(() => seats.get('focus')!.onChange(null));
  expect(panel.isOpen).toBe(false);
  expect(seats.get('focus')).toMatchObject({ owns: true, mode: null });
});

it('releases the rail when the host withdraws its request or unmounts, handing it to the host still claiming', () => {
  const panelHost = createElement(Host, { key: 'panel', name: 'panel', request: { rank: 'panel', note: a } });
  const sectionHost = createElement(Host, { key: 'section', name: 'section', request: { rank: 'section', note: b } });
  const view = render(workspace(panelHost, sectionHost));
  expect(seats.get('panel')?.owns).toBe(true);
  expect(seats.get('section')).toBe(UNSEATED);

  view.rerender(workspace(sectionHost));
  expect(seats.get('section')?.owns).toBe(true);
  view.rerender(workspace(createElement(Host, { key: 'section', name: 'section', request: null })));
  expect(seats.get('section')).toBe(UNSEATED);
  expect(rail).toBeUndefined();

  view.rerender(workspace(sectionHost));
  expect(rail?.enabled).toBe(true);
  view.rerender(workspace());
  expect(rail).toBeUndefined();
});

it('hands the rail between sections in the order they claim it, whichever lets go first', () => {
  const section = (name: string, claiming: boolean, note = a) => createElement(Host, { key: name, name, request: claiming ? { rank: 'section', note } : null });
  const view = render(workspace(section('one', true), section('two', false, b)));
  expect(seats.get('one')?.owns).toBe(true);
  // The next section claims in the same commit as the first lets go.
  view.rerender(workspace(section('one', false), section('two', true, b)));
  expect(seats.get('two')?.owns).toBe(true);
  expect(seats.get('one')).toBe(UNSEATED);
  // Both claim: the later one keeps it.
  view.rerender(workspace(section('one', true), section('two', true, b)));
  expect(seats.get('one')?.owns).toBe(true);
  expect(seats.get('two')).toBe(UNSEATED);
});

it('never seats a host outside a workspace, which has no rail', () => {
  render(createElement(Host, { name: 'alone', request: { rank: 'panel', note: a } }));
  expect(seats.get('alone')).toBe(UNSEATED);
});

// Review F001: a book handing the rail from section to section as it scrolls must not re-render every host (the whole app among them).
it('re-renders only the hosts whose ownership changed, and only the owner when the rail opens or switches a section', () => {
  const renders = new Map<string, number>();
  function Counted({ name, request }: { name: string; request: DocumentPanelRequest | null; }) {
    renders.set(name, (renders.get(name) ?? 0) + 1);
    seats.set(name, useDocumentPanelOwner(request));
    return null;
  }
  const section = (name: string, claiming: boolean) => createElement(Counted, { key: name, name, request: claiming ? { rank: 'section', note: a } : null });
  // The app (a Focus not shown) and a section that never serves the toolbar stand by.
  const page = (first: boolean) => workspace(createElement(Counted, { key: 'app', name: 'app', request: null }), section('one', first), section('two', !first), section('idle', false));
  const view = render(page(true));
  const before = () => Object.fromEntries(renders);
  let counts = before();
  act(() => panel.openTool('outline'));
  expect(renders.get('app')).toBe(counts.app);
  expect(renders.get('idle')).toBe(counts.idle);
  expect(renders.get('two')).toBe(counts.two);
  expect(renders.get('one')).toBeGreaterThan(counts.one);
  expect(seats.get('one')).toMatchObject({ owns: true, mode: 'outline' });

  // The page re-renders the sections whose request changed; the bystanders render only as the page's own children do.
  counts = before();
  view.rerender(page(false));
  const settled = before();
  expect(seats.get('two')).toMatchObject({ owns: true, mode: 'outline' });
  act(() => panel.openTool('find'));
  expect(renders.get('app')).toBe(settled.app);
  expect(renders.get('idle')).toBe(settled.idle);
  expect(renders.get('one')).toBe(settled.one);
  expect(renders.get('two')).toBeGreaterThan(settled.two);
  // The hand-over itself rendered each bystander once, as the rerender did, and no more.
  expect(settled.app - counts.app).toBe(1);
  expect(settled.idle - counts.idle).toBe(1);
});

// Review F004: focus in the rail's tools is the owning section's, so a compilation does not let its focused section go for it.
it("tells the right panel's container for the tools apart from the rest of the page", () => {
  function Panel() {
    const documentPanel = useDocumentPanelRail();
    /* eslint-disable react/globals -- The test probe captures the hook's result for assertions after React commits. */
    panel = usePanelContext();
    /* eslint-enable react/globals */
    return createElement(RightPanel, { notebooks: [], selectedNotebookId: '', onOpenNote: vi.fn(), onSaveNote: vi.fn(), onReadNote: vi.fn(), gitStatus: null, changeCount: 0, deletedNotes: [], onRestoreNote: vi.fn(), onOpenCommitModal: vi.fn(), writable: false, documentPanel });
  }
  const view = render(createElement(PanelProvider, null, createElement(DocumentPanelProvider, null, createElement(Panel), createElement(Host, { name: 'focus', request: { rank: 'focus', note: a } }))));
  act(() => panel.openTool('outline'));
  const field = seats.get('focus')!.target!.appendChild(document.createElement('input'));
  expect(insideDocumentRail(field)).toBe(true);
  expect(insideDocumentRail(view.container.querySelector('.right-panel-rail')!)).toBe(false);
});
