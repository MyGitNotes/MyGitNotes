import type { CompilationRow, CompilationView } from './compilation.js';
import { type CompilationFocus, type CompilationFocusNode, type CompilationFocusTab, compilationFocusTree, fitFocus } from './compilation-focus.js';
import type { CompilationFileItem } from './compilation-format.js';
import { FOCUS_MAX_TABS, focusPanes, focusTabCount, type FocusTreeLayout, type FocusTreeNode } from './focus-tree.js';

/**
 * Named Focuses: a custom compilation whose default display is Focus. It is listed in the Focus menu and shown on the
 * Notes page; every other compilation is listed on the 合輯 page. Its note items follow its tabs, and 轉換 moves a
 * compilation between the two by changing its display, keeping its path, id, items and `focus`.
 */

type Custom = Extract<CompilationRow, { kind: 'custom'; }>;
/** A display a compilation converts to: those of the 合輯 page's Select. Never Focus, and not the graph it replaced. */
export type CompilationDisplay = Exclude<CompilationView, 'focus' | 'graph'>;
/** Why a compilation cannot become a named Focus: its notes come from a filter, or it holds more note items than a Focus holds tabs. */
export type ToFocusRefusal = 'dynamic' | 'tab-limit';

export class NamedFocusError extends Error {
  constructor(public readonly code: ToFocusRefusal | 'not-named-focus', message: string) {
    super(message);
    this.name = 'NamedFocusError';
  }
}

/** Whether a compilation is a named Focus: custom and arranged as Focus. A dynamic one arranged as Focus (only by hand) is not; it reads as a book. */
export const isNamedFocus = (row: CompilationRow): boolean => row.kind === 'custom' && row.view === 'focus';

const LANES: readonly CompilationView[] = ['thumbnail', 'small', 'medium'];

/**
 * The ids of the note items a tab names: an `{ item }` tab names its item's path, a `{ path }` tab its path, and every
 * note item at a named path counts. So items sharing a path (`a.md#Intro`, `a.md#Method`) stay together while the
 * Notes page, which tabs notes by path, shows that note.
 */
function tabbedItems(focus: CompilationFocus, items: readonly { id: string; kind: string; path?: string; }[]): Set<string> {
  const pathOf = new Map(items.flatMap(item => item.kind === 'note' && item.path !== undefined ? [[item.id, item.path] as const] : []));
  const ids = new Set<string>(), paths = new Set<string>();
  for (const pane of focusPanes(focus)) {
    for (const tab of pane.tabs) {
      if ('item' in tab) {
        ids.add(tab.item);
        const path = pathOf.get(tab.item);
        if (path !== undefined) paths.add(path);
      } else paths.add(tab.path);
    }
  }
  return new Set(items.filter(item => item.kind === 'note' && (ids.has(item.id) || (item.path !== undefined && paths.has(item.path)))).map(item => item.id));
}

/**
 * A named Focus's items as its tabs leave them: a note item (a compilation item too) whose path no tab names is dropped,
 * every other item kept. Without a `focus` block nothing is dropped, so a hand-written file keeps its notes until a
 * Focus is stored. Same reference when nothing is dropped.
 */
export function fitFocusItems<T extends { id: string; kind: string; path?: string; }>(items: T[], focus: CompilationFocus | undefined): T[] {
  if (!focus) return items;
  const tabbed = tabbedItems(focus, items);
  const kept = items.filter(item => item.kind !== 'note' || tabbed.has(item.id));
  return kept.length === items.length ? items : kept;
}

/** A Focus tab of the Notes page: a note (a compilation too) by its repository path. */
type NoteTab = { kind: 'note'; path: string; };

/** The tree with each tab replaced by `tab`'s answer; node ids, sizes and orientations kept. */
function retab<From, To>(node: FocusTreeNode<From>, tab: (value: From) => To): FocusTreeNode<To> {
  const size = node.size === undefined ? {} : { size: node.size };
  return node.kind === 'pane' ? { kind: 'pane', id: node.id, ...size, tabs: node.tabs.map(tab) } : { kind: 'split', id: node.id, ...size, orientation: node.orientation, children: node.children.map(child => retab(child, tab)) };
}

/**
 * A named Focus's panes as the Notes page shows and edits them: each tab names its note by path, an `{ item }` tab its
 * note item's, a hand-written `{ path }` tab as written. As 轉成 Focus builds them, a note item no stored tab names is a
 * tab of the first pane, in item order, and without a stored tree it is one pane of its note items, so the first write
 * keeps every note a hand-written file lists. A file over the tab limit (`toFocusRefusal`) shows its first
 * `FOCUS_MAX_TABS` tabs and is never written from them (`withFocusPanes` refuses it).
 */
export function namedFocusPanes(row: Custom): FocusTreeLayout<NoteTab> {
  const paths = new Map(row.items.flatMap(item => item.kind === 'note' ? [[item.id, item.path] as const] : []));
  const { focus, added } = focusPlan(row);
  const room = Math.max(0, FOCUS_MAX_TABS - focusTabCount(focus));
  const tree = added.length && room ? compilationFocusTree.placeTabs(focus, added.slice(0, room), focusPanes(focus)[0].id).layout : focus;
  return { root: retab(tree.root, tab => ({ kind: 'note' as const, path: 'item' in tab ? paths.get(tab.item)! : tab.path })) };
}

/**
 * The named Focus with `tree` (tabs by path, as the Notes page edits them) as its panes. Each tab names the note item at
 * its path, the one a stored tab names first, else the first in item order; a path no item holds gets a new note item
 * (the first free id `n<k>`, its notebook `notebookOf(path)`), appended in tree order. So a hand-written `{ path }` tab
 * becomes an `{ item }` tab, a note opened into it becomes its last item, and a note item no tab names any more is
 * dropped (`fitFocusItems`); its other items stay. Throws for a file over the tab limit, whose panes show only some of
 * its notes.
 */
export function withFocusPanes(row: Custom, tree: FocusTreeLayout<{ path: string; }>, notebookOf: (path: string) => string): Custom {
  // Its panes hold only some of its notes, so a write would drop the others.
  if (toFocusRefusal(row) === 'tab-limit') throw new NamedFocusError('tab-limit', `A Focus holds at most ${FOCUS_MAX_TABS} tabs; this one is shown read-only`);
  const paths = new Map(row.items.flatMap(item => item.kind === 'note' ? [[item.id, item.path] as const] : []));
  const byPath = new Map<string, string>();
  for (const pane of row.focus ? focusPanes(fitFocus(row.focus, { items: row.items })) : []) {
    for (const tab of pane.tabs) if ('item' in tab && !byPath.has(paths.get(tab.item)!)) byPath.set(paths.get(tab.item)!, tab.item);
  }
  for (const [id, path] of paths) if (!byPath.has(path)) byPath.set(path, id);
  const used = new Set(row.items.map(item => item.id));
  const added: Custom['items'] = [];
  const itemAt = (path: string) => {
    let id = byPath.get(path);
    if (id === undefined) {
      let k = 1;
      while (used.has(`n${k}`)) k++;
      id = `n${k}`;
      used.add(id);
      byPath.set(path, id);
      added.push({ id, kind: 'note', notebookId: notebookOf(path), path });
    }
    return id;
  };
  // Two tabs of one path in a pane (items of one note with different anchors) name the same item: one tab is written.
  const once = (node: CompilationFocusNode): CompilationFocusNode => node.kind === 'pane' ? { ...node, tabs: node.tabs.filter((tab, index) => node.tabs.findIndex(other => 'item' in tab && 'item' in other && other.item === tab.item) === index) } : { ...node, children: node.children.map(once) };
  const focus: CompilationFocus = { root: once(retab(tree.root, tab => ({ item: itemAt(tab.path) }))) };
  return { ...row, items: fitFocusItems(added.length ? [...row.items, ...added] : row.items, focus), focus };
}

/**
 * A named Focus with a tab, in its first pane, for each note item no tab names yet (one just added from its book), so
 * the write keeps it. Any other row, or one without a stored `focus` (which drops nothing), is returned as is. Throws
 * `tab-limit` when the new items would pass the tab limit.
 */
export function withItemTabs(row: CompilationRow): CompilationRow {
  if (!isNamedFocus(row) || row.kind !== 'custom' || !row.focus) return row;
  return withFocusPanes(row, namedFocusPanes(row), () => row.notebookId);
}

/**
 * The items and `focus` of a new compilation made from a Focus that names notes by path (the default Focus): one note
 * item per distinct path, numbered `n1`, `n2`, … in tree order (panes depth first, tabs in order), and the same tree,
 * node ids and sizes kept, with each tab naming its item. A note open in two panes is one item tabbed twice.
 */
export function focusFromPanes<Tab extends { path: string; }>(tree: FocusTreeLayout<Tab>): { items: CompilationFileItem[]; focus: CompilationFocus; } {
  const ids = new Map<string, string>();
  for (const pane of focusPanes(tree)) for (const tab of pane.tabs) if (!ids.has(tab.path)) ids.set(tab.path, `n${ids.size + 1}`);
  const node = (value: FocusTreeNode<Tab>): CompilationFocusNode => {
    const size = value.size === undefined ? {} : { size: value.size };
    return value.kind === 'pane' ? { kind: 'pane', id: value.id, ...size, tabs: value.tabs.map(tab => ({ item: ids.get(tab.path)! })) } : { kind: 'split', id: value.id, ...size, orientation: value.orientation, children: value.children.map(node) };
  };
  return { items: [...ids].map(([path, id]) => ({ id, kind: 'note', path })), focus: { root: node(tree.root) } };
}

/** 轉成合輯 of a named Focus: the same compilation shown in `display`. Only the arrangement changes (and, for a lane, the size); items and `focus` stay, so 轉成 Focus restores the panes. */
export function focusToCompilation(row: CompilationRow, display: CompilationDisplay): CompilationRow {
  if (!isNamedFocus(row)) throw new NamedFocusError('not-named-focus', 'Only a named Focus converts to a compilation');
  return { ...row, view: display };
}

/** The stored Focus with only the tabs the row can hold, and the note items no tab names yet, as tabs, in item order. */
function focusPlan(row: Custom): { focus: CompilationFocus; added: CompilationFocusTab[]; } {
  const focus = row.focus ? fitFocus(row.focus, { items: row.items }) : { root: { kind: 'pane' as const, id: 'p1', tabs: [] } };
  const tabbed = tabbedItems(focus, row.items);
  return { focus, added: row.items.filter(item => item.kind === 'note' && !tabbed.has(item.id)).map(item => ({ item: item.id })) };
}

/** Why `row` cannot become a named Focus, or undefined when it can. */
export function toFocusRefusal(row: CompilationRow): ToFocusRefusal | undefined {
  if (row.kind === 'dynamic') return 'dynamic';
  const notes = row.items.filter(item => item.kind === 'note').length;
  const { focus, added } = focusPlan(row);
  return notes > FOCUS_MAX_TABS || focusTabCount(focus) + added.length > FOCUS_MAX_TABS ? 'tab-limit' : undefined;
}

/**
 * 轉成 Focus: the same compilation as a named Focus. Its `focus` is the stored tree with every note and compilation item
 * that has no tab added to the first pane in item order, or one pane of them all when none is stored; its other items
 * (headings, folders, assets, videos) stay untouched, and the lane size the file stores is kept. Throws the refusal.
 */
export function compilationToFocus(row: CompilationRow): Custom {
  const refusal = toFocusRefusal(row);
  if (refusal === 'dynamic') throw new NamedFocusError(refusal, 'A dynamic compilation’s notes come from its filter; it cannot become a Focus');
  if (refusal) throw new NamedFocusError(refusal, `A Focus holds at most ${FOCUS_MAX_TABS} tabs`);
  const custom = row as Custom;
  const { focus, added } = focusPlan(custom);
  const next = added.length ? compilationFocusTree.placeTabs(focus, added, focusPanes(focus)[0].id).layout : focus;
  // A lane's size is its view; the default size is not written where the file left it out.
  const size = LANES.includes(custom.view) ? custom.view === 'small' && custom.size === undefined ? undefined : custom.view as Custom['size'] : custom.size;
  const { size: _size, ...rest } = custom;
  return { ...rest, view: 'focus', ...(size ? { size } : {}), focus: next };
}
