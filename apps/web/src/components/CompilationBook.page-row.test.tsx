// @vitest-environment jsdom
import { forwardRef } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { NoteEditingProvider } from '../lib/note-editing.js';
import { DocumentPanelProvider } from '../lib/document-panel/rail.js';
import { InlineToolbarContext } from '../lib/inline-toolbar.js';
import { PanelProvider } from '../lib/panel-context.js';
import { CompilationEditingProvider, useCompilationEditing } from '../lib/compilation-editing.js';
import { BookSection } from './BookSection.js';

const note = { id: 'a', notebookId: 'nb', path: 'notes/nb/a.md', title: 'Alpha', content: 'Body', tags: ['keep'], metadata: { title: 'Alpha', tags: ['keep'], status: 'inbox' } };
vi.mock('../lib/use-note-queries.js', async importOriginal => ({ ...await importOriginal<typeof import('../lib/use-note-queries.js')>(), useNoteLookup: () => ({ notes: [note], committed: [] }) }));
vi.mock('../lib/near-viewport.js', async importOriginal => ({ ...await importOriginal<typeof import('../lib/near-viewport.js')>(), useNearViewport: () => true }));
vi.mock('./MarkdownEditor.js', () => ({ MarkdownEditor: forwardRef(() => <textarea aria-label='Note content' />) }));
afterEach(() => {
  cleanup();
  localStorage.clear();
});

function Section() {
  return (
    <CompilationEditingProvider value={useCompilationEditing()}>
      <div className='compilation-book'>
        <BookSection anchor='chapter:a' slot='a' level={2} page writable note={{ ...note, status: 'listed' }} onOpenZoom={() => {}} onLiveTitle={() => {}} />
      </div>
    </CompilationEditingProvider>
  );
}

it('writes the status chosen in the page head to the hosted editor session, preserving its other frontmatter', async () => {
  const save = vi.fn(async () => note);
  const rename = vi.fn(async () => {});
  const { container } = render(
    <PanelProvider>
      <DocumentPanelProvider>
        <InlineToolbarContext.Provider value={{ bound: 'a', target: null }}>
          <NoteEditingProvider renameNoteTo={rename} register={() => () => {}} flushEditors={async () => true} saveEditors={async () => 'saved' as const} refreshNotes={async () => {}} closeZoom={() => {}} addToFocus={() => undefined} editorProps={() => ({ statuses: ['inbox', 'review'], availableTags: ['keep'], onSave: save, onRestoreFile: async () => null, branch: 'main' })}>
            <Section />
          </NoteEditingProvider>
        </InlineToolbarContext.Provider>
      </DocumentPanelProvider>
    </PanelProvider>,
  );
  const head = within(container.querySelector<HTMLElement>('.compilation-book-page-head')!);
  const frontmatter = head.getByRole('button', { name: 'Frontmatter' });
  fireEvent.click(frontmatter);
  expect(frontmatter).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(frontmatter);
  expect(frontmatter).toHaveAttribute('aria-pressed', 'false');
  expect(head.getByText('keep')).toBeInTheDocument();
  fireEvent.click(head.getByRole('button', { name: 'Edit title: Alpha' }));
  const title = head.getByRole('textbox', { name: 'Name' });
  fireEvent.change(title, { target: { value: 'Retitled' } });
  fireEvent.keyDown(title, { key: 'Enter' });
  await waitFor(() => expect(rename).toHaveBeenCalledWith(note, 'Retitled'));
  const status = head.getByRole('combobox', { name: 'Status' });
  expect(status).toBeEnabled();
  expect(status).toHaveTextContent('inbox');
  fireEvent.click(status);
  fireEvent.click(screen.getByRole('option', { name: 'review' }));
  expect(head.getByRole('combobox', { name: 'Status' })).toHaveTextContent('review');
  await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ path: note.path, metadata: { ...note.metadata, status: 'review' } })), { timeout: 5000 });
});
