// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { EditorState, StateField } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView } from '@codemirror/view';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { ensureSyntaxTree } from '@codemirror/language';
import { chipEditState } from './chip-editing.js';
import { tableUIState } from '../LiveMarkdownTable.js';
import { liveDecorations } from './decorations.js';
import { BookPageWidget } from './book-page-widgets.js';
import { en, type TranslationKey } from '../../lib/i18n/en.js';

const t = (key: TranslationKey) => en[key] ?? key;
const decorations = StateField.define<DecorationSet>({ create: state => liveDecorations(state, true, 'n.md', 'link', 'table', 'page', 'owner', t as never), update: (_value, tr) => liveDecorations(tr.state, true, 'n.md', 'link', 'table', 'page', 'owner', t as never), provide: field => EditorView.decorations.from(field) });

const views: EditorView[] = [];
function editor(doc: string, cursor = doc.length) {
  const view = new EditorView({ parent: document.body, state: EditorState.create({ doc, selection: { anchor: cursor }, extensions: [markdown({ base: markdownLanguage }), chipEditState, tableUIState, decorations] }) });
  views.push(view);
  ensureSyntaxTree(view.state, view.state.doc.length, 5000);
  view.dispatch({});
  return view;
}
afterEach(() => {
  while (views.length) views.pop()!.destroy();
});

/** The book page markers the live editor draws, with the source each replaces. */
function pages(view: EditorView) {
  const found: { label: string; source: string; }[] = [];
  view.state.field(decorations).between(0, view.state.doc.length, (from, to, value: Decoration) => {
    const widget = value.spec.widget;
    if (widget instanceof BookPageWidget) found.push({ label: widget.label, source: view.state.sliceDoc(from, to) });
  });
  return found;
}

const note = 'Text\n\n::page{n="12"}\n\n::page{n="xxvii" kind="illustration"}\n\n```\n::page{n="3"}\n```\n\n::page{n="bad"}\n\nend';

describe('book pages in the live editor', () => {
  it('draws a ::page line as its marker in place of its source, not in code and not an invalid folio', () => {
    const view = editor(note);
    expect(pages(view)).toEqual([{ label: 'Page 12', source: '::page{n="12"}' }, { label: 'Page XXVII (full-page illustration)', source: '::page{n="xxvii" kind="illustration"}' }]);
    const marker = view.dom.querySelector('.live-md-book-page p.book-page-marker small');
    expect(marker?.textContent).toBe('Page 12');
  });
  it('shows the source while the caret is on the line', () => {
    const view = editor(note, note.indexOf('::page{n="12"}') + 3);
    expect(pages(view).map(page => page.label)).toEqual(['Page XXVII (full-page illustration)']);
  });
});
