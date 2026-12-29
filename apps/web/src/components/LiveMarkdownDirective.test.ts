import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/markdown.js', () => ({ renderNote: (text: string) => `<div class="mock-rendered">${text}</div>` }));

import { LiveMarkdownDirective } from './LiveMarkdownDirective.js';
import type { EditorView } from '@codemirror/view';
import { en, type TranslationKey } from '../lib/i18n/en.js';

const enT = (key: TranslationKey, params?: Record<string, string | number>): string => {
  let text = en[key] ?? key;
  if (params) { for (const [k, v] of Object.entries(params)) text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v)); }
  return text;
};

class MockDomNode {
  tagName: string;
  className = '';
  contentEditable = 'true';
  dataset: Record<string, string> = {};
  attributes: Record<string, string> = {};
  children: MockDomNode[] = [];
  innerHTML = '';
  value = '';
  title = '';
  selected = false;
  style: Record<string, string> = {};
  listeners: Record<string, ((e: any) => void)[]> = {};

  classList = {
    add: (c: string) => {
      const set = new Set(this.className.split(' ').filter(Boolean));
      set.add(c);
      this.className = [...set].join(' ');
    },
    remove: (c: string) => {
      const set = new Set(this.className.split(' ').filter(Boolean));
      set.delete(c);
      this.className = [...set].join(' ');
    },
    contains: (c: string) => this.className.split(' ').includes(c),
  };

  constructor(tag: string) {
    this.tagName = tag.toUpperCase();
  }

  setAttribute(k: string, v: string) {
    this.attributes[k] = v;
  }
  getAttribute(k: string) {
    return this.attributes[k] ?? null;
  }
  append(...nodes: MockDomNode[]) {
    this.children.push(...nodes);
    for (const n of nodes) {
      if (n.selected && n.value) this.value = n.value;
    }
  }
  prepend(...nodes: MockDomNode[]) {
    this.children.unshift(...nodes);
  }
  focus() {}
  blur() {}
  addEventListener(event: string, fn: (e: any) => void) {
    if (!this.listeners[event]) this.listeners[event] = [];
    this.listeners[event].push(fn);
  }
  dispatchEvent(e: any) {
    const list = this.listeners[e.type] || [];
    for (const fn of list) fn(e);
  }
  querySelector<T = MockDomNode>(selector: string): T | null {
    if (selector.startsWith('.')) {
      const cls = selector.slice(1);
      for (const c of this.children) {
        if (c.className.split(' ').includes(cls)) return c as unknown as T;
        const sub = c.querySelector<T>(selector);
        if (sub) return sub;
      }
    }
    return null;
  }
}

beforeEach(() => {
  vi.stubGlobal('document', { createElement: (tag: string) => new MockDomNode(tag) });
  vi.stubGlobal(
    'Event',
    class {
      constructor(readonly type: string) {}
      stopPropagation() {}
      preventDefault() {}
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('LiveMarkdownDirective widget', () => {
  it('correctly compares equality via eq()', () => {
    const d1 = new LiveMarkdownDirective(':::info\n內容\n:::', 'note.md', 0, false, 'info');
    const d2 = new LiveMarkdownDirective(':::info\n內容\n:::', 'note.md', 0, false, 'info');
    const d3 = new LiveMarkdownDirective(':::sidebar\n內容\n:::', 'note.md', 0, false, 'sidebar');

    expect(d1.eq(d2)).toBe(true);
    expect(d1.eq(d3)).toBe(false);
  });

  it('renders root DOM with toolbar and type selector in editable mode', () => {
    const text = ':::info\n重要通知\n:::';
    const directive = new LiveMarkdownDirective(text, 'note.md', 10, false, 'info');

    const mockView = { dispatch: vi.fn(), requestMeasure: vi.fn(), focus: vi.fn() } as unknown as EditorView;

    const dom = directive.toDOM(mockView);
    expect(dom.className).toContain('live-md-directive');
    expect(dom.dataset.directiveType).toBe('info');

    const toolbar = dom.querySelector('.live-directive-toolbar');
    expect(toolbar).not.toBeNull();

    const typeSelect = toolbar?.querySelector<HTMLSelectElement>('.live-directive-type-select');
    expect(typeSelect).not.toBeNull();
    expect(typeSelect?.value).toBe('info');

    const editBtn = toolbar?.querySelector('.live-directive-edit-btn');
    expect(editBtn).not.toBeNull();
  });

  it('renders variant selector for handout directives', () => {
    const text = ':::handout{id="H-01" variant="newspaper"}\n剪報報導\n:::';
    const directive = new LiveMarkdownDirective(text, 'note.md', 0, false, 'handout', 'newspaper');

    const mockView = { dispatch: vi.fn(), requestMeasure: vi.fn(), focus: vi.fn() } as unknown as EditorView;

    const dom = directive.toDOM(mockView);
    const variantSelect = dom.querySelector<HTMLSelectElement>('.live-directive-variant-select');
    expect(variantSelect).not.toBeNull();
    expect(variantSelect?.value).toBe('newspaper');
  });

  it('lets the writer choose the column count of a grid from its toolbar, adding the cells the new count lacks', () => {
    const text = '::::grid{cols="2" gap="1rem"}\n:::cell\nA\n:::\n:::cell\nB\n:::\n::::';
    const directive = new LiveMarkdownDirective(text, 'note.md', 7, false, 'grid', undefined, enT);
    const mockView = { dispatch: vi.fn(), requestMeasure: vi.fn(), focus: vi.fn() } as unknown as EditorView;

    const dom = directive.toDOM(mockView);
    const columns = dom.querySelector<HTMLSelectElement>('.live-directive-grid-select')!;
    expect(columns).not.toBeNull();
    expect(columns.value).toBe('2');
    expect(Array.from(columns.children, option => option.textContent)).toEqual(['2 columns', '3 columns', '4 columns']);

    columns.value = '3';
    columns.dispatchEvent(new Event('change'));

    const insert = (mockView.dispatch as ReturnType<typeof vi.fn>).mock.calls[0][0].changes.insert as string;
    expect(insert).toContain('::::grid{cols="3" gap="1rem"}');
    expect(insert).toContain('Column 3 content');
    expect(insert.match(/^:::cell$/gm)).toHaveLength(3);
  });

  it('keeps the column count of a grid that holds a count the menu does not offer', () => {
    const directive = new LiveMarkdownDirective('::::grid{cols="5"}\n:::cell\nA\n:::\n::::', 'note.md', 0, false, 'grid', undefined, enT);
    const columns = directive.toDOM({ dispatch: vi.fn(), requestMeasure: vi.fn(), focus: vi.fn() } as unknown as EditorView).querySelector<HTMLSelectElement>('.live-directive-grid-select')!;
    expect(columns.value).toBe('5');
    expect(Array.from(columns.children, option => option.textContent)).toContain('5 columns');
  });

  it('offers no column count on other blocks', () => {
    const directive = new LiveMarkdownDirective(':::info\nx\n:::', 'note.md', 0, false, 'info');
    expect(directive.toDOM({ dispatch: vi.fn(), requestMeasure: vi.fn(), focus: vi.fn() } as unknown as EditorView).querySelector('.live-directive-grid-select')).toBeNull();
  });

  it('dispatches text change when type is changed in selector', () => {
    const text = ':::info\n內容文字\n:::';
    const directive = new LiveMarkdownDirective(text, 'note.md', 5, false, 'info');

    const mockView = { dispatch: vi.fn(), requestMeasure: vi.fn(), focus: vi.fn() } as unknown as EditorView;

    const dom = directive.toDOM(mockView);
    const typeSelect = dom.querySelector<HTMLSelectElement>('.live-directive-type-select')!;
    typeSelect.value = 'sidebar';
    typeSelect.dispatchEvent(new Event('change'));

    expect(mockView.dispatch).toHaveBeenCalledWith(expect.objectContaining({ changes: expect.objectContaining({ from: 5, to: 5 + text.length, insert: expect.stringContaining(':::sidebar') }), userEvent: 'input.directive' }));
  });

  it('supports title field editing from toolbar input', () => {
    const text = ':::info\n內容文字\n:::';
    const directive = new LiveMarkdownDirective(text, 'note.md', 0, false, 'info');

    const mockView = { dispatch: vi.fn(), requestMeasure: vi.fn(), focus: vi.fn() } as unknown as EditorView;

    const dom = directive.toDOM(mockView);
    const titleInput = dom.querySelector<HTMLInputElement>('.live-directive-title-input')!;
    expect(titleInput).not.toBeNull();
    titleInput.value = '新標題';
    titleInput.dispatchEvent(new Event('blur'));

    expect(mockView.dispatch).toHaveBeenCalledWith(expect.objectContaining({ changes: expect.objectContaining({ from: 0, to: text.length, insert: expect.stringContaining(':::info{title="新標題"}') }), userEvent: 'input.directive' }));
  });

  it('switches to inline edit form when clicking edit button', () => {
    const text = ':::info[原標題]\n原有內文\n:::';
    const directive = new LiveMarkdownDirective(text, 'note.md', 0, false, 'info');

    const mockView = { dispatch: vi.fn(), requestMeasure: vi.fn(), focus: vi.fn() } as unknown as EditorView;

    const dom = directive.toDOM(mockView);
    const editBtn = dom.querySelector<HTMLButtonElement>('.live-directive-edit-btn')!;
    expect(editBtn).not.toBeNull();
    expect(editBtn.textContent).toBe('編輯內文');

    editBtn.dispatchEvent(new Event('click'));

    const panel = dom.querySelector('.live-directive-editor-panel');
    expect(panel).not.toBeNull();

    const bodyEditor = dom.querySelector<HTMLTextAreaElement>('.live-directive-body-editor');
    expect(bodyEditor).not.toBeNull();
    expect(bodyEditor?.value).toBe('原有內文');

    const saveBtn = dom.querySelector<HTMLButtonElement>('.live-directive-btn-save');
    expect(saveBtn).not.toBeNull();
  });

  it('omits toolbar in readOnly mode', () => {
    const text = ':::info\n唯讀內容\n:::';
    const directive = new LiveMarkdownDirective(text, 'note.md', 0, true, 'info');

    const mockView = {} as unknown as EditorView;
    const dom = directive.toDOM(mockView);

    expect(dom.querySelector('.live-directive-toolbar')).toBeNull();
  });

  it('shows the toolbar and edit form in English when a translator is supplied', () => {
    const text = ':::handout{id="H-01" variant="newspaper"}\ncontent\n:::';
    const directive = new LiveMarkdownDirective(text, 'note.md', 0, false, 'handout', 'newspaper', enT);

    const mockView = { dispatch: vi.fn(), requestMeasure: vi.fn(), focus: vi.fn() } as unknown as EditorView;
    const dom = directive.toDOM(mockView);

    const toolbar = dom.querySelector<HTMLElement>('.live-directive-toolbar')!;
    expect(toolbar.getAttribute('aria-label')).toBe('Block toolbar');

    const typeSelect = toolbar.querySelector<HTMLSelectElement & { children: HTMLOptionElement[]; }>('.live-directive-type-select')!;
    expect(typeSelect.children[0].textContent).toBe('Info');

    const variantSelect = toolbar.querySelector<HTMLSelectElement & { children: HTMLOptionElement[]; }>('.live-directive-variant-select')!;
    expect(variantSelect.children[0].textContent).toBe('Document');

    const editBtn = toolbar.querySelector<HTMLButtonElement>('.live-directive-edit-btn')!;
    expect(editBtn.textContent).toBe('Edit content');

    editBtn.dispatchEvent(new Event('click'));
    const panel = dom.querySelector<HTMLElement>('.live-directive-editor-panel')!;
    expect(panel.querySelector('.live-directive-editor-badge')?.textContent).toBe('Editing block: HANDOUT');
    expect(panel.querySelector('.live-directive-btn-save')?.textContent).toBe('Save');
  });
});
