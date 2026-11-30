// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import type { NoteGraphData, NoteGraphNode } from '@mygitnotes/core/note-graph';
import type { NotebookConfig } from '../../lib/types.js';
import { I18nProvider } from '../../lib/i18n/index.js';
import { NoteLinksPanel } from './NoteLinksPanel.js';

const state = vi.hoisted(() => ({ graph: undefined as NoteGraphData | undefined, loading: false, error: '' }));
vi.mock('../../lib/use-note-queries.js', async importOriginal => ({ ...await importOriginal<typeof import('../../lib/use-note-queries.js')>(), useNoteGraph: () => state }));

const node = (notebookId: string, path: string, title: string): NoteGraphNode => ({ id: `${notebookId}:${path}`, path, title, notebookId, tags: [], inDegree: 0, outDegree: 0, val: 3 });
const target = node('life', 'notes/life/target.md', 'Target');
const shown = (element: React.ReactElement) => <I18nProvider>{element}</I18nProvider>;
const notebooks = [{ id: 'life', title: '生活', root: 'notes/life' }, { id: 'work', title: '工作', root: 'notes/work' }] as NotebookConfig[];

beforeEach(() => {
  localStorage.setItem('github-notes:language', 'zh-TW');
  state.graph = undefined;
  state.loading = false;
  state.error = '';
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});

it('lists the notes that link here with their notebook, by title, and a click opens the source note through the opener', () => {
  const beta = node('life', 'notes/life/beta.md', 'Beta'), alpha = node('work', 'notes/work/alpha.md', 'Alpha');
  state.graph = { nodes: [target, beta, alpha], links: [{ source: beta.id, target: target.id }, { source: alpha.id, target: target.id }, { source: target.id, target: beta.id }] };
  const onOpen = vi.fn();
  render(shown(<NoteLinksPanel note={{ notebookId: 'life', path: target.path }} notebooks={notebooks} onOpen={onOpen} />));
  const section = screen.getByRole('region', { name: '連到這裡' });
  const rows = within(section).getAllByRole('button');
  expect(rows.map(row => row.textContent)).toEqual(['Alpha工作', 'Beta生活']);
  fireEvent.click(rows[0]);
  expect(onOpen).toHaveBeenCalledExactlyOnceWith({ notebookId: 'work', path: 'notes/work/alpha.md' });
});

it('reads 「還沒有筆記連到這裡」 when no note links here', () => {
  state.graph = { nodes: [target], links: [] };
  render(shown(<NoteLinksPanel note={{ notebookId: 'life', path: target.path }} notebooks={notebooks} onOpen={vi.fn()} />));
  expect(screen.getByRole('region', { name: '連到這裡' })).toHaveTextContent('還沒有筆記連到這裡');
  expect(screen.queryByRole('button')).toBeNull();
});

it('says the graph is loading, and shows why it could not be read', () => {
  state.loading = true;
  const { rerender } = render(shown(<NoteLinksPanel note={{ notebookId: 'life', path: target.path }} notebooks={notebooks} onOpen={vi.fn()} />));
  expect(screen.getByRole('status')).toBeInTheDocument();
  expect(screen.queryByText('還沒有筆記連到這裡')).toBeNull();
  state.loading = false;
  state.error = 'Graph failed';
  rerender(shown(<NoteLinksPanel note={{ notebookId: 'life', path: target.path }} notebooks={notebooks} onOpen={vi.fn()} />));
  expect(screen.getByRole('alert')).toHaveTextContent('Graph failed');
});
