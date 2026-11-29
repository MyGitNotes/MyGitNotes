// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EditorState, StateField } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView } from '@codemirror/view';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { ensureSyntaxTree } from '@codemirror/language';
import { cjkEmphasis } from './cjk-emphasis.js';
import { chipEditState } from './chip-editing.js';
import { tableUIState } from '../LiveMarkdownTable.js';
import { liveDecorations } from './decorations.js';
import { LiveMarkdownComponent } from '../LiveMarkdownComponent.js';
import { publishMdxComponents } from '../../lib/mdx-components/availability.js';
import type { ComponentSource } from '../../lib/mdx-components/source.js';

const frames = vi.hoisted(() => ({ mounted: [] as { placeholder: HTMLElement; notebookId: string; reload: ReturnType<typeof vi.fn>; destroy: ReturnType<typeof vi.fn>; }[] }));
vi.mock('../../lib/mdx-components/frame.js', async importOriginal => ({
  ...await importOriginal<typeof import('../../lib/mdx-components/frame.js')>(),
  mountComponentFrame: (placeholder: HTMLElement, options: { notebookId: string; }) => {
    const frame = { placeholder, notebookId: options.notebookId, reload: vi.fn(), destroy: vi.fn() };
    placeholder.setAttribute('data-mdx-state', 'loading');
    frames.mounted.push(frame);
    return frame;
  },
}));
const files = vi.hoisted(() => ({ hashes: new Map<string, string>() }));
vi.mock('../../lib/mdx-components/source.js', async importOriginal => ({ ...await importOriginal<typeof import('../../lib/mdx-components/source.js')>(), componentSource: async (_notebookId: string, file: string): Promise<ComponentSource> => files.hashes.has(file) ? { content: 'export default () => null;', hash: files.hashes.get(file)! } : { error: 'missing' } }));

const t = (key: string) => key;
const PATH = 'notes/n.mdx';
const decorate = (state: EditorState, path: string) => liveDecorations(state, true, path, 'link', 'table', 'page', 'owner', t as never, 'nb');

const views: EditorView[] = [];
function editor(doc: string, cursor = doc.length, path = PATH) {
  const decorations = StateField.define<DecorationSet>({ create: state => decorate(state, path), update: (_value, tr) => decorate(tr.state, path), provide: field => EditorView.decorations.from(field) });
  const view = new EditorView({ parent: document.body, state: EditorState.create({ doc, selection: { anchor: cursor }, extensions: [markdown({ base: markdownLanguage, extensions: [cjkEmphasis] }), chipEditState, tableUIState, decorations] }) });
  views.push(view);
  ensureSyntaxTree(view.state, view.state.doc.length, 5000);
  view.dispatch({});
  return { view, widgets: () => widgetsOf(view, decorations) };
}

/** The component widgets the live editor draws, with the range each replaces. */
function widgetsOf(view: EditorView, field: StateField<DecorationSet>) {
  const found: { from: number; to: number; widget: LiveMarkdownComponent; }[] = [];
  view.state.field(field).between(0, view.state.doc.length, (from, to, value: Decoration) => {
    if (value.spec.widget instanceof LiveMarkdownComponent) found.push({ from, to, widget: value.spec.widget });
  });
  return found;
}

const CHART = '<Chart data={[3, 1, 4]} title="π" />';
const NOTE = `import Chart from '../components/Chart.tsx'\n\n${CHART}\n\nafter\n`;
const KIDS = '<Chart title="kids">\nMarkdown **children** here.\n</Chart>';

beforeEach(() => {
  publishMdxComponents({ on: true, revision: 'r1' });
  files.hashes = new Map([['components/Chart.tsx', 'h1']]);
});
afterEach(() => {
  while (views.length) views.pop()!.destroy();
  frames.mounted = [];
  publishMdxComponents({ on: false, revision: '' });
  vi.unstubAllGlobals();
});

describe('component blocks in the live editor', () => {
  it('draws a block outside the caret as one LiveMarkdownComponent widget over its lines, running its frame', () => {
    const { view, widgets } = editor(NOTE);
    const drawn = widgets();
    expect(drawn).toHaveLength(1);
    expect(drawn[0].widget.source).toBe(CHART);
    expect(drawn[0].widget.file).toBe('components/Chart.tsx');
    expect(view.state.sliceDoc(drawn[0].from, drawn[0].to)).toBe(CHART);
    expect(view.dom.querySelectorAll('.live-md-component')).toHaveLength(1);
    expect(frames.mounted).toHaveLength(1);
    expect(frames.mounted[0].notebookId).toBe('nb');
    expect(frames.mounted[0].placeholder.getAttribute('data-mdx-name')).toBe('Chart');
    expect(frames.mounted[0].placeholder.getAttribute('data-mdx-file')).toBe('components/Chart.tsx');
  });

  it('covers every line of a block with children, and draws none of its Markdown as editor marks', () => {
    const doc = `import Chart from '../components/Chart.tsx'\n\n${KIDS}\n\nafter\n`;
    const { view, widgets } = editor(doc);
    const drawn = widgets();
    expect(drawn).toHaveLength(1);
    expect(view.state.sliceDoc(drawn[0].from, drawn[0].to)).toBe(KIDS);
    expect(view.dom.querySelector('.live-md-strong')).toBeNull();
    expect(frames.mounted[0].placeholder.querySelector('.mdx-component-children strong')?.textContent).toBe('children');
  });

  it('shows the source while the caret is inside the block, and the frame again when it leaves', () => {
    const inside = NOTE.indexOf(CHART) + 3;
    const { view, widgets } = editor(NOTE, inside);
    expect(widgets()).toHaveLength(0);
    expect([...view.dom.querySelectorAll('.cm-line')].some(line => line.textContent === CHART)).toBe(true);
    expect(frames.mounted).toHaveLength(0);
    view.dispatch({ selection: { anchor: view.state.doc.length } });
    expect(widgets()).toHaveLength(1);
    expect(frames.mounted).toHaveLength(1);
  });

  it('keeps the widget and its frame through edits elsewhere in the note', () => {
    const { view, widgets } = editor(NOTE);
    const before = widgets()[0].widget;
    const dom = view.dom.querySelector('.live-md-component');
    view.dispatch({ changes: { from: view.state.doc.length, insert: 'more text' } });
    view.dispatch({ changes: { from: 0, insert: '# Title\n\n' }, selection: { anchor: view.state.doc.length + 9 } });
    const after = widgets()[0].widget;
    expect(after.eq(before)).toBe(true);
    expect(view.dom.querySelector('.live-md-component')).toBe(dom);
    expect(frames.mounted).toHaveLength(1);
    expect(frames.mounted[0].reload).not.toHaveBeenCalled();
    expect(frames.mounted[0].destroy).not.toHaveBeenCalled();
  });

  it('makes a new widget when the block, its file, or its notebook changes', () => {
    const widget = new LiveMarkdownComponent(CHART, NOTE, 'Chart', 'components/Chart.tsx', 'default', PATH, 'nb');
    expect(widget.eq(new LiveMarkdownComponent(CHART, NOTE, 'Chart', 'components/Chart.tsx', 'default', PATH, 'nb'))).toBe(true);
    expect(widget.eq(new LiveMarkdownComponent('<Chart title="e" />', NOTE, 'Chart', 'components/Chart.tsx', 'default', PATH, 'nb'))).toBe(false);
    expect(widget.eq(new LiveMarkdownComponent(CHART, NOTE, 'Chart', 'components/Other.tsx', 'default', PATH, 'nb'))).toBe(false);
    expect(widget.eq(new LiveMarkdownComponent(CHART, NOTE, 'Chart', 'components/Chart.tsx', 'default', PATH, 'other'))).toBe(false);
  });

  it('reloads a frame on a new workspace revision only when the component file changed', async () => {
    editor(NOTE);
    const frame = frames.mounted[0];
    publishMdxComponents({ on: true, revision: 'r2' });
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(frame.reload).not.toHaveBeenCalled();
    files.hashes.set('components/Chart.tsx', 'h2');
    publishMdxComponents({ on: true, revision: 'r3' });
    await vi.waitFor(() => expect(frame.reload).toHaveBeenCalledTimes(1));
  });

  it('shows the chip with its children and runs no frame where the switch is off, and runs it once the switch turns on', () => {
    publishMdxComponents({ on: false, revision: 'r1' });
    const doc = `import Chart from '../components/Chart.tsx'\n\n${KIDS}\n\nafter\n`;
    const { view, widgets } = editor(doc);
    expect(widgets()).toHaveLength(1);
    const widget = view.dom.querySelector('.live-md-component')!;
    expect(widget.querySelector('.mdx-component-tag .mdx-component-name')?.textContent).toBe('Chart');
    expect(widget.querySelector('.mdx-component-children strong')?.textContent).toBe('children');
    expect(widget.querySelector('iframe')).toBeNull();
    expect(frames.mounted).toHaveLength(0);
    publishMdxComponents({ on: true, revision: 'r1' });
    expect(frames.mounted).toHaveLength(1);
    publishMdxComponents({ on: false, revision: 'r1' });
    expect(frames.mounted[0].destroy).toHaveBeenCalledTimes(1);
  });

  it('draws no component widget in a .md note or for a name the note does not import', () => {
    expect(editor(NOTE, NOTE.length, 'notes/n.md').widgets()).toHaveLength(0);
    expect(editor(`${CHART}\n\nafter\n`).widgets()).toHaveLength(0);
  });

  it('estimates a redrawn block at the height it last measured, and holds that height while its frame loads', () => {
    const observers: { callback: ResizeObserverCallback; }[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(readonly callback: ResizeObserverCallback) {
          observers.push(this);
        }
        observe() {}
        disconnect() {}
      },
    );
    const { view, widgets } = editor(NOTE);
    const widget = widgets()[0].widget;
    expect(widget.estimatedHeight).toBeGreaterThan(0);
    const dom = view.dom.querySelector<HTMLElement>('.live-md-component')!;
    frames.mounted[0].placeholder.setAttribute('data-mdx-state', 'ready');
    dom.getBoundingClientRect = () => ({ height: 321 }) as DOMRect;
    for (const observer of observers) observer.callback([], observer as never);
    const again = new LiveMarkdownComponent(CHART, NOTE, 'Chart', 'components/Chart.tsx', 'default', PATH, 'nb');
    expect(again.estimatedHeight).toBe(321);
    expect(new LiveMarkdownComponent('<Chart title="other" />', NOTE, 'Chart', 'components/Chart.tsx', 'default', PATH, 'nb').estimatedHeight).not.toBe(321);
    const redrawn = again.toDOM(view);
    expect(redrawn.style.minHeight).toBe('321px');
    again.destroy(redrawn);
  });
});

describe('the import chip of a .mdx note', () => {
  const chip = (view: EditorView) => view.dom.querySelector<HTMLElement>('.live-md-mdx-import-chip');

  it('shows ✓ for a component file that is found', async () => {
    const { view } = editor(NOTE);
    await vi.waitFor(() => expect(chip(view)?.dataset.mdxImportState).toBe('found'));
    expect(chip(view)!.querySelector('.mdx-chip-state')?.textContent).toBe('✓');
  });

  it('shows ⚠ for a component file that is not found, or that leaves the repository', async () => {
    files.hashes.clear();
    const { view } = editor(NOTE);
    await vi.waitFor(() => expect(chip(view)?.dataset.mdxImportState).toBe('missing'));
    expect(chip(view)!.querySelector('.mdx-chip-state')?.textContent).toBe('⚠');
    const outside = editor("import Chart from '../../../components/Chart.tsx'\n\nafter\n").view;
    expect(chip(outside)?.dataset.mdxImportState).toBe('missing');
  });

  it('says the component runs only locally and on self-hosted deployments where the switch is off', () => {
    publishMdxComponents({ on: false, revision: 'r1' });
    const { view } = editor(NOTE);
    expect(chip(view)?.dataset.mdxImportState).toBe('off');
    expect(chip(view)!.querySelector('.mdx-chip-state')?.textContent).toBe('mdxComponent.import.off');
  });

  it("keeps today's chip for an import that names no component file", () => {
    const { view } = editor("import { Card } from '@/components/Card.astro'\n\nafter\n");
    expect(chip(view)).not.toBeNull();
    expect(chip(view)!.dataset.mdxImportState).toBeUndefined();
  });
});
