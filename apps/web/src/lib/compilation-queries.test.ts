import { expect, it } from 'vitest';
import type { CompilationRow } from '@mygitnotes/core/compilation';
import { laneNoteQuery } from './compilation-queries.js';

const base = { name: 'Lane', notebookId: 'life', path: 'notes/life/lane.compilation.yml', view: 'board' as const };
const dynamic: CompilationRow = { ...base, id: 'tagged', kind: 'dynamic', source: { kind: 'tag', tag: 'idea', notebookId: 'life' } };

it("queries a dynamic folder source in the source's notebook, which may be another notebook of the repository", () => {
  const row: CompilationRow = { ...base, id: 'folder', kind: 'dynamic', source: { kind: 'folder', path: 'notes/work/sec', recursive: true, notebookId: 'work' } };
  expect(laneNoteQuery(row)).toMatchObject({ notebookId: 'work', folders: ['notes/work/sec'] });
  expect(laneNoteQuery(dynamic)).toMatchObject({ notebookId: 'life', tags: ['idea'] });
});

it('asks the server for folder-grouped pages when a dynamic compilation has chapters by folder, for the paged list and the all-paths load', () => {
  const row: CompilationRow = { ...base, id: 'grouped', kind: 'dynamic', source: { kind: 'tag', tag: 'idea', notebookId: 'life' }, group: 'folder' };
  expect(laneNoteQuery(row)).toMatchObject({ group: 'folder' });
  expect(laneNoteQuery({ ...row, sort: { field: 'manual', order: 'asc' } })).toMatchObject({ group: 'folder' });
  expect(laneNoteQuery(dynamic)).not.toHaveProperty('group');
});

it('maps every field of a filter source to the note query, the sort included', () => {
  const row: CompilationRow = { ...base, id: 'filter', kind: 'dynamic', source: { kind: 'filter', tags: ['seminar', 'reading'], match: 'all', folders: ['notes/work/thesis'], recursive: false, status: '進行中', type: 'outline', hidden: true, notebookId: 'work' }, sort: { field: 'metadata.week', order: 'desc' } };
  expect(laneNoteQuery(row)).toEqual({ notebookId: 'work', tags: ['seminar', 'reading'], tagMode: 'all', folders: ['notes/work/thesis'], descendants: false, status: '進行中', kind: 'outline', showHidden: true, sort: 'metadata.week', order: 'desc' });
  const empty: CompilationRow = { ...row, source: { kind: 'filter', tags: [], match: 'any', folders: [], recursive: true, type: 'note', hidden: false, notebookId: 'life' }, sort: undefined };
  expect(laneNoteQuery(empty)).toEqual({ notebookId: 'life', tags: [], tagMode: 'any', folders: [], descendants: true, status: null, kind: 'note', showHidden: false, sort: 'title', order: 'asc' });
});

it("narrows a filter's status by the study's, and asks for nothing when the two differ", () => {
  const row: CompilationRow = { ...base, id: 'filter', kind: 'dynamic', source: { kind: 'filter', tags: [], match: 'any', folders: [], recursive: true, status: 'doing', type: 'note', hidden: false, notebookId: 'life' } };
  expect(laneNoteQuery({ ...row, study: { filter: 'all', dueFirst: false, status: 'doing' } })).toMatchObject({ status: 'doing' });
  expect(laneNoteQuery({ ...row, study: { filter: 'all', dueFirst: false, status: 'done' } })).toMatchObject({ status: 'done', withoutStatus: true });
  expect(laneNoteQuery({ ...dynamic, study: { filter: 'all', dueFirst: false, status: 'done' } })).toMatchObject({ status: 'done' });
  expect(laneNoteQuery({ ...dynamic, study: { filter: 'all', dueFirst: false, status: 'done' } })).not.toHaveProperty('withoutStatus');
});

it('reads a tag or folder source as ordinary, visible notes, as before', () => {
  expect(laneNoteQuery(dynamic)).toEqual({ notebookId: 'life', tags: ['idea'], tagMode: 'any', folders: [], descendants: true, status: null, kind: 'note', showHidden: false, sort: 'title', order: 'asc' });
});

it("leaves a dynamic compilation's own file out of the members a filter that takes compilations asks for, and changes no other query", () => {
  const filter = (type: 'note' | 'outline' | 'compilation' | 'all'): CompilationRow => ({ ...base, id: 'every', kind: 'dynamic', source: { kind: 'filter', tags: [], match: 'any', folders: [], recursive: true, type, hidden: false, notebookId: 'life' } });
  expect(laneNoteQuery(filter('compilation'))).toMatchObject({ kind: 'compilation', exclude: [base.path] });
  expect(laneNoteQuery(filter('all'))).toMatchObject({ kind: 'all', exclude: [base.path] });
  expect(laneNoteQuery(filter('outline'))).not.toHaveProperty('exclude');
  expect(laneNoteQuery(dynamic)).not.toHaveProperty('exclude');
});
