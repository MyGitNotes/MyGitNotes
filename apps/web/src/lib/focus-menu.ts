import { focusTabCount } from '@mygitnotes/core/focus-page';
import { CURRENT_FOCUS } from './focus-view.js';
import type { NamedFocusEntry } from './named-focus-host.js';

/** Above this many named Focuses (old ones counted), the Focus menu offers a search field. */
export const FOCUS_MENU_SEARCH_ABOVE = 10;

/** A Focus the menu lists besides the default one. */
export interface FocusMenuEntry {
  id: string;
  name: string;
  /** How many tabs it holds. */
  tabs: number;
  readOnly: boolean;
}

/** 轉換舊的具名 Focus（N）: the repository's old named Focuses, converted in one click. */
export interface OldFocusOffer {
  count: number;
  onConvert: () => void;
}

/** What the Focus menu offers for the Focus shown: each action, or nothing where it is not offered. */
export interface FocusMenuActions {
  /** 命名…: the default Focus, where the notebook may be written. */
  name: boolean;
  /** 重新命名 and 刪除: a named Focus file that may be written. */
  rename?: { id: string; name: string; };
  /** 關閉: a named Focus, old ones too. */
  close: boolean;
  /** 清除: a Focus that may be written; immediate on the default Focus, asked first on a named one. */
  clear: boolean;
  /** 轉成合輯…: the default Focus where 命名 is offered, a named Focus file that may be written. */
  convert: boolean;
}

/** The Focus menu: the notebook's named Focuses, then the old file's (read-only, under their own heading), both narrowed by the search, and its actions. */
export interface FocusMenuModel {
  named: FocusMenuEntry[];
  legacy: FocusMenuEntry[];
  /** Whether there are enough named Focuses for a search field. */
  searchable: boolean;
  actions: FocusMenuActions;
}

/** The parts of a notebook's Focus the menu reads. */
export interface FocusMenuSource {
  shown: string | null;
  focuses: readonly NamedFocusEntry[];
  canName: boolean;
  editable: boolean;
  editableFocus: (id: string) => boolean;
}

const entry = (focus: NamedFocusEntry): FocusMenuEntry => ({ id: focus.id, name: focus.name, tabs: focusTabCount(focus), readOnly: focus.readOnly });

/** The Focus menu of `focus`, its entries narrowed to the names holding `query` (any case); the shown Focus is always listed. */
export function focusMenu(focus: FocusMenuSource, query = ''): FocusMenuModel {
  const searchable = focus.focuses.length > FOCUS_MENU_SEARCH_ABOVE;
  const needle = searchable ? query.trim().toLocaleLowerCase() : '';
  const kept = focus.focuses.filter(item => !needle || item.id === focus.shown || item.name.toLocaleLowerCase().includes(needle));
  const named = focus.shown && focus.shown !== CURRENT_FOCUS ? focus.focuses.find(item => item.id === focus.shown) : undefined;
  return { named: kept.filter(item => !item.legacy).map(entry), legacy: kept.filter(item => item.legacy).map(entry), searchable, actions: focusMenuActions(focus, named) };
}

function focusMenuActions(focus: FocusMenuSource, named: NamedFocusEntry | undefined): FocusMenuActions {
  const name = focus.shown === CURRENT_FOCUS && focus.canName;
  const rename = named && focus.editableFocus(named.id) ? { id: named.id, name: named.name } : undefined;
  return { name, ...(rename ? { rename } : {}), close: Boolean(named), clear: Boolean(focus.shown) && focus.editable, convert: name || Boolean(rename) };
}

/** 清除: the default Focus is cleared at once; a named one opens the confirmation first, since clearing writes its file. */
export function requestFocusClear(focus: { shown: string | null; clear: () => Promise<boolean>; }, confirm: () => void) {
  if (focus.shown === CURRENT_FOCUS) void focus.clear().catch(() => {});
  else if (focus.shown) confirm();
}
