Status: approved
Proposed at: 2026-11-29
Approved at: 2026-11-29
Implemented: none
Design: three decision rounds with the owner on 2026-11-29 (`/tmp/design-focus-compilation/design.md`, `design2.md`, and a third round answered in conversation); the code map of base `38ce4091` (0.50.0).
Approved from: the owner's statements under [Owner decisions](#owner-decisions). Round 2's "pages are views" model is superseded by round 3; its outline and notebook answers stand.
Assumes: `feat/compilation-as-focus` (book and lane sections are Focus-pane editors, one shared note toolbar, the icon-only reading toggle) has landed on `core` before slice 1.

# Focus becomes a display of compilations

A compilation is a set of notes chosen by a filter: a **static** filter (the item list of a custom compilation) or a **dynamic** one (a query). Focus, 書本, 河道 and 白板 are four ways to **display** any compilation. The Notes page is the one place that displays compilations: what it shows is always an open compilation, and its list column is that compilation's list. The everyday Notes page is the **default compilation**: the list the Notes filters pick, displayed as Focus, and kept only on this device. A named Focus is a saved compilation file. The 白板 and 書本 pages are shortcuts that list compilations and open one in their display. The Files page moves into Settings, the sidebar loses its 大綱 and 合輯 rows, and an outline note can be read as a book.

The Focus display is the reference for every other display: the book, lane and board use the Focus pane's components, header and note toolbar, and look like it.

## Words

- **Display (顯示方式)**: Focus, 書本 (book), 河道 (lane, in three card sizes) or 白板 (board). Replaces "arrangement (排列)" in the interface; the file field keeps its name `arrangement`.
- **Default display (預設顯示方式)**: the display a compilation opens in, stored as `arrangement` (and `size` for the lane).
- **Open compilation (打開的合輯)**: the compilation the Notes page shows. Exactly one at a time.
- **Default compilation (預設合輯, shown as 「預設 Focus」)**: the unsaved compilation of a notebook on this device: the Notes filters as its dynamic filter, the default Focus's pane tree, and its default display. It replaces "the Default Focus"; the interface keeps the name 預設 Focus because its default display is Focus.
- **List column (清單欄)**: the Notes page's left column (today's 左側停靠欄 and the browse region). It always shows the open compilation's list.
- **Display area (顯示區)**: the rest of the Notes page, showing the open compilation in its display.
- **Compilation menu (合輯選單)**: the top bar's menu that replaces the Focus menu.
- **Loose tab (散頁)**: a tab of a custom compilation's Focus that names a note which is not one of its items.
- A *section* is still a board's 區塊 (whiteboard spec); a book's 節 is written *book section*.

## Owner decisions

Verbatim, 2026-11-29, in order; a later statement wins where they differ.

1. 「現在合輯的五模式，根本應該擴充六模式，第六個就是 focus，然後 focus 直接改成合輯的一種，預設 focus 就是沒存檔的合輯。現在的 focus tab 有點像是把合輯目錄另外拉出那種感覺。其實我有點後悔當初把他們分開」
2. 「focus 只有 current 的存在電腦裡面吧？建立有名字的 focus 我認為就是建立合輯。基本上合輯就是 focus，focus mode 只是一種顯示方式，其實更像是 screen mode。就像白板是一種獨立的合輯顯示方式一樣，我覺得比較複雜的合輯顯示方式也可以額外拉出，檔案反而超級少用」
3. 「基本上所有 UI 都應該直接以 focus mode 為準（我調最久）出發，工程和結果上都是」
4. Round 1. The Focus pane layout goes into the compilation file: 「進入合輯檔案」. Old named Focuses (`.github-notes-focus.yaml`): 「第一次載入的時候建議使用者轉換，一鍵轉換。本地你幫我轉就好（其實搞不好根本沒 user，我自己轉好就好，這只是以防萬一）」. The Files page: 「收進設定吧」. The top pages: 「我想像的三個應該就是 筆記、（大綱、河道、書本 這三個如何統合？）、白板、設定。這樣 筆記 那邊就不需要再有兩個大綱、合輯按鈕（btw 現在在書本顯示下，有一個 bug 是我會直接卡死操作，回到一般目錄的唯一方式剩下我必須先切換上面的顯示，這其實不對，但隨著我們把合輯分頁拆出，應該就會乾淨）。河道模式很難用，可以考慮拿掉，或退化成只是一種顯示方式。」
5. Round 2, still valid. Outlines are read as books: an outline note stays a note, and it can open as a book whose contents are the outline's tree (several levels), whose linked notes become book sections in order and whose link-less items become headings. Notebooks follow the repository: the Focus display may open notes of any notebook of the same repository.
6. Round 3, the model: 「現在的 notes 頁面就是透過篩選器決定 list 的合輯，而合輯就是透過指定的動態或是靜態的 filter 所構成的 focus。他們都可以切換多 notes 的顯示方式，包括 focus、書本、河道、白板等。並且支持一階巢狀。可以記錄預設的合輯的顯示模式（預設 focus 也可以有記錄預設的顯示模式）。」 With the answers: (a) the Notes page is the one place that displays any compilation (the filter-defined list, the default Focus, a saved compilation) with one display switch (Focus / 書本 / 河道 / 白板); each compilation records its default display; the 白板 page (and a 書本 page if wanted) only lists compilations and opens one in that display. (b) 河道 stays as a simple display: cards in thumbnail, small or medium, no in-place editing, no insertion lines; a click on a card opens it in Focus (「退化成只是一種顯示方式」). (c) One level of nesting: an item may be a compilation, which may not itself contain compilations; a nested compilation shows in its own default display (in a Focus pane a book shows as a book; inside a book it becomes a chapter expanding its items). (d) Round 4: 「focus 只能是最上階（主要是我想不到 focus in focus 的介面會長怎樣，tab 顯示應該要是最上階）」; a nested compilation whose default display is Focus shows as a book (coordinator's call).
7. Also decided: the default Focus is the unsaved compilation kept on this device (items or filter, the Focus tree, its default display); naming it saves `<name>.compilation.yml`; device-only view state (active pane, shown tab, splitter ratios) is kept per compilation; Focus is the reference UI (book, board and lane reuse Focus components and look); the compilation header comes from the Focus pane header, with the display switch as a Select and the rarely used actions (study, arrange, edit order) in ⋯; the shared note toolbar is the Focus pane's toolbar without the commit status; the Notes sidebar loses its 大綱 and 合輯 rows; the Files page goes under Settings; the top pages are 筆記, an optional 書本 page, 白板 and 設定.
8. Rollout: three releases, read first. Each release ships every edition in order (community `core` → knowledge-base-core → Pro → docs.moldplan), installed locally first for the owner to check.

## The model

| | Its list | Its Focus tabs name | Kept |
| --- | --- | --- | --- |
| **Default compilation** of a notebook | the notes the Notes filters pick (dynamic) | any note of the repository, by path | on this device |
| **Saved dynamic compilation** | the notes its stored filter picks | any note of the repository, by path | `<name>.compilation.yml` |
| **Saved custom compilation** | its items, in order, with chapters | an item by id, or a note outside it by path (a loose tab) | `<name>.compilation.yml` |
| **Outline read as a book** (slice 14) | the outline's tree | (book only) | the outline note itself |

- A compilation's **list** is what the book, lane and board display and what the list column shows. Its **Focus** is a pane tree of tabs beside that list. Opening, closing or moving a tab never changes the list: closing the last tab of an item leaves the item in the compilation, as closing a tab of the default Focus leaves the note in the Notes list. Removing an item is done in the list column, the book or the board.
- A custom compilation's tab names an item by id, so the same item may sit in several panes (once per pane), and renaming or moving the note needs no rewrite of the tab. A note opened into its Focus that is not an item (a link followed in a pane, quick open) becomes a loose tab by path; the tab's menu offers 「加入合輯」, which adds the note as the last item and turns the tab into an item tab. An explicit add (the 「加入 Focus」 dialog, which now targets the open compilation) adds the item at once.
- A dynamic compilation's tabs name notes by path; a tab whose note is not a member is still shown, as the default Focus keeps a note open when the filters change.
- Heading, folder, asset and YouTube items are never tabs; the Focus display shows note items and compilation items only. The rest still show in the list column, and in the book, lane and board.
- Saving the default compilation is how a Focus is named: see [Saving](#saving-the-default-compilation).

## What a person sees

### The Notes page

```
┌ top bar: 工作區 · 筆記 書本 白板 設定 · [合輯選單 ▾] [Focus ▾] [⋯] [窗格配置] [＋] · 筆記本 · Agent · 快速開啟 ┐
├ list column ─────────────┬ display area ─────────────────────────────────────────────────┤
│ <open compilation> ✕     │ ┌ tab bar: tabs …  pane menu ┐ ┌ pane ┐                    │
│ search · options         │ │ note editor (Focus pane)         │ │      │              │
│ list / contents          │ └──────────────────────────────────┘ └──────┘              │
│ ── folders and chips ──  │   (or the open compilation as 書本 / 河道 / 白板)              │
└──────────────────────────┴────────────────────────────────────────────────────────────┘
```

- The page always shows one open compilation. Opening a notebook shows the one this device showed last there (today's `last`), else the default compilation.
- **List column.** Always the open compilation's list, under a header naming it:
  - *Default compilation*: today's list column unchanged: search, list options, list / 資料夾 / 看板 views, the folder tree and chips, the kanban beside a one-pane Focus and the folded status list. The header shows the path and count as today and has no ✕.
  - *Saved custom compilation*: its contents: chapters and items in order, the book contents component of 0.50.0 (drag and Alt+arrow reorder, 新增章, 加入筆記, a row's 從合輯移除). The header names the compilation and has ✕ 「關閉合輯」, which shows the default compilation again. Search narrows the rows for this visit.
  - *Saved dynamic compilation*: the note list (list or 資料夾 view, no kanban) run with the compilation's filter; the filter shows as read-only chips where the default compilation has its folder tree and chips, and ⋯ 「編輯篩選」 opens the compilation's edit dialog. Search narrows it for this visit; the search is not part of the filter. The header has ✕ like a custom one.
  - A click on a row goes to that item in the current display: Focus opens it in the active pane, the book scrolls to its book section, the lane scrolls to its card, the board centres and selects its card. A compilation row in Focus opens it in the active pane (see [Nesting](#nesting)).
  - The list column folds as today. It is never replaced by something else, so the 0.49.0 book-contents column (and the trap the owner reported, where only the display switch got back to the notebook list) goes: a book's contents are the list column itself, and ✕ or the compilation menu always gets back to the notebook's list.
- **Display area.** The open compilation in its display:
  - *Focus*: the pane tree as today (split, merge, drag to edges, D1–D14 of the split-tree decision). The default compilation's Focus is exactly today's default Focus, and an empty one still lets the list column take the full width.
  - *書本*: the book; on a desktop its contents are the list column, so the book body takes the display area. On a phone, or nested in a pane, the book keeps its own contents drawer (today's `drawer` and `book` places).
  - *河道*: the simple lane of [Lane simplified](#lane-simplified).
  - *白板*: the board with its 筆記庫 drawer and side panel, as the 白板 page draws it today (tools, minimap; a card opens in the side panel; 「開進 Focus」 shows the compilation's Focus display with the note opened in its active pane).
  - The default compilation shown as 書本, 河道 or 白板 displays the notes the filters pick, in the list's sort; its board positions stay on this device.
- **Display switch.** A `Select` in the open compilation's header, which is the Focus pane header (one row, the pane header's height and buttons): 「Focus」「書本」「白板」「河道・縮圖」「河道・小」「河道・中」. In the Focus display a tree of panes has no single header row, so the Select and the compilation's ⋯ sit in the top bar right after the compilation menu, where 窗格配置 is; in the other displays they sit in the compilation header. Choosing writes the default display (`arrangement`, `size`) of a writable saved compilation, as switching arrangement writes today, and records it on this device for the default compilation. For a read-only compilation the choice holds for the visit (`display=` in the address). Before switching, open editors are saved (E8).
- **Header ⋯** holds the rarely used actions: 學習, 排列項目 (custom), 編輯順序 (dynamic manual order), 編輯篩選 (dynamic), 重新命名, 編輯, 複製, 刪除. 加入 (＋) and the status query stay visible in the header.
- **Note toolbar.** One shared note toolbar for every display: the Focus pane's toolbar without the commit status, as `feat/compilation-as-focus` built it for book and lane.
- **Opening a note.** From the list column into the active pane (Focus display), or to the item in the current display. Links followed inside a pane open in that pane (loose tab in a custom compilation). Quick open and the palette open into the open compilation's active pane, switching to its Focus display when another display is shown. A note of another notebook of the repository opens in a pane too (owner decision 5; the single-notebook rule `foreignFocusTab` goes). Templates still open in zoom. Zoom is unchanged for notes and closes back to the open compilation.
- **Read-only** compilations (no write access, a hosted reader, a demo visitor before the demo's own editing): every display shows; tabs can be switched; any change that would write (opening a new tab, splitting, adding, reordering) is refused and the note opens in zoom instead (today's `readonly` result). The default compilation is always writable: it lives on the device.

### The compilation menu

The top bar's split button before the notebook menu, on the Notes page only (desktop and tablet; on a phone it is a 合輯 button in the list screen's top row, opening the same menu as a sheet). Its face shows the open compilation's display icon and title (「預設 Focus」 for the default).

- **預設 Focus**, then the notebook's compilations (title, display icon, chapter or member count), radio-checked on the open one, with a search field once there are more than 10. This list replaces the sidebar's 合輯 row.
- **新增合輯**: a custom compilation 未命名合輯 at the notebook root (the path rule of today's 新增合輯), default display Focus, opened at once with one empty pane.
- **存成合輯…** (default compilation only): see below.
- **重新命名**, **刪除** (deleting removes the file only, never a note), **關閉** (shows the default compilation) for a saved one.
- **清除**: closes every tab (the Focus becomes one empty pane). Immediate on the default compilation; on a saved one it asks first, since it writes the file. The list is not touched.
- **轉換舊的具名 Focus（N）**, while the repository still has them: see [Converting named Focuses](#converting-named-focuses).
- The 窗格配置 menu (split right, split down, merge all) stays beside it and acts on the open compilation's Focus; it is hidden in other displays.
- Palette commands follow: 「切換 Focus」 becomes 「打開合輯」; split, merge, clear and cycle commands act on the open compilation.

### Saving the default compilation

存成合輯 asks for a name and one choice:

- **開著的筆記（自訂合輯）**, the default: a custom compilation whose items are the distinct notes open in the panes, in tree order (panes depth first, tabs in order), and whose `focus` names them by id. This is today's 命名.
- **目前的篩選（動態合輯）**: a dynamic compilation whose filter is the Notes filters in force, and whose `focus` keeps the open tabs by path.

The file is `<notebook root>/<compilationSlug(name)>.compilation.yml` (unique), `title` is the name, the default display is the default compilation's current one, and on this device the board positions of an unsaved board come along. The new compilation becomes the open one and the default compilation's Focus resets to one empty pane, as naming does today. A read-only notebook has no 存成合輯. In a hosted repository the file is a browser draft committed from Changes.

### Nesting

An item, or a member of a dynamic compilation, may be a compilation; that compilation's own compilation items are not expanded (one level).

- **In a Focus pane**, a compilation tab shows the compilation in its own default display, framed as a pane (today's `frame: 'pane'`): a book reads as a book with its contents drawer, a lane as cards, a board as a board whose cards open in another pane. Focus is top-level only: a nested compilation never shows as Focus; when its default display is Focus it shows as a book. The pane header's ⋯ has 「打開這個合輯」, which makes it the open compilation.
- **In a book**, a nested compilation takes one item's place. Before the first heading it is a chapter titled with its title whose book sections are its items; inside a chapter it is a book section whose items are subsections. Its own headings become headings one level down; the contents never go deeper than chapter, book section, subsection, so a deeper level is flattened into the subsection level.
- **In a lane or on a board**, it is one card (title, display icon, count). A click in a lane opens it in the Focus display like any card; on a board it makes it the open compilation (a history entry; Back returns to the board).
- **Second level.** A compilation item of a nested compilation shows as a row or card naming it, which opens it as the open compilation; it never expands.
- **Writes refused**: adding a compilation to itself; adding a compilation that itself holds compilation items (「合輯裡的合輯不能再含合輯」). A hand-written file may still nest deeper or form a cycle; rendering stops at one level, so neither loops.
- A dynamic filter whose `type` is `compilation` or `all` gives compilation members, under the same rules.

### The 書本 page

The top bar's page switch reads 筆記、書本、白板、設定.

**Decision: ship the 書本 page in release 3.** Reasons: the outline notes lose their sidebar row and need a place that lists them, and reading them as books is that place; the owner's own list of top pages put a unified 大綱／河道／書本 page between 筆記 and 白板; and it costs a list page only, since the book itself stays on the Notes page.

- `/books?notebook=<key>` lists the notebook's compilations under 合輯 and its outline notes under 大綱, as tiles (title, description, chapter or item count, last edit), the 白板 page's tile list reused. 「新增合輯」 creates a custom compilation whose default display is 書本. A read-only notebook has no 新增合輯.
- Opening a tile goes to the Notes page with that compilation (or outline) open in the book display: `display=book` in the address, without writing its default display.

### The 白板 page

- It keeps its list (every compilation arranged as 白板 or holding board data, whiteboard open question 2) and its 新增白板.
- Opening a tile goes to the Notes page with that compilation open in the board display (`display=board`), where the board has the drawer and side panel the 白板 page has today. `/boards?notebook=&board=<path>[&note=&card=]` redirects there with `note` and `card` kept.

### Settings: 檔案

- The Files page leaves the top bar and becomes the Settings entry 「檔案」 in the 儲存庫 group (`repositories`): the file manager of the chosen notebook, with its own tree and detail pane (the dialog layout, rendered inline) and every operation it has today (upload, move, rename, delete, metadata, R2 assets, open index). It belongs with repositories because it edits a notebook repository's files; `advanced` holds settings, not content.
- `/files` and `/assets` (with `asset=`) redirect to `/settings?section=files` with the path kept. Leaving the section asks `prepareLeave` as leaving the page does today. The file manager dialog the sidebar and the editor open is unchanged.

### The sidebar

The 大綱 and 合輯 rows go. Compilations are in the compilation menu and the 書本 and 白板 pages; outlines are in the 書本 page, search and quick open. The note kind stays a filter: the list's options menu (where 顯示隱藏筆記 and 依資料夾分組 are) gets 「種類：筆記・大綱・合輯・全部」, and the kind chip stays.

### Phones

- The list screen shows the open compilation's list; the compilation menu is its 合輯 button. Focus is one pane with every tab, as today (`displayFocus` capacity 1). A book is the book screen with its contents drawer; a lane is one column of cards; a board can only be looked at (whiteboard decision 3). A tap on a lane card opens the note screen.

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
| pane `tabs[]` | `{ item: <id> }` (custom) or `{ path: <repository path> }` | Custom: `item` names a `note` item (not a heading, folder, asset or YouTube item); `path` is a loose tab. Dynamic: `path` only. A pane holds a tab once (a later duplicate is dropped on read, as `normalizeFocus` does); the same item or path may sit in several panes. |

- `focus` is optional; without it the Focus display is one empty pane. It is valid on any arrangement and kept when the arrangement changes, like `board`.
- What a person picks per device is not in the file: active pane, shown tab per pane, tab history, recent tabs, hidden toolbar and splitter ratios (D2). `size` is read as the opening share; the app writes it only when converting a named Focus.
- Tabs are written as one-line flow sequences and pane nodes without children as one-line flow mappings (as in the example), so opening or closing a tab changes one line. Split nodes stay in block style.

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

- Not stored: the search text (the list never remembers it either, and `compilationNotes` must decide membership without note bodies; see [open question 1](#open-questions)), live states (`live`, a runtime state of the live editor), `neighbors`, `groupByFolder` (a dynamic compilation has `group: folder` for that) and `view` (the list's own view).
- The sort is the compilation's `sort`, whose `field` now also takes `metadata.<key>` (the list's metadata sort fields); `manual` and `manualOrder` work as today.
- The filter's notebook is the notebook holding its `folders` (all must lie in one notebook of the repository, checked like a folder source today), else the compilation's own notebook. An empty filter (no tags, folders or status) is every note of that notebook.
- `tag` and `folder` sources are still read. The app writes the oldest shape that expresses the filter: one tag with `match: any`, no folder, status, type or hidden → `kind: tag`; one folder, nothing else → `kind: folder`; otherwise `kind: filter`. So a compilation saved from a plain tag or folder stays readable by every older Core.
- Membership is one function, `compilationNotes` in core, for every caller (boards containing a note, study, the order dialog), and one server query mapping, `laneNoteQuery`, from the source to `NoteQuery` (`tags`, `tagMode`, `folders`, `descendants`, `status`, `kind`, `showHidden`, `sort`, `order`, `group`).

### Compilation items

A compilation item is a `note` item whose path ends in `.compilation.yml`: no new item kind. Reasons: a Core that does not know nesting reads such a file without refusing it, a Focus tab already tells a compilation by its suffix, and moves, copies and merges already treat it as a note item. `isCompilationItem(item)` names the test. The listing metadata (`compilationFields`) gains `compilations: <n>`, the count of compilation items, which the add check reads.

### Validation

`parseCompilation` checks `focus` with the rest of the file; a violation makes the file invalid with the field named, as `board` does: a dynamic tab with `item`, an `item` naming no note item, a node over the limits, duplicate node ids, a bad `size`. A custom compilation's `path` tab is valid whatever it names (a loose tab). A `filter` source with folders in two notebooks or outside every notebook is invalid. Tab paths are not checked against membership.

### Writing

- `serializeCompilation` writes `focus` after `board` and before external fields.
- `compilationFile(row)` drops every `{ item }` tab naming an item the row no longer has, so removing an item anywhere removes its tabs (`fitFocus`, the `fitBoard` pattern). It never removes a pane (D4).
- Every place that rebuilds a row field by field carries `focus` (the wiring list: `knownCompilationFields`, `serializeCompilation`, `compilationRow`, `CompilationRowBase`, `compilationFile`, `CompilationEditRow` in `CompilationDialogs.tsx`, `mergeCompilationFiles`, `compilationFields`, `relocateCompilation`, `copyCompilation`).
- Focus edits of a saved compilation go through the compilation controller (`useCompilation`): written after 350 ms of quiet, flushed before unmount. Switching tabs or panes writes nothing (device state); opening, closing and moving tabs, splitting and merging write.

### Older readers

- A Core before slice 1 refuses `arrangement: focus` and `source.kind: filter` (`Invalid enum value`, `Invalid discriminator value`), so such a file shows as invalid there; nothing is lost or overwritten. A `focus` block alone is kept as an external field. A compilation item reads as a note item and shows its YAML as text in a book; nothing writes one before release 2.
- This is why release 1 only reads, and release 2, the first writer, ships after every deployment that opens the same repositories runs release 1 (the edition order guarantees it; the owner confirms before release 2's community push, as whiteboard open question 1).

## The default compilation on this device

| What | Where |
| --- | --- |
| Its filter | the Notes list filters this device remembers per notebook (`list-filter-memory.ts`, unchanged) and the address |
| Its Focus tree | `github-notes:focus-view:<owner>:<notebookKey>` → `current`, unchanged (tabs `{ kind: 'note', path }` mapped to `{ path }` at the edge), so today's default Focus survives the upgrade |
| Its default display and lane size; its board positions (path cards) | new key `github-notes:default-compilation:<owner>:<notebookKey>` → `{ display, size?, board? }` |
| View state per saved compilation | the same `focus-view` blob, `entries[<compilation id>]` (today keyed by Focus id); `last` names `current` or a compilation id |

- Writes keep the demo's clocks (`noteDemoWriteIn` for arranging, `noteDemoViewWriteIn` for view state) and the cross-window `storage` sync.
- Ids, not paths, key the entries, because a compilation's `id` survives moves and renames and is unique per repository (a duplicate is already invalid), and because converted Focuses keep their ids, so their active panes and ratios carry over.
- One default compilation per notebook, as today.

## Addresses

| Shown | Address |
| --- | --- |
| Default compilation, Focus, the active pane shows a note of this notebook | `/notebooks/<nb>/notes/<note path>` (today) |
| … a note of another notebook of the repository | `/notebooks/<nb>?note=<repository path>` |
| … an empty Focus, or the active pane shows a compilation | `/notebooks/<nb>` |
| Saved compilation C, Focus | the same three forms plus `compilation=<repository path of C>` |
| Any compilation in a display other than its default display | plus `display=focus|book|board|thumbnail|small|medium` |

- The page's notebook is the open compilation's notebook. The filter parameters keep describing the default compilation's list while a saved one is open, so closing it returns to the same list.
- History: opening a compilation (menu, list, link, a nested compilation, a shortcut page) pushes an entry; choosing a display in the Select replaces it; a navigation that changes display (a lane card, 「開進 Focus」) pushes one with `display=`, so Back returns to the lane or board. Switching tabs or panes replaces, as today.
- Older addresses: `?focus=current` drops the parameter; `?focus=<id>` opens the compilation of that notebook whose `id` is `<id>` (converted Focuses keep their ids, so the Pro site's demo links keep working), else the default compilation; both replace the entry. A compilation path with `?zoom`, or a compilation note route, opens it as the open compilation. `/boards?board=` redirects as above. `FOCUS_NOTE_STATE` and the history rules of `useNoteLinkFocus` keep their meaning, with the open compilation added to what an entry restores.
- The compilation zoom (`EditorModal` `CompilationFrame`, `frame: 'zoom'`) goes: the Notes page is the one place that displays a compilation. `trailCompilation` keeps the open compilation behind a zoomed note.

## Converting named Focuses

- **Before conversion** nothing disappears: the compilation menu lists the repository's old named Focuses of this notebook under 「舊的具名 Focus」, read-only; one opens as an unsaved compilation in the Focus display. The reader of `.github-notes-focus.yaml` (`FOCUS_DOCUMENT`, all three file versions) stays for this.
- **The prompt.** A person who can write the repository sees, on the first load of the Notes page on each device while the file holds named Focuses, a notice: 「這個儲存庫有 N 個舊的具名 Focus。Focus 現在就是合輯，要一鍵轉成合輯檔嗎？」 with 轉換 and 稍後. 稍後 hides it on this device; 轉換舊的具名 Focus（N） stays in the compilation menu until the file is gone.
- **One click** converts every named Focus of the repository, all or nothing:
  - Path `<its notebook root>/<compilationSlug(name)>.compilation.yml`, unique among existing and new paths; `id` the Focus's id (if a compilation of the repository already has that id, a fresh id, and `?focus=<old id>` then opens the default compilation); `title` the name; `arrangement: focus`.
  - `items`: one `note` item per distinct tab path, in tree order (panes depth first, tabs in order), ids `n1`, `n2`, …; a tab that is a compilation becomes a compilation item. `focus.root`: the Focus's tree with its node ids and sizes (version 1 trees through `legacyFocusTree`, deterministically), each tab `{ item: n<k> }`.
  - The source is what the person sees: in online mode this device's copy (`github-notes:focus-layout:<owner>`) when it has one, else the repository's file.
  - Then `.github-notes-focus.yaml` is deleted, and in online mode the device copy is removed.
- **Local mode:** one local-server call writes every compilation file and deletes the Focus file in the worktree, uncommitted, checking every target first and writing nothing when any write would fail; Changes lists them. **Hosted mode:** the files become browser drafts and the Focus file a deletion, committed together from Changes (the remote file plan's delete, as deleting a file in the file manager).
- Conversion is a pure core function from the parsed page, the notebooks and the taken paths to the files, unit tested, so the same input always gives the same files.
- **The owner's data** is converted by the coordinator after installing release 2 locally: `~/knowledge-base` (one Focus, 「當次團務」, above) and `mygitnotes-demo-scenarios` (22 Focuses at `origin/main` `4185be4`, version 3), then the Pro demo is re-vendored. The owner checks and the conversions are committed.
- `/api/focus-page` and `FOCUS_DOCUMENT` stay through release 3 (an older open tab may still write, and unconverted repositories are read); removing them is a later cleanup the owner calls, as the version 1 Focus writer was (D11).

## Outline read as a book

An outline note (`*.outline.md`) opens as a book (the 書本 page, the outline's ⋯ 「當成書本讀」, `compilation=<outline path>` with `display=book`). It is a read-only compilation: no file, no Focus, no other display.

- A top-level list item is a chapter, its children book sections, their children subsections; deeper items flatten into subsections (the book's three levels).
- An item with one link to a note of the repository: that note is the book section (or chapter body), titled with the item's text without the link when there is any, else the note's title. A link to a heading (`note#heading`) shows that part of the note, as an `anchor` item does.
- An item with several note links: a heading with the item's text, each linked note a book section under it in link order.
- An item with no note link: a heading with its text.
- A 註記 (an item's continuation text) shows as a short text under the entry's title.
- A link to a compilation follows [Nesting](#nesting); links to assets or HTTP(S) show as a link row, not a book section; a target that does not exist shows 找不到.
- The book sections are note editors as in any book; the structure is edited in the outline: 「編輯大綱」 in the header opens the outline note in the Focus display. Reordering in the contents is off.
- The mapping is a pure core function over the outline's Markdown (`outline-book.ts`) with unit tests.

## Lane simplified

The lane becomes a display only (owner decision 6b):

- Cards keep their sizes (縮圖、小、中), excerpts, status dots, notebook marks and the one-column stack under 560 px.
- No in-place editing (the inline editor slots `feat/compilation-as-focus` put in lane cards go), no insertion lines, no drag to reorder or between compilations. Order and chapters are edited in the list column and the book; a card's ⋯ keeps 從合輯移除.
- A click on a card opens it in Focus: on the Notes page it shows the compilation's Focus display with that item opened in the active pane (a history entry with `display=focus`); in a Focus pane it opens in another pane (D9); on a phone it opens the note screen.

## Moves, copies and concurrent edits

- `relocateCompilation` also rewrites `focus` `{ path }` tabs and `filter` `folders`. `{ item }` tabs need nothing.
- `copyCompilation` maps every `{ item }` tab through the new item ids.
- `mergeCompilationFiles` (hosted commits) merges `focus` by node id: a node changed on one side takes that side, the same change on both is kept, different changes conflict, a pane's `tabs` is one value; `source` stays one value. An invalid side falls back to the line merge, as today.
- Device relocation of the default compilation's tree keeps using `relocatePaths`.

## Online (hosted) mode

- The default compilation stays on the device, as the default Focus does.
- Named Focuses were this device's own copies online; saved compilations are repository content. Focus edits of a saved compilation are browser drafts of its file, committed from Changes, as board positions are ([open question 2](#open-questions)). A layout that should stay private stays in the default compilation.
- The device copies of the old Focus document are read only for conversion.

## MCP and API

No server route or MCP tool is added. Compilations stay files; `docs/agent/mcp/index.md` documents `arrangement: focus`, the `focus` block, the `filter` source, compilation items and the nesting rule in release 3, after every deployment reads them. The listing metadata carries `arrangement` and the new `compilations` count. The local server gains one route for the conversion (`POST /api/focus-page/convert`).

## Pro and the other editions

- Every release: community `core` → knowledge-base-core → Pro submodule bump → docs.moldplan pin, installed locally first.
- Pro has no Focus or compilation code of its own (G4). Release 2 touches it in three places, all in its own repository: the vendored demo (`packages/pro-store/src/demo/demo-repository.ts`, re-vendored with `vendor-demo` from the converted demo scenarios), the site test that reads `.github-notes-focus.yaml` from the vendored demo (`apps/site/tests/use-cases.test.ts`: it checks that each `demoFocuses` id is a compilation id of its notebook instead), and `apps/pro-server/tests/demo.test.ts`, whose `/api/focus-page` GET and refused PUT keep passing unchanged (the route stays), plus a case that the conversion is refused to a demo visitor. The site's `?focus=<id>` links keep working through the older-address rule; switching them to `compilation=` is optional.
- The Pro marketing copy that describes Focus as separate from compilations (`apps/site/src/i18n`) is a follow-up in the Pro repository after release 3.

## Rollout

| Release | What ships | Gate |
| --- | --- | --- |
| **1. Read first** | slices 1–5: the `focus` block, the `filter` source and compilation items read, validated, relocated, copied, merged and displayed (a `focus`-arranged file opens as a book until release 2); the compilation header simplified; the Focus hook and pane split by responsibility. Nothing writes the new fields. | full gate; local check by the owner |
| **2. Notes page hosts compilations** | slices 6–11: the default compilation, the Focus display of saved compilations, the Notes page as display host, the compilation menu, the conversion; the owner's and the demo's data converted; Pro demo and site test. First writer. | the owner confirms every deployment runs release 1 |
| **3. Pages, outlines, lane, docs** | slices 12–16: the 書本 page and the 白板 page as shortcuts, outlines as books, the sidebar rows and Files page moved, the lane simplified, `docs/CONTEXT.md` rewritten | — |

## What is removed and what is reused

Removed: the Focus menu (`FocusControls.tsx`, replaced by the compilation menu), named Focus lifecycle in `use-note-focus.ts` (`name`, `rename`, `remove` over the Focus page), `useBookColumn` and the list column's book takeover (`book-contents-column.tsx`; its folded dots move to the contents list), the compilation zoom frame, the single-notebook Focus rule (`foreignFocusTab`, `ownFocusPage`), the 白板 page's own board frame (`frame: 'page'` moves into the display area), the 檔案 page in the top bar, the sidebar's 大綱 and 合輯 rows, lane editing, insertion and drag.

Reused: the pure tree operations of `focus-page.ts` (generic over the tab type from slice 1), `FocusArea`, `FocusPane`, drop zones and the view-state helpers (`entryView`, `splitRatios`); the compilation controller, `compilationFile`, `fitBoard` and its siblings as the pattern; the 0.50.0 book contents component for the list column; `HostedNoteEditor`; the board, its drawer and side panel; `uniqueCompilationPath` and `compilationSlug`; `legacyFocusTree`; the workspace document reader for the old file.

## Slices

Each slice is one worker's change-set on its own branch, merged in order; slices marked parallel run in separate worktrees (`~/.herdr/worktrees/github-notes/<branch>`) from the named base. Every slice ends with the web type check (`pnpm --filter @mygitnotes/web exec tsc --noEmit`), `pnpm lint` and the tests it names; a slice that touches `packages/*` builds them first (`pnpm --filter "./packages/*" run build`) before local-server tests. Refactors and features are separate commits. "Fails without" names tests that are red on the base and green after.

### Release 1

#### 1. Core: the `focus` block

- **Files:** `packages/core/src/focus-page.ts` (tree schema and operations generic over the tab: a factory taking the tab schema and key, the Focus file's `{ kind: 'note', path }` tab one instance), new `packages/core/src/compilation-focus.ts` (`CompilationFocusSchema`, `checkFocus`, `fitFocus`, `relocateFocus`, `remapFocusItems`, `mergeFocus`, `focusCounts`), `compilation.ts` (`arrangement: focus`, `CompilationView` `'focus'`, the wiring list), `compilation-yaml.ts` (one-line tabs and leaf panes), `compilation-merge.ts`, `apps/web/src/components/CompilationDialogs.tsx` (carry `focus`).
- **Fails without:** new `packages/core/src/compilation-focus.test.ts`: the example round-trips byte for byte; tabs and leaf panes are one line; each validation error names its field (dynamic `item` tab, `item` naming a heading, nine panes, depth five, 101 tabs, duplicate node id); `focus` kept through a book or board edit and an arrangement switch; `fitFocus` drops a removed item's tabs and keeps the empty pane; relocation rewrites `{ path }` tabs; copy remaps `{ item }` tabs; merge by node id (one side, both same, conflict); listing metadata. Existing `focus-page` and compilation tests unchanged.
- **Anchor:** `pnpm exec vitest run packages/core/src/compilation-focus.test.ts packages/core/src/compilation.test.ts packages/core/src/compilation-merge.test.ts packages/core/tests/focus-page.test.ts packages/core/tests/compilation-*.test.ts`
- **Depends on:** `feat/compilation-as-focus` merged. **Workspace:** sequential.

#### 2. Core: the general filter

- **Files:** new `packages/core/src/compilation-source.ts` (the `filter` schema, oldest-shape writer, membership, notebook check), `compilation.ts` (source union, `CompilationSource`, `compilationRow`/`compilationFile`, `compilationNotes` delegating, metadata sort in `SortSchema`, `compilations` count in `compilationFields`), `apps/web/src/lib/compilation-queries.ts` (`laneNoteQuery` from any source).
- **Fails without:** new `packages/core/src/compilation-source.test.ts`: each field parsed with its default; folders in two notebooks refused; a plain tag or folder filter written as `kind: tag` / `kind: folder`; membership for tags `all` vs `any`, status, type, hidden, recursive, metadata sort; relocation of filter folders; `compilations` count. `apps/web/src/lib/compilation-queries.test.ts` (new or extended): `laneNoteQuery` maps every field to `NoteQuery`.
- **Anchor:** `pnpm exec vitest run packages/core/src/compilation-source.test.ts packages/core/src/compilation.test.ts packages/core/tests/compilation-*.test.ts apps/web/src/lib/compilation-queries.test.ts`
- **Depends on:** slice 1. **Workspace:** sequential.

#### 3. Nested compilations, read side

- **Files:** new `packages/core/src/compilation-nesting.ts` (`isCompilationItem`, `nestingRefusal(target, candidate, metadata)`), the book (`CompilationBook.tsx`, `lib/book-chapters.ts`: a nested compilation as chapter or book section with subsections, one level), the lane card and the board card for a compilation item, a nested compilation whose default display is Focus rendered as a book (Focus is top-level only), the insert and add-existing paths (`compilation-insert.ts`, the add dialog) refusing per the rule.
- **Fails without:** `compilation-nesting.test.ts` (self, two-level refusal, cycle stops at one level); `CompilationBook.test.tsx` cases: a nested compilation before the first heading is a chapter of its items, inside a chapter a book section with subsections, its compilation items are references; lane and board render one card for it; a nested compilation with default display Focus renders as a book in a Focus pane and in a book, never as panes.
- **Anchor:** `pnpm exec vitest run packages/core/src/compilation-nesting.test.ts apps/web/src/components/CompilationBook.test.tsx apps/web/src/components/CompilationLane.test.tsx apps/web/src/components/board`
- **Depends on:** slice 2 (the metadata count). **Workspace:** isolated worktree `feat/fc-nesting-read`, parallel with slices 4 and 5.

#### 4. The compilation header from the Focus pane header

- **Files:** `apps/web/src/components/CompilationHeader.tsx` (the Select always, the ⋯ menu for study, arrange, edit order, edit filter, rename, edit, copy, delete; the pane header's height and buttons), `CompilationView.tsx` (`focus` dispatched to the book until release 2), `lib/inline-toolbar.ts` and the shared toolbar (no commit status), `i18n/en.ts`, `zh-TW.ts`.
- **Fails without:** `CompilationView.test.tsx`: a `focus`-arranged file renders the book; the header shows a Select with the five current displays and no tab buttons; study, arrange and edit order sit in ⋯; the shared toolbar has no commit status.
- **Anchor:** `pnpm exec vitest run apps/web/src/components/CompilationView.test.tsx apps/web/src/components/CompilationBook.test.tsx apps/web/src/components/CompilationLane.test.tsx apps/web/src/components/board/CompilationBoard.test.tsx`
- **Depends on:** slice 1. **Workspace:** isolated worktree `feat/fc-header`, parallel with 3 and 5.

#### 5. Split the Focus hook and pane by responsibility (refactor)

- **Files:** `apps/web/src/lib/use-note-focus.ts` into the tree mutations, view state, whereabouts follow and demo clocks; `components/FocusPane.tsx` into the tab bar, drop zones and pane body; no behaviour change.
- **Fails without:** none by design; every existing Focus test (`use-note-focus*.test.ts`, `FocusPane.test.tsx`, `useNoteLinkFocus.test.tsx`, `focus-view.test.ts`) passes unchanged, and no file of the Focus area exceeds 400 lines.
- **Anchor:** `pnpm exec vitest run apps/web/src/lib/use-note-focus.test.ts apps/web/src/lib/use-note-focus-whereabouts.test.ts apps/web/src/components/FocusPane.test.tsx apps/web/src/app/useNoteLinkFocus.test.tsx apps/web/src/lib/focus-view.test.ts`
- **Depends on:** `feat/compilation-as-focus` merged. **Workspace:** isolated worktree `refactor/fc-focus-split`, parallel with 3 and 4.

### Release 2

#### 6. The default compilation and the open-compilation address

- **Files:** new `apps/web/src/lib/open-compilation.ts` (resolves the open compilation from the address and `last`: default, a saved path, an outline path later, a legacy `focus` id), `lib/routes.ts` (`compilation`, `display`, `note` parameters; legacy `focus`, `?zoom` on a compilation, `/boards?board=` redirect), `lib/focus-view.ts` (entries by compilation id, `last`), new `lib/default-compilation.ts` (display, size, board on the device key), the default compilation as an unsaved dynamic `CompilationRow` built from the list filters.
- **Fails without:** route tests for every row of [Addresses](#addresses) and each older address; `open-compilation.test.ts` (unknown id → default, `last` restored and written into the address, an id of a converted Focus resolves); `default-compilation.test.ts` (display and board kept per notebook, demo clock respected).
- **Anchor:** `pnpm exec vitest run apps/web/src/lib/routes.test.ts apps/web/src/lib/open-compilation.test.ts apps/web/src/lib/default-compilation.test.ts apps/web/src/lib/focus-view.test.ts`
- **Depends on:** release 1 shipped. **Workspace:** sequential.

#### 7. The Focus display of a saved compilation

- **Files:** the Focus tree host (from slice 5) reading and writing a compilation's `focus` through `useCompilation`: item and path tabs, loose tabs and 「加入合輯」, close never removing an item, split and merge, view state by compilation id, read-only fallback to zoom; notes of other notebooks allowed in panes (`foreignFocusTab` removed); `AddToFocusDialog.tsx` targeting the open compilation.
- **Fails without:** hook tests: opening a list item adds an `{ item }` tab; a followed link adds a `{ path }` tab; 加入合輯 turns it into an item; closing the last tab keeps the item; splitting writes once after quiet; a read-only compilation opens in zoom; a dynamic compilation keeps a non-member tab; a note of another notebook opens in a pane.
- **Anchor:** `pnpm exec vitest run apps/web/src/lib/use-note-focus.test.ts apps/web/src/components/FocusPane.test.tsx apps/web/src/lib/compilation-focus-host.test.ts`
- **Depends on:** slice 6. **Workspace:** sequential.

#### 8. The Notes page as display host

- **Files:** `app/useNotesPage.tsx`, `components/BrowseColumns.tsx`, the list column for each kind of open compilation (contents list for custom, filtered list with read-only chips for dynamic, today's for default) with its header and ✕, row clicks per display, the Select gaining 「Focus」, `CompilationView.tsx` (a `stage` frame for book, lane and board in the display area; the board's drawer and side panel there), the Select writing the default display or setting `display=`, `lib/book-contents-column.tsx` removed (folded dots move to the contents list), the compilation zoom removed (`components/EditorModal.tsx`, `app/useCompilations.tsx`). It does not touch `App.tsx` or `Header.tsx`, which slice 9 owns.
- **Fails without:** `BrowseColumns.test.tsx` and `useNotesPage` tests: a saved custom compilation's list column shows its contents and ✕ returns to the default; a book never takes the list column and the list column of the default stays the notes list (the 0.49.0 trap); a row click scrolls the book, centres the board card, opens in the active pane; the Select writes `arrangement` for a writable file and only `display=` for a read-only one; the default compilation as a book shows the filtered notes.
- **Anchor:** `pnpm exec vitest run apps/web/src/components/BrowseColumns.test.tsx apps/web/src/app/useBrowseColumns.test.tsx apps/web/src/components/CompilationView.test.tsx apps/web/src/components/CompilationBook.test.tsx`
- **Depends on:** slice 7. **Workspace:** isolated worktree `feat/fc-notes-host`, parallel with slice 9.

#### 9. The compilation menu

- **Files:** new `components/CompilationMenu.tsx` replacing `FocusControls.tsx`, `Header.tsx` and `App.tsx` wiring, the phone 合輯 button, 新增合輯, 存成合輯 (both choices), rename, delete, close, clear, `app/useShortcutSurface.ts` commands, i18n.
- **Fails without:** menu tests: lists 預設 Focus and the notebook's compilations; 存成合輯 (開著的筆記) writes a custom file with items in tree order and `{ item }` tabs and resets the default Focus; 存成合輯 (目前的篩選) writes the oldest source shape and path tabs; clear asks only for a saved compilation; a read-only notebook has no 新增 or 存成.
- **Anchor:** `pnpm exec vitest run apps/web/src/components/CompilationMenu.test.tsx apps/web/src/app/useShortcutSurface.test.ts`
- **Depends on:** slice 7. **Workspace:** isolated worktree `feat/fc-menu`, parallel with slice 8.

#### 10. Core: converting named Focuses

- **Files:** new `packages/core/src/focus-conversion.ts` (page, notebooks and taken paths → compilation files and the deletion).
- **Fails without:** `focus-conversion.test.ts`: the owner's `major-left` example converts to the [example](#example) exactly (node ids pinned); version 2 and 3 pages with sizes; duplicate tab paths become one item tabbed twice; compilation tabs become compilation items; a taken path gets `-2`; an id already used gets a fresh one; same input, same output.
- **Anchor:** `pnpm exec vitest run packages/core/src/focus-conversion.test.ts packages/core/tests/focus-page.test.ts`
- **Depends on:** slice 1. **Workspace:** isolated worktree `feat/fc-convert-core`, parallel with slices 6–9.

#### 11. Conversion in the app, and release 2's data

- **Files:** `apps/local-server/src/app.ts` and a route module (`POST /api/focus-page/convert`, all or nothing), the hosted path (drafts plus deletion), the prompt and the 「舊的具名 Focus」 read-only entries in the compilation menu, `scripts/lib/workspace-conversion.mjs` if it names the file; then, as release work, the conversion of `~/knowledge-base` and `mygitnotes-demo-scenarios`, and in `~/projects/MyGitNotes-Pro` the re-vendored demo, `apps/site/tests/use-cases.test.ts` and the new `apps/pro-server/tests/demo.test.ts` case.
- **Fails without:** `apps/local-server/tests/focus-page.test.ts` cases: convert writes every file and deletes the Focus file, writes nothing when one target exists; web tests: the prompt shows once per device for a writer, never for a reader; old Focuses open read-only before conversion; the hosted conversion stages drafts and a deletion. Pro: the site test fails against the re-vendored demo until it reads compilations.
- **Anchor:** `pnpm --filter "./packages/*" run build && pnpm exec vitest run apps/local-server/tests/focus-page.test.ts apps/web/src/components/FocusConversionNotice.test.tsx`; in Pro, `pnpm exec vitest run apps/site/tests/use-cases.test.ts apps/pro-server/tests/demo.test.ts`
- **Depends on:** slices 9 and 10. **Workspace:** sequential.

### Release 3

#### 12. The 書本 page and the 白板 page as shortcuts

- **Files:** `lib/routes.ts` (`/books`, `WorkspaceTab` `books`, `/files` and `/assets` → `/settings?section=files`), `components/Header.tsx` (筆記、書本、白板、設定), `app/WorkspacePages.tsx`, new `components/books/BooksPage.tsx` (compilation and outline tiles, the 白板 tiles reused), `components/boards/BoardsPage.tsx` (open → Notes page with `display=board`), palette commands.
- **Fails without:** route tests for `/books`, `/files`, `/boards?board=`; page tests: the 書本 page lists compilations and outlines and opens one with `display=book` without writing it; the 白板 page opens with `display=board`.
- **Anchor:** `pnpm exec vitest run apps/web/src/lib/routes.test.ts apps/web/src/components/books apps/web/src/components/boards`
- **Depends on:** release 2 shipped. **Workspace:** sequential (it owns `routes.ts` and `Header.tsx` for release 3).

#### 13. Files into Settings

- **Files:** `components/SettingsModal.tsx` (the 檔案 entry, `section=files` deep link), the inline file manager layout, `App.tsx` (the `assets` tab removed), `app/useWorkspaceNavigation.ts` (`prepareLeave` on leaving the section).
- **Fails without:** `SettingsGroups.test.tsx`: 檔案 sits in the 儲存庫 group and `section=files` opens it with the path; `FileManager.test.tsx` passes inline; leaving with an unsaved metadata edit asks.
- **Anchor:** `pnpm exec vitest run apps/web/src/components/SettingsGroups.test.tsx apps/web/src/components/files/FileManager.test.tsx`
- **Depends on:** slice 12. **Workspace:** isolated worktree `feat/fc-files-settings`, parallel with 14 and 15.

#### 14. Outlines read as books, and the sidebar rows

- **Files:** new `packages/core/src/outline-book.ts`, `lib/open-compilation.ts` (an outline path opens as a book), the book's outline source (read-only contents, 「編輯大綱」), the outline's ⋯ 「當成書本讀」, `components/NotebookTree.tsx` (rows removed), the list options' 種類 select, `lib/filter-chips.ts`.
- **Fails without:** `outline-book.test.ts` for every rule of [Outline read as a book](#outline-read-as-a-book); a book render test of an outline; `Sidebar.test.tsx` without the rows and with the kind in the options menu.
- **Anchor:** `pnpm exec vitest run packages/core/src/outline-book.test.ts apps/web/src/components/Sidebar.test.tsx apps/web/src/components/CompilationBook.test.tsx`
- **Depends on:** slice 12. **Workspace:** isolated worktree `feat/fc-outline-book`, parallel with 13 and 15.

#### 15. The lane simplified

- **Files:** `components/CompilationLane.tsx`, `CompilationCard.tsx`, the lane's insertion and drag code (`compilation-drag.ts`, `compilation-insert.ts` lane parts, `compilation-move.ts` if only the lane uses it), the card click to the Focus display.
- **Fails without:** `CompilationLane.test.tsx`: no editor, insertion line or drag handle; a card click shows the Focus display with the item in the active pane and `display=focus`; in a pane a card opens in another pane.
- **Anchor:** `pnpm exec vitest run apps/web/src/components/CompilationLane.test.tsx apps/web/src/components/CompilationInsert.test.tsx`
- **Depends on:** release 2 shipped. **Workspace:** isolated worktree `feat/fc-lane`, parallel with 13 and 14.

#### 16. Documentation

- **Files:** `docs/CONTEXT.md` (工作區呈現 and Focus 與 zoom rewritten as one model with the words of this spec; 頂列, 左側停靠欄, 筆記工具列 and 大綱 entries; 「三種排列」 gone), `docs/agent/mcp/index.md`, `docs/agent/product/index.md`, `README.md`, `README.zh-TW.md`, this spec's `Implemented` line.
- **Fails without:** none; `rg -n '具名 Focus|三種排列|Focus 選單' docs README*` lists only history notes.
- **Anchor:** `pnpm format:check && rg -n '具名 Focus|三種排列' docs/CONTEXT.md`
- **Depends on:** slices 12–15. **Workspace:** sequential.

## Open questions

Each has a default the slices implement unless the owner answers otherwise.

1. **A saved search.** Should a dynamic compilation be able to store the search text, making it a saved search? Default: no; the filter stores tags, folders, status, type and hidden only.
2. **Hosted Focus edits.** In a hosted repository, opening and closing tabs in a saved compilation makes a draft of its file in Changes, as moving board cards does. Default: yes. The alternative keeps a saved compilation's Focus edits on the device until 「存回版面」.
3. **Closing a tab keeps the item.** A tab is a view of an item; removing an item happens in the list column, book or board. Default: yes. The alternative makes closing the last tab of an item remove it from a custom compilation, as closing a tab of a named Focus removes it today.
4. **Lane drag.** The simplified lane drops drag-to-reorder as well as editing and insertion lines. Default: yes; order is edited in the list column and the book.

## Out of scope

- Nesting deeper than one level; a Focus display inside a Focus pane.
- Storing splitter drags in the file; sharing the default compilation.
- A filter over several notebooks; live-state filters in a saved compilation.
- Editing an outline's structure from its book; outlines in the Focus, lane or board display.
- Removing `/api/focus-page` and the Focus file reader (a later cleanup).
- MCP tools specific to compilations or Focus.
