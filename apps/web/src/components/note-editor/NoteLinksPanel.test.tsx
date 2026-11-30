// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import type { NoteGraphData, NoteGraphNode } from '@mygitnotes/core/note-graph';
import type { NoteListItem, NoteQuery, NoteRef } from '@mygitnotes/core/note-query';
import type { NotebookConfig } from '../../lib/types.js';
import { I18nProvider } from '../../lib/i18n/index.js';
import { setNoteQueryScope } from '../../lib/use-note-queries.js';
import { MentionLinksScope, useMentionLinking, useMentionLinks } from '../../lib/mention-links.js';
import type { MarkdownEditorHandle } from '../MarkdownEditor.js';
import { NoteLinksPanel } from './NoteLinksPanel.js';

const state = vi.hoisted(() => ({ graph: undefined as NoteGraphData | undefined, loading: false, error: '' }));
vi.mock('../../lib/use-note-queries.js', async importOriginal => ({ ...await importOriginal<typeof import('../../lib/use-note-queries.js')>(), useNoteGraph: () => state }));
/** The files the list search and the lookup read: path to body. */
const files = vi.hoisted(() => new Map<string, { notebookId: string; title: string; content: string; }>());
const searched = vi.hoisted(() => [] as { query: NoteQuery; limit?: number; }[]);
vi.mock('../../lib/notes-api.js', async importOriginal => ({
  ...await importOriginal<typeof import('../../lib/notes-api.js')>(),
  fetchNoteQuery: async (query: NoteQuery, options: { limit?: number; } = {}) => {
    searched.push({ query, limit: options.limit });
    const notes = [...files].filter(([, file]) => (query.notebookId === 'all' || file.notebookId === query.notebookId) && (file.title + file.content).toLowerCase().includes(query.q.toLowerCase())).map(([path, file]) => ({ id: path, path, notebookId: file.notebookId, title: file.title, tags: [], metadata: {} } as NoteListItem));
    return { notes: notes.slice(0, options.limit), total: notes.length, nextCursor: null, revisions: {} };
  },
  lookupNotes: async (refs: NoteRef[], options: { content?: boolean; } = {}) => ({
    revisions: {},
    notes: refs.flatMap(ref => {
      const file = files.get(ref.path);
      return file && file.notebookId === ref.notebookId ? [{ id: ref.path, path: ref.path, notebookId: file.notebookId, title: file.title, tags: [], metadata: {}, ...(options.content ? { content: file.content } : {}) }] : [];
    }),
  }),
}));

const node = (notebookId: string, path: string, title: string): NoteGraphNode => ({ id: `${notebookId}:${path}`, path, title, notebookId, tags: [], inDegree: 0, outDegree: 0, val: 3 });
const target = node('life', 'notes/life/target.md', 'Target');
const shown = (element: React.ReactElement) => (
  <QueryClientProvider client={client}>
    <I18nProvider>{element}</I18nProvider>
  </QueryClientProvider>
);
let client: QueryClient;
const notebooks = [{ id: 'life', title: '生活', root: 'notes/life' }, { id: 'work', title: '工作', root: 'notes/work' }] as NotebookConfig[];

beforeEach(() => {
  localStorage.setItem('github-notes:language', 'zh-TW');
  state.graph = undefined;
  state.loading = false;
  state.error = '';
  files.clear();
  searched.length = 0;
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  setNoteQueryScope({ sourceId: 'local', revisions: {}, repositories: { life: 'kb', work: 'kb', other: 'elsewhere' }, drafts: {} });
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});

it('lists the notes that link here with their notebook, by title, and a click opens the source note through the opener', () => {
  const beta = node('life', 'notes/life/beta.md', 'Beta'), alpha = node('work', 'notes/work/alpha.md', 'Alpha');
  state.graph = { nodes: [target, beta, alpha], links: [{ source: beta.id, target: target.id }, { source: alpha.id, target: target.id }, { source: target.id, target: beta.id }] };
  const onOpen = vi.fn();
  render(shown(<NoteLinksPanel note={{ notebookId: 'life', path: target.path }} title='Target' notebooks={notebooks} onOpen={onOpen} />));
  const section = screen.getByRole('region', { name: '連到這裡' });
  const rows = within(section).getAllByRole('button');
  expect(rows.map(row => row.textContent)).toEqual(['Alpha工作', 'Beta生活']);
  fireEvent.click(rows[0]);
  expect(onOpen).toHaveBeenCalledExactlyOnceWith({ notebookId: 'work', path: 'notes/work/alpha.md' });
});

it('reads 「還沒有筆記連到這裡」 when no note links here', () => {
  state.graph = { nodes: [target], links: [] };
  render(shown(<NoteLinksPanel note={{ notebookId: 'life', path: target.path }} title='Target' notebooks={notebooks} onOpen={vi.fn()} />));
  expect(screen.getByRole('region', { name: '連到這裡' })).toHaveTextContent('還沒有筆記連到這裡');
  expect(screen.queryByRole('button')).toBeNull();
});

it('says the graph is loading, and shows why it could not be read', () => {
  state.loading = true;
  const { rerender } = render(shown(<NoteLinksPanel note={{ notebookId: 'life', path: target.path }} title='Target' notebooks={notebooks} onOpen={vi.fn()} />));
  expect(within(screen.getByRole('region', { name: '連到這裡' })).getByRole('status')).toBeInTheDocument();
  expect(screen.queryByText('還沒有筆記連到這裡')).toBeNull();
  state.loading = false;
  state.error = 'Graph failed';
  rerender(shown(<NoteLinksPanel note={{ notebookId: 'life', path: target.path }} title='Target' notebooks={notebooks} onOpen={vi.fn()} />));
  expect(screen.getByRole('alert')).toHaveTextContent('Graph failed');
});

const card = node('life', 'notes/life/card.md', '卡片盒筆記法');
const mentionsOf = () => screen.getByRole('region', { name: '提到但沒連' });

it("lists under 提到但沒連 the notes of the note's repository whose text holds its title outside links and code, without itself or the notes linking here", async () => {
  const linking = node('life', 'notes/life/linking.md', 'Linking');
  state.graph = { nodes: [card, linking], links: [{ source: linking.id, target: card.id }] };
  files.set(card.path, { notebookId: 'life', title: '卡片盒筆記法', content: '# 卡片盒筆記法\n\n卡片盒筆記法是什麼？' });
  files.set('notes/life/plain.md', { notebookId: 'life', title: '讀書', content: '今天讀了卡片盒筆記法。' });
  files.set('notes/work/other.md', { notebookId: 'work', title: 'Alpha', content: '工作上也用卡片盒筆記法' });
  files.set('notes/life/linked-only.md', { notebookId: 'life', title: '只有連結', content: '見 [卡片盒筆記法](card.md)。' });
  files.set('notes/life/coded.md', { notebookId: 'life', title: '程式', content: '`卡片盒筆記法`' });
  files.set(linking.path, { notebookId: 'life', title: 'Linking', content: '[卡片盒筆記法](card.md) 與卡片盒筆記法' });
  files.set('notes/elsewhere/away.md', { notebookId: 'other', title: 'Away', content: '卡片盒筆記法' });
  render(shown(<NoteLinksPanel note={{ notebookId: 'life', path: card.path }} title='卡片盒筆記法' notebooks={notebooks} onOpen={vi.fn()} onLinkMention={vi.fn()} />));
  await waitFor(() => expect(within(mentionsOf()).getAllByRole('button').map(row => row.textContent)).toEqual(['Alpha工作', '加連結', '讀書生活', '加連結']));
  expect(within(mentionsOf()).getByRole('button', { name: '在「讀書」加連結' })).toBeInTheDocument();
  expect(within(screen.getByRole('region', { name: '連到這裡' })).getAllByRole('button').map(row => row.textContent)).toEqual(['Linking生活']);
  // The list search for the title, in the notebooks of the note's repository only, at most 50 candidates.
  expect(searched.map(({ query, limit }) => [query.notebookId, query.q, limit]).sort()).toEqual([['life', '卡片盒筆記法', 50], ['work', '卡片盒筆記法', 50]]);
});

// The confirmed mentions do not wait for the note graph, which a large repository is slow to build (zk-F004).
it('shows the confirmed mentions while the graph loads, then drops the notes it finds already linking here', async () => {
  const linking = node('life', 'notes/life/linking.md', 'Linking');
  state.loading = true;
  files.set('notes/life/plain.md', { notebookId: 'life', title: '讀書', content: '今天讀了卡片盒筆記法。' });
  files.set(linking.path, { notebookId: 'life', title: 'Linking', content: '[卡片盒筆記法](card.md) 與卡片盒筆記法' });
  const panel = () => shown(<NoteLinksPanel note={{ notebookId: 'life', path: card.path }} title='卡片盒筆記法' notebooks={notebooks} onOpen={vi.fn()} />);
  const { rerender } = render(panel());
  await waitFor(() => expect(within(mentionsOf()).getAllByRole('button').map(row => row.textContent)).toEqual(['Linking生活', '讀書生活']));
  expect(within(screen.getByRole('region', { name: '連到這裡' })).getByRole('status')).toBeInTheDocument();
  state.loading = false;
  state.graph = { nodes: [card, linking], links: [{ source: linking.id, target: card.id }] };
  rerender(panel());
  expect(within(mentionsOf()).getAllByRole('button').map(row => row.textContent)).toEqual(['讀書生活']);
});

it('searches nothing for a title shorter than 2 characters', async () => {
  state.graph = { nodes: [], links: [] };
  files.set('notes/life/one.md', { notebookId: 'life', title: 'One', content: '卡' });
  render(shown(<NoteLinksPanel note={{ notebookId: 'life', path: 'notes/life/k.md' }} title='卡' notebooks={notebooks} onOpen={vi.fn()} onLinkMention={vi.fn()} />));
  expect(mentionsOf()).toHaveTextContent('標題少於 2 個字');
  expect(searched).toEqual([]);
});

it('offers no 加連結 to a reader, and a row still opens its note', async () => {
  state.graph = { nodes: [], links: [] };
  files.set('notes/life/plain.md', { notebookId: 'life', title: '讀書', content: '今天讀了卡片盒筆記法。' });
  const onOpen = vi.fn();
  render(shown(<NoteLinksPanel note={{ notebookId: 'life', path: card.path }} title='卡片盒筆記法' notebooks={notebooks} onOpen={onOpen} />));
  await waitFor(() => expect(within(mentionsOf()).getAllByRole('button').map(row => row.textContent)).toEqual(['讀書生活']));
  fireEvent.click(within(mentionsOf()).getByRole('button'));
  expect(onOpen).toHaveBeenCalledExactlyOnceWith({ notebookId: 'life', path: 'notes/life/plain.md' });
});

/** The mentioning note's editor, as `NoteEditor` mounts it once the note is shown: its text and the hook that adds the link. */
function Editor({ note, initial }: { note: NoteRef; initial: string; }) {
  const [content, setContent] = useState(initial);
  const editor = useRef<Pick<MarkdownEditorHandle, 'ready' | 'insert'>>({ ready: () => true, insert: (text, at, to) => setContent(current => current.slice(0, at) + text + current.slice(to ?? at)) });
  useMentionLinking(note, { kind: 'write', content }, editor);
  return <output aria-label='editor'>{content}</output>;
}
function Workspace() {
  const links = useMentionLinks();
  return <NoteLinksPanel note={{ notebookId: 'life', path: card.path }} title='卡片盒筆記法' notebooks={notebooks} onOpen={vi.fn()} onLinkMention={mention => links!.request(mention, { notebookId: 'life', path: card.path, title: '卡片盒筆記法' })} />;
}

it("加連結 opens the mentioning note, and its editor's text then holds the link in place of its first unlinked mention", async () => {
  state.graph = { nodes: [], links: [] };
  const body = '見 `卡片盒筆記法`。今天讀了卡片盒筆記法，卡片盒筆記法很好。';
  files.set('notes/life/plain.md', { notebookId: 'life', title: '讀書', content: body });
  const opened: NoteRef[] = [];
  function Host() {
    const [shownNote, setShownNote] = useState<NoteRef | null>(null);
    const open = async (note: NoteRef) => {
      opened.push(note);
      setShownNote(note);
      return true;
    };
    return (
      <MentionLinksScope
        open={open}
        onError={message => {
          throw new Error(message);
        }}
      >
        <Workspace />
        {shownNote && <Editor note={shownNote} initial={files.get(shownNote.path)!.content} />}
      </MentionLinksScope>
    );
  }
  render(shown(<Host />));
  fireEvent.click(await within(mentionsOf()).findByRole('button', { name: '在「讀書」加連結' }));
  expect(opened).toEqual([{ notebookId: 'life', path: 'notes/life/plain.md' }]);
  await waitFor(() => expect(screen.getByRole('status', { name: 'editor' })).toHaveTextContent('見 `卡片盒筆記法`。今天讀了[卡片盒筆記法](card.md)，卡片盒筆記法很好。'));
});
