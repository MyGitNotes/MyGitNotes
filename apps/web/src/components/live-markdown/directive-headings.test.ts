// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { EditorState, StateField } from '@codemirror/state';
import { type DecorationSet, EditorView } from '@codemirror/view';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { ensureSyntaxTree } from '@codemirror/language';
import { chipEditState } from './chip-editing.js';
import { tableUIState } from '../LiveMarkdownTable.js';
import { liveDecorations } from './decorations.js';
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

const note = 'Text\n\n:::sidebar{title="### Utility"}\nInside.\n:::\n\nend';
const slugs = (view: EditorView) => [...view.dom.querySelectorAll<HTMLElement>('[data-heading-slug="utility"]')];

describe('a directive title written as a heading, in the live editor', () => {
  it('is a heading a #fragment link finds, in the block as it is drawn', () => {
    const found = slugs(editor(note));
    expect(found.map(element => [element.tagName, element.textContent])).toEqual([['H3', 'Utility']]);
  });

  it('is found on its opening line when an unclosed container holds its block', () => {
    const found = slugs(editor('::::grid\n:::info{title="## Utility"}\nx\n:::\n\n## After'));
    expect(found.filter(element => element.textContent?.includes(':::info')).map(element => element.className.includes('cm-line'))).toEqual([true]);
  });

  it('is found on its opening line while the block shows its source', () => {
    const found = slugs(editor(note, note.indexOf('Inside')));
    expect(found.map(element => [element.className.includes('cm-line'), element.textContent])).toEqual([[true, ':::sidebar{title="### Utility"}']]);
    // The source line keeps the look of its source: it is no drawn heading line.
    expect(found[0].className).not.toContain('live-md-heading');
  });
});
