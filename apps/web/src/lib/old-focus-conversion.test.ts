// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { conversionGroup, conversionSelectionRefusal, discardConversionGroup, focusDeletionClient, focusDeletionPending } from './old-focus-conversion.js';
import { deviceDocumentKey, documentDraftKey } from './use-workspace-document.js';
import { focusDocumentClient } from './use-focus-page.js';

/* Review R-C004: the old Focus file's online deletion records the drafts its conversion staged; Changes commits and discards them as one group. */

const repository = { id: 'github:me/notes@main', alias: 'notes' };
const oldPage = { version: 2, focuses: [{ id: 'desk', notebookId: 'life', name: 'Desk', root: { kind: 'pane', id: 'p1', tabs: [] } }] };
const group = [{ notebookId: 'notes~life', path: 'notes/life/desk.compilation.yml' }, { notebookId: 'notes~life', path: 'notes/life/week.compilation.yml' }];
const stage = (extra: Record<string, unknown> = { group }) => localStorage.setItem(documentDraftKey(focusDeletionClient, repository.id), JSON.stringify({ page: null, base: oldPage, revision: 'r1', id: 'd1', ancestors: [], ...extra }));
afterEach(() => localStorage.clear());

it('answers what a selection lacks: the deletion needs every file, a file needs the deletion and the other files', () => {
  stage();
  expect(conversionGroup(repository)).toEqual(group);
  expect(conversionSelectionRefusal(repository, { deletion: true, paths: [] })).toEqual(group.map(ref => ref.path));
  expect(conversionSelectionRefusal(repository, { deletion: false, paths: [group[0].path] })).toEqual(['.github-notes-focus.yaml', group[1].path]);
  expect(conversionSelectionRefusal(repository, { deletion: true, paths: group.map(ref => ref.path) })).toBeUndefined();
  expect(conversionSelectionRefusal(repository, { deletion: false, paths: ['notes/life/other.md'] })).toBeUndefined();
});

it('sets no condition without a deletion, or for a deletion drafted before groups', () => {
  expect(conversionSelectionRefusal(repository, { deletion: false, paths: [group[0].path] })).toBeUndefined();
  stage({});
  expect(conversionSelectionRefusal(repository, { deletion: true, paths: [] })).toBeUndefined();
});

it('discards the deletion with every draft it goes with', () => {
  stage();
  const discardNote = vi.fn();
  expect(discardConversionGroup(repository, discardNote)).toEqual(group);
  expect(discardNote.mock.calls).toEqual(group.map(ref => [ref]));
  expect(focusDeletionPending(repository)).toBe(false);
});

// Review R-C011: the conversion removed this device's copy of the Focus file; a group discard puts it back.
it('restores this device’s copy of the Focus file the deletion kept', () => {
  const key = deviceDocumentKey(focusDocumentClient, repository.id);
  const device = JSON.stringify({ page: oldPage });
  stage({ group, device });
  discardConversionGroup(repository, () => {});
  expect(localStorage.getItem(key)).toBe(device);
});
