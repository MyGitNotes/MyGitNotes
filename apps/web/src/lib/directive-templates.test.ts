// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { localizedDirectiveSnippet } from './directive-editing.js';
import { en, type TranslationKey } from './i18n/en.js';
import { renderNote } from './markdown.js';

function rendered(content: string): HTMLElement {
  const root = document.createElement('div');
  root.innerHTML = renderNote(content, 'notes/a.md');
  return root;
}

describe('directive insert templates', () => {
  const t = (key: TranslationKey) => en[key] ?? key;

  it('write their title as title="…", which the blog reads', () => {
    expect(localizedDirectiveSnippet('sidebar')).toBe(':::sidebar{title="重要提示"}\n在此輸入重點內容\n:::\n');
    expect(localizedDirectiveSnippet('optional')).toBe(':::optional{title="點擊展開詳細內容"}\n收合的細節說明...\n:::\n');
    expect(localizedDirectiveSnippet('sidebar', t)).toBe(`:::sidebar{title="${en['directive.sidebar.label']}"}\n${en['directive.sidebar.body']}\n:::\n`);
  });

  it('leave a title written as [label] working', () => {
    expect(rendered(':::sidebar[Old form]\nx\n:::').querySelector('p.directive-title')?.textContent).toBe('Old form');
  });
});
