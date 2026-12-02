// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { EditorState, StateField } from '@codemirror/state';
import { type DecorationSet, EditorView } from '@codemirror/view';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { ensureSyntaxTree } from '@codemirror/language';
import { chipEditState } from './chip-editing.js';
import { tableUIState } from '../LiveMarkdownTable.js';
import { liveDecorations } from './decorations.js';

const t = (key: string) => key;
const decorations = StateField.define<DecorationSet>({ create: state => liveDecorations(state, true, 'notes/n.md', 'link', 'table', 'page', 'owner', t as never), update: (_value, tr) => liveDecorations(tr.state, true, 'notes/n.md', 'link', 'table', 'page', 'owner', t as never), provide: field => EditorView.decorations.from(field) });
const views: EditorView[] = [];
afterEach(() => views.splice(0).forEach(view => view.destroy()));

it("marks the open-link button of a link into the workspace as internal, and leaves a web link's as it was", () => {
  const doc = 'See [a note](other.md), [a site page](/posts/a/b/) and [the web](https://example.com/page).\n\ncaret';
  const view = new EditorView({ parent: document.body, state: EditorState.create({ doc, selection: { anchor: doc.length }, extensions: [markdown({ base: markdownLanguage }), chipEditState, tableUIState, decorations] }) });
  views.push(view);
  ensureSyntaxTree(view.state, view.state.doc.length, 5000);
  view.dispatch({ selection: { anchor: doc.length } });
  const buttons = [...view.dom.querySelectorAll<HTMLAnchorElement>('a.live-md-external-link')];
  expect(buttons.map(button => [button.dataset.workspaceLink, button.classList.contains('live-md-internal-link')])).toEqual([['other.md', true], ['/posts/a/b/', true], ['https://example.com/page', false]]);
});

it("hides an internal link's button only on a device that hovers, where its preview card opens it", () => {
  const css = fs.readFileSync(path.resolve('apps/web/src/index.css'), 'utf8');
  const hidden = [...css.matchAll(/([^{}]*)\{([^{}]*display:\s*none[^{}]*)\}/g)].filter(match => /live-md-(?:internal|external)-link/.test(match[1]));
  expect(hidden.map(match => match[1].trim())).toEqual(['.cm-content a.live-md-internal-link']);
  expect(css).toMatch(/@media \(hover: hover\) \{ \.cm-content a\.live-md-internal-link \{ display: none; \} \}/);
});
