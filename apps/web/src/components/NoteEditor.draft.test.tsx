// @vitest-environment jsdom
import { type ChangeEvent, createElement, forwardRef } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { type FlushOutcome, NoteEditingProvider } from '../lib/note-editing.js';
import { PanelProvider } from '../lib/panel-context.js';
import { getLocalDraft } from '../lib/storage.js';
import { announceWorkspaceFilesChanged } from '../lib/workspace-changes.js';
import type { NoteItem } from '../lib/types.js';
import { NoteEditor, type NoteEditorProps } from './NoteEditor.js';
import { ApiError } from '../lib/api.js';

vi.mock('./MarkdownEditor.js', () => ({ MarkdownEditor: forwardRef<unknown, { content: string; onChange: (content: string) => void; }>(({ content, onChange }, _ref) => createElement('textarea', { 'aria-label': 'Note content', value: content, onChange: (event: ChangeEvent<HTMLTextAreaElement>) => onChange(event.target.value) })) }));

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const note: NoteItem = { id: 'a', path: 'notes/a.md', notebookId: 'a', title: 'Alpha', tags: [], metadata: { title: 'Alpha', updated: 't0' }, content: '# Alpha\n' };
const editor = (props: Partial<NoteEditorProps>) => createElement(PanelProvider, null, createElement(NoteEditor, { note, frame: 'pane', active: true, statuses: [], autoSave: true, onSave: async () => note, onRestoreFile: async () => null, branch: 'main', draftScope: 'src:main', ...props } as NoteEditorProps));

it('leaves no recovery draft once an autosave succeeds, even while the refreshed note arrives later', async () => {
  const onSave = vi.fn(async ({ content, metadata }: { content: string; metadata?: Record<string, unknown>; }) => ({ ...note, content, metadata: { ...metadata, updated: `t${onSave.mock.calls.length}` } }));
  const view = render(editor({ onSave }));
  fireEvent.change(screen.getByLabelText('Note content'), { target: { value: '# Alpha\nMore.' } });
  expect(getLocalDraft('src:main', note.path)?.content).toBe('# Alpha\nMore.');

  await act(async () => {
    await vi.advanceTimersByTimeAsync(750);
  });
  expect(onSave).toHaveBeenCalledTimes(1);
  // The saved note reaches the editor after its notes refetch, as `invalidateNotes` does.
  const saved = await onSave.mock.results[0].value;
  await act(async () => {
    await vi.advanceTimersByTimeAsync(100);
  });
  view.rerender(editor({ onSave, note: saved }));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000);
  });

  expect(getLocalDraft('src:main', note.path)).toBeNull();
  view.unmount();
  render(editor({ onSave, note: saved }));
  expect(screen.queryByText(/recover|unsaved draft/i)).toBeNull();
});

it('keeps a recovery draft for edits that were not saved', async () => {
  const onSave = vi.fn(async () => {
    throw new Error('disk full');
  });
  const view = render(editor({ onSave }));
  fireEvent.change(screen.getByLabelText('Note content'), { target: { value: '# Alpha\nUnsaved.' } });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000);
  });
  view.unmount();
  expect(getLocalDraft('src:main', note.path)?.content).toBe('# Alpha\nUnsaved.');
});

it('does not report its own autosave as an external change on the next remote check', async () => {
  let diskNote: NoteItem = note;
  const onSave = vi.fn(async ({ content, metadata }: { content: string; metadata?: Record<string, unknown>; }) => {
    diskNote = { ...note, content, metadata: { ...metadata, updated: `t${onSave.mock.calls.length}` } };
    return diskNote;
  });
  const onReadRemote = vi.fn(async () => diskNote);
  render(editor({ onSave, onReadRemote }));
  fireEvent.change(screen.getByLabelText('Note content'), { target: { value: '# Alpha\nMore.' } });

  await act(async () => {
    await vi.advanceTimersByTimeAsync(750);
  });
  expect(onSave).toHaveBeenCalledTimes(1);

  // Past the remote-check throttle, so the interval fires again and re-reads the note.
  await act(async () => {
    await vi.advanceTimersByTimeAsync(60000);
  });
  expect(onReadRemote.mock.calls.length).toBeGreaterThan(1);
  expect(screen.queryByText(/Remote changes merged/i)).toBeNull();
  expect((screen.getByLabelText('Note content') as HTMLTextAreaElement).value).toBe('# Alpha\nMore.');
});

it('does not let a concurrent remote check read back its own in-flight autosave as an external change', async () => {
  let diskNote: NoteItem = note;
  let resolveSave: (() => void) | null = null;
  const onSave = vi.fn(({ content, metadata }: { content: string; metadata?: Record<string, unknown>; }): Promise<NoteItem> => {
    diskNote = { ...note, content, metadata: { ...metadata, updated: 't1' } };
    return new Promise(resolve => {
      resolveSave = () => resolve(diskNote);
    });
  });
  const onReadRemote = vi.fn(async () => diskNote);
  render(editor({ onSave, onReadRemote }));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  }); // the mount's own check resolves

  await act(async () => {
    await vi.advanceTimersByTimeAsync(61000);
  }); // past the remote-check throttle
  fireEvent.change(screen.getByLabelText('Note content'), { target: { value: '# Alpha\nMore.' } });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(750);
  }); // debounce fires; onSave now in flight
  expect(onSave).toHaveBeenCalledTimes(1);

  onReadRemote.mockClear();
  window.dispatchEvent(new Event('focus')); // a remote check races the in-flight save
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(onReadRemote).not.toHaveBeenCalled();

  await act(async () => {
    resolveSave?.();
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(screen.queryByText(/Remote changes merged/i)).toBeNull();
  expect((screen.getByLabelText('Note content') as HTMLTextAreaElement).value).toBe('# Alpha\nMore.');
});

it('honors a zoom close pressed while the note is being read', async () => {
  let finishRead: ((note: NoteItem) => void) | undefined;
  const read = new Promise<NoteItem>(resolve => {
    finishRead = resolve;
  });
  const onClose = vi.fn();
  render(editor({ onClose, onReadRemote: () => read, frame: 'zoom' }));
  fireEvent.click(screen.getByLabelText('Close note'));
  expect(onClose).not.toHaveBeenCalled();

  await act(async () => {
    finishRead?.(note);
    await vi.advanceTimersByTimeAsync(100);
  });
  expect(onClose).toHaveBeenCalledOnce();
});

it('lets close proceed while a local autosave is still in flight', async () => {
  let resolveSave: ((value: NoteItem) => void) | null = null;
  const gate = new Promise<NoteItem>(resolve => {
    resolveSave = resolve;
  });
  const onSave = vi.fn(async ({ content, metadata }: { content: string; metadata?: Record<string, unknown>; }) => {
    await gate;
    return { ...note, content, metadata: { ...metadata, updated: 't1' } };
  });
  const onClose = vi.fn();
  render(editor({ onSave, onClose, frame: 'zoom' }));
  fireEvent.change(screen.getByLabelText('Note content'), { target: { value: '# Alpha\nMore.' } });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(750);
  }); // debounce fires; autosave now awaiting the gate
  expect(onSave).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByLabelText('Close note'));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  // close() proceeded to its own save instead of being blocked by the in-flight autosave.
  expect(onSave).toHaveBeenCalledTimes(2);

  await act(async () => {
    resolveSave?.(note);
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(onClose).toHaveBeenCalled();
});

it('discards a stale autosave superseded by a remote merge, saving the merged content once', async () => {
  const start: NoteItem = { ...note, content: 'line1\nline2\nline3\n' };
  let resolveRead: ((value: NoteItem) => void) | null = null;
  const onReadRemote = vi.fn((): Promise<NoteItem> =>
    new Promise(resolve => {
      resolveRead = resolve;
    })
  );
  const onSave = vi.fn(async ({ content, metadata }: { content: string; metadata?: Record<string, unknown>; }) => ({ ...start, content, metadata: { ...metadata, updated: 't1' } }));
  render(editor({ note: start, onReadRemote, onSave }));
  await act(async () => {
    resolveRead?.(start);
    await vi.advanceTimersByTimeAsync(0);
  }); // the mount's own check resolves

  await act(async () => {
    await vi.advanceTimersByTimeAsync(61000);
  }); // past the remote-check throttle
  fireEvent.change(screen.getByLabelText('Note content'), { target: { value: 'LOCAL1\nline2\nline3\n' } });
  window.dispatchEvent(new Event('focus')); // a remote check starts, holding operation.current
  expect(onReadRemote).toHaveBeenCalledTimes(2);

  // The debounce elapses while the check is still in flight; the autosave must wait, not save yet.
  await act(async () => {
    await vi.advanceTimersByTimeAsync(750);
  });
  expect(onSave).not.toHaveBeenCalled();

  // The check resolves with an unrelated external change; it merges cleanly with the local edit.
  await act(async () => {
    resolveRead?.({ ...start, content: 'line1\nline2\nREMOTE3\n' });
    await vi.advanceTimersByTimeAsync(0);
  });
  expect((screen.getByLabelText('Note content') as HTMLTextAreaElement).value).toBe('LOCAL1\nline2\nREMOTE3\n');

  // The stale autosave, still holding the pre-merge draft, must not fire now that it's free to.
  await act(async () => {
    await vi.advanceTimersByTimeAsync(100);
  });
  expect(onSave).not.toHaveBeenCalled();

  // The fresh effect's own debounce, scheduled for the merged content, saves it once.
  await act(async () => {
    await vi.advanceTimersByTimeAsync(750);
  });
  expect(onSave).toHaveBeenCalledTimes(1);
  expect(onSave.mock.calls[0][0].content).toBe('LOCAL1\nline2\nREMOTE3\n');
});

it('merges a concurrent local edit with an unrelated external change', async () => {
  const start: NoteItem = { ...note, content: 'line1\nline2\nline3\n' };
  let resolveRead: ((value: NoteItem) => void) | null = null;
  const onReadRemote = vi.fn((): Promise<NoteItem> =>
    new Promise(resolve => {
      resolveRead = resolve;
    })
  );
  render(editor({ note: start, onReadRemote }));
  // The immediate mount check: resolve it as a no-op so the throttle starts from a known point.
  await act(async () => {
    resolveRead?.(start);
    await vi.advanceTimersByTimeAsync(0);
  });

  await act(async () => {
    await vi.advanceTimersByTimeAsync(61000);
  }); // past the remote-check throttle
  fireEvent.change(screen.getByLabelText('Note content'), { target: { value: 'LOCAL1\nline2\nline3\n' } });
  window.dispatchEvent(new Event('focus'));
  expect(onReadRemote).toHaveBeenCalledTimes(2);
  await act(async () => {
    resolveRead?.({ ...start, content: 'line1\nline2\nREMOTE3\n' });
    await vi.advanceTimersByTimeAsync(0);
  });

  expect((screen.getByLabelText('Note content') as HTMLTextAreaElement).value).toBe('LOCAL1\nline2\nREMOTE3\n');
  expect(screen.getByText(/Remote changes merged/i)).toBeTruthy();
});

it('blocks on an external change that conflicts with the unsaved local edit, preserving the draft', async () => {
  const start: NoteItem = { ...note, content: 'line1\nline2\nline3\n' };
  let resolveRead: ((value: NoteItem) => void) | null = null;
  const onReadRemote = vi.fn((): Promise<NoteItem> =>
    new Promise(resolve => {
      resolveRead = resolve;
    })
  );
  render(editor({ note: start, onReadRemote }));
  await act(async () => {
    resolveRead?.(start);
    await vi.advanceTimersByTimeAsync(0);
  });

  await act(async () => {
    await vi.advanceTimersByTimeAsync(61000);
  });
  fireEvent.change(screen.getByLabelText('Note content'), { target: { value: 'LOCAL1\nline2\nline3\n' } });
  window.dispatchEvent(new Event('focus'));
  expect(onReadRemote).toHaveBeenCalledTimes(2);
  await act(async () => {
    resolveRead?.({ ...start, content: 'REMOTE1\nline2\nline3\n' });
    await vi.advanceTimersByTimeAsync(0);
  });

  expect((screen.getByLabelText('Note content') as HTMLTextAreaElement).value).toBe('LOCAL1\nline2\nline3\n');
  expect(screen.getByText(/conflict/i)).toBeTruthy();
});

it('adopts a remote-only change silently when there are no local edits (draft mode), without staging a draft or showing a notice', async () => {
  const onSave = vi.fn(async ({ content, metadata }: { content: string; metadata?: Record<string, unknown>; }) => ({ ...note, content, metadata: { ...metadata, updated: 't1' } }));
  const onReadRemote = vi.fn(async () => ({ ...note, content: '# Alpha\nExternal change.\n', metadata: { title: 'Alpha', updated: 't1' } }));
  render(editor({ draftMode: true, onSave, onReadRemote }));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1000);
  });

  expect((screen.getByLabelText('Note content') as HTMLTextAreaElement).value).toBe('# Alpha\nExternal change.\n');
  expect(onSave).not.toHaveBeenCalled();
  expect(screen.queryByText(/Remote changes merged/i)).toBeNull();
});

it('does not re-stage an existing working draft when it is reopened with no new edits', async () => {
  const base: NoteItem = { ...note, content: '# Alpha\n' };
  const staged: NoteItem = { ...note, content: '# Alpha\nStaged edit.\n' };
  const onSave = vi.fn(async ({ content, metadata }: { content: string; metadata?: Record<string, unknown>; }) => ({ ...staged, content, metadata: { ...metadata, updated: 't1' } }));
  render(editor({ draftMode: true, note: staged, remoteBase: base, onSave }));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000);
  });

  expect(onSave).not.toHaveBeenCalled();
});

it('re-stages the working draft to clear it when the user edits the content back to match the base', async () => {
  const base: NoteItem = { ...note, content: '# Alpha\n' };
  const staged: NoteItem = { ...note, content: '# Alpha\nStaged edit.\n' };
  const onSave = vi.fn(async ({ content, metadata }: { content: string; metadata?: Record<string, unknown>; }) => ({ ...staged, content, metadata: { ...metadata, updated: 't1' } }));
  render(editor({ draftMode: true, note: staged, remoteBase: base, onSave }));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000);
  });
  onSave.mockClear();

  fireEvent.change(screen.getByLabelText('Note content'), { target: { value: base.content } });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000);
  });

  expect(onSave).toHaveBeenCalledTimes(1);
  expect(onSave.mock.calls[0][0].content).toBe(base.content);
});

it('does not re-save the content it just refreshed in on the next debounce tick', async () => {
  const start: NoteItem = { ...note, content: 'line1\nline2\nline3\n' };
  let resolveRead: ((value: NoteItem) => void) | null = null;
  const onReadRemote = vi.fn((): Promise<NoteItem> =>
    new Promise(resolve => {
      resolveRead = resolve;
    })
  );
  const onSave = vi.fn(async ({ content, metadata }: { content: string; metadata?: Record<string, unknown>; }) => ({ ...start, content, metadata: { ...metadata, updated: 't1' } }));
  render(editor({ note: start, onReadRemote, onSave }));
  await act(async () => {
    resolveRead?.(start);
    await vi.advanceTimersByTimeAsync(0);
  }); // the mount's own check resolves

  await act(async () => {
    await vi.advanceTimersByTimeAsync(61000);
  }); // past the remote-check throttle
  fireEvent.change(screen.getByLabelText('Note content'), { target: { value: 'LOCAL1\nline2\nline3\n' } });
  window.dispatchEvent(new Event('focus'));
  await act(async () => {
    resolveRead?.({ ...start, content: 'REMOTE1\nline2\nline3\n' });
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(screen.getByText(/conflict/i)).toBeTruthy(); // blocked on the conflict

  const refreshed: NoteItem = { ...start, content: 'REMOTE1\nline2\nline3\n' };
  onReadRemote.mockImplementation(async () => refreshed);
  fireEvent.click(screen.getByText('Refresh remote version'));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect((screen.getByLabelText('Note content') as HTMLTextAreaElement).value).toBe(refreshed.content);

  onSave.mockClear();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000);
  }); // past the disk-write debounce
  expect(onSave).not.toHaveBeenCalled();
});

it('does not flag the note as unsaved again right after an explicit save', async () => {
  const onSave = vi.fn(async ({ content, metadata }: { content: string; metadata?: Record<string, unknown>; }) => ({ ...note, content, metadata: { ...metadata, updated: 't1' } }));
  render(editor({ autoSave: false, onSave }));
  fireEvent.change(screen.getByLabelText('Note content'), { target: { value: '# Alpha\nMore.' } });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });

  fireEvent.click(screen.getByLabelText('Save to remote repository'));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(onSave).toHaveBeenCalledTimes(1);

  onSave.mockClear();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000);
  });
  expect(onSave).not.toHaveBeenCalled();
  expect((screen.getByLabelText('Save to remote repository') as HTMLButtonElement).disabled).toBe(true);
});

it('dismissing the merged notice hides it', async () => {
  const start: NoteItem = { ...note, content: 'line1\nline2\nline3\n' };
  let resolveRead: ((value: NoteItem) => void) | null = null;
  const onReadRemote = vi.fn((): Promise<NoteItem> =>
    new Promise(resolve => {
      resolveRead = resolve;
    })
  );
  render(editor({ note: start, onReadRemote, autoSave: false }));
  await act(async () => {
    resolveRead?.(start);
    await vi.advanceTimersByTimeAsync(0);
  });

  await act(async () => {
    await vi.advanceTimersByTimeAsync(61000);
  });
  fireEvent.change(screen.getByLabelText('Note content'), { target: { value: 'LOCAL1\nline2\nline3\n' } });
  window.dispatchEvent(new Event('focus'));
  await act(async () => {
    resolveRead?.({ ...start, content: 'line1\nline2\nREMOTE3\n' });
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(screen.getByText(/Remote changes merged/i)).toBeTruthy();

  fireEvent.click(screen.getByLabelText('Dismiss notice'));
  expect(screen.queryByText(/Remote changes merged/i)).toBeNull();
});

it('shows the merged notice again on a later, different merge, even though it was dismissed', async () => {
  const start: NoteItem = { ...note, content: 'line1\nline2\nline3\n' };
  let resolveRead: ((value: NoteItem) => void) | null = null;
  const onReadRemote = vi.fn((): Promise<NoteItem> =>
    new Promise(resolve => {
      resolveRead = resolve;
    })
  );
  render(editor({ note: start, onReadRemote, autoSave: false }));
  await act(async () => {
    resolveRead?.(start);
    await vi.advanceTimersByTimeAsync(0);
  });

  await act(async () => {
    await vi.advanceTimersByTimeAsync(61000);
  });
  fireEvent.change(screen.getByLabelText('Note content'), { target: { value: 'LOCAL1\nline2\nline3\n' } });
  window.dispatchEvent(new Event('focus'));
  const afterFirstMerge: NoteItem = { ...start, content: 'line1\nline2\nREMOTE3\n' };
  await act(async () => {
    resolveRead?.(afterFirstMerge);
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(screen.getByText(/Remote changes merged/i)).toBeTruthy();
  fireEvent.click(screen.getByLabelText('Dismiss notice'));
  expect(screen.queryByText(/Remote changes merged/i)).toBeNull();

  // A recheck that finds nothing new leaves the dismissal in place.
  await act(async () => {
    await vi.advanceTimersByTimeAsync(61000);
  });
  await act(async () => {
    resolveRead?.(afterFirstMerge);
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(screen.queryByText(/Remote changes merged/i)).toBeNull();

  // A fresh local edit merged with a new external change is a new, different event. The edit keeps a line between it and
  // the remote one, so the two merge rather than conflict.
  fireEvent.change(screen.getByLabelText('Note content'), { target: { value: 'LOCAL1B\nline2\nREMOTE3\n' } });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(61000);
  });
  await act(async () => {
    resolveRead?.({ ...afterFirstMerge, content: 'line1\nline2\nREMOTE3B\n' });
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(screen.getByText(/Remote changes merged/i)).toBeTruthy();
});

it('does not offer a dismiss control while blocked on a conflict', async () => {
  const start: NoteItem = { ...note, content: 'line1\nline2\nline3\n' };
  let resolveRead: ((value: NoteItem) => void) | null = null;
  const onReadRemote = vi.fn((): Promise<NoteItem> =>
    new Promise(resolve => {
      resolveRead = resolve;
    })
  );
  render(editor({ note: start, onReadRemote }));
  await act(async () => {
    resolveRead?.(start);
    await vi.advanceTimersByTimeAsync(0);
  });

  await act(async () => {
    await vi.advanceTimersByTimeAsync(61000);
  });
  fireEvent.change(screen.getByLabelText('Note content'), { target: { value: 'LOCAL1\nline2\nline3\n' } });
  window.dispatchEvent(new Event('focus'));
  await act(async () => {
    resolveRead?.({ ...start, content: 'REMOTE1\nline2\nline3\n' });
    await vi.advanceTimersByTimeAsync(0);
  });

  expect(screen.getByText(/conflict/i)).toBeTruthy();
  expect(screen.queryByLabelText('Dismiss notice')).toBeNull();
  // One notice says it, with what to do: no error banner beside it for the same conflict.
  expect(document.querySelectorAll('.editor-notice')).toHaveLength(1);
  expect(screen.getByRole('button', { name: 'Refresh remote version' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Download my draft' })).toBeTruthy();
});

it("reads its note again as soon as the workspace says files changed, adopting an agent's edit without waiting for the interval", async () => {
  const onReadRemote = vi.fn(async () => note);
  render(editor({ onReadRemote }));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(10);
  });
  expect(onReadRemote).toHaveBeenCalledTimes(1);
  onReadRemote.mockImplementation(async () => ({ ...note, content: '# Alpha\nWritten by Pi.\n', metadata: { title: 'Alpha', updated: 't1' } }));
  await act(async () => {
    announceWorkspaceFilesChanged();
    await vi.advanceTimersByTimeAsync(10);
  });
  expect(onReadRemote).toHaveBeenCalledTimes(2);
  expect((screen.getByLabelText('Note content') as HTMLTextAreaElement).value).toBe('# Alpha\nWritten by Pi.\n');
});

it('leaves no recovery draft once an editor flush saves, while the editor stays mounted until the notes refresh', async () => {
  let flush: (() => Promise<FlushOutcome>) | undefined;
  const onSave = vi.fn(async ({ content, metadata }: { content: string; metadata?: Record<string, unknown>; }) => ({ ...note, content, metadata: { ...metadata, updated: 't1' } }));
  const provide = (current: NoteItem) => (
    <NoteEditingProvider
      register={(_key: string, callback: () => Promise<FlushOutcome>) => {
        flush = callback;
        return () => {};
      }}
      flushEditors={async () => true}
      saveEditors={async () => 'saved'}
      refreshNotes={async () => {}}
      closeZoom={() => {}}
      addToFocus={() => undefined}
      editorProps={() => ({ statuses: [], onSave, onRestoreFile: async () => null, branch: 'main', draftScope: 'src:main' })}
    >
      {editor({ onSave, note: current })}
    </NoteEditingProvider>
  );
  const view = render(provide(note));
  fireEvent.change(screen.getByLabelText('Note content'), { target: { value: '# Alpha\nFlushed.' } });
  expect(getLocalDraft('src:main', note.path)?.content).toBe('# Alpha\nFlushed.');
  // A compilation slot saves through the registry, then, as the note was written, waits for the notes to refresh before it lets the editor go.
  await act(async () => {
    expect(await flush?.()).toBe('saved');
  });
  expect(onSave).toHaveBeenCalledTimes(1);
  expect(getLocalDraft('src:main', note.path)).toBeNull();
  const saved = await onSave.mock.results[0].value;
  view.rerender(provide(saved));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(100);
  });
  expect(getLocalDraft('src:main', note.path)).toBeNull();
  view.unmount();
  render(provide(saved));
  expect(screen.queryByText(/recover|unsaved draft/i)).toBeNull();
});

it('leaves no recovery draft after a close that saved, while the editor stays mounted as a borrowed one does', async () => {
  const onSave = vi.fn(async ({ content, metadata }: { content: string; metadata?: Record<string, unknown>; }) => ({ ...note, content, metadata: { ...metadata, updated: 't1' } }));
  const onClose = vi.fn();
  const view = render(editor({ frame: 'zoom', onSave, onClose }));
  fireEvent.change(screen.getByLabelText('Note content'), { target: { value: '# Alpha\nClosed.' } });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Close note' }));
  });
  expect(onSave).toHaveBeenCalledTimes(1);
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(getLocalDraft('src:main', note.path)).toBeNull();
  // The editor goes back to the card it was borrowed from, still mounted, and the refreshed note reaches it.
  const saved = await onSave.mock.results[0].value;
  view.rerender(editor({ frame: 'zoom', onSave, onClose, note: saved }));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(100);
  });
  expect(getLocalDraft('src:main', note.path)).toBeNull();
});

it('clears a draft that an autosave left behind when a flush finds nothing newer than the note', async () => {
  let flush: (() => Promise<FlushOutcome>) | undefined;
  const provide = () => (
    <NoteEditingProvider
      register={(_key: string, callback: () => Promise<FlushOutcome>) => {
        flush = callback;
        return () => {};
      }}
      flushEditors={async () => true}
      saveEditors={async () => 'saved'}
      refreshNotes={async () => {}}
      closeZoom={() => {}}
      addToFocus={() => undefined}
      editorProps={() => ({ statuses: [], onSave: async () => note, onRestoreFile: async () => null, branch: 'main', draftScope: 'src:main' })}
    >
      {editor({})}
    </NoteEditingProvider>
  );
  render(provide());
  // A recovery draft equal to the note itself: the edit it recorded was written and the editor went away before clearing it.
  localStorage.setItem('gh_notes_draft:src:main:notes/a.md', JSON.stringify({ path: note.path, content: note.content, metadata: note.metadata, savedAt: 1 }));
  // Nothing was written, so a compilation slot need not read the notes again.
  await act(async () => {
    expect(await flush?.()).toBe('unchanged');
  });
  expect(getLocalDraft('src:main', note.path)).toBeNull();
});

it('waits for an in-flight autosave before the next, so a remote check never sees the newer write as an external change', async () => {
  let diskNote: NoteItem = note;
  const pending: (() => void)[] = [];
  const onSave = vi.fn(({ content, metadata }: { content: string; metadata?: Record<string, unknown>; }): Promise<NoteItem> => {
    const written = { ...note, content, metadata: { ...metadata, updated: `t${onSave.mock.calls.length}` } };
    diskNote = written;
    return new Promise(resolve => pending.push(() => resolve(written)));
  });
  const onReadRemote = vi.fn(async () => diskNote);
  render(editor({ onSave, onReadRemote }));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  const type = (value: string) => fireEvent.change(screen.getByLabelText('Note content'), { target: { value } });

  type('# Alpha\nOne.');
  await act(async () => {
    await vi.advanceTimersByTimeAsync(750);
  });
  type('# Alpha\nOne. Two.');
  await act(async () => {
    await vi.advanceTimersByTimeAsync(750);
  });
  // The second edit waits while the first save is still in flight.
  expect(onSave).toHaveBeenCalledTimes(1);

  type('# Alpha\nOne. Two. Three.');
  await act(async () => {
    pending.shift()!();
    await vi.advanceTimersByTimeAsync(0);
  });
  // The workspace reports the write, and the editor reads the note while the user still has unsaved typing.
  await act(async () => {
    announceWorkspaceFilesChanged();
    await vi.advanceTimersByTimeAsync(1000);
  });
  expect(screen.queryByText(/Remote changes/i)).toBeNull();
  await act(async () => {
    while (pending.length) pending.shift()!();
    await vi.advanceTimersByTimeAsync(2000);
    while (pending.length) pending.shift()!();
    await vi.advanceTimersByTimeAsync(2000);
  });
  expect(screen.queryByText(/Remote changes/i)).toBeNull();
  expect(diskNote.content).toBe('# Alpha\nOne. Two. Three.');
  expect((screen.getByLabelText('Note content') as HTMLTextAreaElement).value).toBe('# Alpha\nOne. Two. Three.');
});

it('says a note deleted remotely in one calm notice, which offers the draft it kept', async () => {
  const onReadRemote = vi.fn(async (): Promise<NoteItem> => Promise.reject(new ApiError('Not found', 404)));
  render(editor({ draftMode: true, onReadRemote, onMarkConflict: vi.fn() }));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  const notices = document.querySelectorAll('.editor-notice');
  expect(notices).toHaveLength(1);
  expect(notices[0]!.textContent).toContain('This note was deleted remotely.');
  expect(document.querySelector('[role="alert"]')).toBeNull();
  expect(screen.getByRole('button', { name: 'Download my draft' })).toBeTruthy();
});

it('says where a note holding typing moved, in one notice whose first action opens it there', async () => {
  const onMoved = vi.fn();
  const onReadRemote = vi.fn(async (): Promise<NoteItem> => Promise.reject(new ApiError('Moved', 404, undefined, undefined, false, { movedTo: 'notes/archive/a.md' })));
  render(editor({ draftMode: true, onReadRemote, onMarkConflict: vi.fn(), onMoved, note: { ...note, content: '# Alpha\nTyped.\n' }, remoteBase: note }));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  const notices = document.querySelectorAll('.editor-notice');
  expect(notices).toHaveLength(1);
  expect(notices[0]!.textContent).toContain('This note was moved to notes/archive/a.md.');
  const actions = within(notices[0] as HTMLElement).getAllByRole('button').map(button => button.textContent);
  expect(actions).toEqual(['Open new location', 'Download my draft']);
  expect(onMoved).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Open new location' }));
  expect(onMoved).toHaveBeenCalledWith('notes/archive/a.md');
});

it('bases the next edit on its own commit even when the committed note arrives while the commit is still finishing', async () => {
  let staged: NoteItem | undefined;
  const onSave = vi.fn(async ({ content, metadata }: { content: string; metadata?: Record<string, unknown>; baseNote?: NoteItem; }) => (staged = { ...note, content, metadata: { ...metadata, updated: `d${onSave.mock.calls.length}` } }));
  const committed: NoteItem = { ...note, content: '# Alpha\nFirst.\n', metadata: { title: 'Alpha', updated: 'c1' }, revision: 'r1' };
  let finish = () => {};
  const onCommitFile = vi.fn(() => new Promise<void>(resolve => (finish = resolve)));
  const onReadRemote = vi.fn(async () => note);
  const props = { draftMode: true, onSave, onCommitFile, onReadRemote };
  const view = render(editor(props));
  await act(async () => void await vi.advanceTimersByTimeAsync(0));
  fireEvent.change(screen.getByLabelText('Note content'), { target: { value: '# Alpha\nFirst.\n' } });
  await act(async () => void await vi.advanceTimersByTimeAsync(800));
  view.rerender(editor({ ...props, note: staged!, remoteBase: note, isDirty: true }));
  fireEvent.click(screen.getByRole('button', { name: 'Commit' }));
  fireEvent.click(screen.getByRole('button', { name: 'Click again to commit' }));
  await act(async () => void await vi.advanceTimersByTimeAsync(0));
  expect(onCommitFile).toHaveBeenCalledTimes(1);
  // The draft is gone and the lists have read the new head, while the commit still refreshes the workspace.
  onReadRemote.mockImplementation(async () => committed);
  view.rerender(editor({ ...props, note: committed, remoteBase: committed }));
  await act(async () => {
    finish();
    await vi.advanceTimersByTimeAsync(0);
  });

  fireEvent.change(screen.getByLabelText('Note content'), { target: { value: '# Alpha\nFirst.\nSecond.\n' } });
  await act(async () => void await vi.advanceTimersByTimeAsync(800));
  expect(onSave.mock.lastCall![0].baseNote).toMatchObject({ revision: 'r1', content: '# Alpha\nFirst.\n' });
  // Nor does the next look at the remote take the person's own commit for someone else's change.
  await act(async () => void await vi.advanceTimersByTimeAsync(60_000));
  expect(screen.queryByText(/Remote changes merged/i)).toBeNull();
});
