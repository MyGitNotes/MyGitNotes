import { z } from 'zod';
import { NewerVersionError } from './newer-version-error.js';
import { KEY_SEPARATOR, NOTEBOOK_ID_MAX_LENGTH, NOTEBOOK_KEY_MAX_LENGTH } from './notebook-key.js';
import type { WorkspaceDocument } from './workspace-documents.js';
import { FOCUS_MAX_TABS, FocusError, focusHasSize as hasSize, type FocusOrientation, focusPanes, focusTree, type FocusTreeLayout, type FocusTreeNode, type FocusTreePane, type FocusTreeSplit, pruneFocus } from './focus-tree.js';

export { displayFocus, type DisplayLeaf, type DisplayNode, displaySizes, type DisplaySplit, edgeOrientation, findFocusPane, FOCUS_MAX_DEPTH, FOCUS_MAX_PANES, FOCUS_MAX_TABS, type FocusDisplay, type FocusEdge, FocusError, type FocusOrientation, focusPaneIndex, focusPanes, focusTabCount, nextFocusId, pruneFocus } from './focus-tree.js';

export const FOCUS_PAGE_FILE = '.github-notes-focus.yaml';
export const FOCUS_MAX_BYTES = 512 * 1024;
export const FOCUS_MAX_FOCUSES = 40;
/** The version the Focus file is read into; version 1 (a division and a flat list of panes) is migrated on read. */
const FOCUS_VERSION = 2;
/** The stored version of a Focus file in which a pane or split carries a `size`; an older build refuses it as newer than it knows. */
const FOCUS_SIZED_VERSION = 3;

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/);
/* eslint-disable no-control-regex -- Reject control characters in persisted paths, identifiers or filenames. */
const repoPath = z.string().min(1).max(2048).refine(value => !/[\\\x00-\x1f\x7f]/.test(value) && value.split('/').every(part => part !== '' && part !== '.' && part !== '..'), 'Invalid workspace path');
/* eslint-enable no-control-regex */
// A local id on disk, a notebook key on the wire.
const notebookId = z.string().min(1).max(NOTEBOOK_KEY_MAX_LENGTH);
const focusName = z.string().trim().min(1).max(100);

/** A tab names a note or a compilation by its repository-relative path. */
export const FocusTabSchema = z.discriminatedUnion('kind', [z.object({ kind: z.literal('note'), path: repoPath }).strict()]);
export type FocusTab = z.infer<typeof FocusTabSchema>;

export function focusTabKey(tab: FocusTab): string {
  return `note:${tab.path}`;
}

/** The Focus file's tree: its tabs name notes and compilations by path. */
export type FocusPaneNode = FocusTreePane<FocusTab>;
export type FocusSplitNode = FocusTreeSplit<FocusTab>;
export type FocusNode = FocusTreeNode<FocusTab>;
export type FocusLayout = FocusTreeLayout<FocusTab>;
export interface Focus extends FocusLayout {
  id: string;
  notebookId: string;
  name: string;
}
export interface FocusPage {
  version: 2;
  focuses: Focus[];
}

const noteTree = focusTree(FocusTabSchema, focusTabKey);
export const FocusNodeSchema = noteTree.NodeSchema;
export const { normalizeFocus, findFocusTab, findFocusTabInPane, placeTab, placeTabs, moveTab, closeTab, closePane, splitPane, moveTabToSplit, mergePanes } = noteTree;

export const FocusLayoutSchema = noteTree.layoutSchema({}) as z.ZodType<FocusLayout, z.ZodTypeDef, unknown>;
export const FocusSchema = noteTree.layoutSchema({ id, notebookId, name: focusName }) as z.ZodType<Focus, z.ZodTypeDef, unknown>;

/** Focus ids are unique and a Focus name is unique within its notebook; shared by every stored version. */
function checkFocusPage(page: { focuses: { id: string; notebookId: string; name: string; }[]; }, context: z.RefinementCtx): void {
  const ids = new Set<string>();
  const names = new Map<string, Set<string>>();
  for (const focus of page.focuses) {
    if (ids.has(focus.id)) context.addIssue({ code: 'custom', message: 'Duplicate Focus id' });
    ids.add(focus.id);
    const used = names.get(focus.notebookId) || new Set<string>();
    if (used.has(focus.name)) context.addIssue({ code: 'custom', message: 'Duplicate Focus name in notebook' });
    used.add(focus.name);
    names.set(focus.notebookId, used);
  }
}
export const FocusPageSchema = z.object({ version: z.literal(FOCUS_VERSION), focuses: z.array(FocusSchema).max(FOCUS_MAX_FOCUSES) }).strict().superRefine(checkFocusPage) as z.ZodType<FocusPage, z.ZodTypeDef, unknown>;

const hasSizedNode = (page: { focuses: FocusLayout[]; }): boolean => page.focuses.some(focus => hasSize(focus.root));
/** Version 2 as stored: sizes belong to version 3, so a version 2 file that carries one is invalid. */
const StoredPageSchema = FocusPageSchema.refine(page => !hasSizedNode(page), 'A Focus size needs version 3');
/** Version 3 as stored: the same page with sizes, kept in memory as version 2. */
const SizedPageSchema = z.object({ version: z.literal(FOCUS_SIZED_VERSION), focuses: z.array(FocusSchema).max(FOCUS_MAX_FOCUSES) }).strict().superRefine(checkFocusPage);
interface SizedFocusPage {
  version: 3;
  focuses: Focus[];
}

export const emptyFocusPage = (): FocusPage => ({ version: FOCUS_VERSION, focuses: [] });
export const emptyFocusLayout = (): FocusLayout => ({ root: { kind: 'pane', id: 'p1', tabs: [] } });

// ---- Divisions: the seven fixed arrangements of version 1, kept to read old files and to write them while every Focus is one.

export const FOCUS_DIVISIONS = ['single', 'columns-2', 'rows-2', 'major-left', 'major-top', 'columns-3', 'grid-2x2'] as const;
export type FocusDivision = typeof FOCUS_DIVISIONS[number];
const PANE_COUNTS: Record<FocusDivision, number> = { single: 1, 'columns-2': 2, 'rows-2': 2, 'major-left': 3, 'major-top': 3, 'columns-3': 3, 'grid-2x2': 4 };

/**
 * A division's tree, from its panes' tabs. Pane `i` is `p<i+1>`, the root split is named after the division and child split `j` of split `X` is `X-j`,
 * so reading a version 1 file always gives the same ids and a device keeps the splitter sizes it recorded under the old group names.
 */
export function legacyFocusTree(division: FocusDivision, panes: readonly (readonly FocusTab[])[]): FocusNode {
  const pane = (index: number): FocusPaneNode => ({ kind: 'pane', id: `p${index + 1}`, tabs: [...panes[index]] });
  const split = (splitId: string, orientation: FocusOrientation, children: FocusNode[]): FocusSplitNode => ({ kind: 'split', id: splitId, orientation, children });
  switch (division) {
    case 'single':
      return pane(0);
    case 'columns-2':
      return split(division, 'horizontal', [pane(0), pane(1)]);
    case 'rows-2':
      return split(division, 'vertical', [pane(0), pane(1)]);
    case 'columns-3':
      return split(division, 'horizontal', [pane(0), pane(1), pane(2)]);
    case 'major-left':
      return split(division, 'horizontal', [pane(0), split(`${division}-1`, 'vertical', [pane(1), pane(2)])]);
    case 'major-top':
      return split(division, 'vertical', [pane(0), split(`${division}-1`, 'horizontal', [pane(1), pane(2)])]);
    case 'grid-2x2':
      return split(division, 'vertical', [split(`${division}-0`, 'horizontal', [pane(0), pane(1)]), split(`${division}-1`, 'horizontal', [pane(2), pane(3)])]);
  }
}

/** The shape of a node without its tabs, to compare layouts structurally. */
function skeleton(node: FocusNode): string {
  return node.kind === 'pane' ? node.id : `${node.id}:${node.orientation}(${node.children.map(skeleton).join(',')})`;
}

/** The division whose tree (ids included) `layout` is, if any. A layout that is none can only be stored as version 2. */
export function legacyDivisionOf(layout: FocusLayout): FocusDivision | undefined {
  if (hasSize(layout.root)) return undefined;
  const panes = focusPanes(layout);
  const shape = skeleton(layout.root);
  return FOCUS_DIVISIONS.find(division => PANE_COUNTS[division] === panes.length && skeleton(legacyFocusTree(division, panes.map(pane => pane.tabs))) === shape);
}

const LegacyPaneSchema = z.object({ tabs: z.array(FocusTabSchema) }).strict();
const legacyFields = { division: z.enum(FOCUS_DIVISIONS), panes: z.array(LegacyPaneSchema) };
function checkLegacyLayout(layout: { division: FocusDivision; panes: { tabs: FocusTab[]; }[]; }, context: z.RefinementCtx): void {
  if (layout.panes.length !== PANE_COUNTS[layout.division]) context.addIssue({ code: 'custom', message: 'Focus pane count must match the division' });
  if (layout.panes.reduce((sum, pane) => sum + pane.tabs.length, 0) > FOCUS_MAX_TABS) context.addIssue({ code: 'custom', message: 'Focus layout has too many tabs' });
}
const LegacyLayoutSchema = z.object(legacyFields).strict().superRefine(checkLegacyLayout);
const LegacyFocusSchema = z.object({ id, notebookId, name: focusName, ...legacyFields }).strict().superRefine(checkLegacyLayout);
/** Version 1 of the Focus file, as stored. */
const LegacyFocusPageSchema = z.object({ version: z.literal(1), focuses: z.array(LegacyFocusSchema).max(FOCUS_MAX_FOCUSES) }).strict().superRefine(checkFocusPage);
type LegacyLayout = z.infer<typeof LegacyLayoutSchema>;
type LegacyFocusPage = z.infer<typeof LegacyFocusPageSchema>;

const legacyTree = (layout: LegacyLayout): FocusNode => legacyFocusTree(layout.division, layout.panes.map(pane => pane.tabs));

/** A layout as this device stored it: the tree, or a version 1 division with its panes (a scratch Focus kept before the tree). Throws when it is neither. */
export function readFocusLayout(value: unknown): FocusLayout {
  if (typeof value === 'object' && value !== null && 'division' in value) return FocusLayoutSchema.parse({ root: legacyTree(LegacyLayoutSchema.parse(value)) });
  return FocusLayoutSchema.parse(value);
}

interface LegacyLaneTab {
  kind?: unknown;
}

/** Lane tabs belong to a workspace not yet migrated to compilations (`pnpm migrate-workspace`); they are left out of a version 1 file, so the rest of Focus still opens and files can still move, instead of every read failing on them. */
function withoutLaneTabs<T>(value: T): T {
  const focuses = (value as { focuses?: unknown; } | null)?.focuses;
  if (!Array.isArray(focuses)) return value;
  return {
    ...value,
    focuses: focuses.map(focus => {
      const panes = (focus as { panes?: unknown; } | null)?.panes;
      if (!Array.isArray(panes)) return focus;
      return { ...focus, panes: panes.map(pane => Array.isArray((pane as { tabs?: unknown; } | null)?.tabs) ? { ...pane, tabs: (pane as { tabs: LegacyLaneTab[]; }).tabs.filter(tab => tab?.kind !== 'lane') } : pane) };
    }),
  };
}

/**
 * Reads a Focus file of any stored version into the tree. A version 1 file migrates deterministically (`legacyFocusTree`): reading it
 * twice gives the same page. A version newer than this build understands fails with a `NewerVersionError`.
 */
export function readFocusPage(value: unknown): FocusPage {
  const version = (value as { version?: unknown; } | null)?.version;
  if (typeof version === 'number' && version > FOCUS_SIZED_VERSION) throw new NewerVersionError('Focus');
  if (version === FOCUS_SIZED_VERSION) return { ...SizedPageSchema.parse(value), version: FOCUS_VERSION };
  if (version !== 1) return StoredPageSchema.parse(value) as FocusPage;
  const legacy = LegacyFocusPageSchema.parse(withoutLaneTabs(value));
  return FocusPageSchema.parse({ version: FOCUS_VERSION, focuses: legacy.focuses.map(({ division, panes, ...focus }) => ({ ...focus, root: legacyTree({ division, panes }) })) });
}

/**
 * What is stored for `page`. While every Focus is a division the file stays version 1, which a deployment that only knows version 1 still reads;
 * one Focus in another shape makes the whole file version 2, and one with a size makes it version 3.
 */
export function writeFocusPage(page: FocusPage): FocusPage | SizedFocusPage | LegacyFocusPage {
  if (hasSizedNode(page)) return { version: FOCUS_SIZED_VERSION, focuses: page.focuses };
  const divisions = page.focuses.map(legacyDivisionOf);
  if (!divisions.every((division): division is FocusDivision => division !== undefined)) return page;
  return { version: 1, focuses: page.focuses.map((focus, index) => ({ id: focus.id, notebookId: focus.notebookId, name: focus.name, division: divisions[index], panes: focusPanes(focus).map(pane => ({ tabs: pane.tabs })) })) };
}

/** Mutates `layout` in place, pointing each note tab at the path `move` gives it. Returns whether any note path changed. */
export function relocateFocusLayout(layout: FocusLayout, move: (path: string) => string): boolean {
  let changed = false;
  for (const pane of focusPanes(layout)) {
    for (const tab of pane.tabs) {
      const next = move(tab.path);
      if (next !== tab.path) {
        tab.path = next;
        changed = true;
      }
    }
  }
  return changed;
}

/** Mutates `page` in place, matching Screen relocation (see file-manager.ts). Returns whether any note path changed. */
export function relocateFocusPaths(page: FocusPage, notebookId: string, move: (path: string) => string): boolean {
  let changed = false;
  for (const focus of page.focuses) if (focus.notebookId === notebookId && relocateFocusLayout(focus, move)) changed = true;
  return changed;
}

export function notebookFocuses(page: FocusPage, notebookId: string): Focus[] {
  return page.focuses.filter(focus => focus.notebookId === notebookId);
}

export function nameFocus(page: FocusPage, layout: FocusLayout, notebookId: string, name: string): { page: FocusPage; focus: Focus; } {
  if (page.focuses.length >= FOCUS_MAX_FOCUSES) throw new FocusError('focus-limit', 'Too many Focus entries');
  const trimmed = name.trim();
  if (page.focuses.some(focus => focus.notebookId === notebookId && focus.name === trimmed)) throw new FocusError('duplicate-name', 'Focus name already used in this notebook');
  const focus = { id: globalThis.crypto.randomUUID(), notebookId, name: trimmed, root: layout.root };
  const next = FocusPageSchema.parse({ ...page, focuses: [...page.focuses, focus] });
  return { page: next, focus: next.focuses[next.focuses.length - 1] };
}

export function renameFocus(page: FocusPage, id: string, name: string): FocusPage {
  const focus = page.focuses.find(focus => focus.id === id);
  if (!focus) throw new FocusError('unknown-focus', 'Unknown Focus');
  const trimmed = name.trim();
  if (trimmed !== focus.name && page.focuses.some(other => other.notebookId === focus.notebookId && other.name === trimmed)) {
    throw new FocusError('duplicate-name', 'Focus name already used in this notebook');
  }
  return FocusPageSchema.parse({ ...page, focuses: page.focuses.map(f => f.id === id ? { ...f, name: trimmed } : f) });
}

export function updateFocus(page: FocusPage, id: string, change: (focus: Focus) => Focus): FocusPage {
  if (!page.focuses.some(focus => focus.id === id)) throw new FocusError('unknown-focus', 'Unknown Focus');
  return FocusPageSchema.parse({ ...page, focuses: page.focuses.map(focus => focus.id === id ? change(focus) : focus) });
}

export function removeFocus(page: FocusPage, id: string): FocusPage {
  if (!page.focuses.some(focus => focus.id === id)) return page;
  return { ...page, focuses: page.focuses.filter(focus => focus.id !== id) };
}

const within = (path: string, root: string) => path === root || path.startsWith(root + '/');

/** Tab content must belong to the Focus's notebook: a note or compilation by its notebook root. */
export function foreignFocusTab(tab: FocusTab, notebookId: string, notebooks: readonly { id: string; root: string; }[]): boolean {
  const owner = [...notebooks].sort((a, b) => b.root.length - a.root.length).find(notebook => within(tab.path, notebook.root));
  return owner?.id !== notebookId;
}

/**
 * Drops every tab that belongs to another notebook and reports whether any was dropped. `notebooks` are
 * those this document's repository serves; a Focus of any other notebook is kept unchanged.
 */
export function ownFocusPage(page: FocusPage, notebooks: readonly { id: string; root: string; }[]): { page: FocusPage; foreign: boolean; } {
  let foreign = false;
  const focuses = page.focuses.map(focus =>
    !notebooks.some(notebook => notebook.id === focus.notebookId) ? focus : pruneFocus(focus, tab => {
      const outside = foreignFocusTab(tab, focus.notebookId, notebooks);
      if (outside) foreign = true;
      return !outside;
    })
  );
  return foreign ? { page: { ...page, focuses }, foreign } : { page, foreign };
}

/** The Focus file as stored, in any version it is read from: every Focus names its notebook by local id. */
const FocusFileSchema = z.union([LegacyFocusPageSchema, StoredPageSchema, SizedPageSchema]).refine(page => page.focuses.every(focus => focus.notebookId.length <= NOTEBOOK_ID_MAX_LENGTH && !focus.notebookId.includes(KEY_SEPARATOR)), 'A stored Focus names its notebook by local id, never by key.');

export const FOCUS_DOCUMENT: WorkspaceDocument<FocusPage> = { file: FOCUS_PAGE_FILE, label: 'Focus', maxBytes: FOCUS_MAX_BYTES, scopes: ['focus', 'folders', 'files'], schema: FocusPageSchema, fileSchema: FocusFileSchema, empty: emptyFocusPage, read: readFocusPage, write: writeFocusPage, relocate: (page, notebook, move) => relocateFocusPaths(page, notebook.id, move), own: ownFocusPage, mapNotebookIds: (page, map) => ({ ...page, focuses: page.focuses.map(focus => ({ ...focus, notebookId: map(focus.notebookId) })) }) };
