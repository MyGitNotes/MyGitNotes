import { Facet } from '@codemirror/state';
import { EditorView, WidgetType } from '@codemirror/view';
import type { TranslationKey } from '../lib/i18n/en.js';
import { renderNote } from '../lib/markdown.js';
import { mdxComponentsOn, mdxComponentsRevision, subscribeMdxComponents } from '../lib/mdx-components/availability.js';
import { type ComponentFrame, mountComponentFrame } from '../lib/mdx-components/frame.js';
import { type ComponentImportEntry, componentImports } from '../lib/mdx-components/imports.js';
import { COMPONENT_PLACEHOLDER_SELECTOR } from '../lib/mdx-components/placeholder.js';
import { componentSource } from '../lib/mdx-components/source.js';

type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;

/** Opens a component file of a notebook in Files. The editor provides it, as a widget has no router; without it the error box has no 「開啟」. */
export const componentFileOpener = Facet.define<(notebookId: string, file: string) => void, ((notebookId: string, file: string) => void) | undefined>({ combine: values => values[0] });

/** The components a `.mdx` note imports, by the name its JSX uses (a lower-case name is an HTML element), and the import lines naming them. */
export function noteComponentImports(source: string, notePath: string): { components: ReadonlyMap<string, ComponentImportEntry>; lines: string; } {
  const components = new Map<string, ComponentImportEntry>();
  for (const entry of componentImports(source, notePath)) if (/^[A-Z]/.test(entry.local) && !components.has(entry.local)) components.set(entry.local, entry);
  const lines = components.size ? source.split('\n').filter(line => /^[ \t]*import\s/.test(line) && componentImports(line, notePath).length > 0).join('\n') : '';
  return { components, lines };
}

/** The last height each block was drawn at this session, by notebook, file and block source, so a block CodeMirror redraws does not jump. */
const heights = new Map<string, number>();
const HEIGHT_LIMIT = 500;
const DEFAULT_HEIGHT = 120;

function rememberHeight(key: string, height: number) {
  heights.delete(key);
  heights.set(key, height);
  if (heights.size > HEIGHT_LIMIT) heights.delete(heights.keys().next().value!);
}

/** What a drawn block's DOM holds until CodeMirror destroys it; kept by DOM, since CodeMirror hands a kept DOM to an equal widget. */
const teardowns = new WeakMap<HTMLElement, () => void>();

/**
 * A component block of a `.mdx` note, drawn while the caret is outside it: the component's frame where this deployment runs components
 * ({@link mdxComponentsOn}), else the chip with its children. Its frame survives edits elsewhere: `eq` compares the block source, file,
 * export and notebook, never the position. A new workspace revision reloads the frame only when the component file's hash changed.
 * `imports` are the note's component import lines, so the block renders as the read view renders it.
 */
export class LiveMarkdownComponent extends WidgetType {
  constructor(readonly source: string, readonly imports: string, readonly name: string, readonly file: string | undefined, readonly exported: string, readonly path: string, readonly notebookId?: string, readonly t?: Translate) {
    super();
  }

  eq(other: LiveMarkdownComponent) {
    return this.source === other.source && this.name === other.name && this.file === other.file && this.exported === other.exported && this.path === other.path && this.notebookId === other.notebookId;
  }

  private get heightKey() {
    return `${this.notebookId ?? ''}\n${this.file ?? ''}\n${this.exported}\n${this.source}`;
  }

  get estimatedHeight() {
    return heights.get(this.heightKey) ?? DEFAULT_HEIGHT;
  }

  toDOM(view: EditorView) {
    const root = document.createElement('div');
    // The directive's box: the text column's inset in every editor that narrows its lines, and the toolbar shown on hover.
    root.className = 'live-md-directive live-md-component prose-custom';
    root.contentEditable = 'false';
    root.innerHTML = renderNote(`${this.imports}\n\n${this.source}\n`, this.path, undefined, undefined, this.notebookId);
    const placeholder = root.querySelector<HTMLElement>(COMPONENT_PLACEHOLDER_SELECTOR);
    const key = this.heightKey;
    const editLabel = this.t?.('mdxComponent.editSource') ?? 'Edit source';

    const placeCaret = () => {
      view.dispatch({ selection: { anchor: view.posAtDOM(root) } });
      view.focus();
    };
    if (!view.state.readOnly) {
      const toolbar = document.createElement('div');
      toolbar.className = 'live-directive-toolbar';
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'live-directive-edit-btn';
      edit.textContent = editLabel;
      edit.setAttribute('aria-label', editLabel);
      edit.addEventListener('mousedown', event => {
        event.preventDefault();
        event.stopPropagation();
      });
      edit.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        placeCaret();
      });
      toolbar.append(edit);
      root.prepend(toolbar);
    }
    root.addEventListener('mousedown', event => {
      if ((event.target as HTMLElement).closest('a, button, summary, details, iframe')) return;
      event.preventDefault();
      placeCaret();
    });

    let frame: ComponentFrame | null = null;
    let hash: string | undefined;
    let revision = '';
    const notebookId = this.notebookId, file = this.file;
    const opener = view.state.facet(componentFileOpener);
    const hashAt = (at: string) => file && notebookId ? componentSource(notebookId, file, at).then(source => 'error' in source ? undefined : source.hash) : Promise.resolve(undefined);
    // While a redrawn frame loads, the block keeps the height it was last drawn at.
    const holdHeight = () => {
      const remembered = heights.get(key);
      if (frame && remembered && placeholder?.getAttribute('data-mdx-state') === 'loading') root.style.minHeight = `${remembered}px`;
      else if (root.style.minHeight) {
        root.style.minHeight = '';
        view.requestMeasure();
      }
    };
    const sync = () => {
      const run = Boolean(placeholder && notebookId && mdxComponentsOn());
      if (run && !frame) {
        revision = mdxComponentsRevision();
        const mounted = frame = mountComponentFrame(placeholder!, { notebookId: notebookId!, translate: this.t, openFile: opener ? path => opener(notebookId!, path) : undefined });
        void hashAt(revision).then(next => {
          if (frame === mounted) hash = next;
        });
      } else if (!run && frame) {
        frame.destroy();
        frame = null;
        hash = undefined;
      } else if (frame && mdxComponentsRevision() !== revision) {
        revision = mdxComponentsRevision();
        const mounted = frame;
        void hashAt(revision).then(next => {
          if (frame !== mounted || next === hash) return;
          hash = next;
          mounted.reload();
        });
      }
      holdHeight();
      view.requestMeasure();
    };
    sync();
    const unsubscribe = subscribeMdxComponents(sync);
    const states = placeholder
      ? new MutationObserver(() => {
        holdHeight();
        view.requestMeasure();
      })
      : undefined;
    if (placeholder) states!.observe(placeholder, { attributes: true, attributeFilter: ['data-mdx-state'] });
    // A frame's height is remembered once it has drawn; the chip's while no frame runs.
    const sizes = typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => {
        if (frame && placeholder?.getAttribute('data-mdx-state') === 'loading') return;
        const height = root.getBoundingClientRect().height;
        if (height > 0) rememberHeight(key, height);
        view.requestMeasure();
      })
      : undefined;
    sizes?.observe(root);
    teardowns.set(root, () => {
      unsubscribe();
      states?.disconnect();
      sizes?.disconnect();
      frame?.destroy();
      frame = null;
    });
    return root;
  }

  destroy(dom: HTMLElement) {
    teardowns.get(dom)?.();
    teardowns.delete(dom);
  }
}
