import YAML from 'yaml';
import { describe, expect, it } from 'vitest';
import { isCompilationItem, parseCompilation } from './compilation.js';
import { convertFocusPage, FocusConversionError } from './focus-conversion.js';
import { FOCUS_PAGE_FILE, readFocusPage } from './focus-page.js';

// The owner's `.github-notes-focus.yaml` in ~/knowledge-base: version 1, division `major-left`, notebook `sos-02`.
const ownerPage = `version: 1
focuses:
  - id: 261b9cae-5222-403d-a9bf-5bd691f55b39
    notebookId: sos-02
    name: 當次團務
    division: major-left
    panes:
      - tabs:
          - kind: note
            path: my-notes/notes/sos-02/prep/PREP-004.md
          - kind: note
            path: my-notes/notes/sos-02/sources/manuscript-notes/chapter-1.md
      - tabs:
          - kind: note
            path: my-notes/notes/sos-02/音樂板.compilation.yml
          - kind: note
            path: my-notes/notes/sos-02/prep/reference-spirit-photography.md
      - tabs:
          - kind: note
            path: my-notes/notes/sos-02/characters/roster.md
          - kind: note
            path: my-notes/notes/sos-02/角色.compilation.yml
`;

// The spec's example, the same Focus after conversion, with the node ids `legacyFocusTree` gives a `major-left` division.
const ownerExample = `version: 1
id: 261b9cae-5222-403d-a9bf-5bd691f55b39
title: 當次團務
arrangement: focus
items:
  - id: n1
    kind: note
    path: my-notes/notes/sos-02/prep/PREP-004.md
  - id: n2
    kind: note
    path: my-notes/notes/sos-02/sources/manuscript-notes/chapter-1.md
  - id: n3
    kind: note
    path: my-notes/notes/sos-02/音樂板.compilation.yml
  - id: n4
    kind: note
    path: my-notes/notes/sos-02/prep/reference-spirit-photography.md
  - id: n5
    kind: note
    path: my-notes/notes/sos-02/characters/roster.md
  - id: n6
    kind: note
    path: my-notes/notes/sos-02/角色.compilation.yml
focus:
  root:
    kind: split
    id: major-left
    orientation: horizontal
    children:
      - { kind: pane, id: p1, tabs: [{ item: n1 }, { item: n2 }] }
      - kind: split
        id: major-left-1
        orientation: vertical
        children:
          - { kind: pane, id: p2, tabs: [{ item: n3 }, { item: n4 }] }
          - { kind: pane, id: p3, tabs: [{ item: n5 }, { item: n6 }] }
`;

const notebooks = [{ id: 'sos-02', root: 'my-notes/notes/sos-02' }, { id: 'life', root: 'my-notes/notes/life' }];
const page = (text: string) => readFocusPage(YAML.parse(text));
const none = () => false;

describe('convertFocusPage', () => {
  it("converts the owner's major-left Focus to the spec's example, node ids pinned", () => {
    const conversion = convertFocusPage({ page: page(ownerPage), notebooks, pathTaken: none, takenIds: [] });
    expect(conversion.remove).toBe(FOCUS_PAGE_FILE);
    expect(conversion.files).toHaveLength(1);
    const [converted] = conversion.files;
    expect(converted.focusId).toBe('261b9cae-5222-403d-a9bf-5bd691f55b39');
    expect(converted.path).toBe('my-notes/notes/sos-02/當次團務.compilation.yml');
    expect(converted.text).toBe(ownerExample);
    expect(parseCompilation(converted.text)).toEqual(converted.file);
  });

  it('keeps a version 2 tree in any shape, with its node ids', () => {
    const v2 = `version: 2
focuses:
  - id: f2
    notebookId: life
    name: Desk
    root:
      kind: split
      id: s1
      orientation: vertical
      children:
        - { kind: pane, id: top, tabs: [{ kind: note, path: my-notes/notes/life/a.md }] }
        - kind: split
          id: s2
          orientation: horizontal
          children:
            - { kind: pane, id: left, tabs: [] }
            - { kind: pane, id: right, tabs: [{ kind: note, path: my-notes/notes/life/b.md }] }
`;
    const [converted] = convertFocusPage({ page: page(v2), notebooks, pathTaken: none, takenIds: [] }).files;
    expect(converted.path).toBe('my-notes/notes/life/desk.compilation.yml');
    expect(converted.file.items).toEqual([{ id: 'n1', kind: 'note', path: 'my-notes/notes/life/a.md' }, { id: 'n2', kind: 'note', path: 'my-notes/notes/life/b.md' }]);
    expect(converted.file.focus).toEqual({ root: { kind: 'split', id: 's1', orientation: 'vertical', children: [{ kind: 'pane', id: 'top', tabs: [{ item: 'n1' }] }, { kind: 'split', id: 's2', orientation: 'horizontal', children: [{ kind: 'pane', id: 'left', tabs: [] }, { kind: 'pane', id: 'right', tabs: [{ item: 'n2' }] }] }] } });
  });

  it('keeps the sizes of a version 3 tree', () => {
    const v3 = `version: 3
focuses:
  - id: f3
    notebookId: life
    name: Sized
    root:
      kind: split
      id: s1
      orientation: horizontal
      children:
        - { kind: pane, id: p1, size: 30, tabs: [{ kind: note, path: my-notes/notes/life/a.md }] }
        - { kind: pane, id: p2, size: 70, tabs: [{ kind: note, path: my-notes/notes/life/b.md }] }
`;
    const [converted] = convertFocusPage({ page: page(v3), notebooks, pathTaken: none, takenIds: [] }).files;
    expect(converted.file.focus?.root).toEqual({ kind: 'split', id: 's1', orientation: 'horizontal', children: [{ kind: 'pane', id: 'p1', size: 30, tabs: [{ item: 'n1' }] }, { kind: 'pane', id: 'p2', size: 70, tabs: [{ item: 'n2' }] }] });
    expect(converted.text).toContain('- { kind: pane, id: p1, size: 30, tabs: [{ item: n1 }] }');
    expect(parseCompilation(converted.text)).toEqual(converted.file);
  });

  it('makes one item of a path open in two panes, tabbed twice', () => {
    const twice = `version: 1
focuses:
  - id: twice
    notebookId: life
    name: Twice
    division: columns-2
    panes:
      - tabs: [{ kind: note, path: my-notes/notes/life/a.md }, { kind: note, path: my-notes/notes/life/b.md }]
      - tabs: [{ kind: note, path: my-notes/notes/life/b.md }, { kind: note, path: my-notes/notes/life/a.md }]
`;
    const [converted] = convertFocusPage({ page: page(twice), notebooks, pathTaken: none, takenIds: [] }).files;
    expect(converted.file.items).toEqual([{ id: 'n1', kind: 'note', path: 'my-notes/notes/life/a.md' }, { id: 'n2', kind: 'note', path: 'my-notes/notes/life/b.md' }]);
    expect(converted.file.focus?.root).toEqual({ kind: 'split', id: 'columns-2', orientation: 'horizontal', children: [{ kind: 'pane', id: 'p1', tabs: [{ item: 'n1' }, { item: 'n2' }] }, { kind: 'pane', id: 'p2', tabs: [{ item: 'n2' }, { item: 'n1' }] }] });
  });

  it('makes a compilation tab a compilation item', () => {
    const [converted] = convertFocusPage({ page: page(ownerPage), notebooks, pathTaken: none, takenIds: [] }).files;
    expect(converted.file.items!.filter(isCompilationItem).map(item => 'path' in item && item.path)).toEqual(['my-notes/notes/sos-02/音樂板.compilation.yml', 'my-notes/notes/sos-02/角色.compilation.yml']);
  });

  it('suffixes a taken path, counting the paths it writes itself', () => {
    const two = `version: 1
focuses:
  - { id: a, notebookId: life, name: Reading, division: single, panes: [{ tabs: [] }] }
  - { id: b, notebookId: life, name: reading, division: single, panes: [{ tabs: [] }] }
`;
    const taken = new Set(['my-notes/notes/life/reading.compilation.yml']);
    const files = convertFocusPage({ page: page(two), notebooks, pathTaken: path => taken.has(path), takenIds: [] }).files;
    expect(files.map(file => file.path)).toEqual(['my-notes/notes/life/reading-2.compilation.yml', 'my-notes/notes/life/reading-3.compilation.yml']);
    expect(files[0].file).toMatchObject({ id: 'a', title: 'Reading', arrangement: 'focus', items: [], focus: { root: { kind: 'pane', id: 'p1', tabs: [] } } });
  });

  it("gives a fresh id when a compilation of the repository already has the Focus's id", () => {
    const two = `version: 1
focuses:
  - { id: used, notebookId: life, name: One, division: single, panes: [{ tabs: [] }] }
  - { id: used-2, notebookId: life, name: Two, division: single, panes: [{ tabs: [] }] }
`;
    const files = convertFocusPage({ page: page(two), notebooks, pathTaken: none, takenIds: ['used'] }).files;
    expect(files.map(file => [file.focusId, file.file.id])).toEqual([['used', 'used-3'], ['used-2', 'used-2']]);
  });

  it('refuses a Focus of a notebook the repository does not have, writing nothing', () => {
    const stray = `version: 1
focuses:
  - { id: a, notebookId: life, name: One, division: single, panes: [{ tabs: [] }] }
  - { id: b, notebookId: gone, name: Two, division: single, panes: [{ tabs: [] }] }
`;
    expect(() => convertFocusPage({ page: page(stray), notebooks, pathTaken: none, takenIds: [] })).toThrow(FocusConversionError);
  });

  it('converts an empty page to no files and the deletion', () => {
    expect(convertFocusPage({ page: page('version: 1\nfocuses: []\n'), notebooks, pathTaken: none, takenIds: [] })).toEqual({ files: [], remove: FOCUS_PAGE_FILE });
  });

  it('gives the same files for the same input', () => {
    const input = () => ({ page: page(ownerPage), notebooks, pathTaken: none, takenIds: ['261b9cae-5222-403d-a9bf-5bd691f55b39'] });
    expect(convertFocusPage(input())).toEqual(convertFocusPage(input()));
  });
});
