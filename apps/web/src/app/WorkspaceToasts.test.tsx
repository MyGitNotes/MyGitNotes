// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../lib/i18n/index.js';
import type { NoteItem } from '../lib/types.js';
import { WorkspaceToasts } from './WorkspaceToasts.js';

/* The trash notice names what was deleted: a named Focus (Focus menu → 刪除…) or another compilation is no 筆記. */

const ROOT = 'notes/life';
const focusText = `version: 1\nid: preview\ntitle: 預覽測試\narrangement: focus\nitems:\n  - { id: n1, kind: note, path: ${ROOT}/a.md }\nfocus:\n  root: { kind: pane, id: p1, tabs: [{ item: n1 }] }\n`;
const bookText = `version: 1\nid: shelf\ntitle: 書架\narrangement: book\nitems:\n  - { id: n1, kind: note, path: ${ROOT}/a.md }\n`;
const tagLane = `version: 1\nid: seminar\ntitle: 研討\narrangement: focus\nsource: { kind: tag, tag: seminar }\n`;
const note = (path: string, title: string, content: string) => ({ id: path, path, notebookId: 'life', title, content, metadata: {}, tags: [] }) as unknown as NoteItem;
const tagOperations = { history: [], dismiss: () => {} } as never;

function notice(deleted: NoteItem, language: 'en' | 'zh-TW') {
  window.localStorage.setItem('github-notes:language', language);
  render(
    <I18nProvider>
      <WorkspaceToasts undoToast={{ note: deleted, timerId: 0 }} setUndoToast={() => {}} handleRestoreNote={async () => {}} tagOperations={tagOperations} handleUndoTagOperation={async () => {}} />
    </I18nProvider>,
  );
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

it.each([['zh-TW', 'Focus「預覽測試」已移至垃圾桶。', note(`${ROOT}/preview.compilation.yml`, '預覽測試', focusText)], ['zh-TW', '合輯「書架」已移至垃圾桶。', note(`${ROOT}/shelf.compilation.yml`, '書架', bookText)], ['zh-TW', '合輯「研討」已移至垃圾桶。', note(`${ROOT}/seminar.compilation.yml`, '研討', tagLane)], ['zh-TW', '筆記「A」已移至垃圾桶。', note(`${ROOT}/a.md`, 'A', '# A\n')], ['en', 'Focus "Preview" moved to trash.', note(`${ROOT}/preview.compilation.yml`, 'Preview', focusText)], ['en', 'Compilation "Shelf" moved to trash.', note(`${ROOT}/shelf.compilation.yml`, 'Shelf', bookText)], ['en', 'Note "A" moved to trash.', note(`${ROOT}/a.md`, 'A', '# A\n')]] as const)('in %s says %s', (language, text, deleted) => {
  notice(deleted, language);
  expect(screen.getByText(text)).toBeInTheDocument();
});
