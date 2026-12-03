import { expect, it, vi } from 'vitest';
import { createDocumentPanelOwners } from './owners.js';

const a = { notebookId: 'nb', path: 'notes/a.md' }, b = { notebookId: 'nb', path: 'notes/b.md' };

it('has no owner until a host claims the rail, and none again once its claim is released', () => {
  const owners = createDocumentPanelOwners();
  expect(owners.owner()).toBeNull();
  const release = owners.claim({ host: 'pane', rank: 'focus', note: a });
  expect(owners.owner()).toEqual({ host: 'pane', rank: 'focus', note: a });
  release();
  expect(owners.owner()).toBeNull();
});

it('gives the rail to one host at a time: the latest of a rank, which keeps it whichever of the two lets go first', () => {
  const owners = createDocumentPanelOwners();
  const first = owners.claim({ host: 'one', rank: 'section', note: a });
  const second = owners.claim({ host: 'two', rank: 'section', note: b });
  expect(owners.owner()?.host).toBe('two');
  first();
  expect(owners.owner()?.host).toBe('two');
  second();
  expect(owners.owner()).toBeNull();

  // The section that took over lets go first: the one still claiming owns the rail again.
  const third = owners.claim({ host: 'one', rank: 'section', note: a });
  const fourth = owners.claim({ host: 'two', rank: 'section', note: b });
  fourth();
  expect(owners.owner()?.host).toBe('one');
  third();
  expect(owners.owner()).toBeNull();
});

it('lets the note panel keep the rail over a section claiming after it, and a Focus over a section of a book it shows', () => {
  const owners = createDocumentPanelOwners();
  const panel = owners.claim({ host: 'panel', rank: 'panel', note: a });
  const section = owners.claim({ host: 'section', rank: 'section', note: b });
  expect(owners.owner()?.host).toBe('panel');
  panel();
  expect(owners.owner()?.host).toBe('section');
  section();

  const focus = owners.claim({ host: 'focus', rank: 'focus', note: null });
  owners.claim({ host: 'section', rank: 'section', note: b });
  expect(owners.owner()).toEqual({ host: 'focus', rank: 'focus', note: null });
  focus();
  expect(owners.owner()?.host).toBe('section');
});

it('keeps one claim per host: claiming again replaces it, and the replaced claim’s release no longer counts', () => {
  const owners = createDocumentPanelOwners();
  const old = owners.claim({ host: 'pane', rank: 'focus', note: a });
  const current = owners.claim({ host: 'pane', rank: 'focus', note: b });
  expect(owners.owner()?.note).toEqual(b);
  old();
  expect(owners.owner()?.note).toEqual(b);
  current();
  current();
  expect(owners.owner()).toBeNull();
});

it('tells its listeners when the owner changes, and only then, with the same owner object in between', () => {
  const owners = createDocumentPanelOwners();
  const listener = vi.fn();
  const unsubscribe = owners.subscribe(listener);
  const panel = owners.claim({ host: 'panel', rank: 'panel', note: a });
  expect(listener).toHaveBeenCalledTimes(1);
  const owner = owners.owner();
  const section = owners.claim({ host: 'section', rank: 'section', note: b });
  section();
  expect(listener).toHaveBeenCalledTimes(1);
  expect(owners.owner()).toBe(owner);
  panel();
  expect(listener).toHaveBeenCalledTimes(2);
  unsubscribe();
  owners.claim({ host: 'panel', rank: 'panel', note: a });
  expect(listener).toHaveBeenCalledTimes(2);
});
