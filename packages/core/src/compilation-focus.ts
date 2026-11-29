import { z } from 'zod';
import { compilationId as id, compilationRepoPath as repoPath } from './compilation-primitives.js';
import { CONFLICT, type Merged, mergeWhole } from './compilation-merge-values.js';
import { FOCUS_MAX_DEPTH, focusPanes, focusTabCount, focusTree, type FocusTreeLayout, type FocusTreeNode, mapFocusTabs, pruneFocus } from './focus-tree.js';

/**
 * The `focus` block of a compilation file: the Focus split tree of `focus-tree.ts` beside the compilation's list. A custom
 * compilation's tab names a note item by id (`{ item }`) or any note by path (`{ path }`, a loose tab); a dynamic one's
 * names notes by path only. What a person picks on a device (active pane, shown tab, splitter ratios) is not stored.
 */

export const CompilationFocusTabSchema = z.union([z.object({ item: id }).strict(), z.object({ path: repoPath }).strict()]);
export type CompilationFocusTab = { item: string; } | { path: string; };
export const compilationFocusTabKey = (tab: CompilationFocusTab) => 'item' in tab ? `item:${tab.item}` : `path:${tab.path}`;
/** The tree operations for a compilation's tabs. */
export const compilationFocusTree = focusTree<CompilationFocusTab>(CompilationFocusTabSchema, compilationFocusTabKey);
export type CompilationFocus = FocusTreeLayout<CompilationFocusTab>;
export type CompilationFocusNode = FocusTreeNode<CompilationFocusTab>;
/** `focus` as stored: depth guarded, normalized, within the pane, depth and tab limits, node ids unique. */
export const CompilationFocusSchema = compilationFocusTree.layoutSchema({});

/** What a Focus's tabs are checked against: a custom compilation's items; none for a dynamic one. */
interface FocusScope {
  items?: readonly { id: string; kind: string; }[];
}
type Issue = (message: string, path: (string | number)[]) => void;

const noteItems = (scope: FocusScope) => new Set(scope.items?.filter(item => item.kind === 'note').map(item => item.id));

/**
 * Reports every tab that does not fit its compilation, naming the field: a dynamic compilation's `{ item }` tab, and a
 * custom one's `{ item }` tab naming no note item (a heading, folder, asset, video or nothing). A `{ path }` tab is valid
 * whatever it names, and tab paths are not checked against membership.
 */
export function checkFocus(focus: CompilationFocus, scope: FocusScope, issue: Issue): void {
  const custom = scope.items !== undefined;
  const notes = noteItems(scope);
  const visit = (node: CompilationFocusNode, path: (string | number)[]) => {
    if (node.kind === 'split') return node.children.forEach((child, index) => visit(child, [...path, 'children', index]));
    node.tabs.forEach((tab, index) => {
      if (!('item' in tab)) return;
      if (!custom) issue('A dynamic compilation names a tab by path', [...path, 'tabs', index, 'item']);
      else if (!notes.has(tab.item)) issue(`Tab names no note item: ${tab.item}`, [...path, 'tabs', index, 'item']);
    });
  };
  visit(focus.root, ['focus', 'root']);
}

/**
 * The Focus with only the tabs its compilation can hold: `{ item }` tabs naming a current note item of a custom
 * compilation, and every `{ path }` tab. A pane left empty stays (D4). Same reference when nothing is dropped.
 */
export function fitFocus(focus: CompilationFocus, scope: FocusScope): CompilationFocus {
  const notes = noteItems(scope);
  return pruneFocus(focus, tab => !('item' in tab) || notes.has(tab.item));
}

/** The Focus with every `{ item }` tab mapped through `ids` (old id to new), as a copy of the compilation gives its items fresh ids. */
export function remapFocusItems(focus: CompilationFocus, ids: ReadonlyMap<string, string>): CompilationFocus {
  return mapFocusTabs(focus, tab => 'item' in tab && ids.has(tab.item) ? { item: ids.get(tab.item)! } : tab);
}

/**
 * The edits that move the `{ path }` tabs of a raw `focus` value (as the YAML reads, before the schema), at their
 * locations in the file. Nodes below the deepest valid level are not visited, so an alias cycle cannot run on.
 */
export function relocateFocus(focus: unknown, move: (path: string) => string): { location: (string | number)[]; next: string; }[] {
  const edits: { location: (string | number)[]; next: string; }[] = [];
  const stack: [unknown, (string | number)[], number][] = [[(focus as { root?: unknown; } | null)?.root, ['focus', 'root'], 0]];
  for (let entry = stack.pop(); entry; entry = stack.pop()) {
    const [node, location, depth] = entry;
    const { tabs, children } = (node && typeof node === 'object' ? node : {}) as { tabs?: unknown; children?: unknown; };
    if (Array.isArray(tabs)) {
      tabs.forEach((tab, index) => {
        const path = (tab as { path?: unknown; } | null)?.path;
        if (typeof path !== 'string') return;
        const next = move(path);
        if (next !== path) edits.push({ location: [...location, 'tabs', index, 'path'], next });
      });
    }
    if (Array.isArray(children) && depth < FOCUS_MAX_DEPTH) children.forEach((child, index) => stack.push([child, [...location, 'children', index], depth + 1]));
  }
  return edits;
}

/** What a node is apart from its descendants: a pane's tabs and size, a split's orientation, size and the ids of its children. */
type OwnNode = { kind: 'pane'; size?: number; tabs: CompilationFocusTab[]; } | { kind: 'split'; size?: number; orientation: 'horizontal' | 'vertical'; children: string[]; };

function ownNodes(focus: CompilationFocus): Map<string, OwnNode> {
  const nodes = new Map<string, OwnNode>();
  const stack = [focus.root];
  for (let node = stack.pop(); node; node = stack.pop()) {
    if (node.kind === 'pane') nodes.set(node.id, { kind: 'pane', size: node.size, tabs: node.tabs });
    else {
      nodes.set(node.id, { kind: 'split', size: node.size, orientation: node.orientation, children: node.children.map(child => child.id) });
      stack.push(...node.children);
    }
  }
  return nodes;
}

/**
 * Merges two edits of a Focus made from `base` by node id: a node one side changed (its tabs, size, orientation or
 * children) takes that side, the same change on both stands, different changes conflict, and a pane's `tabs` is one
 * value. A node one side removed and the other changed conflicts, as does a tree that cannot be put back together
 * (a node reached twice or not at all). Without the block on every side it merges as one value.
 */
export function mergeFocus(base: CompilationFocus | undefined, local: CompilationFocus | undefined, remote: CompilationFocus | undefined): Merged<CompilationFocus> {
  const whole = mergeWhole(base, local, remote);
  if (!whole.conflict || !base || !local || !remote) return whole;
  const [b, l, r] = [base, local, remote].map(ownNodes);
  const nodes = new Map<string, OwnNode>();
  for (const key of new Set([...b.keys(), ...l.keys(), ...r.keys()])) {
    const merged = mergeWhole(b.get(key), l.get(key), r.get(key));
    if (merged.conflict) return CONFLICT;
    if (merged.value) nodes.set(key, merged.value);
  }
  const rootId = mergeWhole(base.root.id, local.root.id, remote.root.id);
  if (rootId.conflict || rootId.value === undefined) return CONFLICT;
  const reached = new Set<string>();
  const build = (nodeId: string): CompilationFocusNode | undefined => {
    const node = nodes.get(nodeId);
    if (!node || reached.has(nodeId)) return undefined;
    reached.add(nodeId);
    const size = node.size === undefined ? {} : { size: node.size };
    if (node.kind === 'pane') return { kind: 'pane', id: nodeId, ...size, tabs: node.tabs };
    const children = node.children.map(build);
    if (children.some(child => child === undefined)) return undefined;
    return { kind: 'split', id: nodeId, ...size, orientation: node.orientation, children: children as CompilationFocusNode[] };
  };
  const root = build(rootId.value);
  if (!root || reached.size !== nodes.size) return CONFLICT;
  return { conflict: false, value: compilationFocusTree.normalizeFocus({ root }) };
}

/** The listing counts of a Focus. */
export function focusCounts(focus: CompilationFocus) {
  return { panes: focusPanes(focus).length, tabs: focusTabCount(focus) };
}

/** The canonical key order of each node and tab, so a written Focus reads as in the format's example. */
export function orderedFocus(focus: CompilationFocus): CompilationFocus {
  const tab = (value: CompilationFocusTab): CompilationFocusTab => 'item' in value ? { item: value.item } : { path: value.path };
  const node = (value: CompilationFocusNode): CompilationFocusNode => {
    const size = value.size === undefined ? {} : { size: value.size };
    return value.kind === 'pane' ? { kind: 'pane', id: value.id, ...size, tabs: value.tabs.map(tab) } : { kind: 'split', id: value.id, ...size, orientation: value.orientation, children: value.children.map(node) };
  };
  return { root: node(focus.root) };
}
