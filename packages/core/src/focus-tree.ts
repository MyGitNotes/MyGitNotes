import { z } from 'zod';

/**
 * The Focus split tree, generic over what a tab names: the Focus file's tabs name notes by path (`focus-page.ts`), a
 * compilation's name its items by id or notes by path (`compilation-focus.ts`). `focusTree` binds the schema and the
 * operations that tell tabs apart to one kind of tab; the operations that only read panes are plain functions here.
 */

export const FOCUS_MAX_PANES = 8;
/** Nested split levels a layout may have; a lone pane is depth 0. */
export const FOCUS_MAX_DEPTH = 4;
export const FOCUS_MAX_TABS = 100;

export type FocusOrientation = 'horizontal' | 'vertical';
/** A leaf of the layout: the tabs one pane holds. */
export interface FocusTreePane<Tab> {
  kind: 'pane';
  id: string;
  tabs: Tab[];
  /** The share of its split's row or column when the Focus opens, a whole number from 1 to 100 (see `displaySizes`). */
  size?: number;
}
/** Children laid out along one axis: `horizontal` places them left to right, `vertical` top to bottom. */
export interface FocusTreeSplit<Tab> {
  kind: 'split';
  id: string;
  orientation: FocusOrientation;
  children: FocusTreeNode<Tab>[];
  /** The share of the parent split's row or column when the Focus opens, as on a pane. */
  size?: number;
}
export type FocusTreeNode<Tab> = FocusTreePane<Tab> | FocusTreeSplit<Tab>;
export interface FocusTreeLayout<Tab> {
  root: FocusTreeNode<Tab>;
}
/** The tab type of a layout type. */
export type FocusTabOf<T> = T extends FocusTreeLayout<infer Tab> ? Tab : never;

export class FocusError extends Error {
  constructor(public readonly code: 'tab-limit' | 'focus-limit' | 'duplicate-name' | 'unknown-focus' | 'invalid-pane' | 'pane-limit' | 'depth-limit', message: string) {
    super(message);
  }
}

const nodeId = z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/);
const nodeSize = z.number().int().min(1).max(100).optional();

/** Whether a raw layout nests deeper than a valid one can, found without recursion so a hostile file cannot exhaust the stack of the schema that follows. */
function nestedTooDeep(root: unknown): boolean {
  const stack: [unknown, number][] = [[root, 1]];
  for (let item = stack.pop(); item; item = stack.pop()) {
    const [node, level] = item;
    const children = (node as { children?: unknown; } | null)?.children;
    if (!Array.isArray(children)) continue;
    if (level > FOCUS_MAX_DEPTH + 1) return true;
    for (const child of children) stack.push([child, level + 1]);
  }
  return false;
}
/** Runs before a layout schema and stops the parse (an issue ends a `pipe`) when the layout nests too deeply. */
const guardDepth = z.unknown().superRefine((value, context) => {
  if (nestedTooDeep((value as { root?: unknown; } | null)?.root)) context.addIssue({ code: 'custom', message: 'Focus layout is nested too deeply' });
});

export function focusLayoutDepth<Tab>(node: FocusTreeNode<Tab>): number {
  return node.kind === 'pane' ? 0 : 1 + Math.max(...node.children.map(focusLayoutDepth));
}

/** Whether any node of the layout carries a size. */
export function focusHasSize<Tab>(root: FocusTreeNode<Tab>): boolean {
  const stack = [root];
  for (let node = stack.pop(); node; node = stack.pop()) {
    if (node.size !== undefined) return true;
    if (node.kind === 'split') stack.push(...node.children);
  }
  return false;
}

function unsized<Tab>(node: FocusTreeNode<Tab>): FocusTreeNode<Tab> {
  if (node.size === undefined) return node;
  const { size: _size, ...rest } = node;
  return rest as FocusTreeNode<Tab>;
}

/** Panes in depth-first order: left to right, top to bottom. This is the order wherever panes are numbered or cycled. */
export function focusPanes<Tab>(layout: FocusTreeLayout<Tab>): FocusTreePane<Tab>[] {
  const panes: FocusTreePane<Tab>[] = [];
  const visit = (node: FocusTreeNode<Tab>) => {
    if (node.kind === 'pane') panes.push(node);
    else node.children.forEach(visit);
  };
  visit(layout.root);
  return panes;
}
export function findFocusPane<Tab>(layout: FocusTreeLayout<Tab>, pane: string): FocusTreePane<Tab> | undefined {
  return focusPanes(layout).find(candidate => candidate.id === pane);
}
/** The position of `pane` in pane order, or -1. */
export function focusPaneIndex<Tab>(layout: FocusTreeLayout<Tab>, pane: string): number {
  return focusPanes(layout).findIndex(candidate => candidate.id === pane);
}
export function focusTabCount<Tab>(layout: FocusTreeLayout<Tab>): number {
  return focusPanes(layout).reduce((total, pane) => total + pane.tabs.length, 0);
}

/** Replaces the panes `change` returns a new node for; untouched subtrees keep their references. */
function mapPanes<Tab>(node: FocusTreeNode<Tab>, change: (pane: FocusTreePane<Tab>) => FocusTreePane<Tab>): FocusTreeNode<Tab> {
  if (node.kind === 'pane') return change(node);
  const children = node.children.map(child => mapPanes(child, change));
  return children.every((child, index) => child === node.children[index]) ? node : { ...node, children };
}
function requirePane<Tab>(layout: FocusTreeLayout<Tab>, pane: string): FocusTreePane<Tab> {
  const found = findFocusPane(layout, pane);
  if (!found) throw new FocusError('invalid-pane', 'Pane does not exist');
  return found;
}
function withTabs<Tab, T extends FocusTreeLayout<Tab>>(layout: T, pane: string, tabs: Tab[]): T {
  return { ...layout, root: mapPanes(layout.root, current => current.id === pane ? { ...current, tabs } : current) };
}

/** The id for a new node of `layout`: `prefix` and the smallest number not used by any pane or split, such as `p3` or `s2`. */
export function nextFocusId<Tab>(layout: FocusTreeLayout<Tab>, prefix: 'p' | 's'): string {
  const used = new Set<string>();
  const visit = (node: FocusTreeNode<Tab>) => {
    used.add(node.id);
    if (node.kind === 'split') node.children.forEach(visit);
  };
  visit(layout.root);
  let number = 1;
  while (used.has(`${prefix}${number}`)) number++;
  return `${prefix}${number}`;
}

/** Each pane with only the tabs `exists` keeps; panes stay, even emptied. Same reference when nothing is dropped. */
export function pruneFocus<T extends FocusTreeLayout<unknown>>(layout: T, exists: (tab: FocusTabOf<T>) => boolean): T {
  const root = mapPanes(layout.root as FocusTreeNode<FocusTabOf<T>>, pane => {
    const tabs = pane.tabs.filter(exists);
    return tabs.length === pane.tabs.length ? pane : { ...pane, tabs };
  });
  return root === layout.root ? layout : { ...layout, root };
}

/** Each tab replaced by what `change` returns for it; panes stay. Same reference when every tab comes back unchanged. */
export function mapFocusTabs<T extends FocusTreeLayout<unknown>>(layout: T, change: (tab: FocusTabOf<T>) => FocusTabOf<T>): T {
  const root = mapPanes(layout.root as FocusTreeNode<FocusTabOf<T>>, pane => {
    const tabs = pane.tabs.map(change);
    return tabs.every((tab, index) => tab === pane.tabs[index]) ? pane : { ...pane, tabs };
  });
  return root === layout.root ? layout : { ...layout, root };
}

export type FocusEdge = 'left' | 'right' | 'top' | 'bottom';
export const edgeOrientation = (edge: FocusEdge): FocusOrientation => edge === 'left' || edge === 'right' ? 'horizontal' : 'vertical';

/**
 * The schema and the tab-keyed operations of a Focus tree whose tabs `tabSchema` reads. `keyOf` tells tabs apart: a
 * pane holds a key once, and the same key may sit in several panes.
 */
export function focusTree<Tab>(tabSchema: z.ZodType<Tab, z.ZodTypeDef, unknown>, keyOf: (tab: Tab) => string) {
  type Node = FocusTreeNode<Tab>;
  type Pane = FocusTreePane<Tab>;
  type Layout = FocusTreeLayout<Tab>;

  const PaneNodeSchema = z.object({ kind: z.literal('pane'), id: nodeId, tabs: z.array(tabSchema), size: nodeSize }).strict();
  const SplitNodeSchema = z.object({ kind: z.literal('split'), id: nodeId, size: nodeSize, orientation: z.enum(['horizontal', 'vertical']), children: z.array(z.lazy((): z.ZodType<Node, z.ZodTypeDef, unknown> => NodeSchema)).min(1) }).strict();
  const NodeSchema: z.ZodType<Node, z.ZodTypeDef, unknown> = z.discriminatedUnion('kind', [PaneNodeSchema, SplitNodeSchema]) as z.ZodType<Node, z.ZodTypeDef, unknown>;

  /** A tab may sit in several panes at once; within one pane a tab key is unique. Drops a later duplicate, keeping the first. */
  function normalizeNode(node: Node): Node {
    if (node.kind === 'pane') {
      const seen = new Set<string>();
      const tabs = node.tabs.filter(tab => {
        const key = keyOf(tab);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      return tabs.length === node.tabs.length ? node : { ...node, tabs };
    }
    const normalized = node.children.map(normalizeNode);
    const flattened = normalized.some(child => child.kind === 'split' && child.orientation === node.orientation);
    const merged = normalized.flatMap(child => child.kind === 'split' && child.orientation === node.orientation ? child.children : [child]);
    // Sizes are shares of one split: they stay only while every child has one and no child was merged in, else the children share equally.
    const keepSizes = !flattened && merged.every(child => child.size !== undefined);
    const children = keepSizes ? merged : merged.map(unsized);
    if (children.length === 1) return node.size === undefined ? unsized(children[0]) : { ...children[0], size: node.size };
    return children.length === node.children.length && children.every((child, index) => child === node.children[index]) ? node : { ...node, children };
  }

  /**
   * The canonical form of a layout: a split with one child is replaced by it, a split inside a split of the same orientation is
   * flattened into it, and a duplicate tab within a pane is dropped. Same reference when nothing changes.
   */
  function normalizeFocus<T extends Layout>(layout: T): T {
    const root = normalizeNode(layout.root);
    return root === layout.root ? layout : { ...layout, root };
  }

  /** Shared by every layout schema. Runs after `normalizeFocus`, so tab keys are already unique per pane. */
  function checkFocusLayout(layout: Layout, context: z.RefinementCtx): void {
    const ids = new Set<string>();
    let panes = 0, tabs = 0;
    const stack = [layout.root];
    for (let node = stack.pop(); node; node = stack.pop()) {
      if (ids.has(node.id)) context.addIssue({ code: 'custom', message: 'Duplicate Focus node id' });
      ids.add(node.id);
      if (node.kind === 'pane') {
        panes++;
        tabs += node.tabs.length;
      } else stack.push(...node.children);
    }
    if (panes > FOCUS_MAX_PANES) context.addIssue({ code: 'custom', message: 'Focus layout has too many panes' });
    if (focusLayoutDepth(layout.root) > FOCUS_MAX_DEPTH) context.addIssue({ code: 'custom', message: 'Focus layout is nested too deeply' });
    if (tabs > FOCUS_MAX_TABS) context.addIssue({ code: 'custom', message: 'Focus layout has too many tabs' });
  }

  /** A layout with `fields` beside its `root`: depth guarded before parsing, normalized, then checked against the limits. */
  function layoutSchema(fields: z.ZodRawShape): z.ZodType<Layout, z.ZodTypeDef, unknown> {
    const object = z.object({ ...fields, root: NodeSchema }).strict() as unknown as z.ZodType<Layout, z.ZodTypeDef, unknown>;
    return guardDepth.pipe(object.transform(layout => normalizeFocus(layout)).superRefine(checkFocusLayout));
  }

  /** First pane (in pane order) holding `key`, for UI heuristics that only need to know whether a tab exists somewhere — never for deciding where to place or remove one. */
  function findFocusTab(layout: Layout, key: string): { pane: string; index: number; } | undefined {
    for (const pane of focusPanes(layout)) {
      const index = pane.tabs.findIndex(tab => keyOf(tab) === key);
      if (index !== -1) return { pane: pane.id, index };
    }
    return undefined;
  }
  /** `key`'s index within `pane` specifically, or -1. Placement and removal are pane-scoped: a tab may sit in several panes at once. */
  function findFocusTabInPane(layout: Layout, pane: string, key: string): number {
    return findFocusPane(layout, pane)?.tabs.findIndex(tab => keyOf(tab) === key) ?? -1;
  }

  /** Places `tab` in `pane` only: a tab already open in another pane is untouched there, so the same note may end up open in several panes. Already in `pane`, it moves to `index` instead of duplicating. */
  function placeTab<T extends Layout>(layout: T, tab: Tab, pane: string, index?: number): T {
    const target = [...requirePane(layout, pane).tabs];
    const key = keyOf(tab);
    const existingIndex = target.findIndex(current => keyOf(current) === key);
    if (existingIndex === -1 && focusTabCount(layout) >= FOCUS_MAX_TABS) throw new FocusError('tab-limit', 'Focus layout has too many tabs');
    if (existingIndex !== -1) target.splice(existingIndex, 1);
    const at = index === undefined ? target.length : Math.max(0, Math.min(index, target.length));
    target.splice(at, 0, tab);
    return withTabs(layout, pane, target);
  }

  /** Places several tabs in `pane` in one pass (one mutation instead of one per tab): each is placed only if `pane` does not already hold it. */
  function placeTabs<T extends Layout>(layout: T, tabs: Tab[], pane: string): { layout: T; added: number; skipped: number; } {
    const target = [...requirePane(layout, pane).tabs];
    const held = new Set(target.map(keyOf));
    let total = focusTabCount(layout), added = 0, skipped = 0;
    for (const tab of tabs) {
      const key = keyOf(tab);
      if (held.has(key) || total >= FOCUS_MAX_TABS) {
        skipped++;
        continue;
      }
      target.push(tab);
      held.add(key);
      total++;
      added++;
    }
    return { layout: withTabs(layout, pane, target), added, skipped };
  }

  /** `pane` and its tabs removed from the tree; a split left with one child is replaced by it. The only pane of a layout becomes empty instead. */
  function withoutPane<T extends Layout>(layout: T, pane: string): T {
    const remove = (node: Node): Node | undefined => {
      if (node.kind === 'pane') return node.id === pane ? undefined : node;
      const children = node.children.flatMap(child => remove(child) ?? []);
      if (children.length === node.children.length && children.every((child, index) => child === node.children[index])) return node;
      return children.length > 0 ? { ...node, children } : undefined;
    };
    const root = remove(layout.root);
    return normalizeFocus(root ? { ...layout, root } : { ...layout, root: { kind: 'pane', id: pane, tabs: [] } });
  }

  /** Removes `key` from `fromPane`, then places it in `toPane` (a no-op move when they're the same pane and the tab is already there). A source pane left empty is removed. Used for an explicit cross-pane move; `placeTab` alone never removes a tab from another pane. */
  function moveTab<T extends Layout>(layout: T, fromPane: string, toPane: string, key: string, index?: number): T {
    const source = requirePane(layout, fromPane);
    const removeIndex = source.tabs.findIndex(tab => keyOf(tab) === key);
    if (removeIndex === -1) throw new FocusError('invalid-pane', 'Tab is not in the source pane');
    const emptied = fromPane !== toPane && source.tabs.length === 1;
    const withoutSource = fromPane === toPane ? layout : withTabs(layout, fromPane, source.tabs.filter((_, i) => i !== removeIndex));
    const placed = placeTab(withoutSource, source.tabs[removeIndex], toPane, index);
    return emptied ? withoutPane(placed, fromPane) : placed;
  }

  /** Removes `key` from `pane`. A pane left empty is removed too, unless it is the only pane. */
  function closeTab<T extends Layout>(layout: T, pane: string, key: string): T {
    const current = findFocusPane(layout, pane);
    const index = current?.tabs.findIndex(tab => keyOf(tab) === key) ?? -1;
    if (!current || index === -1) return layout;
    const closed = withTabs(layout, pane, current.tabs.filter((_, i) => i !== index));
    return current.tabs.length === 1 && layout.root.kind === 'split' ? withoutPane(closed, pane) : closed;
  }

  /** Removes `pane` with its tabs, for an empty pane (D4). The only pane of a layout is emptied instead. */
  function closePane<T extends Layout>(layout: T, pane: string): T {
    requirePane(layout, pane);
    return withoutPane(layout, pane);
  }

  /**
   * Opens a new pane holding `tab` on the `edge` side of `pane`. Beside a pane whose parent splits along the edge's axis the new pane joins that split;
   * otherwise the pane is wrapped in a split of its own. Throws `pane-limit`, `depth-limit` or `tab-limit` instead of building a layout over a limit.
   */
  function splitPane<T extends Layout>(layout: T, pane: string, edge: FocusEdge, tab: Tab): { layout: T; pane: string; } {
    requirePane(layout, pane);
    if (focusPanes(layout).length >= FOCUS_MAX_PANES) throw new FocusError('pane-limit', 'Focus layout has too many panes');
    if (focusTabCount(layout) >= FOCUS_MAX_TABS) throw new FocusError('tab-limit', 'Focus layout has too many tabs');
    const created = nextFocusId(layout, 'p'), wrapper = nextFocusId(layout, 's');
    const orientation = edgeOrientation(edge), first = edge === 'left' || edge === 'top';
    const fresh: Pane = { kind: 'pane', id: created, tabs: [tab] };
    const insert = (node: Node): Node => {
      if (node.kind === 'pane') {
        return node.id === pane ? { kind: 'split', id: wrapper, orientation, children: first ? [fresh, node] : [node, fresh] } : node;
      }
      const index = node.children.findIndex(child => child.id === pane);
      if (index !== -1 && node.orientation === orientation) {
        const children = [...node.children];
        children.splice(first ? index : index + 1, 0, fresh);
        return { ...node, children };
      }
      return { ...node, children: node.children.map(insert) };
    };
    const next = normalizeFocus({ ...layout, root: insert(layout.root) });
    if (focusLayoutDepth(next.root) > FOCUS_MAX_DEPTH) throw new FocusError('depth-limit', 'Focus layout is nested too deeply');
    return { layout: next, pane: created };
  }

  /** Moves the tab `key` of `from` into a new pane on the `edge` side of `target`. A source pane left empty is removed first, which can free the room the new pane needs. A no-op when `from` is `target` and holds only that tab. */
  function moveTabToSplit<T extends Layout>(layout: T, from: string, key: string, target: string, edge: FocusEdge): { layout: T; pane: string; } {
    const source = requirePane(layout, from);
    requirePane(layout, target);
    const tab = source.tabs.find(candidate => keyOf(candidate) === key);
    if (!tab) throw new FocusError('invalid-pane', 'Tab is not in the source pane');
    if (from === target && source.tabs.length === 1) return { layout, pane: from };
    const removed = withTabs(layout, from, source.tabs.filter(candidate => candidate !== tab));
    return splitPane(source.tabs.length === 1 ? withoutPane(removed, from) : removed, target, edge, tab);
  }

  /** Folds every pane's tabs, in pane order and without duplicates, into one pane that keeps the first pane's id. */
  function mergePanes<T extends Layout>(layout: T): T {
    if (layout.root.kind === 'pane') return layout;
    const panes = focusPanes(layout), seen = new Set<string>();
    const tabs = panes.flatMap(pane => pane.tabs).filter(tab => !seen.has(keyOf(tab)) && seen.add(keyOf(tab)));
    return { ...layout, root: { kind: 'pane', id: panes[0].id, tabs } };
  }

  return { NodeSchema, layoutSchema, normalizeFocus, checkFocusLayout, findFocusTab, findFocusTabInPane, placeTab, placeTabs, moveTab, closeTab, closePane, splitPane, moveTabToSplit, mergePanes };
}

/** A pane of what the screen shows: the stored panes it stands for, in pane order. */
export interface DisplayLeaf {
  kind: 'pane';
  /** The first stored pane's id. */
  id: string;
  panes: string[];
  size?: number;
}
export interface DisplaySplit {
  kind: 'split';
  id: string;
  orientation: FocusOrientation;
  children: DisplayNode[];
  size?: number;
}
export type DisplayNode = DisplayLeaf | DisplaySplit;
/** What the screen shows at a capacity: the layout, and the stored panes behind each displayed pane in display order. */
export interface FocusDisplay {
  root: DisplayNode;
  groups: string[][];
}

const leafOf = <Tab>(panes: FocusTreePane<Tab>[]): DisplayLeaf => ({ kind: 'pane', id: panes[0].id, panes: panes.map(pane => pane.id) });
function displayOf<Tab>(node: FocusTreeNode<Tab>): DisplayNode {
  const size = node.size === undefined ? {} : { size: node.size };
  return node.kind === 'pane' ? { ...leafOf([node]), ...size } : { kind: 'split', id: node.id, orientation: node.orientation, children: node.children.map(displayOf), ...size };
}

/** The percentage of each child of a displayed split when it opens, from the sizes the Focus gives them; undefined when they are not all sized, so the children share equally. */
export function displaySizes(split: { children: readonly { id: string; size?: number; }[]; }): Record<string, number> | undefined {
  if (split.children.some(child => child.size === undefined)) return undefined;
  const total = split.children.reduce((sum, child) => sum + child.size!, 0);
  return Object.fromEntries(split.children.map(child => [child.id, child.size! * 100 / total]));
}

/**
 * Narrow-screen display: with room for every pane (`'all'`) the stored tree; on a phone (1) one pane holding every tab; on a tablet (2) the root split's first
 * child as one pane and everything else as the other, along the root's orientation.
 */
export function displayFocus<Tab>(layout: FocusTreeLayout<Tab>, capacity: 1 | 2 | 'all'): FocusDisplay {
  const panes = focusPanes(layout);
  const display = (root: DisplayNode): FocusDisplay => ({ root, groups: displayPanes(root) });
  if (capacity === 'all' || panes.length <= capacity) return display(displayOf(layout.root));
  if (capacity === 1 || layout.root.kind === 'pane') return display(leafOf(panes));
  const first = focusPanes({ root: layout.root.children[0] });
  return display({ kind: 'split', id: 'display-2', orientation: layout.root.orientation, children: [leafOf(first), leafOf(panes.slice(first.length))] });
}
function displayPanes(node: DisplayNode): string[][] {
  return node.kind === 'pane' ? [node.panes] : node.children.flatMap(displayPanes);
}
