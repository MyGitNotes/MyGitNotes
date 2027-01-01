Status: approved (the owner chose the design on 2026-12-01)
Proposed at: 2026-12-01
Approved at: 2026-12-01
Implemented: slices 1 and 2 (0.60.0)
Design: the code at `52a96454` (0.59.0).
Approved from: the owner's answers of 2026-12-01 under [Owner decisions](#owner-decisions).
Superseded in part on 2026-12-24 (0.66.0): the owner chose 「改成兩階切換」 for the column. The open compilation no longer unfolds in place or moves to the top of the list; the column switches between the list and the open compilation's contents, as the Notes page's sidebar does, and remembers its stage and collapse. The header's button and ⌘\ replace the column's own fold button. The overview, 新增合輯 in the column and the last compilation stand.
Superseded in part on 2027-01-02: the column lists every notebook, and the header no longer switches notebooks on this page. See [Switching notebooks from the column](#switching-notebooks-from-the-column).

# The 合輯 column

The 合輯 page picks a compilation the way the Notes page picks a notebook: a left column lists every compilation of the notebook, one click to switch, and the open compilation unfolds in its place into its contents. The page remembers, per notebook on this device, which compilation was open, and the top bar's 合輯 returns to it.

This replaces 0.56.0's choice, which carried the 白板 page's tiles over as the only way in and put a ← 合輯 button and a title menu ▾ in the contents column to get back out or across. That choice was inherited, never weighed against the Notes page's column.

## Owner decisions

1. 「合輯的選擇器為什麼不用沿用筆記那邊的 left pane 模式就好？」 Chosen: a left column, the open compilation unfolding in place into its contents (over a second column for the contents beside a compilations column).
2. 「而且上次瀏覽的合輯，也可以記住吧？」 Yes.
3. The tiles stay as the overview shown when no compilation is open (over removing them).
4. 「新增合輯 的按鈕也一起放在 left pane，讓那邊操作簡單一些」.

## Words

- **合輯欄 (compilation column)**: the 合輯 page's left column: the compilation search, the display filter and 新增合輯 ▾ at its top, then one row per compilation, then the 大綱 group. Replaces 目錄欄 as the column's name; the open compilation's contents are now part of it. `docs/CONTEXT.md` 目錄欄 is rewritten as 合輯欄, keeping 目錄 for the unfolded contents.
- **Overview (總覽)**: the tiles, shown in the display area when no compilation is open.
- **Last compilation (上次的合輯)**: per workspace and notebook, on this device, the compilation the 合輯 page showed last, or none.

## Behaviour

**The column (desktop, over 1160 px).** Shown on the 合輯 page whether or not a compilation is open.

```
┌ 合輯欄 ─────────────────────┬ display area ───────────────────────┬ note panel ┐
│ [搜尋合輯] [全部▾] [新增合輯▾] ⇤ │ header: title · [書本 ▾] ⋯ ✕          │            │
│ 📖 類屬立基與同一性      ▾      │                                     │            │
│    [搜尋目錄]                  │  book / board / 卡片盒                │            │
│    chips · status sort ＋ ⋯   │                                     │            │
│    第一章 …                    │                                     │            │
│ ▦ 研討會白板                    │                                     │            │
│ ▤ 卡片盒                        │                                     │            │
│ 大綱                            │                                     │            │
│ ☰ 論文大綱                      │                                     │            │
└───────────────────────────────┴─────────────────────────────────────┴────────────┘
```

- **Top.** The compilation search (title and description, for this visit), the display filter (全部・書本・白板・卡片盒, the address's `show=`), and 新增合輯 ▾ (書本, 白板, 卡片盒; absent in a read-only notebook), then the fold toggle. The search and the filter narrow both the column's rows and the overview's tiles. The open compilation's row stays shown whatever they narrow.
- **Rows.** One per compilation in the overview's order (newest edit first): its display icon and title, named in full by a tooltip with its description. A click flushes the note panel's editors, then opens that compilation as a history entry, as a tile does. A second group, headed 大綱, lists the outlines (`ListTree` icon), which open as read-only books.
- **The open compilation** unfolds in its place (`NavTreeRow` with `hasChildren`, `aria-current`): under its row, the contents search and whatever the display puts in the column today (card composer, a dynamic compilation's chips, the list controls, the rows). Its chevron hides and shows the contents without closing the compilation; the page keeps that per visit. Everything 0.56.0–0.59.0 put in the contents column keeps working unchanged there: jump to an item, drag and Alt+arrow reorder, 新增章, 加入筆記, 從合輯移除, 新增卡片 with the composer, 接續這張卡, 編輯篩選, the read-only outline book.
- **Removed:** the contents column's ← 合輯 button and its title menu ▾ (`compilations.switch`), and the overview header's controls on desktop (they are at the column's top). The display header's ✕ stays: it closes the compilation, showing the overview.
- **Scrolling.** The column scrolls as one, as the notebooks column does; opening a compilation scrolls its row into view.
- **Folded.** As today: the column folds to the left edge with a dot per row of the open compilation (`FoldedBookDots`) and the unfold toggle. With no compilation open, folded is the toggle alone.

**Tablet (phone width to 1160 px).** The column is the drawer it is today, now holding the whole column (top, compilation rows, the open one's contents), opened from the display header's 目錄 button. With no compilation open, the overview keeps its own header (search, filter, 新增合輯) and no drawer is offered. A click on a compilation row in the drawer closes the drawer.

**Phone.** Unchanged: no column; the overview with its header; an open compilation fills the screen with its own drawers.

**Overview.** With no compilation open, the display area shows the tiles as today (title, description, counts, last edit, the 大綱 group), narrowed by the column's search and filter on desktop. 「沒有合輯」 and 「找不到」 read as today.

**Last compilation.**

- Kept in this browser per workspace and notebook (`localStorage`, in the manner of `lib/last-notebook.ts`): the open compilation's repository path and the address's `display=`, or none. Written whenever the 合輯 page settles on a compilation or on the overview (a ✕ forgets it, so the next visit shows the overview). It is a view preference of this device: no file, no commit.
- Read where the app enters the 合輯 page without naming a compilation: the top bar's 合輯 (and the phone bar's), the palette's 前往合輯 if any, and switching notebook while on the 合輯 page. Each goes to `compilationsRoute(notebook, last.path, { display: last.display })` when the notebook's compilations or outlines still list that path, else to the overview. An address that names no compilation (`/compilations?notebook=x`, a link, Back) shows the overview and is never redirected, so Back and ✕ stay predictable.
- A compilation that is gone (deleted, moved, converted to Focus) is forgotten once the list is read without it.

**Addresses and history.** Unchanged: `compilation=`, `display=`, `note=`, `card=`, `show=`. A column row pushes a history entry; ✕ pushes the overview; the remembered entry is a push like the top bar today.

## Switching notebooks from the column

The owner, on 2027-01-02: the page's notebook selector sat in the header, against the convention the Notes page set.

- The column's first stage keeps the search, the display filter and 新增合輯 on top. Under them it lists every notebook as the Notes sidebar does: rows, marks, repository headings where there are several, unavailable wording, tooltips, disabled while switching. No counts.
- The open notebook unfolds in its place into its compilations and its 大綱 group, and folds as the Notes page's folders do. Its own row shows the overview. The search and the filter narrow its compilations only.
- Choosing another notebook saves the editors, asks about a card being written, and opens that notebook's last compilation or overview with the column at its first stage.
- The drawer of an open compilation holds the same stage. The overview on a tablet or a phone, which has neither, holds the phone Notes list's notebook switcher in its head.
- A notebook whose repository is unavailable shows its notice beside the column (or under the head switcher).
- The header shows no notebook switcher on 合輯.

## Slices

One release (0.60.0), one branch `feat/compilation-column`, refactor and feature in separate commits.

### 1. The 合輯欄

- **Files:** `components/compilations/ContentsColumn.tsx` becomes `CompilationColumn.tsx` (the top, the rows, the 大綱 group, the open compilation's contents target, fold and drawer); `CompilationsPage.tsx` (the column on the list view too, the overview without its header on desktop, `switchTo` from rows, no ← 合輯); `CompilationTiles.tsx` (its header's search, filter and 新增合輯 lifted so the column and the overview share them; the header shown only where there is no column); `compilations.css`; i18n (`compilations.switch`, `compilations.toList` removed if unused; new labels for the column); `docs/CONTEXT.md` (目錄欄 → 合輯欄), `docs/agent/architecture/index.md` and `docs/agent/product/index.md` where they describe the contents column.
- **Fails without:** `CompilationsPage.test.tsx` and the renamed `CompilationColumn.test.tsx`: the column lists every compilation and the outlines under 大綱 on the list view and the open view; a row opens its compilation (history push, editors flushed first); the open row is `aria-current` and holds the contents (search, controls, rows) and its chevron hides them; the search and the filter narrow rows and tiles alike and keep the open row; 新增合輯 ▾ in the column creates and opens a book, board or 卡片盒, and is absent in a read-only notebook; no ← 合輯 and no title menu; ✕ shows the overview; below 1160 px the drawer holds the whole column and a row closes it; the folded column keeps its dots. Every existing contents-column test keeps passing against the new component.

### 2. Remembering the last compilation

- **Files:** new `lib/last-compilation.ts` (read, remember, forget; keyed by workspace and notebook); `CompilationsPage.tsx` (remember on settle, forget on the overview and when the listed compilations lack it); `app/useWorkspaceNavigation.ts` (`setActiveTab('compilations')` and `setSelectedNotebookId` on the 合輯 page go to the remembered one); the phone bar's 合輯.
- **Fails without:** `lib/last-compilation.test.ts`: per workspace and notebook; storage errors ignored. Page or navigation tests: the top bar's 合輯 reopens the compilation open when the page was left, with its `display=`; after ✕ it shows the overview; switching notebook on the 合輯 page opens that notebook's last compilation; a remembered path the notebook no longer lists shows the overview and is forgotten; `/compilations?notebook=x` typed or reached by Back shows the overview.

## Out of scope

The Notes page; the phone layout; the board's 筆記庫 drawer; any file format.
