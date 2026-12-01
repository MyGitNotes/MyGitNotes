Status: approved (two pages; the owner answered open questions 1–5 on 2026-11-30); release E's features approved 2026-11-30, its open questions E1–E3 answered with the defaults
Proposed at: 2026-11-29
Approved at: 2026-11-29
Revised at: 2026-11-30
Implemented: slices 1–5 and 13 (0.52.0, 0.53.0); 17 (0.55.2); 18–20 (0.56.0); 29–38 and 40 (0.57.0); 21–26 (0.58.0); 27–28 (0.59.0). Slice 39, the 整理收件匣 skill, waits for the knowledge base to run 0.57.0 or later locally.
Design: three decision rounds with the owner on 2026-11-29 (`/tmp/design-focus-compilation/design.md`, `design2.md`, and a third round answered in conversation); the code map of base `38ce4091` (0.50.0); for the revision, the owner's report and choices of 2026-11-30 and the code at `304d0a3a` (0.55.1).
Release E: the owner's 卡片盒筆記法 decisions of 2026-11-30 (decisions 12–18) on the research `/tmp/zettel/proposal.md`; files and symbols checked at `feat/cp-page` `fe81109d` (slices 17 and 18).
Approved from: the owner's statements under [Owner decisions](#owner-decisions). Round 2's "pages are views" model is superseded by round 3; round 3's "the Notes page is the one place that displays compilations" is superseded by decision 9 (two pages).

# Focus and compilations: one model, two pages

A compilation is a set of notes chosen by a filter: a **static** filter (the item list of a custom compilation) or a **dynamic** one (a query). Focus, 書本, 河道 and 白板 are four ways to **display** a compilation, and each compilation records its default display. The model stays one; the pages are two, because the owner expects them to behave differently (decision 9):

- **筆記 (the Notes page)** shows folders, filters and Focus. Its list column is always the notebook's notes: a folder pick always shows that folder's notes. The Focus it shows is the **default Focus** (unsaved, on this device) or a **named Focus**, which is a custom compilation whose default display is Focus.
- **合輯 (the compilation page)** shows every other compilation: its contents on the left, its display (書本, 河道 or 白板) on the right. It takes over the 白板 page; there is no separate 書本 page.

Since a compilation's default display decides which page lists it, changing between Focus and another display moves it to the other page. That is an explicit **轉換**, not a choice in the display Select (decision 11). A compilation can still sit in a Focus pane as a tab; there it counts as a nested level (decision 10).

The Focus display is still the reference for every other display: the book, lane and board use the Focus pane's components, header and note toolbar, and look like it.

## Words

- **Display (顯示方式)**: Focus, 書本 (book), 河道 (lane, in three card sizes) or 白板 (board). Replaces "arrangement (排列)" in the interface; the file field keeps its name `arrangement`.
- **Default display (預設顯示方式)**: the display a compilation opens in, stored as `arrangement` (and `size` for the lane). It also decides the page: `focus` lists it on the Notes page, anything else on the 合輯 page.
- **Default Focus (預設 Focus)**: the unsaved Focus of a notebook on this device, as today.
- **Named Focus (具名 Focus)**: a custom compilation whose `arrangement` is `focus`. It is listed in the Focus menu and shown only on the Notes page. It replaces the named Focuses of `.github-notes-focus.yaml`.
- **合輯頁 (the compilation page)**: the top page `/compilations`. It lists the notebook's compilations other than named Focuses and shows one of them.
- **Open compilation (打開的合輯)**: the compilation the 合輯 page shows; at most one.
- **Contents column (目錄欄)**: the 合輯 page's left column: the open compilation's chapters and items, or its member list, with the list controls of 0.53.0.
- **Display area (顯示區)**: the 合輯 page's right side, showing the open compilation in its display.
- **List column (清單欄)**: the Notes page's list column (today's 左側停靠欄 and the browse region). It always shows the notebook's notes as the folder and filters pick them, never a compilation's contents.
- **Note panel (筆記欄)**: the panel at the right of the 合輯 page's display that shows one note in the Focus pane's editor: today's 白板筆記欄, now also for the lane.
- **轉換 (convert)**: the action that changes a compilation between Focus and another display, and so moves it between the two pages. Not to be confused with 轉換舊的具名 Focus, the one-time conversion of `.github-notes-focus.yaml`.
- A *section* is still a board's 區塊 (whiteboard spec); a book's 節 is written *book section*.
- **卡片盒 (Cards)**: the interface name of the lane display since `dc281cce` (decision 14). This spec's 河道 is the same display; the code keeps `lane`, `show=lane` and `arrangement: lane`. *A compilation shown as 卡片盒* is what release E calls a box.
- **Card (卡片)**: a note made by 新增卡片, 快速卡片 or 接續這張卡 (release E). It is an ordinary note; only its name and folder differ ([Where a card is written](#where-a-card-is-written)). Not to be confused with a board's card (CONTEXT 卡片（白板）).
- **Inbox folder (收件匣資料夾)**: the folder of a notebook where cards go when nothing else names one.
- **放進合輯 (file)**: adding a note to a compilation. Filing never moves a note's file into a custom compilation; it adds an item (decision 12).

## Owner decisions

Verbatim, in order; a later statement wins where they differ.

1. 「現在合輯的五模式，根本應該擴充六模式，第六個就是 focus，然後 focus 直接改成合輯的一種，預設 focus 就是沒存檔的合輯。現在的 focus tab 有點像是把合輯目錄另外拉出那種感覺。其實我有點後悔當初把他們分開」
2. 「focus 只有 current 的存在電腦裡面吧？建立有名字的 focus 我認為就是建立合輯。基本上合輯就是 focus，focus mode 只是一種顯示方式，其實更像是 screen mode。就像白板是一種獨立的合輯顯示方式一樣，我覺得比較複雜的合輯顯示方式也可以額外拉出，檔案反而超級少用」
3. 「基本上所有 UI 都應該直接以 focus mode 為準（我調最久）出發，工程和結果上都是」
4. Round 1. The Focus pane layout goes into the compilation file: 「進入合輯檔案」. Old named Focuses (`.github-notes-focus.yaml`): 「第一次載入的時候建議使用者轉換，一鍵轉換。本地你幫我轉就好（其實搞不好根本沒 user，我自己轉好就好，這只是以防萬一）」. The Files page: 「收進設定吧」. The top pages: 「我想像的三個應該就是 筆記、（大綱、河道、書本 這三個如何統合？）、白板、設定。這樣 筆記 那邊就不需要再有兩個大綱、合輯按鈕（btw 現在在書本顯示下，有一個 bug 是我會直接卡死操作，回到一般目錄的唯一方式剩下我必須先切換上面的顯示，這其實不對，但隨著我們把合輯分頁拆出，應該就會乾淨）。河道模式很難用，可以考慮拿掉，或退化成只是一種顯示方式。」
5. Round 2, still valid. Outlines are read as books: an outline note stays a note, and it can open as a book whose contents are the outline's tree (several levels), whose linked notes become book sections in order and whose link-less items become headings. Notebooks follow the repository: the Focus display may open notes of any notebook of the same repository.
6. Round 3, the model: 「現在的 notes 頁面就是透過篩選器決定 list 的合輯，而合輯就是透過指定的動態或是靜態的 filter 所構成的 focus。他們都可以切換多 notes 的顯示方式，包括 focus、書本、河道、白板等。並且支持一階巢狀。可以記錄預設的合輯的顯示模式（預設 focus 也可以有記錄預設的顯示模式）。」 With the answers: (a) *superseded by 9:* the Notes page is the one place that displays any compilation with one display switch; the 白板 page (and a 書本 page if wanted) only lists compilations and opens one in that display. (b) 河道 stays as a simple display: cards in thumbnail, small or medium, no in-place editing, no insertion lines (「退化成只是一種顯示方式」). (c) One level of nesting: an item may be a compilation, which may not itself contain compilations; a nested compilation shows in its own default display. (d) Round 4: 「focus 只能是最上階（主要是我想不到 focus in focus 的介面會長怎樣，tab 顯示應該要是最上階）」; a nested compilation whose default display is Focus shows as a book (coordinator's call).
7. Also decided: the default Focus is kept on this device; naming it saves `<name>.compilation.yml`; device-only view state (active pane, shown tab, splitter ratios) is kept per compilation; Focus is the reference UI (book, board and lane reuse Focus components and look; `docs/CONTEXT.md` 合輯從 Focus 出發); the compilation header comes from the Focus pane header, with the display switch as a Select and the rarely used actions in ⋯; the shared note toolbar is the Focus pane's toolbar without the commit status; the Notes sidebar loses its 大綱 and 合輯 rows; the Files page goes under Settings; *superseded by 9:* the top pages are 筆記, an optional 書本 page, 白板 and 設定. Shipped in 0.54.0: a book reads one book section at a time (continuous) or one note per page (paged), and the agent edits the note being read.
8. Rollout: releases read first. Each release ships every edition in order (community `core` → knowledge-base-core → Pro → docs.moldplan), installed locally first for the owner to check.
9. 2026-11-30, after opening the book 類屬立基與同一性 in a Focus pane on 0.55.1: the list column showed 「類屬立基與同一性 › 目錄」 and folder clicks in the left tree never brought the folder's notes back. 「所以我之前才說要把合輯和筆記分開兩頁放，因為我預期行為就有差異」. His choice: 「分開：合輯有自己的一頁」: a 合輯 top page, left the compilation's contents or list, right its display (書本、河道、白板、Focus); the Notes page is folders, filters and Focus, and a folder pick always shows notes.
10. 2026-11-30: a compilation tab in a Focus pane counts as a nested level: its compilation items are not expanded.
11. 2026-11-30: 「這會讓 focus 和其他種類的合輯的格式交換需要「轉換」按鈕，因為他會消失在現有清單上」.

Decisions 12–18 answer 「也看看卡片盒筆記法，我們有沒有什麼可以方便人家使用的地方，譬如快速新增卡片、放到正確卡片盒等等」 (2026-11-30), as recorded at the end of `/tmp/zettel/proposal.md`:

12. One archive. Each box is a custom compilation acting as a structure note. Filing adds an item, optionally after a chosen card; it moves no file.
13. Quick cards go to the inbox folder by default; a box may name its own folder.
14. The display keeps the name 卡片盒 (English "Cards").
15. The phone ＋ opens the quick card sheet, with the box picker; a long-press makes a full new note.
16. Build first: the filing dialog, box suggestions, adding a card in the open box, the quick card on desktop and phone, the 「整理收件匣」 skill, 接續這張卡, backlinks with unlinked mentions, timestamp card names.
17. Focus and 卡片盒 do not conflict: no second mode, no separate page. Focus is the desk (the working set, which follows its tabs, on the Notes page); 卡片盒 is the box (kept and ordered, on the 合輯 page). The flow: quick card → inbox → open in Focus → 放進合輯 or 接續 → seen in the box; a box's card opens in the note panel, and 開進 Focus reworks it; 轉換 turns a desk into a box. The way in is the 合輯 page's filter 「卡片盒」; the quick card is global.
18. The filing action is 「放進合輯」 and lists every custom compilation, those shown as 卡片盒 first and marked. Dynamic ones: a tag compilation adds the tag, a folder compilation moves the note within its notebook, a general-filter compilation refuses with the reason.

## What ships today (0.55.1, `304d0a3a`)

| Area | Today | Where it goes |
| --- | --- | --- |
| Top pages | 筆記, 白板, 設定 (`components/Header.tsx`; the phone bar adds 搜尋). Files is Settings → 檔案 since 0.52.0; `/files` and `/assets` redirect. | 筆記, 合輯, 設定 ([open question 1](#open-questions)). |
| Notes page columns | `BrowseColumns`: the notebook column (notebooks, the open notebook's folder tree and its 大綱 and 合輯 rows, `NotebookTree.tsx`; the kind toggles in `NotebookColumn.tsx`), the list column (`NoteListColumn`), and the Focus (`FocusArea`). | Unchanged, less the 合輯 row (slice 18) and later the 大綱 row (slice 27). |
| Focus menu | `FocusControls.tsx`: 預設 Focus, the named Focuses of `.github-notes-focus.yaml` (`/api/focus-page`), 命名, 重新命名, 刪除, 關閉, 清除; 窗格配置 beside it. | Stays on the Notes page; its named Focuses become compilation files, and it gains 轉成合輯 (slices 23–25). |
| Compilations on the Notes page | The 合輯 row sets `kind=compilation`, so the list column lists compilation files; a click opens one as a Focus tab (`app/useCompilations.tsx` `renderCompilation`, `CompilationView` `frame='pane'`). A compilation note route with `?zoom` opens it in zoom (`frame='zoom'`, `EditorModal`), and `trailCompilation` keeps it behind a zoomed note. | The list and zoom move to the 合輯 page (slice 18). Tabs already in panes stay, as a nested level (slice 17). |
| The list column taken by a book | `lib/book-contents-column.tsx` (`useBookColumn`, 0.49.0): a book in the active pane claims the list column and shows its contents with 「<title> › 目錄」 and ✕ (0.52.0). It claims again each time its pane becomes active and lets go only on ✕; a folder or kind pick in the notebook column changes the filters behind it while the column keeps the contents. This is the trap of decision 9. Books in other panes use a drawer; zoom and phones show contents beside the book. | Removed: a book in a pane always uses its drawer, and the list column is always the notes list (slice 17, the fix for good). |
| Compilation header | 0.53.0: a title row with the display `Select` (書本, 白板, 河道・縮圖/小/中: `COMPILATION_SWITCH_VIEWS`) and ⋯ (`CompilationActionsMenu`: 學習, 加入大綱, 加入 Focus, 重新命名, 編輯, 複製, 移動, 刪除); the second row is the Focus note toolbar. The Select writes `arrangement` and `size`. | Unchanged on the 合輯 page and in panes. Focus never joins the Select; ⋯ gains 轉成 Focus and, in a pane, 在合輯頁打開. |
| `arrangement: focus` | Read since 0.52.0 and shown as a book everywhere (`nestedDisplay`); nothing writes it. | Marks a named Focus once release C writes it. |
| 白板 page | `/boards` (`components/boards/BoardsPage.tsx`): tiles of every compilation arranged as a board or holding board data (`lib/board/listing.ts`), 新增白板, or one board full-window (`frame='page'`, drawn as a board whatever its arrangement) with the breadcrumb 白板 / title, its note panel (`&note=`) and a centred card (`&card=`); `/graph` redirects there. | Becomes the 合輯 page: its tiles list every compilation (a 白板 filter keeps the old list), and `frame='page'` shows every display (slices 18–19). |
| Core | 0.52.0–0.53.0: the `focus` block (`compilation-focus.ts`), the `filter` source (`compilation-source.ts`), compilation items and one level of nesting (`compilation-nesting.ts`, `nestedItemShows(level)`). A book expands a nested compilation as a chapter. A compilation in a Focus pane is level 0, so its compilation items expand. | Kept. A pane becomes level 1 (slice 17). |
| Lane | 0.52.0: cards have no editors. Insertion lines and drag remain (`CompilationLane.tsx`, `compilation-drag.ts`). | Slice 20 removes them; a card opens in the note panel. |

Not shipped: named Focuses as compilation files, the conversion of `.github-notes-focus.yaml`, 轉換, the 合輯 page, outlines read as books, the removal of the sidebar rows.

## The model

| | Its list | Its Focus tabs | Page | Kept |
| --- | --- | --- | --- | --- |
| **Default Focus** of a notebook | none: the Notes list beside it is the folder and filters | any note of the repository, by path | 筆記 | on this device |
| **Named Focus** | its note items, which follow its tabs | an item by id | 筆記 | `<name>.compilation.yml`, `arrangement: focus` |
| **Custom compilation** | its items, in order, with chapters | (none on its page; it may hold a stored `focus` from an earlier 轉換) | 合輯 | `<name>.compilation.yml` |
| **Dynamic compilation** | the notes its stored filter picks | none | 合輯 | `<name>.compilation.yml` |
| **Outline read as a book** (slice 27) | the outline's tree | none | 合輯 | the outline note itself |

- The Notes page never shows a compilation's list in its list column. A compilation shows there only as a tab in a Focus pane, framed as a pane, at nesting level 1.
- The 合輯 page never shows Focus. Its display Select offers 書本, 白板 and the three lane sizes, as today.
- A named Focus's note items follow its tabs: opening a note into it adds the note as its last item with an `{ item }` tab; closing the last tab of a note item removes the item, as closing a tab of a named Focus does today ([open question 3](#open-questions)). Its other items (headings, folders, assets, YouTube) are kept untouched and come back when it is converted to a compilation. A dynamic compilation is never a named Focus.
- **Focus and 卡片盒** (decision 17) are the desk and the box of one model, not two modes. Focus holds what a person works on now and follows its tabs; a compilation shown as 卡片盒 keeps cards in order. A card moves between them by actions that already exist or release E adds: 快速卡片 writes it to the inbox folder, it opens in Focus, 放進合輯 or 接續這張卡 puts it in a box, the box's note panel shows it, 開進 Focus brings it back to the desk, and 轉換 turns a named Focus into a box. The boxes are the 合輯 page's 「卡片盒」 filter (`show=lane`); 快速卡片 works on every page.

## What a person sees

### The Notes page

```
┌ top bar: 工作區 · 筆記 合輯 設定 · [Focus 選單 ▾] [窗格配置] [＋] · 筆記本 · Agent · 快速開啟 ┐
├ notebook column ─┬ list column ────────────┬ Focus ────────────────────────────────┤
│ notebooks        │ search · options        │ ┌ tabs … pane menu ┐ ┌ pane ┐          │
│ ▾ notebook       │ path · count            │ │ note editor      │ │      │          │
│   folders        │ notes of the folder     │ │ (or a compilation│ │      │          │
│   (no 合輯 row)   │ and filters             │ │  tab, nested)    │ │      │          │
└──────────────────┴─────────────────────────┴───────────────────────────────────────┘
```

- What it is today, less the compilation takeovers: the list column is always the notes the folder and filters pick, with its list, 資料夾 and 看板 views, kanban beside a one-pane Focus and the folded status list. A folder pick always shows that folder's notes.
- **A compilation tab in a pane** (existing tabs, and ⋯ 加入 Focus on the 合輯 page) shows the compilation in its default display framed as a pane (`frame='pane'`): a book with its own contents drawer, a lane as cards, a board whose cards open in another pane. It is nesting level 1: its compilation items show as reference rows or cards, never expanded (decision 10). A named Focus in a pane shows as a book. Its header keeps the Select (書本, 白板, lanes; never Focus) and ⋯ gains 「在合輯頁打開」, which opens it on the 合輯 page (a history entry). Its contents never take the list column.
- **Opening a note**: as today. Notes of another notebook of the repository open in a pane too (owner decision 5; the check `note.notebookId !== selectedNotebookId` in `openInFocus` goes in slice 23). Templates still open in zoom.
- A link to a compilation file, followed in a note, opens it on the 合輯 page (a named Focus: on the Notes page, shown in its Focus).

### The Focus menu

The top bar's split button on the Notes page, as today; on a phone the Focus button of the list screen.

- **預設 Focus**, then the notebook's named Focuses (title, tab count), radio-checked on the shown one, with a search field once there are more than 10. Before the old file is converted, its named Focuses are listed read-only under 「舊的具名 Focus」.
- **命名…** (default Focus): writes a named Focus `<notebook root>/<compilationSlug(name)>.compilation.yml` (unique): `arrangement: focus`, one note item per distinct note in the panes in tree order (panes depth first, tabs in order), `focus` naming them by id. The default Focus resets to one empty pane, as naming does today. In a hosted repository the file is a browser draft committed from Changes.
- **重新命名**, **刪除** (removes the file only, never a note), **關閉** (shows the default Focus) for a named one.
- **清除**: closes every tab. Immediate on the default Focus; on a named one it asks first, since it writes the file (and, by the items rule, empties its note items).
- **轉成合輯…**: see [轉換](#轉換).
- **轉換舊的具名 Focus（N）**, while the repository still has `.github-notes-focus.yaml`: see [Converting named Focuses](#converting-named-focuses).
- 窗格配置 stays beside it. Palette commands keep their names; 「切換 Focus」 lists the same entries.

### The 合輯 page

The top bar's 合輯 (replacing 白板). Without an open compilation it is a list; with one, two columns.

**The list** (`/compilations?notebook=<key>`):

```
┌ top bar: 工作區 · 筆記 合輯 設定 · 筆記本 · Agent · 快速開啟 ─────────────┐
│ 合輯  [搜尋]  [全部|書本|白板|河道]                     [新增合輯 ▾]  │
│ ┌ tile ────────┐ ┌ tile ────────┐ ┌ tile ────────┐ ┌ tile ────────┐  │
│ │ [書] title   │ │ [板] title   │ │ [河] title   │ │ [書] title   │  │
│ │ description  │ │ 12 cards     │ │ #seminar     │ │ 8 chapters   │  │
│ │ 8 ch · date  │ │ date         │ │ 23 notes     │ │ date         │  │
│ └──────────────┘ └──────────────┘ └──────────────┘ └──────────────┘  │
│ 大綱 (slice 27)                                                       │
│ ┌ tile ────────┐ …                                                    │
└──────────────────────────────────────────────────────────────────────┘
```

- Tiles are the 白板 page's tiles, generalised (`lib/board/listing.ts`): every compilation of the notebook except named Focuses (title, display icon, description, chapter, item or member count, last edit), sorted by last edit. Search narrows by title and description. The display filter (`show=book|board|lane`, absent for 全部) narrows by default display; the old `/boards` lands on 白板, which keeps the old list (compilations arranged as boards or holding board data, whiteboard open question 2).
- **新增合輯 ▾**: 書本 (the default), 白板 (today's 新增白板), 河道. Each creates an empty custom compilation 未命名合輯 (未命名白板 for a board) at the notebook root, by today's path rule, and opens it. A read-only notebook has none.
- Outline notes are listed under 大綱 once slice 27 lands.

**An open compilation** (`/compilations?notebook=<key>&compilation=<repository path>`), desktop (over 1160 px):

```
┌ top bar: 工作區 · 筆記 合輯 設定 · 筆記本 · Agent · 快速開啟 ───────────────────────────────┐
├ contents column ───────────┬ display area ─────────────────────────────┬ note panel ─────┤
│ ← 合輯   類屬立基與同一性 ▾    │ header: title · count · [書本 ▾] ⋯ ✕         │ (board, lane:   │
│ search                     │ note toolbar of the book section in view   │  a card's note) │
│ ┌ contents ──────────────┐ │                                           │ HostedNote-     │
│ │ 第一章                  │ │  book section / board / lane              │ Editor          │
│ │   節 …                  │ │                                           │ 開進 Focus       │
│ └────────────────────────┘ │                                           │                 │
│ status · sort · ＋ · 排列    │                                           │                 │
└────────────────────────────┴───────────────────────────────────────────┴─────────────────┘
```

- **Contents column**: the open compilation's list, under a row with ← 合輯 (back to the list) and its title as a menu ▾ that switches to another compilation of the notebook. A custom compilation shows its chapters and items (the book contents component: drag and Alt+arrow reorder, 新增章, 加入筆記, a row's 從合輯移除); a dynamic one its members, with its filter as read-only chips and ⋯ 「編輯篩選」. Below or above them sit the list controls 0.53.0 put in the list column or the list drawer (status, sort, add, arrange). Search narrows the rows for this visit. It folds to the left edge like the Notes list column, with a dot per book section while folded (today's `FoldedBookDots`). A click on a row goes to that item in the display: the book scrolls to its book section, the board centres and selects its card, the lane scrolls to its card. A folder item opens the Notes page on that folder (a history entry).
- **Display area**: the open compilation in its display, framed as a page (`frame='page'`, which no longer forces the board): the book with no contents of its own (they are the contents column), the lane, or the board with its tools, minimap and 筆記庫 drawer. Its header is today's compilation header: the Select (書本, 白板, 河道・縮圖/小/中) writes the default display of a writable compilation as today; for a read-only one it sets `display=` for this visit. ⋯ keeps today's actions and gains 轉成 Focus. ✕ goes back to the list.
- **Note panel**: a board or lane card opens its note here, in the Focus pane's editor and draft (today's 白板筆記欄), with 「在 N 塊白板上」 and 「開進 Focus」. A link followed in a book section or in the note panel opens in the note panel, replacing its note. Each opening is a history entry (`&note=`, as the 白板 page does today), so Back closes or goes back through it.
- **開進 Focus** (note panel, a book section's toolbar ⋯) opens the note in the Notes page's shown Focus, in its active pane (adding an item to a named Focus), as a history entry; Back returns to the 合輯 page as it was.
- Quick open, search and the palette's note commands open notes on the Notes page, in its Focus ([open question 4](#open-questions)). A heading-anchored item opens in zoom over the 合輯 page, as today.
- Nested compilations at level 0: in a book a chapter or book section with subsections; in a lane or on a board one card (title, display icon, count), whose click opens it as the open compilation (a history entry). A named Focus nested here shows as a book chapter of its items; its reference's open action and its card open it on the Notes page.
- **Tablet** (phone width to 1160 px): the contents column starts folded and opens as an overlay drawer from the header's 目錄 button (0.53.0's `listButton`); the note panel overlays the display's right side.

```
┌ top bar (two rows under 1160 px) ─────────────────────────────┐
├ display area ─────────────────────────────────────────────────┤
│ [目錄] title · [書本 ▾] ⋯ ✕                                    │
│ book / board / lane                       ┌ note panel ──────┐│
│                                           │ (overlay)        │
└───────────────────────────────────────────┴──────────────────┘
```

- **Phone**: the bottom bar has 筆記, 合輯, the centre ＋, 搜尋, 設定. The ＋ stays: it is the only way to add a note on a phone. Today a tap makes a full note; from release E a tap opens 快速卡片 and a long-press makes a full note (decision 15). The list is a column of rows (title, display icon, count) with search and the display filter; a row opens the compilation full screen with its header; 目錄 opens the contents as a drawer (the book's drawer, the list drawer of 0.53.0). A board can only be looked at (whiteboard decision 3). A tap on a lane or board card opens the note screen; Back returns.

```
┌ phone: list ───────┐   ┌ phone: open ───────┐
│ 合輯  [搜尋]         │   │ ← [目錄] title [⋯] │
│ [全部 書本 白板 河道] │   │                    │
│ [書] title     8 章   │   │ book section       │
│ [板] title     12     │ → │                    │
│ [河] title     23     │   │ ‹ 上一節   下一節 ›  │
├────────────────────┤   ├────────────────────┤
│ 筆記 合輯 ＋ 搜尋 設定 │   │ 筆記 合輯 ＋ 搜尋 設定 │
└────────────────────┘   └────────────────────┘
```

- **Read-only** compilations (no write access, a hosted reader, a demo visitor) show in every display; nothing that writes is offered (no 新增, no reorder, no 轉換); the Select sets `display=` only.

### 轉換

The display Select changes a compilation's display within its page. 轉換 moves it to the other page, so it is a separate, named action in each direction.

**Focus → 合輯** (the Focus menu's 「轉成合輯…」, and the palette's 「轉成合輯」; writable notebooks only):

- *A named Focus.* The dialog asks the display: 書本 (default), 白板, 河道・縮圖, 河道・小, 河道・中, and says 「「X」會移到合輯頁；Focus 選單不再列出它。」 The write changes the same file at the same path and id: `arrangement` (and `size` for a lane) only. `items` and `focus` stay, so a later 轉成 Focus restores the panes. With 0.55.1's field-only writes this is a one- or two-line diff.
- *The default Focus.* The dialog asks a name (default 未命名合輯), the contents (開著的筆記（自訂合輯）, the default, or 目前的篩選（動態合輯）) and the display (書本 default). It writes a new compilation `<notebook root>/<compilationSlug(name)>.compilation.yml` (unique): custom, the distinct notes of the panes as items in tree order with `focus` naming them by id; or dynamic, the Notes filters in force as its `filter` source (the oldest shape that expresses it, as [`source: { kind: filter }`](#source--kind-filter-) says). The default Focus then resets to one empty pane, since it moved ([open question 5](#open-questions)).
- *After.* The page goes to the 合輯 page with the compilation open (replacing the history entry, so Back does not land on a Focus that no longer exists). The Notes page shows the default Focus. A notice on the 合輯 page says 「已轉成合輯」 with 復原 for 10 seconds: it writes the file back to the text it had (a named Focus) or deletes the new file and restores the default Focus's tree (the default), then returns to the Notes page. 復原 is refused, with the reason, when the file changed since.

**合輯 → Focus** (the compilation header's ⋯ 「轉成 Focus」, and the palette's 「轉成 Focus」):

- Offered for a writable custom compilation. Shown disabled with the reason for a dynamic one (「動態合輯的筆記由篩選決定，不能轉成 Focus」), an outline read as a book, a read-only one, and one with more than 100 note and compilation items (`FOCUS_MAX_TABS`).
- It confirms: 「「X」會移到筆記頁的 Focus 選單，N 則筆記開成分頁；章名、資料夾與資產項目留在檔案裡，轉回合輯時恢復。」 with 轉換 and 取消.
- The write changes the same file at the same path and id: `arrangement: focus` (`size` kept), and `focus`: the stored tree when there is one, then every note and compilation item without a tab added as a tab of the first pane, in item order; without a stored tree, one pane holding every note and compilation item as tabs, the first shown. Headings, folders, assets and YouTube items are kept untouched.
- *After.* The page goes to the Notes page with the named Focus shown (`?focus=<id>`, replacing the entry). A notice says 「已轉成 Focus」 with 復原 for 10 seconds, which writes the previous text back and returns to the 合輯 page.

**The Select on each page.** The 合輯 page's Select is today's: 書本, 白板, 河道・縮圖/小/中 (`COMPILATION_SWITCH_VIEWS`), unchanged. The Notes page has no display Select: it shows only Focus. A compilation tab in a pane keeps the same Select as the 合輯 page. Nothing offers Focus in a Select.

**What this means for 0.52–0.55.** Focus was never in the shipped Select, and nothing has written `arrangement: focus`, so no file and no habit changes; the plan to add 「Focus」 to the Select (the old slice 8) is dropped. A hand-written `arrangement: focus` file: custom, it becomes a named Focus once release C ships (listed in the Focus menu, no longer on the 合輯 page); dynamic, it stays on the 合輯 page and shows as a book.

**Nested named Focuses.** A named Focus may be an item of another compilation, under the nesting rules (it cannot be if it holds a compilation item). Focus is top level only, so wherever it is nested it shows as a book: a chapter of its items in a book on the 合輯 page, a book in a Focus pane, one card with the Focus icon in a lane or on a board. Its open action (the reference row, the card, the pane's ⋯ 「打開這個 Focus」) shows it on the Notes page, as a history entry.

### Nesting

An item, or a member of a dynamic compilation, may be a compilation; that compilation's own compilation items are not expanded (one level). The level counts from the page:

- **Level 0** is the open compilation of the 合輯 page. Its compilation items show in their own default display: in a book, before the first heading, a chapter titled with its title whose book sections are its items, and inside a chapter a book section whose items are subsections (its headings one level down, never deeper than chapter, book section, subsection); in a lane or on a board one card (title, display icon, count) that opens it as the open compilation.
- **Level 1** is a compilation item of the open compilation, and a compilation tab in a Focus pane (decision 10). Its compilation items show as a row or card naming them, which opens them on the 合輯 page (a named Focus: on the Notes page); they never expand.
- **Writes refused**: adding a compilation to itself; adding a compilation that itself holds compilation items (「合輯裡的合輯不能再含合輯」). A hand-written file may still nest deeper or form a cycle; rendering stops at one level, so neither loops.
- A dynamic filter whose `type` is `compilation` or `all` gives compilation members, under the same rules.

### Settings: 檔案

Shipped in 0.52.0 (slice 13): the file manager is Settings → 檔案 in the 儲存庫 group, and `/files` and `/assets` redirect to `/settings?section=files`.

### The sidebar

The 合輯 row and the notebook column's 合輯 toggle go with the 合輯 page (slice 18); `kind=compilation` addresses redirect to it. The 大綱 row goes when outlines are listed on the 合輯 page (slice 27); until then outline notes stay a filter of the Notes list. The list's options menu (where 顯示隱藏筆記 and 依資料夾分組 are) then gets 「種類：筆記・大綱・全部」, and the kind chip stays.

### Phones

- The Notes list screen shows the notebook's notes; the Focus button opens the Focus menu as a sheet. Focus is one pane with every tab, as today (`displayFocus` capacity 1).
- The 合輯 page is as drawn above.

## File format

### Example

The owner's named Focus 「當次團務」 after conversion (its `.github-notes-focus.yaml` is version 1, division `major-left`, notebook `sos-02`):

```yaml
version: 1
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
```

The node ids are those `legacyFocusTree` gives a `major-left` division (`major-left`, `major-left-1`, `p1`–`p3`).

A dynamic compilation with the general filter:

```yaml
version: 1
id: seminar-reading
title: 讀書會：進行中
arrangement: book
source:
  kind: filter
  tags: [seminar, reading]
  match: all
  folders: [notes/thesis]
  status: 進行中
sort: { field: metadata.week, order: asc }
focus:
  root: { kind: pane, id: p1, tabs: [{ path: notes/thesis/syllabus.md }] }
```

### `arrangement` and `size`

`arrangement` takes `focus` beside `lane`, `book` and `board` (`graph` and `stack` still read as before). It is the default display. In memory `CompilationView` gains `'focus'`, folded and unfolded by `compilationRow` and `compilationFile` like the others. `size` stays the lane's and is kept whatever the arrangement.

### `focus`

| Field | Shape | Rules |
| --- | --- | --- |
| `focus.root` | a pane or split node | The Focus split tree of `focus-page.ts` with its rules: node ids `[a-zA-Z0-9_-]{1,64}` unique in the tree, `size` a whole number 1–100, a one-child split replaced by its child, a same-axis child flattened (`normalizeFocus`), at most 8 panes, 4 split levels and 100 tabs (`FOCUS_MAX_PANES`, `FOCUS_MAX_DEPTH`, `FOCUS_MAX_TABS`), depth guarded before parsing. |
| pane `tabs[]` | `{ item: <id> }` (custom) or `{ path: <repository path> }` | Custom: `item` names a `note` item (not a heading, folder, asset or YouTube item); `path` is a tab by path (read and shown; the app writes `{ item }` tabs, see [A named Focus in the file](#a-named-focus-in-the-file)). Dynamic: `path` only. A pane holds a tab once (a later duplicate is dropped on read, as `normalizeFocus` does); the same item or path may sit in several panes. |

- `focus` is optional; without it the Focus display is one empty pane. It is valid on any arrangement and kept when the arrangement changes, like `board`.
- What a person picks per device is not in the file: active pane, shown tab per pane, tab history, recent tabs, hidden toolbar and splitter ratios (D2). `size` is read as the opening share; the app writes it only when converting a named Focus.
- Tabs are written as one-line flow sequences and pane nodes without children as one-line flow mappings (as in the example), so opening or closing a tab changes one line. Split nodes stay in block style.

### A named Focus in the file

- A named Focus is a `custom` compilation with `arrangement: focus`. `isNamedFocus(row)` names the test, in core; every list decides its page with it (the Focus menu lists named Focuses, the 合輯 page everything else).
- A `dynamic` compilation with `arrangement: focus` (only written by hand) is not a named Focus: it is listed on the 合輯 page and shows as a book (`nestedDisplay`).
- In a named Focus, `compilationFile(row)` keeps the items rule: a note or compilation item that no tab names any more is dropped (`fitFocusItems`, beside `fitFocus`); every other item is kept. A `{ path }` tab (hand-written) is shown, and the next write turns it into an item tab. The app writes only `{ item }` tabs in a custom compilation.
- 轉換 is two pure core functions over a row: `focusToCompilation(row, display)` and `compilationToFocus(row)` (with its refusals: dynamic, more than `FOCUS_MAX_TABS` tabbable items), and `focusFromPanes(tree)` builds the items and `focus` of a new compilation from the default Focus's tree, so 命名 and 轉成合輯 share it.

### `source: { kind: filter }`

The dynamic source generalises from one tag or one folder to the fields of the Notes filters that describe *which notes*:

| Field | Shape | Default | From the Notes filter |
| --- | --- | --- | --- |
| `tags` | list of tags, 1–20 | none | `tag[]` |
| `match` | `any` or `all` | `any` | `tagMode` |
| `folders` | list of repository paths, 1–20, all in one notebook | none | `folders[]` |
| `recursive` | boolean | `true` | `descendants` |
| `status` | a status name | none | `status` |
| `type` | `note`, `outline`, `compilation` or `all` | `note` | `kind` (named `type`, since `kind` is the discriminant) |
| `hidden` | boolean, include hidden notes | `false` | `showHidden` |

- Not stored: the search text (the list never remembers it either, and `compilationNotes` must decide membership without note bodies; the 11/29 open question 1, kept below [Open questions](#open-questions)), live states (`live`, a runtime state of the live editor), `neighbors`, `groupByFolder` (a dynamic compilation has `group: folder` for that) and `view` (the list's own view).
- The sort is the compilation's `sort`, whose `field` now also takes `metadata.<key>` (the list's metadata sort fields); `manual` and `manualOrder` work as today.
- The filter's notebook is the notebook holding its `folders` (all must lie in one notebook of the repository, checked like a folder source today), else the compilation's own notebook. An empty filter (no tags, folders or status) is every note of that notebook.
- `tag` and `folder` sources are still read. The app writes the oldest shape that expresses the filter: one tag with `match: any`, no folder, status, type or hidden → `kind: tag`; one folder, nothing else → `kind: folder`; otherwise `kind: filter`. So a compilation saved from a plain tag or folder stays readable by every older Core.
- Membership is one function, `compilationNotes` in core, for every caller (boards containing a note, study, the order dialog), and one server query mapping, `laneNoteQuery`, from the source to `NoteQuery` (`tags`, `tagMode`, `folders`, `descendants`, `status`, `kind`, `showHidden`, `sort`, `order`, `group`).

### Compilation items

A compilation item is a `note` item whose path ends in `.compilation.yml`: no new item kind. Reasons: a Core that does not know nesting reads such a file without refusing it, a Focus tab already tells a compilation by its suffix, and moves, copies and merges already treat it as a note item. `isCompilationItem(item)` names the test. The listing metadata (`compilationFields`) gains `compilations: <n>`, the count of compilation items, which the add check reads.

### Validation

`parseCompilation` checks `focus` with the rest of the file; a violation makes the file invalid with the field named, as `board` does: a dynamic tab with `item`, an `item` naming no note item, a node over the limits, duplicate node ids, a bad `size`. A custom compilation's `path` tab is valid whatever it names. A `filter` source with folders in two notebooks or outside every notebook is invalid. Tab paths are not checked against membership.

### Writing

- `serializeCompilation` writes `focus` after `board` and before external fields.
- `compilationFile(row)` drops every `{ item }` tab naming an item the row no longer has, so removing an item anywhere removes its tabs (`fitFocus`, the `fitBoard` pattern). It never removes a pane (D4).
- Every place that rebuilds a row field by field carries `focus` (the wiring list: `knownCompilationFields`, `serializeCompilation`, `compilationRow`, `CompilationRowBase`, `compilationFile`, `CompilationEditRow` in `CompilationDialogs.tsx`, `mergeCompilationFiles`, `compilationFields`, `relocateCompilation`, `copyCompilation`).
- Focus edits of a saved compilation go through the compilation controller (`useCompilation`): written after 350 ms of quiet, flushed before unmount. Switching tabs or panes writes nothing (device state); opening, closing and moving tabs, splitting and merging write.

### Older readers

- A Core before 0.52.0 refuses `arrangement: focus` and `source.kind: filter` (`Invalid enum value`, `Invalid discriminator value`), so such a file shows as invalid there; nothing is lost or overwritten. A `focus` block alone is kept as an external field. A compilation item reads as a note item and shows its YAML as text in a book.
- A Core from 0.52.0 to release B reads a named Focus as a book of its items, on its Notes page, harmlessly.
- Release C is the first writer of `arrangement: focus`. It ships after every deployment that opens the same repositories runs 0.52.0 or later (the edition order guarantees it; the owner confirms before release C's community push, as whiteboard open question 1). Releases A and B write no new field.

## The default Focus on this device

| What | Where |
| --- | --- |
| Its Focus tree | `github-notes:focus-view:<owner>:<notebookKey>` → `current`, unchanged, so today's default Focus survives the upgrade |
| View state per named Focus | the same `focus-view` blob, `entries[<compilation id>]` (today keyed by Focus id); `last` names `current` or a compilation id |

- Writes keep the demo's clocks (`noteDemoWriteIn` for arranging, `noteDemoViewWriteIn` for view state) and the cross-window `storage` sync.
- Ids, not paths, key the entries, because a compilation's `id` survives moves and renames and is unique per repository (a duplicate is already invalid), and because converted Focuses keep their ids, so their active panes and ratios carry over. 轉換 keeps the id, so a compilation converted back to Focus gets its view state back.
- One default Focus per notebook, as today. It has no default display of its own and no board positions ([open question 2](#open-questions)); the old plan's `github-notes:default-compilation` key is dropped.

## Addresses

| Shown | Address |
| --- | --- |
| Notes page, the default Focus, the active pane shows a note of this notebook | `/notebooks/<nb>/notes/<note path>` (today) |
| … a note of another notebook of the repository | `/notebooks/<nb>?note=<repository path>` |
| … an empty Focus, or the active pane shows a compilation | `/notebooks/<nb>` (today) |
| Notes page, named Focus F | the same three forms plus `focus=<F's id>` (today's parameter; the id is the compilation file's `id`) |
| 合輯 page, the list | `/compilations?notebook=<nb>`, plus `show=book|board|lane` for the display filter |
| 合輯 page, compilation C | `/compilations?notebook=<nb>&compilation=<repository path of C>` |
| … in a display other than its default, for this visit | plus `display=book|board|thumbnail|small|medium` |
| … a note in the note panel, a card centred | plus `note=<repository path>` and `card=<card key>` (the 白板 page's parameters today) |
| The 快速卡片 sheet, from the home-screen shortcut or a share (release E) | `/capture`, plus `title=`, `text=` and `url=`; replaced by the Notes page address once the sheet opens |

- The book's reading place stays device state (0.54.0), not the address.
- History on the 合輯 page: opening a compilation (tile, ▾ menu, a nested reference or card, 在合輯頁打開, a link) pushes; ← 合輯 and ✕ push the list; the Select replaces when it sets `display=` and changes no address when it writes the file; opening a note in the note panel pushes, as on the 白板 page today. 開進 Focus pushes a Notes page entry. 轉換 replaces (above).
- History on the Notes page: unchanged (`FOCUS_NOTE_STATE`, `useNoteLinkFocus`).
- Older addresses, each replacing its entry:
  - `/boards?notebook=<nb>` → `/compilations?notebook=<nb>&show=board`.
  - `/boards?notebook=<nb>&board=<P>[&note=…&card=…]` → `/compilations?notebook=<nb>&compilation=<P>&display=board[&note=…&card=…]`. `display=board` keeps today's meaning, that the 白板 page draws any board-holding compilation as a board, without writing its default display.
  - `/graph…` keeps `legacyGraphRoute`, whose targets become the two forms above (and `compilation=` for a non-board compilation instead of zoom).
  - A compilation note route `/notebooks/<nb>/notes/<path>.compilation.yml`, with or without `?zoom`, → the 合輯 page with it open; a named Focus → `/notebooks/<nb>?focus=<id>`.
  - `kind=compilation` on the Notes page → `/compilations?notebook=<nb>`.
  - `?focus=current` drops the parameter; `?focus=<id>` shows the named Focus of that notebook whose `id` is `<id>` (converted Focuses keep their ids, so the Pro site's demo links keep working); an id whose compilation is not a named Focus (converted to a book since) goes to the 合輯 page with it open; an unknown id shows the default Focus.
- The compilation zoom (`EditorModal`'s compilation frame, `frame: 'zoom'`) and `trailCompilation` go in slice 18: a compilation shows on the 合輯 page or as a pane tab only.

## Converting named Focuses

- **Before conversion** nothing disappears: the Focus menu lists the repository's old named Focuses of this notebook under 「舊的具名 Focus」, read-only; one opens read-only in the Focus. The reader of `.github-notes-focus.yaml` (`FOCUS_DOCUMENT`, all three file versions) stays for this.
- **The prompt.** A person who can write the repository sees, on the first load of the Notes page on each device while the file holds named Focuses, a notice: 「這個儲存庫有 N 個舊的具名 Focus。具名 Focus 現在存成合輯檔，要一鍵轉換嗎？」 with 轉換 and 稍後. 稍後 hides it on this device; 轉換舊的具名 Focus（N） stays in the Focus menu until the file is gone.
- **One click** converts every named Focus of the repository, all or nothing, into named Focuses:
  - Path `<its notebook root>/<compilationSlug(name)>.compilation.yml`, unique among existing and new paths; `id` the Focus's id (if a compilation of the repository already has that id, a fresh id, and `?focus=<old id>` then shows the default Focus); `title` the name; `arrangement: focus`.
  - `items`: one `note` item per distinct tab path, in tree order (panes depth first, tabs in order), ids `n1`, `n2`, …; a tab that is a compilation becomes a compilation item. `focus.root`: the Focus's tree with its node ids and sizes (version 1 trees through `legacyFocusTree`, deterministically), each tab `{ item: n<k> }`.
  - The source is what the person sees: in online mode this device's copy (`github-notes:focus-layout:<owner>`) when it has one, else the repository's file.
  - Then `.github-notes-focus.yaml` is deleted, and in online mode the device copy is removed.
- **Local mode:** one local-server call writes every compilation file and deletes the Focus file in the worktree, uncommitted, checking every target first and writing nothing when any write would fail; Changes lists them. **Hosted mode:** the files become browser drafts and the Focus file a deletion, committed together from Changes (the remote file plan's delete, as deleting a file in the file manager).
- Conversion is a pure core function from the parsed page, the notebooks and the taken paths to the files, unit tested, so the same input always gives the same files.
- **The owner's data** is converted by the coordinator after installing release C locally: `~/knowledge-base` (one Focus, 「當次團務」, above) and `mygitnotes-demo-scenarios` (22 Focuses at `origin/main` `4185be4`, version 3), then the Pro demo is re-vendored. The owner checks and the conversions are committed.
- `/api/focus-page` and `FOCUS_DOCUMENT` stay through release D (an older open tab may still write, and unconverted repositories are read); removing them is a later cleanup the owner calls, as the version 1 Focus writer was (D11).

## Outline read as a book

An outline note (`*.outline.md`) opens as a book on the 合輯 page (its tile under 大綱, the outline's ⋯ 「當成書本讀」, `compilation=<outline path>`). It is a read-only compilation: no file, no Focus, no other display, no 轉換.

- A top-level list item is a chapter, its children book sections, their children subsections; deeper items flatten into subsections (the book's three levels).
- An item with one link to a note of the repository: that note is the book section (or chapter body), titled with the item's text without the link when there is any, else the note's title. A link to a heading (`note#heading`) shows that part of the note, as an `anchor` item does.
- An item with several note links: a heading with the item's text, each linked note a book section under it in link order.
- An item with no note link: a heading with its text.
- A 註記 (an item's continuation text) shows as a short text under the entry's title.
- A link to a compilation follows [Nesting](#nesting) at level 0; links to assets or HTTP(S) show as a link row, not a book section; a target that does not exist shows 找不到.
- The book sections are note editors as in any book; the structure is edited in the outline: 「編輯大綱」 in the header opens the outline note on the Notes page, in its Focus. Reordering in the contents column is off.
- The mapping is a pure core function over the outline's Markdown (`outline-book.ts`) with unit tests.

## Lane simplified

The lane becomes a display only (owner decision 6b):

- Cards keep their sizes (縮圖、小、中), excerpts, status dots, notebook marks and the one-column stack under 560 px.
- No in-place editing (gone in 0.52.0), no insertion lines, no drag to reorder or between compilations. Order and chapters are edited in the contents column and the book; a card's ⋯ keeps 從合輯移除.
- A click on a card opens its note in the note panel on the 合輯 page; in a Focus pane it opens in another pane (D9); on a phone it opens the note screen.

## 卡片盒筆記法 (release E)

In the slip-box method there is one archive. A card is placed after the card it continues and linked to others; topics live in structure notes. Here a structure note is a custom compilation, usually shown as 卡片盒, and 「放到正確卡片盒」 means adding the card to the right compilation after the right card (decision 12). Release E adds capture, filing, continuation and links on top of releases A–D. It adds nothing inside the 卡片盒 display: the lane stays a display only (slice 20), and every new control sits in the contents column, the note panel, the note's ⋯, the phone sheets or the palette (the Focus-first rule of `docs/CONTEXT.md`).

### Where a card is written

- **Name**: `<YYYYMMDDHHmmss>.md` in this device's local time, then `-2`, `-3` … when that second is taken; frontmatter `id` is the stem. The name does not follow the title. This removes the 20-untitled cap (`untitledCandidates`, 「這裡已經有 20 篇未命名筆記」) for cards, which a burst of capture would hit on the first day. 新增筆記 and the board's 卡片 tool keep their `untitled` names ([open question E3](#open-questions-release-e)).
- **Title and body**: the composer's title line becomes the heading (`buildNewNoteDraft`); an empty title takes the body's first line, cut at 60 characters, else 未命名.
- **Folder**: the compilation's `cards.folder` when the card is made for a compilation that names one; a folder compilation's own folder; otherwise the notebook's inbox folder `<notebook root>/inbox` ([open question E1](#open-questions-release-e)). A folder that does not exist yet is written with the card.
- **Status and tags**: the notebook's first status (`inbox` by default), as a new note gets; a tag compilation's tag, plus the tags typed.
- **Joining the compilation**: a custom one gets a `note` item, at the end or right after the card it continues; a tag one gets the card through its tag; a folder one through its folder. A general-filter compilation takes no new card: 「這個合輯的筆記由篩選決定，新卡片不會出現在這裡。」
- **Where it went**: the card is uncommitted (local) or a browser draft (hosted). The notice names the folder and, when hosted, how many drafts wait for Changes, with 打開.
- **Live repositories**: a new note there has no path until its first check-in, so it cannot be an item yet; see [open question E2](#open-questions-release-e).

### `cards` (file format)

A new optional top-level field of the compilation file:

```yaml
cards:
  folder: notes/zettel/cards
```

- `cards.folder` is a repository path inside a notebook of the compilation's repository, checked as a folder source's path is; a violation makes the file invalid with the field named. Read by custom and tag compilations; a folder compilation uses its own folder; a general-filter compilation ignores it.
- Set in the compilation's 編輯 dialog: 「新卡片放在」, a folder picker whose empty choice reads 「收件匣資料夾」.
- Wiring as `focus` ([Writing](#writing)): `knownCompilationFields`, `serializeCompilation` (after `focus`), `compilationRow`, `CompilationRowBase`, `compilationFile`, `CompilationEditRow`, `copyCompilation` (kept), `relocateCompilation` (rewritten when its folder moves), `mergeCompilationFiles` (one value).
- **Rollout (a file-format addition).** Every Core since the compilation file began keeps an unknown top-level field as an external field and writes it back untouched (field-only writes since 0.55.1), as it kept a `focus` block alone. An older deployment therefore never refuses or drops `cards`; it only ignores it, so a card it makes goes to the inbox folder. Release E reads and writes `cards` in the same release, with no read-first release before it. The owner confirms this at release E's community push, as for release C.

### 放進合輯

- **Where**: the note's ⋯ (`NoteActionsMenu`, so Focus panes, zoom and the 合輯 page's note panel alike), the phone note sheet's ⋯, and the Notes list's multi-select bar.
- **The dialog** (the `AddToOutlineDialog` pattern): a notebook select (the notebooks of the note's repository, the note's first, since items may cross notebooks of one repository), a search field once there are more than 10 rows, and every compilation of that notebook except named Focuses (`isNamedFocus`). Compilations shown as 卡片盒 come first, marked 「卡片盒」 (decision 18); within each group, by suggestion and then by last edit. A row shows title, display icon, the suggestion's reason and 「已在」 when it already holds the note (that row is disabled).
- **Suggestions** (no extra step): a compilation scores one per member linked to or from the note (the note graph's links, either direction, as the board drawer's `linkedNotes`) and one per tag the note shares with the compilation's own `tags`. Reasons read 「3 張相連的卡片在這裡」 and 「標籤 #x」. Ties and zero scores keep the last-edit order.
- **A custom compilation**: a second step 「接在哪張卡片後」 lists its chapters and items, 「最後」 chosen; a chapter puts the note at that chapter's end. It writes a `note` item and nothing else.
- **A tag compilation**: 「會替筆記加上標籤 #x」, then the tag is added to the note (the bulk tag path). **A folder compilation** of the note's notebook: 「會把筆記移到 X」, then the move of `useNoteMove`; of another notebook, disabled: 「「X」在另一個筆記本，筆記不能跨筆記本移動。」 **A general filter**: disabled, 「這個合輯的筆記由篩選決定。」 A read-only compilation, a full one (`COMPILATION_MAX_ITEMS`) and a nesting refusal ([Nesting](#nesting)) are disabled with their reasons.
- **Several notes**: the same list; a custom compilation gets their items in selection order (all after the chosen card), a tag one the tag on each, a folder one the bulk move. Notes already in it are skipped and counted in the notice.
- **After**: a notice 「已放進「X」」 with 打開, which opens it on the 合輯 page. A pending live note: [open question E2](#open-questions-release-e).
- **Core**: `compilationsContaining` (today's `boardsContaining` without the board filter; `boardsContaining` keeps its callers), `filingPlan` (the row to write, the tag to add, the folder to move to, or the refusal) and `suggestCompilations`, pure functions with unit tests.

### 新增卡片

- On the 合輯 page, a writable compilation's contents column: the list controls' ＋ menu gains 「新增卡片」, first for a compilation shown as 卡片盒. On a tablet and phone it is in the contents drawer's ＋.
- It opens the **card composer** at the top of the contents column: a title line, a body, 存檔 and 存檔並打開. Mod+Enter saves and clears the composer for the next card, each new item after the previous one (burst capture); 存檔並打開 opens the card in the note panel; Esc closes it, asking first when typed text would be lost.
- A general-filter compilation shows 「新增卡片」 disabled with the reason above.

### 快速卡片

- **Desktop**: the palette's 「快速卡片」 and Mod+Alt+N on every page open the **capture sheet**, a dialog over the page: the composer, a 「放進」 picker and a tags field. The picker's first entry, 「不放（收件匣）」, is chosen each time (decision 13); below it the compilations of the selected notebook that take cards, in the dialog's order of 放進合輯, the open compilation first on the 合輯 page. Mod+Enter or 存檔 saves and closes; the notice says where the card went, with 打開.
- **Phone** (decision 15): a tap on the bar's centre ＋ opens the same sheet as a bottom `PhoneSheet`; a long-press (500 ms) makes a full note as the tap does today. The sheet also offers 「新增完整筆記」, for a person who cannot long-press.
- **Home screen and share**: the manifest gains `shortcuts` ("Quick card", `./capture`; English, as the rest of `site.webmanifest`) and `share_target` (GET `./capture` with `title`, `text`, `url`). `/capture` opens the Notes page with the sheet: `title` fills the title line, `text` then `url` the body. The address is replaced by the Notes page's, so Back does not reopen the sheet. A read-only workspace shows the Notes page with 「這個工作區唯讀」.

### 接續這張卡

- **Where**: a note row's ⋯ in the contents column of a custom compilation; the note's ⋯ and the phone note sheet's ⋯. On the 合輯 page it continues in the open compilation. On the Notes page it uses the custom compilations holding the note: one, it goes there; several or none, it asks with the 放進合輯 list limited to custom compilations (those holding the note first), plus 「不放進合輯」.
- **What it writes**: a card ([Where a card is written](#where-a-card-is-written)) whose body starts with 「接續：[A](…)」 (`noteMarkdownLink`), and its item right after A's item. A itself is not written.
- **After**: the card opens for writing: in the note panel on the 合輯 page, in the active pane on the Notes page, as the note screen on a phone.

### 連到這裡 and 提到但沒連

- A document panel tab 「連結」 beside 大綱 and 歷史: in Focus panes and zoom, in the 合輯 page's note panel (its editor is the pane editor), as a rail tool and in the phone tool sheet.
- **連到這裡**: the notes of the repository with a link to this note (the note graph's links whose target is it, `useNoteGraph`, drafts overlaid), title and notebook, by title. A click opens the note where a followed link would.
- **提到但沒連**: notes whose text holds this note's title outside a link, code and frontmatter, other than itself and the notes above. Candidates come from the list search for the title in the note's repository (`NoteQuery.q`), at most 50, each confirmed on its text (`lookupNotes` with content). A title shorter than 2 characters lists none. Computed when the tab opens.
- **加連結** on a mention opens that note and replaces its first unlinked mention with a link in its editor, as 加入大綱 inserts into the outline it opens (`lib/outline-actions.tsx`), so the change is that note's own draft. Not offered for a note the person cannot write.

### 整理收件匣 (a skill, not app code)

- A workspace skill in the owner's knowledge base (`~/knowledge-base`, `wayne930242/knowledge-base`): `.agents/skills/organizing-inbox/SKILL.md` at the repository root, so Pi in any of its notebooks loads it (Pi reads `.agents/skills/` up to the root; the web agent gets it through `mygitnotes_agent_system`).
- In the agent panel, 「整理收件匣」 or 「整理這張」: Pi reads the inbox cards (the inbox folders, `status: inbox`, or the open note; for a daily batch file, each item), searches the repository, and answers per card: proposed cards (one idea each, in the person's words), the compilation to file each in and after which card, and links to existing cards. Asked to, it creates the new cards in the notebook in scope. It never edits a compilation file (outside the web agent's write scope unless kept editable); the person files with 放進合輯 and marks the source done.

### Open questions (release E)

The owner took all three defaults on 2026-11-30: `<notebook root>/inbox` with no setting, refuse with the reason in live repositories, the timestamp alone as the card name.

1. **The inbox folder.** Default: `<notebook root>/inbox`, written with the first card, no setting. The alternative is a notebook setting in `.mygitnotes.yaml` naming the folder: a workspace file-format addition, which needs its own read-first release.
2. **Live repositories.** A new note there is pending without a path until its first check-in, and the spec has no rule for it yet. Default: as the board's 卡片 tool does today (`board.cardLive`, `board.pendingNote`), refuse with the reason whenever the card or note must become a custom compilation's item (新增卡片 and 接續 in a custom compilation, 快速卡片 with a custom compilation picked, 放進合輯 of a pending note); a quick card to the inbox or a tag compilation is created as a live note by the repository's path rule, without a timestamp name. The alternative waits: the item is added at the card's first check-in.
3. **The card name.** Default: the timestamp alone, so a card's address never changes with its title. The alternative `<timestamp> <title>.md` reads better in Files but changes when the title does.

## Moves, copies and concurrent edits

- `relocateCompilation` also rewrites `focus` `{ path }` tabs and `filter` `folders`. `{ item }` tabs need nothing.
- `copyCompilation` maps every `{ item }` tab through the new item ids. Copying a named Focus gives a named Focus.
- `mergeCompilationFiles` (hosted commits) merges `focus` by node id: a node changed on one side takes that side, the same change on both is kept, different changes conflict, a pane's `tabs` is one value; `source` stays one value. An invalid side falls back to the line merge, as today. A 轉換 on one side and a Focus edit on the other merge, since they touch different fields.
- Device relocation of the default Focus's tree keeps using `relocatePaths`.

## Online (hosted) mode

- The default Focus stays on the device.
- Named Focuses were this device's own copies online; now they are repository content. Their tab edits are browser drafts of their file, committed from Changes, as board positions are (11/29 open question 2, default kept). A layout that should stay private stays in the default Focus.
- 轉換 is one draft of the file (or a new file's draft); its 復原 restores the draft's previous text or discards the new draft.
- The device copies of the old Focus document are read only for conversion.

## MCP and API

No server route or MCP tool is added. Compilations stay files; `docs/agent/mcp/index.md` documents `arrangement: focus` as a named Focus, the `focus` block, the `filter` source, compilation items and the nesting rule in release D, after every deployment reads them. The listing metadata carries `arrangement` and the `compilations` count. The local server gains one route for the conversion of old named Focuses (`POST /api/focus-page/convert`).

## Pro and the other editions

- Every release: community `core` → knowledge-base-core → Pro submodule bump → docs.moldplan pin, installed locally first.
- Pro has no Focus or compilation code of its own (G4). Release C touches it in three places, all in its own repository: the vendored demo (`packages/pro-store/src/demo/demo-repository.ts`, re-vendored with `vendor-demo` from the converted demo scenarios), the site test that reads `.github-notes-focus.yaml` from the vendored demo (`apps/site/tests/use-cases.test.ts`: it checks that each `demoFocuses` id is a named Focus of its notebook instead), and `apps/pro-server/tests/demo.test.ts`, whose `/api/focus-page` GET and refused PUT keep passing unchanged (the route stays), plus a case that the conversion is refused to a demo visitor. The site's `?focus=<id>` links keep working unchanged.
- Release B renames the top page 白板 to 合輯; Pro copy or links that name `/boards` keep working through the redirect. The Pro marketing copy that describes Focus as separate from compilations (`apps/site/src/i18n`) is a follow-up in the Pro repository after release D.

## Rollout

| Release | What ships | Gate |
| --- | --- | --- |
| **1. Read first** (shipped, 0.52.0–0.53.0) | slices 1–5 and 13: the `focus` block, the `filter` source and compilation items read; the compilation header; the Focus hook and pane split; Files in Settings | done |
| **A. The list column is the notes list** (shipped, 0.55.2) | slice 17: the book takeover of the list column removed; a compilation in a pane is nesting level 1 | full gate; local check by the owner (his 類屬立基與同一性 case) |
| **B. The 合輯 page** (shipped, 0.56.0) | slices 18–20: the 合輯 page replacing the 白板 page, its contents column, display area and note panel, the redirects, the compilation zoom and the sidebar 合輯 row gone, the lane simplified. No new field written. | full gate; local check by the owner |
| **C. Named Focuses are compilations; 轉換** (shipped, 0.58.0) | slices 21–26: named Focus rules, the Notes Focus over compilation files, the Focus menu, 轉換 both ways, the conversion of old named Focuses and the owner's and demo's data; Pro demo and site test. First writer of `arrangement: focus`. | the owner confirms every deployment runs 0.52.0 or later |
| **D. Outlines and docs** (shipped, 0.59.0) | slices 27–28: outlines read as books on the 合輯 page, the 大綱 row gone, `docs/CONTEXT.md` and the agent docs | — |
| **E. 卡片盒筆記法** (shipped, 0.57.0, before C and D; slice 39 pending) | slices 29–40: card names and folders, the `cards` field, 放進合輯 with suggestions, 新增卡片, 快速卡片 on desktop and phone (PWA shortcut and share), 接續這張卡, 連到這裡 and 提到但沒連, the 整理收件匣 skill in the knowledge base, docs. First writer of `cards`, with no read-first release ([`cards`](#cards-file-format)). | full gate; the owner confirms `cards` at the community push; local check by the owner |

## What is removed and what is reused

Removed: `useBookColumn` and the list column's book takeover (`book-contents-column.tsx`; its folded dots move to the contents column); the compilation zoom frame and `trailCompilation`; the 白板 page as a page of its own (`/boards` redirects); the board-only rule of `frame='page'`; the named Focus lifecycle over `/api/focus-page` in the Focus menu (`use-focus-page.ts`'s `name`, `rename`, `remove`); the single-notebook Focus rule in `openInFocus`; the sidebar's 合輯 and 大綱 rows and the notebook column's kind toggles; lane insertion and drag. Dropped from the 11/29 plan: the Notes page as the host of every display, the default compilation's own display and board, the `compilation=` and `display=` parameters on the Notes page, the 書本 page, loose tabs and 「加入合輯」 on a tab, Focus in the Select.

Reused: the 白板 page's tiles, page frame and note panel for the 合輯 page; the 0.50.0 book contents component and 0.53.0 list controls for the contents column; `FocusControls.tsx` as the Focus menu; the pure tree operations of `focus-page.ts` and `compilation-focus.ts`, `FocusArea`, `FocusPane`, drop zones and the view-state helpers (`entryView`, `splitRatios`); the compilation controller (`useCompilation`), `compilationFile`, `fitFocus`, `fitBoard`; `HostedNoteEditor`; the board, its drawer and note panel; `uniqueCompilationPath` and `compilationSlug`; `legacyFocusTree`; the workspace document reader for the old file.

## Slices

Each slice is one worker's change-set on its own branch, merged in order; slices marked parallel run in separate worktrees (`~/.herdr/worktrees/github-notes/<branch>`) from the named base. Every slice ends with the web type check (`pnpm --filter @mygitnotes/web exec tsc --noEmit`), `pnpm lint` and the tests it names; a slice that touches `packages/*` builds them first (`pnpm --filter "./packages/*" run build`) before local-server tests. Refactors and features are separate commits. "Fails without" names tests that are red on the base and green after; the worker writes them first and records the red run.

| Slice | Status | Release |
| --- | --- | --- |
| 1 Core: the `focus` block | shipped 0.52.0 | 1 |
| 2 Core: the general filter | shipped 0.52.0 | 1 |
| 3 Nested compilations, read side | shipped 0.53.0 | 1 |
| 4 The compilation header from the Focus pane header | shipped 0.53.0 | 1 |
| 5 Split the Focus hook and pane | shipped 0.52.0 | 1 |
| 6 The default compilation and the open-compilation address | dropped: the default Focus has no display of its own; `?focus=` stays the Notes page's address (slice 23) | — |
| 7 The Focus display of a saved compilation | reshaped into 23 (no loose tabs; items follow tabs) | C |
| 8 The Notes page as display host | dropped: replaced by 18–19 | — |
| 9 The compilation menu | reshaped into 24 (the Focus menu over named Focuses; 新增合輯 moves to the 合輯 page, 存成合輯 into 轉換) | C |
| 10 Core: converting named Focuses | kept as 22 | C |
| 11 Conversion in the app, and its data | kept as 26 | C |
| 12 The 書本 page and the 白板 page as shortcuts | dropped: replaced by 18 | — |
| 13 Files into Settings | shipped 0.52.0 | 1 |
| 14 Outlines read as books, and the sidebar rows | reshaped into 27 (the 合輯 row moves to 18) | D |
| 15 The lane simplified | kept as 20 (a click opens the note panel) | B |
| 16 Documentation | kept as 28 | D |

### Release A

#### 17. The list column is always the notes list; a compilation in a pane is nested (fixes the stuck column for good)

- **Files:** `apps/web/src/lib/book-contents-column.tsx` (the column claim, `useBookColumn`, `BookColumnProvider` and the `column` place removed; what stays is the `drawer` and `book` places, or the file goes and `CompilationBook.tsx` decides them), `components/CompilationBook.tsx` (a book in a Focus pane always uses its drawer, opened from the header's 目錄 `listButton`), `components/NoteListColumn.tsx` (the `book` and `bookContentsRef` props), `app/useNotesPage.tsx` (no `bookColumn`; the folded column keeps `FoldedNoteDots` only), `components/CompilationView.tsx` and `app/useCompilations.tsx` (a `level` prop: 1 for `frame='pane'`, 0 otherwise), `components/BookNested.tsx`, the lane and board nested cards (`nestedItemShows(level)` from the prop instead of the constant), i18n strings no longer used.
- **Behavior:** the owner's case: a book in the active pane leaves the list column alone; a folder pick shows that folder's notes. A compilation tab in a pane shows its compilation items as references.
- **Fails without:** `components/BrowseColumns.test.tsx` (or `NoteListColumn.test.tsx`): with a book open in the active pane, the list column shows the notes list with its path and count, and after a folder pick in the notebook column it lists that folder's notes; the column never shows 「… › 目錄」. `CompilationBook.test.tsx`: a book in the active pane renders its contents in its drawer, and 目錄 opens it. `BookNested.test.tsx`, `CompilationLane.test.tsx`, board card tests: a compilation item of a compilation shown in a pane renders as a reference row or card, not a chapter; at level 0 (zoom, until 18) it still expands. The takeover tests in `CompilationBook.test.tsx`, `NotebookColumn.test.tsx`, `browse-filters-placement.test.tsx`, `SidebarLinks.test.tsx` and `list-tools.test.tsx` are removed or rewritten to the new rule.
- **Anchor:** `pnpm exec vitest run apps/web/src/components/BrowseColumns.test.tsx apps/web/src/components/NoteListColumn.test.tsx apps/web/src/components/CompilationBook.test.tsx apps/web/src/components/BookNested.test.tsx apps/web/src/components/CompilationLane.test.tsx apps/web/src/components/board apps/web/src/components/NotebookColumn.test.tsx apps/web/src/components/browse-filters-placement.test.tsx apps/web/src/components/SidebarLinks.test.tsx apps/web/src/components/list-tools.test.tsx`
- **Depends on:** `core` at 0.55.1. **Workspace:** sequential; ships alone as 0.55.2.

### Release B

#### 18. The 合輯 page and its addresses

- **Files:** `apps/web/src/lib/routes.ts` (`/compilations` in `APP_ROUTE_PATHS`, `WorkspaceTab` `compilations` in place of `boards`, `compilationsRoute(notebook, path?, { display, note, card })`, `compilationsQuery`, the redirects of [Addresses](#addresses): `/boards`, `legacyGraphRoute`'s targets, a compilation note route and `?zoom`, `kind=compilation`), `components/Header.tsx` and the phone bar (筆記・合輯・設定), `app/useWorkspaceNavigation.ts`, `app/WorkspacePages.tsx`, new `components/compilations/CompilationsPage.tsx` and `CompilationTiles.tsx` (from `BoardsPage.tsx` and `BoardList.tsx`; `lib/board/listing.ts` generalised to every compilation with the display filter), 新增合輯 ▾, `components/NotebookTree.tsx` and `NotebookColumn.tsx` (the 合輯 row and toggle), `app/useCompilations.tsx` (zoom frame gone; `createUntitledCompilation` opens the 合輯 page), `components/EditorModal.tsx` (the compilation frame), `trailCompilation` removed, `CompilationActionsMenu.tsx` (in a pane: 在合輯頁打開), palette commands (「打開合輯」), i18n.
- **Fails without:** `lib/routes.test.ts`: every 合輯 page row of [Addresses](#addresses) parses and builds; each older address redirects as listed (`/boards`, `/boards?board=&note=&card=`, `/graph?lanes=`, a compilation note route with and without `?zoom`, `kind=compilation`). `components/compilations/CompilationsPage.test.tsx`: the list shows every compilation with its display icon and count, the display filter narrows it, `show=board` gives the old 白板 list; 新增合輯 writes an empty custom compilation of the chosen display and opens it; a read-only notebook has no 新增; opening a tile pushes `compilation=`. `Sidebar.test.tsx`: no 合輯 row. `Header.test.tsx`: the pages read 筆記、合輯、設定.
- **Anchor:** `pnpm exec vitest run apps/web/src/lib/routes.test.ts apps/web/src/components/compilations apps/web/src/components/boards apps/web/src/components/Sidebar.test.tsx apps/web/src/components/Header.test.tsx apps/web/src/components/CompilationView.test.tsx`
- **Depends on:** release A merged. **Workspace:** sequential (it owns `routes.ts` and `Header.tsx` for release B).

#### 19. The contents column, display area and note panel

- **Files:** `components/compilations/CompilationsPage.tsx` (two columns), new `components/compilations/ContentsColumn.tsx` (← 合輯, the title menu ▾, search, the book contents component, the 0.53.0 list controls moved from `CompilationListControls.tsx` and the list drawer, folding with `FoldedBookDots`), `components/CompilationView.tsx` (`frame='page'` draws every display, not only the board; `display=` for this visit; the book gets its contents from the column), `components/board/BoardSidePanel.tsx` and `useBoardPanel.tsx` (the note panel for lane cards too; links followed in a book section or the panel open in the panel), 開進 Focus to the Notes page, the tablet drawer and the phone screens, i18n.
- **Fails without:** `CompilationsPage.test.tsx` or `ContentsColumn.test.tsx`: a custom compilation's contents show its chapters and items, a dynamic one's members with read-only filter chips; a row click scrolls the book to its book section, centres the board card, scrolls the lane; a folder item opens the Notes page on that folder; the Select writes `arrangement` for a writable file and sets only `display=` for a read-only one; a board card opens the note panel with `note=`, and 開進 Focus pushes a Notes page entry with the note in the active pane; a compilation item at level 0 expands as a chapter; the tablet width opens the contents as a drawer.
- **Anchor:** `pnpm exec vitest run apps/web/src/components/compilations apps/web/src/components/CompilationView.test.tsx apps/web/src/components/CompilationBook.test.tsx apps/web/src/components/board`
- **Depends on:** slice 18. **Workspace:** isolated worktree `feat/cp-contents`, parallel with slice 20.

#### 20. The lane simplified

- **Files:** `components/CompilationLane.tsx`, `CompilationCard.tsx`, the lane's insertion and drag code (`lib/compilation-drag.ts`, the lane parts of `lib/compilation-insert.ts` and `components/CompilationInsert.tsx`, `lib/compilation-move.ts` if only the lane uses it); the card click calls the page's `onOpenNote`, which slice 19 points at the note panel.
- **Fails without:** `CompilationLane.test.tsx`: no insertion line or drag handle; a card click calls `onOpenNote` with its note; in a pane a card opens in another pane.
- **Anchor:** `pnpm exec vitest run apps/web/src/components/CompilationLane.test.tsx apps/web/src/components/CompilationInsert.test.tsx apps/web/src/lib/compilation-insert.test.ts`
- **Depends on:** slice 18. **Workspace:** isolated worktree `feat/cp-lane`, parallel with slice 19.

### Release C

#### 21. Core: named Focus rules and 轉換

- **Files:** new `packages/core/src/named-focus.ts` (`isNamedFocus`, `fitFocusItems`, `focusFromPanes`, `focusToCompilation`, `compilationToFocus` with its refusals), `compilation.ts` (`compilationFile` applies `fitFocusItems` to a named Focus), `compilation-copy` paths if they need the rule.
- **Fails without:** new `packages/core/src/named-focus.test.ts`: custom + `focus` is a named Focus, dynamic + `focus` is not; `fitFocusItems` drops a note item with no tab and keeps headings, folders and assets; `focusFromPanes` gives items in tree order with `{ item }` tabs and one item for a note open twice; `focusToCompilation` changes only `arrangement` and `size`; `compilationToFocus` keeps a stored tree and adds untabbed note and compilation items to the first pane in item order, builds one pane without a stored tree, keeps non-note items, and refuses a dynamic compilation and one with 101 tabbable items; a round trip gives back the same row.
- **Anchor:** `pnpm exec vitest run packages/core/src/named-focus.test.ts packages/core/src/compilation-focus.test.ts packages/core/src/compilation.test.ts`
- **Depends on:** release B shipped. **Workspace:** isolated worktree `feat/cp-named-focus-core`, parallel with slice 22.

#### 22. Core: converting old named Focuses (the 11/29 slice 10)

- **Files:** new `packages/core/src/focus-conversion.ts` (page, notebooks and taken paths → named Focus files and the deletion).
- **Fails without:** `focus-conversion.test.ts`: the owner's `major-left` example converts to the [example](#example) exactly (node ids pinned); version 2 and 3 pages with sizes; duplicate tab paths become one item tabbed twice; compilation tabs become compilation items; a taken path gets `-2`; an id already used gets a fresh one; same input, same output.
- **Anchor:** `pnpm exec vitest run packages/core/src/focus-conversion.test.ts packages/core/tests/focus-page.test.ts`
- **Depends on:** release B shipped. **Workspace:** isolated worktree `feat/cp-convert-core`, parallel with slice 21.

#### 23. The Notes page Focus over compilation files

- **Files:** the Focus host (`lib/use-focus-tree-mutations.ts`, `lib/use-focus-view-state.ts`, `lib/use-note-focus.ts` and the pieces slice 5 split) reading and writing a named Focus's `focus` and items through `useCompilation` (written after 350 ms of quiet, flushed before unmount; switching tabs or panes writes nothing); view state by compilation id; `?focus=<id>` resolved against the notebook's named Focuses (`lib/use-focus-page.ts`, routes); `app/useFocusNoteNavigation.ts` (`openInFocus` takes notes of other notebooks of the repository); a read-only named Focus opens notes in zoom; `AddToFocusDialog.tsx` targeting the shown Focus.
- **Fails without:** hook tests (`use-note-focus.test.ts`, new `lib/named-focus-host.test.ts`): opening a list note adds an item and an `{ item }` tab; closing its last tab removes the item and keeps a heading item; splitting writes once after quiet; switching tabs writes nothing; a read-only named Focus opens in zoom; `?focus=<id>` shows it and an id of a non-Focus compilation goes to the 合輯 page; a note of another notebook opens in a pane.
- **Anchor:** `pnpm exec vitest run apps/web/src/lib/use-note-focus.test.ts apps/web/src/lib/named-focus-host.test.ts apps/web/src/lib/focus-view.test.ts apps/web/src/components/FocusPane.test.tsx apps/web/src/app/useNoteLinkFocus.test.tsx apps/web/src/lib/routes.test.ts`
- **Depends on:** slice 21. **Workspace:** sequential.

#### 24. The Focus menu

- **Files:** `components/FocusControls.tsx` (預設 Focus and the notebook's named Focuses from the compilation listing, 命名 writing a compilation file through `focusFromPanes`, 重新命名, 刪除, 關閉, 清除, the read-only 「舊的具名 Focus」 entries), the phone Focus button, `app/useShortcutSurface.ts` commands, i18n.
- **Fails without:** `FocusControls.test.tsx` (new or extended): lists 預設 Focus and the named Focuses, not other compilations; 命名 writes a named Focus with items in tree order and resets the default Focus; 刪除 removes the file only; 清除 asks on a named Focus only; a read-only notebook has no 命名; old named Focuses show read-only before conversion. `compilations/CompilationsPage.test.tsx`: the 合輯 list leaves named Focuses out.
- **Anchor:** `pnpm exec vitest run apps/web/src/components/FocusControls.test.tsx apps/web/src/app/useShortcutSurface.test.ts apps/web/src/components/compilations`
- **Depends on:** slice 23. **Workspace:** sequential.

#### 25. 轉換 in the app

- **Files:** new `components/ConvertDialogs.tsx` (轉成合輯 for a named and for the default Focus, 轉成 Focus with its confirmation and disabled reasons), `components/FocusControls.tsx` (轉成合輯…), `CompilationActionsMenu.tsx` (轉成 Focus), the 復原 notice (the existing undo notice of `useDeletionUndo` as the pattern), the navigation with replace, palette commands, i18n.
- **Fails without:** `ConvertDialogs.test.tsx`: a named Focus 轉成合輯 as 書本 writes only `arrangement` and lands on the 合輯 page with it open, replacing the entry; the default Focus 轉成合輯 (開著的筆記) writes a custom file with item tabs and resets the default Focus, (目前的篩選) writes the oldest source shape; 轉成 Focus writes `arrangement: focus` with every note item tabbed and lands on the Notes page with `focus=<id>`; it is disabled with its reason for a dynamic, read-only, outline or over-100 compilation; 復原 restores the previous text or deletes the new file and the default Focus's tree, and is refused after a later change; neither Select offers Focus.
- **Anchor:** `pnpm exec vitest run apps/web/src/components/ConvertDialogs.test.tsx apps/web/src/components/FocusControls.test.tsx apps/web/src/components/CompilationView.test.tsx`
- **Depends on:** slice 24. **Workspace:** sequential.

#### 26. Old named Focus conversion in the app, and release C's data (the 11/29 slice 11)

- **Files:** `apps/local-server/src/app.ts` and a route module (`POST /api/focus-page/convert`, all or nothing), the hosted path (drafts plus deletion), the prompt in the Focus menu, `scripts/lib/workspace-conversion.mjs` if it names the file; then, as release work, the conversion of `~/knowledge-base` and `mygitnotes-demo-scenarios`, and in `~/projects/MyGitNotes-Pro` the re-vendored demo, `apps/site/tests/use-cases.test.ts` and the new `apps/pro-server/tests/demo.test.ts` case.
- **Fails without:** `apps/local-server/tests/focus-page.test.ts` cases: convert writes every file and deletes the Focus file, writes nothing when one target exists; web tests: the prompt shows once per device for a writer, never for a reader; the hosted conversion stages drafts and a deletion; converted files are named Focuses in the menu. Pro: the site test fails against the re-vendored demo until it reads named Focuses.
- **Anchor:** `pnpm --filter "./packages/*" run build && pnpm exec vitest run apps/local-server/tests/focus-page.test.ts apps/web/src/components/FocusConversionNotice.test.tsx`; in Pro, `pnpm exec vitest run apps/site/tests/use-cases.test.ts apps/pro-server/tests/demo.test.ts`
- **Depends on:** slices 22 and 24. **Workspace:** sequential.

### Release D

#### 27. Outlines read as books, and the 大綱 row

- **Files:** new `packages/core/src/outline-book.ts`, the 合輯 page's 大綱 tiles and `compilation=<outline path>` (the book's outline source: read-only contents, 「編輯大綱」 to the Notes page), the outline's ⋯ 「當成書本讀」, `components/NotebookTree.tsx` and `NotebookColumn.tsx` (the 大綱 row and toggle), the list options' 種類 select, `lib/filter-chips.ts`.
- **Fails without:** `outline-book.test.ts` for every rule of [Outline read as a book](#outline-read-as-a-book); a book render test of an outline on the 合輯 page; `CompilationsPage.test.tsx`: outlines listed under 大綱 and opened read-only with no 轉成 Focus; `Sidebar.test.tsx` without the 大綱 row and with the kind in the options menu.
- **Anchor:** `pnpm exec vitest run packages/core/src/outline-book.test.ts apps/web/src/components/compilations apps/web/src/components/Sidebar.test.tsx apps/web/src/components/CompilationBook.test.tsx`
- **Depends on:** release C shipped. **Workspace:** sequential.

#### 28. Documentation

- **Files:** `docs/CONTEXT.md` (工作區呈現 and Focus 與 zoom rewritten with the words of this spec: two pages, named Focus, 轉換, the 合輯 page, the note panel; 頂列, 左側停靠欄, 筆記工具列 and 大綱 entries; 「三種排列」 and 白板頁 gone), `docs/agent/mcp/index.md`, `docs/agent/product/index.md`, `README.md`, `README.zh-TW.md`, this spec's `Implemented` line.
- **Fails without:** none; `rg -n '三種排列|白板頁' docs README*` lists only history notes.
- **Anchor:** `pnpm format:check && rg -n '三種排列|白板頁' docs/CONTEXT.md`
- **Depends on:** slice 27. **Workspace:** sequential.

### Release E

Files named "from slice N" do not exist at `feat/cp-page` yet; that slice creates them. Every other path and symbol was checked there.

| Slice | Feature (decision 16) | Depends on | Workspace |
| --- | --- | --- | --- |
| 29 Card names and the card writer | timestamp names | release D | parallel with 30, 37, 39 |
| 30 Core: filing and suggestions | 放進合輯, suggestions | release D | parallel with 29, 37, 39 |
| 31 Core: the `cards` field | a box's own folder | 30 | sequential after 30 |
| 32 The 放進合輯 dialog | 放進合輯, suggestions | 30 | parallel with 33 |
| 33 新增卡片 and the card composer | add a card in the open box | 29, 31 | parallel with 32 |
| 34 快速卡片 on desktop | quick card | 32, 33 | parallel with 36 |
| 35 快速卡片 on the phone, home screen and share | quick card | 34 | sequential |
| 36 接續這張卡 | Folgezettel | 32, 33 | parallel with 34 |
| 37 連到這裡 | backlinks | release D | parallel with 29, 30, 39 |
| 38 提到但沒連 and 加連結 | unlinked mentions | 37 | sequential |
| 39 The 整理收件匣 skill | inbox skill | release D (written); committed after release E installs locally | other repository |
| 40 Documentation | — | 29–38 | sequential |

#### 29. Card names and the card writer

- **Files:** new `apps/web/src/lib/new-card.ts` (`cardStem(date)`: local `YYYYMMDDHHmmss`; `cardCandidates(directory, stem)`: `<stem>.md`, `<stem>-2.md` …; `INBOX_FOLDER = 'inbox'` and `inboxFolder(notebook)`; `cardTitle(title, body)` for the empty-title rule), `apps/web/src/app/useBoardNoteCreation.ts` (beside `createBoardNote`, `createCard({ notebookId, folder, tags, title, body })` with the same write, rollback receipt and git status refresh: the timestamp name, the title as heading through `buildNewNoteDraft`, the notebook's first status through `noteQueryStatuses`, and a folder accepted when it is the inbox folder or a `cards.folder` that is not in `folders` yet; in a live repository it refuses with `board.cardLive` per [open question E2](#open-questions-release-e)), i18n. `createBoardNote`, `useCreateNote` and `untitledCandidates` are unchanged.
- **Fails without:** new `apps/web/src/lib/new-card.test.ts`: 2026-11-30 15:30:12 local gives `20261130153012`; candidates add `-2` …; an empty title takes the body's first line, cut at 60 characters, and an empty body gives 未命名. `apps/web/src/app/useBoardNoteCreation.test.tsx`: `createCard` writes `<root>/inbox/20261130153012.md` with `id: 20261130153012`, the heading and body given and the notebook's first status, though `inbox` is not among `folders`; a second card in the same second gets `-2`; 25 cards in one folder over 25 seconds all succeed (the untitled cap is not reached); a live repository refuses; hosted stages a draft and its rollback drops it.
- **Anchor:** `pnpm exec vitest run apps/web/src/lib/new-card.test.ts apps/web/src/app/useBoardNoteCreation.test.tsx apps/web/src/app/useCreateNote.test.tsx apps/web/src/lib/new-note.test.ts`
- **Depends on:** release D shipped. **Workspace:** isolated worktree `feat/zk-card-writer`, parallel with 30, 37 and 39.

#### 30. Core: filing and suggestions

- **Files:** new `packages/core/src/compilation-filing.ts`: `compilationsContaining(note, rows, notes)` (the body of today's `boardsContaining` without `isBoardRow`), `filingPlan(row, notes, notebooks, at?)` (custom: the row with `note` items added at the end, after an item id or at a chapter's end, notes already present skipped; tag: the tag to add; folder: the folder to move to when it is in the notes' notebook; refusals `filter`, `otherNotebook`, `readOnly`, `full` past `COMPILATION_MAX_ITEMS`, and the nesting refusals of `compilation-nesting.ts`), `suggestCompilations(note, rows, links, members)` (score and reasons, rows shown as 卡片盒 first, then score, then last edit). `packages/core/src/compilation.ts`: `boardsContaining` becomes `compilationsContaining(…).filter(isBoardRow)`; `packages/core/package.json` (a `./compilation-filing` export beside `./compilation`).
- **Fails without:** new `packages/core/src/compilation-filing.test.ts`: a note in a custom compilation, in a tag one by its tag and in a folder one by its folder is contained in all three and in none other; `filingPlan` appends, inserts after a given item, lands at a chapter's end, skips a present note, refuses a general filter, a folder of another notebook, a full compilation and a compilation item that holds compilation items; a tag plan names the tag and a folder plan the folder; `suggestCompilations` ranks a compilation with two linked members above one with one, gives the reason counts and shared tags, and puts a 卡片盒 with score 0 above a book with score 2. `packages/core/src/compilation.test.ts`: `boardsContaining` gives what it gave before.
- **Anchor:** `pnpm exec vitest run packages/core/src/compilation-filing.test.ts packages/core/src/compilation.test.ts packages/core/src/compilation-nesting.test.ts`
- **Depends on:** release D shipped. **Workspace:** isolated worktree `feat/zk-filing-core`, parallel with 29, 37 and 39.

#### 31. Core: the `cards` field

- **Files:** `packages/core/src/compilation-format.ts` (`cards: { folder }` in `knownCompilationFields`, validated in `parseCompilation`), `compilation.ts` (`CompilationRowBase`, `compilationRow`, `compilationFile`, `copyCompilation`), `compilation-yaml.ts` (field order: after `focus`), `compilation-text-edits.ts` (`relocateCompilation` rewrites `cards.folder`), `compilation-merge.ts` (one value), `compilation-filing.ts` (`cardFolder(row, notebook)`: `cards.folder`, a folder source's folder, else the inbox folder).
- **Fails without:** `packages/core/src/compilation.test.ts`: `cards.folder` reads, writes after `focus`, and survives `compilationFile(compilationRow(…))`; a folder outside every notebook makes the file invalid naming `cards`. `packages/core/tests/compilation-moves.test.ts`: moving the folder rewrites `cards.folder`. `packages/core/src/compilation-merge.test.ts`: one side's change wins, both changing it differently conflicts. `packages/core/tests/compilation-extensions.test.ts`: a file with `cards` read by a schema without the field keeps it as an external field (the rollout claim). `packages/core/src/compilation-filing.test.ts`: `cardFolder` for custom with and without `cards`, tag, folder and filter rows.
- **Anchor:** `pnpm exec vitest run packages/core/src/compilation.test.ts packages/core/tests/compilation-moves.test.ts packages/core/src/compilation-merge.test.ts packages/core/tests/compilation-extensions.test.ts packages/core/tests/compilation-field-writes.test.ts packages/core/src/compilation-filing.test.ts`
- **Depends on:** slice 30. **Workspace:** sequential after 30 (both edit `compilation.ts` and `compilation-filing.ts`).

#### 32. The 放進合輯 dialog

- **Files:** new `apps/web/src/components/FileIntoCompilationDialog.tsx` (the list, search, notebook select, 「接在哪張卡片後」 step; its list is exported as `CompilationPicker` for slices 34 and 36), new `apps/web/src/app/useFileIntoCompilation.ts` (the `useOutlineActions` pattern: one dialog at a time, writes through `useCompilations(notebookId, notebooks)` for items, the bulk tag path of `useBulkNoteActions` for tags, `useNoteMove` for folders), new `apps/web/src/lib/filing-actions.tsx` (a context like `lib/outline-actions.tsx`, read by `NoteEditor.tsx`), `components/note-editor/NoteActionsMenu.tsx` (`onFileInto`, 「放進合輯…」 beside 加入大綱), `components/note-editor/PhoneNoteChrome.tsx`, `app/useBulkToolbar.tsx` and `components/BulkActionsToolbar.tsx` (the multi-select entry), `App.tsx` (the dialog), i18n. The graph comes from `useNoteGraph`, the links' membership from `linkedNotes` (`lib/board/drawer.ts`).
- **Fails without:** new `apps/web/src/components/FileIntoCompilationDialog.test.tsx`: lists every compilation of the notebook but named Focuses, 卡片盒 first and marked; a linked compilation shows its reason and ranks first in its group; one holding the note reads 「已在」 and is disabled; a general filter and a folder of another notebook are disabled with their reasons; choosing a custom compilation and an item writes one `note` item after it; a tag compilation adds the tag; a folder compilation moves the note. `apps/web/src/components/note-editor/NoteEditorToolbar.test.tsx`: the ⋯ has 「放進合輯…」 for a writable workspace and not for a reader. A multi-select test (new `apps/web/src/components/BulkActionsToolbar.test.tsx`): three notes filed into a custom compilation give three items in selection order, one already present skipped and counted.
- **Anchor:** `pnpm exec vitest run apps/web/src/components/FileIntoCompilationDialog.test.tsx apps/web/src/components/note-editor/NoteEditorToolbar.test.tsx apps/web/src/components/BulkActionsToolbar.test.tsx apps/web/src/components/AddToOutlineDialog.test.tsx apps/web/src/app/useOutlineActions.test.tsx`
- **Depends on:** slice 30. **Workspace:** isolated worktree `feat/zk-file-into`, parallel with 33.

#### 33. 新增卡片 and the card composer

- **Files:** new `apps/web/src/components/CardComposer.tsx` (title line, body, 存檔, 存檔並打開, Mod+Enter, Esc with the loss prompt; shared by slices 34 and 36), `components/compilations/ContentsColumn.tsx` (from slice 19: the ＋ menu's 「新增卡片」 and the composer at the top of the column), `components/CompilationListControls.tsx` (the choice in its ＋ menu), `lib/compilation-insert.ts` (`InsertChoice` gains `card`), `components/CompilationView.tsx` (its insert context creates a card through `createCard` into `cardFolder(row)` and appends the item with `insertIntoRow`, rolling back as `insertNewNote` does when the compilation cannot hold it; 存檔並打開 calls the page's `onOpenNote`), `components/CompilationDialogs.tsx` (`CompilationEditRow` and the 編輯 dialog's 「新卡片放在」), i18n.
- **Fails without:** new `apps/web/src/components/CardComposer.test.tsx`: Mod+Enter calls save with title and body and clears; Esc with text asks first. `apps/web/src/components/compilations/ContentsColumn.test.tsx` (from slice 19): in a custom compilation 「新增卡片」 and two Mod+Enter saves write two cards into `cards.folder` and two items at the end in order; without `cards` they go to the inbox folder; in a tag compilation the card carries the tag and no item is written; a general filter shows it disabled with the reason; 存檔並打開 opens the note panel with `note=`. `apps/web/src/components/CompilationDialogs.test.tsx`: the 編輯 dialog writes and clears `cards.folder`. `apps/web/src/lib/compilation-insert.test.ts`: a card whose item cannot be placed is rolled back.
- **Anchor:** `pnpm exec vitest run apps/web/src/components/CardComposer.test.tsx apps/web/src/components/compilations apps/web/src/components/CompilationDialogs.test.tsx apps/web/src/lib/compilation-insert.test.ts apps/web/src/components/CompilationView.test.tsx`
- **Depends on:** slices 29 and 31. **Workspace:** isolated worktree `feat/zk-new-card`, parallel with 32.

#### 34. 快速卡片 on desktop

- **Files:** new `apps/web/src/components/QuickCardSheet.tsx` (`CardComposer`, the 「放進」 picker from `CompilationPicker` with 「不放（收件匣）」 first, the tags field, the notice), new `apps/web/src/app/useQuickCard.ts` (open state, the save: `createCard` into the inbox folder or `cardFolder` of the picked compilation, then the item, tag or nothing by `filingPlan`), `app/useAppCommands.ts` (command `card.quick`, 「快速卡片」, write access required), `lib/keyboard/keymap.ts` (`entry('card.quick', 'general', ['global'], 'dispatcher', ['Mod+Alt+N'], { phase: 'capture' })`), `App.tsx`, i18n.
- **Fails without:** new `apps/web/src/components/QuickCardSheet.test.tsx`: Mod+Alt+N opens it on the Notes and 合輯 pages; 「不放（收件匣）」 is chosen on each opening; saving with it writes `<root>/inbox/<stamp>.md` with the first status and closes; picking a custom compilation also writes its item; picking a tag compilation adds the tag; the open compilation is the picker's first compilation on the 合輯 page; a hosted save's notice counts the waiting drafts; a reader gets no command. `apps/web/src/lib/keyboard/keymap.test.ts`: `Mod+Alt+N` is bound once. `apps/web/src/components/KeyboardShortcuts.test.tsx`: help lists 「快速卡片」.
- **Anchor:** `pnpm exec vitest run apps/web/src/components/QuickCardSheet.test.tsx apps/web/src/lib/keyboard/keymap.test.ts apps/web/src/components/KeyboardShortcuts.test.tsx apps/web/src/lib/commands/registry.test.tsx`
- **Depends on:** slices 32 and 33. **Workspace:** isolated worktree `feat/zk-quick-card`, parallel with 36.

#### 35. 快速卡片 on the phone, home screen and share

- **Files:** `components/Header.tsx` (`mobile-nav-create`: a tap calls a new `onQuickCard`, a 500 ms press or `contextmenu` calls `onCreateNote`), `components/QuickCardSheet.tsx` (the `PhoneSheet` variant and 「新增完整筆記」), `apps/web/public/site.webmanifest` (`shortcuts`, `share_target`), `lib/routes.ts` (`/capture` in `APP_ROUTE_PATHS`, so `capture` joins `APP_ROOT_SEGMENTS` and the demo's `RESERVED_SCENARIOS`; `parseCaptureRoute`), `app/useWorkspaceNavigation.ts` (opens the Notes page with the sheet and replaces the entry), `pwa/sw-routing.ts` if the app shell is not served for `/capture` already, i18n.
- **Fails without:** `apps/web/src/components/Header.test.tsx`: a tap on ＋ opens the sheet and a long-press calls `onCreateNote`; a reader has no ＋. `apps/web/src/lib/routes.test.ts`: `/capture?title=a&text=b&url=https://x` parses into the sheet's title and body. New `apps/web/src/pwa/manifest.test.ts`: the manifest's shortcut and `share_target` point at `./capture` with `title`, `text`, `url`. `apps/web/src/pwa/sw-routing.test.ts`: `/capture` is served the app shell offline. `apps/web/src/app/useDemoScenario.test.tsx` stays green with `capture` reserved.
- **Anchor:** `pnpm exec vitest run apps/web/src/components/Header.test.tsx apps/web/src/components/QuickCardSheet.test.tsx apps/web/src/lib/routes.test.ts apps/web/src/pwa apps/web/src/app/useDemoScenario.test.tsx apps/web/src/components/PhoneSheet.test.tsx`
- **Depends on:** slice 34. **Workspace:** sequential.

#### 36. 接續這張卡

- **Files:** new `apps/web/src/app/useContinueCard.ts` (which compilation: the open one, the one holding the note, or `CompilationPicker` limited to custom compilations with 「不放進合輯」; `createCard` with the body 「接續：」 and `noteMarkdownLink(card, A.path, A.title)`; the item right after A's through `filingPlan`; then opens the card), `lib/filing-actions.tsx` (from slice 32: `continueCard`), `components/note-editor/NoteActionsMenu.tsx` and `PhoneNoteChrome.tsx` (「接續這張卡」), `components/compilations/ContentsColumn.tsx` (from slice 19: the note row's ⋯), i18n.
- **Fails without:** new `apps/web/src/app/useContinueCard.test.tsx`: in the open custom compilation the card's item lands right after A's and its body starts with the link to A, while A's text is unchanged; on the Notes page a note in exactly one custom compilation continues there without asking; in two it asks; in none 「不放進合輯」 writes the card with the link and no item; the card opens in the note panel on the 合輯 page and in the active pane on the Notes page. `apps/web/src/components/compilations/ContentsColumn.test.tsx`: the row ⋯ offers it for a note row of a writable custom compilation only.
- **Anchor:** `pnpm exec vitest run apps/web/src/app/useContinueCard.test.tsx apps/web/src/components/compilations apps/web/src/components/note-editor/NoteEditorToolbar.test.tsx`
- **Depends on:** slices 32 and 33. **Workspace:** isolated worktree `feat/zk-continue`, parallel with 34.

#### 37. 連到這裡

- **Files:** `apps/web/src/lib/panel-context.tsx` (`DocumentToolId` and `DOCUMENT_TOOL_IDS` gain `links`), `components/note-editor/types.ts` (`NotePanelMode` gains `links`), `components/note-editor/NoteDocumentPanel.tsx` (the 「連結」 tab and its section), `components/note-editor/phone-tools.ts` (`PHONE_TOOLS`), new `components/note-editor/NoteLinksPanel.tsx`, new `apps/web/src/lib/backlinks.ts` (`backlinks(graph, noteRefKey)`), i18n.
- **Fails without:** new `apps/web/src/lib/backlinks.test.ts`: links whose target is the note, without itself, one row per source, by title; a draft's new link counts (graph with drafts overlaid). New `apps/web/src/components/note-editor/NoteLinksPanel.test.tsx`: lists them with notebook; a click opens the note through the given opener; none reads 「還沒有筆記連到這裡」. `apps/web/src/components/note-editor/useNoteDocumentPanel.test.ts`: the `links` tab opens and closes like the others.
- **Anchor:** `pnpm exec vitest run apps/web/src/lib/backlinks.test.ts apps/web/src/components/note-editor/NoteLinksPanel.test.tsx apps/web/src/components/note-editor/useNoteDocumentPanel.test.ts packages/core/tests/note-graph.test.ts`
- **Depends on:** release D shipped. **Workspace:** isolated worktree `feat/zk-backlinks`, parallel with 29, 30 and 39.

#### 38. 提到但沒連 and 加連結

- **Files:** `apps/web/src/lib/backlinks.ts` (`findUnlinkedMention(content, title)`: the first occurrence outside links, wikilinks, code and frontmatter, or none; `linkMention(content, mention, link)`), `components/note-editor/NoteLinksPanel.tsx` (the second list: `fetchNoteQuery` with `q` set to the title in the note's repository, at most 50 candidates, confirmed with `lookupNotes(…, { content: true })`; 加連結), `lib/outline-actions.tsx` or a sibling (open the mentioning note, then replace in its editor once it is shown, as the outline insertion waits for its note), i18n.
- **Fails without:** `apps/web/src/lib/backlinks.test.ts`: a mention in plain text is found; one inside `[…](…)`, `[[…]]`, inline or fenced code or frontmatter is not; a one-character title finds none; `linkMention` replaces only the first unlinked occurrence. `apps/web/src/components/note-editor/NoteLinksPanel.test.tsx`: a candidate whose text has the title only inside a link is dropped; backlinks are not repeated; 加連結 opens the note and its editor text then holds the link; a reader sees no 加連結.
- **Anchor:** `pnpm exec vitest run apps/web/src/lib/backlinks.test.ts apps/web/src/components/note-editor/NoteLinksPanel.test.tsx apps/web/src/app/useOutlineActions.test.tsx`
- **Depends on:** slice 37. **Workspace:** sequential.

#### 39. The 整理收件匣 skill

- **Files:** in `~/knowledge-base` (`wayne930242/knowledge-base`), new `.agents/skills/organizing-inbox/SKILL.md` (frontmatter `name: organizing-inbox` and a description that names 整理收件匣, 整理這張 and the inbox notebooks; the steps of [整理收件匣](#整理收件匣-a-skill-not-app-code); search with the checkout's files locally, `search_notes` and `list_notes` over MCP; no compilation edits). Written in the knowledge base's own skill language and style (its `AGENTS.md`, the other skills under `.agents/skills/`). No MyGitNotes code.
- **Fails without:** none (a skill). Checked by hand: in a local Pi session of the knowledge base, 「整理這張」 on one `newsroom` inbox item gives proposed cards, a compilation and links, and writes nothing unless asked.
- **Anchor:** `rg -n '^name: organizing-inbox$' ~/knowledge-base/.agents/skills/organizing-inbox/SKILL.md`, and the Agents page lists the skill for the knowledge base's root workspace.
- **Depends on:** release D shipped to write it; committed to the knowledge base after release E is installed locally, since it names 放進合輯. **Workspace:** the knowledge base repository, parallel with 29, 30 and 37; never pushed without the owner.

#### 40. Documentation

- **Files:** `docs/CONTEXT.md` (卡片盒 for the 河道 entry with the code names kept, 卡片 (a card) beside 卡片（白板）, 收件匣資料夾, 快速卡片, 放進合輯, 接續這張卡, 連到這裡, and Focus as the desk and 卡片盒 as the box), `docs/agent/mcp/index.md` (the `cards` field), `docs/agent/product/index.md`, `README.md`, `README.zh-TW.md`, this spec's `Implemented` line.
- **Fails without:** none; `rg -n 'cards:' docs/agent/mcp/index.md` lists the field.
- **Anchor:** `pnpm format:check && rg -n 'cards' docs/agent/mcp/index.md && rg -n '快速卡片' docs/CONTEXT.md`
- **Depends on:** slices 29–38. **Workspace:** sequential.

## Open questions

**Decided 2026-11-30:** the owner chose the default of all five (1 replace the 白板 page, no 書本 page; 2 the default Focus has no display; 3 items follow tabs; 4 notes open in the note panel; 5 轉成合輯 moves the default Focus). Release A ships as 0.55.2 with the hotfix on `fix/contents-column` (the column is released on a list pick); slice 17's removal of the takeover ships with release B.

Each has a default the slices implement unless the owner answers otherwise.

1. **Top pages.** The 合輯 page takes the 白板 page's place and there is no 書本 page: 筆記・合輯・設定. Default: yes; `/boards` lands on the 合輯 list filtered to 白板, and the 白板 page's list, board frame and note panel become the 合輯 page's. Reason: the 白板 page already is a list page plus one compilation full-window, the board is one display among three, and a separate 書本 page would list the same files. The alternative keeps 白板 as a fourth top page that opens the 合輯 page with `show=board`.
2. **The default Focus's own display.** Decision 6 lets the default Focus record a default display. With two pages the Notes page shows only Focus. Default: the default Focus has none; to read the filtered notes as a book, 轉成合輯 → 目前的篩選. The alternative puts an unsaved 「目前的篩選」 entry at the top of the 合輯 list, shown in a display this device remembers.
3. **A named Focus's items follow its tabs.** Opening a note adds an item; closing its last tab removes it, as named Focuses behave today. This replaces 11/29 open question 3 for named Focuses (there is no list of its items to remove them from). Default: yes. The alternative keeps closed notes as hidden items, which come back when it is converted to a compilation.
4. **Where notes open from the 合輯 page.** Default: board and lane cards and followed links open in the note panel on the 合輯 page, 開進 Focus sends a note to the Notes page, and quick open always goes to the Notes page. The alternative sends every open straight to the Notes page's Focus.
5. **轉成合輯 of the default Focus moves it.** Default: the default Focus resets to one empty pane, as 命名 does today, with 復原. The alternative copies: the new compilation is written and the default Focus keeps its tabs.

The 11/29 open questions 1 (no saved search), 2 (a hosted named Focus's tab edits are drafts) and 4 (the lane loses drag) keep their defaults.

## Out of scope

- Nesting deeper than one level; Focus inside a Focus pane; Focus on the 合輯 page.
- Storing splitter drags in the file; sharing the default Focus.
- A filter over several notebooks; live-state filters in a saved compilation.
- Editing an outline's structure from its book; outlines in the Focus, lane or board display.
- Removing `/api/focus-page` and the Focus file reader (a later cleanup).
- MCP tools specific to compilations or Focus.
- Release E leaves out: 拆成卡片 (extract a selection into a card) and 逐張處理收件匣 (the proposal's 9 and 10); card templates with an `{{id}}` placeholder, and the web New honouring a template's `path`; a random card; an orphan-note chip; writing a back link into the card a 接續 continues; compilations defined by links; timestamp names for 新增筆記 and the board's 卡片 tool; remembering the last 快速卡片 destination.
