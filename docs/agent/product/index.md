# MyGitNotes — Product Agent Instructions

Welcome to the **MyGitNotes** product codebase. This document guides AI coding and maintenance agents working on the application source code and infrastructure.

## 1. What MyGitNotes Is

MyGitNotes is a Git-native, local-first notes application and agent-operable workspace frontend. It stores notes as pure Markdown with optional YAML frontmatter, provides List, Card, and Kanban views, tracks every explicit save as a Git commit, and exposes a safe local MCP interface for coding agents.

## 2. Branch & Ownership Contract

- **`core`**: Canonical product branch and default branch of the public repository. Contains application source code, packages, scripts, tests, Agent templates, and documentation. Never contains real user data.
- **`main`**: User workspace branch created after cloning via `pnpm bootstrap-workspace`. Contains user workspace config (`/.mygitnotes.yaml`, or the legacy `/.github-notes.yaml`) and user notes (`notes/**`). In the public repository, `main` also serves as the demo workspace branch and is **automatically merged with `core` via GitHub Actions (`.github/workflows/release-main.yml`)** whenever `core` is pushed.

### Path Ownership Invariants
- **Core-owned paths**: `apps/**`, `packages/**`, `scripts/**`, `docs/**`, `examples/**`, `README.md`, `package.json`, `pnpm-workspace.yaml`.
- **User-owned paths**: `notes/**`, `/.mygitnotes.yaml` (or legacy `/.github-notes.yaml`), `/AGENTS.md`, `/CLAUDE.md`, `/GEMINI.md`, `/.agents/**`, `/.codex/**`, `/.claude/**`, `/.agent/**`. Core must not track workspace Agent files; keep product guidance here and starter templates in `examples/workspace-agent-system/`.
- **Rule**: NEVER overwrite, alter, or delete content under `notes/**` during Core maintenance or Core update merges.

## 3. Product Documentation Map

Detailed architecture, security, and workflow guides live in `docs/agent/`:
- Overview: [`docs/agent/index.md`](../index.md)
- Architecture: [`docs/agent/architecture/index.md`](../architecture/index.md)
- Workflows: [`docs/agent/workflows/index.md`](../workflows/index.md)
- Security & Guards: [`docs/agent/security/index.md`](../security/index.md)
- MCP Server: [`docs/agent/mcp/index.md`](../mcp/index.md)

## 4. Repo-Local Codex Skills

Product development skills are maintained in `docs/agent/product/skills/`:
- `github-notes-dev`: Product development, testing, boundaries, and validation.
- `github-notes-workspace`: Initializing and manipulating workspaces, notebooks, notes, and manifests.
- `github-notes-core-update`: Safe fast-forward Core updates and one-time workspace conversion without data loss.
- `github-notes-mcp`: Developing, testing, and invoking the local MCP server safely.

## 5. Local MCP Usage & Safety

- Stdio transport is used for local agent integration.
- Strictly enforce repository root resolution, path traversal (`..`) prevention, and symlink escape rejection.
- Normal note mutation tools operate only on user branches (`main`).
- Multi-file saves are atomic and return git commit hashes.

## 6. Secrets Policy

- Never commit secrets, tokens, or API keys (`GEMINI_API_KEY`, `GH_TOKEN`, `SESSION_SECRET`).
- Respect `.gitignore` for `.env*` files.
- `.env.example` contains only placeholder names.

## 7. Verification Commands

Before concluding any work on the product source:
```bash
pnpm test          # Run test suite across all packages
pnpm build         # Verify build succeeds cleanly
```

Browser QA scripts (`node scripts/qa-*.mjs`) drive the built `apps/local-server/dist` and `apps/web/dist` output and run without setup on macOS and Linux CI; set `PUPPETEER_EXECUTABLE_PATH` only to point at a Chrome binary other than the platform default.


### 合輯所有權

合輯是筆記本內的 `<名稱>.compilation.yml`，屬於使用者的筆記內容，與筆記一樣由 Git 追蹤與同步。
路徑所在的筆記本擁有合輯，檔案不重複 `notebookId`。
項目以儲存庫相對路徑記錄，可以指向同一儲存庫的任何筆記本；項目的筆記本由路徑所在的筆記本根目錄決定（`compilationRow` 的 `notebookOf`），只在合輯自己的儲存庫內找，不會解析到其他儲存庫根目錄相同的筆記本。
路徑不在任何筆記本內的項目仍可讀檔，顯示為找不到；動態合輯的資料夾來源必須在儲存庫某個筆記本內，否則檔案無效；標籤來源只查合輯自己的筆記本。
`parseCompilation` 收儲存庫全部筆記本的根目錄，只檢查資料夾來源；目錄（本機與遠端）、學習路由與瀏覽器都用同一範圍。
跨合輯拖曳項目限同一儲存庫（「Items stay inside their repository」）；新增項目的對話框可選同一儲存庫的筆記本，預設合輯自己的。
學習時，合輯可在筆記所屬儲存庫的任何筆記本內；預設階段取合輯自己筆記本的狀態，所以其他筆記本的筆記可能得到該筆記本沒定義的狀態（看板會多一欄）。
白板排列畫出所有項目，其他筆記本的卡片角落帶該筆記本的標記（`NotebookMark`），開啟時不寫檔。
同一儲存庫裡能讀合輯的人就能讀所有筆記本，所以不會出現讀不到的項目；未來若有跨儲存庫或分享合輯，讀不到的項目採鎖定並隱藏標題。
舊版用戶端讀到跨筆記本的合輯會標為無效（「outside the notebook」），不會丟棄或改寫；檔案格式與 `version` 不變，Pro 與社群版要一起升級。
`packages/core/src/compilation.ts` 定義檔案格式；筆記目錄把它索引為 `compilation` 種類，`/api/notes/facets` 回傳各筆記本的合輯數，`/api/notes/query` 接受 `kind=compilation`。
搬移或重新命名筆記與資料夾時，`workspace-documents.ts` 與合輯模組一併改寫合輯內的參照，包括 `manualOrder`。
動態合輯的 `sort.field: manual` 依 `manualOrder` 的成員路徑排列，沒列入的成員依更新時間由舊到新接在後面；手動模式一次載入全部成員，選其他排序時保留 `manualOrder`。
檔案的 `arrangement` 是 `lane`、`book`、`board` 或 `focus`；書本寫作 `book`，白板寫作 `board`。介面稱它「預設顯示方式」，它也決定合輯列在哪一頁：`focus` 的自訂合輯是具名 Focus（`named-focus.ts` 的 `isNamedFocus`），列在筆記頁的 Focus 選單；其他合輯列在合輯頁（`/compilations`），手寫成 `focus` 的動態合輯也是，讀成書本（`nestedDisplay`）。
桌面的合輯欄和筆記頁側欄一樣列出每一本筆記本，打開中的那本展開成它的合輯與大綱；點名稱就打開它並換成它的目錄，目錄頂端的返回鈕回到清單，不關掉打開的合輯。
沒有合輯欄也沒有抽屜的總覽（平板與手機）在自己的標頭切換筆記本；頂列不再放合輯頁的筆記本選單。
搜尋合輯與顯示方式篩選同時縮小左欄和總覽，正在讀的合輯仍留在欄內。
從導覽列進入合輯頁時，瀏覽器打開這本筆記本上次讀的合輯；按 ✕ 回到總覽，下次也從總覽開始。
「轉換」在兩頁之間移動合輯：同一路徑、同一 `id`，只改 `arrangement`（與 `size`），`items` 與 `focus` 不動，所以轉回時窗格還原；預設 Focus 轉成合輯則寫一份新檔（`apps/web/src/app/useCompilationConversion.tsx`，10 秒內可復原，檔案之後又改過就拒絕）。轉成 Focus 只給可寫入的自訂合輯，筆記與合輯項目不超過 `FOCUS_MAX_TABS`（100）。
合輯檔可帶 `focus` 區段：`focus-tree.ts` 的窗格分割樹（窗格最多 8 個、分割巢狀最多 4 層），自訂合輯的 tab 以 `{ item }` 指向筆記項目或以 `{ path }` 指向任何筆記，動態合輯只用 `{ path }`（`compilation-focus.ts`）；作用窗格、顯示的 tab 與分隔線比例只存在瀏覽器。
動態合輯的 `source` 除了 `tag` 與 `folder`，還有一般篩選 `{ kind: filter }`（標籤與比對方式、資料夾、狀態、種類 `type`、隱藏筆記，`compilation-source.ts`）；寫入時用能表達它的最舊形狀，只有一個標籤或一個資料夾時仍寫成 `tag` 或 `folder`。
路徑是 `*.compilation.yml` 的筆記項目就是合輯項目，只有一層（`compilation-nesting.ts`）：合輯頁打開的合輯是第 0 層，展開它收的合輯；第 1 層（被收的合輯、Focus 窗格裡的合輯分頁）只列出參照。不能加入自己，也不能加入本身收著合輯的合輯（`nestingRefusal`）；目錄摘要以 `compilations` 數量判斷。
大綱筆記在合輯頁讀成唯讀的書（`compilation=<大綱路徑>`，`packages/core/src/outline-book.ts`）：沒有合輯檔、不能轉換、目錄不能排序，結構在大綱筆記裡改，各節的筆記照常可以編輯。
舊版的 `stack` 仍可讀，當作書本開啟，開啟、列出、搜尋或學習都不會寫回。
只有合輯自己被編輯（改名、項目、來源、排序、手動順序、排列、學習設定、複製）時才改寫成 `book`，`stack` 不再被寫出。
搬移或重新命名筆記與資料夾、筆記的標籤與狀態編輯，保持檔案原本的 token。
目錄摘要的 `arrangement` 對兩種 token 都回報 `book`；`schema_version` 與檔案的 `version: 1` 不變，也沒有遷移步驟。
白板（`arrangement: board`，[規格](../../specs/2026-11-25-whiteboard/spec.md)）的位置、區塊、文字與箭頭存在檔案的 `board` 區段（欄位與驗證見 [MCP 說明](../mcp/index.md#whiteboards)）；區塊就是章名項目，排白板不改筆記。
`board` 在任何排列下都合法，切換排列時保留；目錄摘要在檔案有 `board` 時另給 `board: { cards, sections, texts, arrows }` 的數量。
舊的 `arrangement: graph` 讀成 `board`，沒有 `board` 時把 `graph.nodes` 的中心座標轉成卡片位置並以 `arrangeGraphLayout`（`packages/core/src/board-placement.ts`）排開；下次寫入改存 `board` 並移除 `graph`，App 不再寫出 `graph`。
力導向的關聯圖頁與 `react-force-graph-2d`、`graphology` 已移除；筆記連結圖（`buildNoteGraph`、`/api/notes/graph`）留給白板的虛線、「＋N 相連」、筆記庫的「連到選取的卡片」，以及 HTTP API；MCP 只以 YAML 與 `list_notes` 的摘要讀寫白板，沒有筆記連結圖的工具。
舊版用戶端讀到 `book` 會把該合輯標為無效並附上原因，不會丟棄或改寫；Pro 與社群版要一起升級。
書本的閱讀方式（連續捲動或分頁）是每台裝置的檢視偏好，存在瀏覽器 `localStorage`（`github-notes:book-reading-mode`，預設連續），切換不寫合輯檔案、不產生 commit。
分頁以章節 `id` 追蹤，一次只繪製一章；← → 在 KEYMAP 的 `book` 範圍，觸控滑動由書本內文處理，兩者都不在編輯器、輸入框與正在編輯的區段內作用；離開正在編輯的頁面前走合輯編輯狀態的 `finish()`，儲存失敗就留在原頁。
資料夾章節的小節要等該頁載入過才列進目錄，離開後仍保留到章節本身離開書本；有多本書同時開著時，焦點在頁面上（沒有聚焦任何元件）的 ← → 只翻最後操作過的那一本。

自訂合輯的 `items` 可以放章名項目 `{ id, kind: heading, title }`（`title` 去頭尾空白後 1–100 字，沒有 `path`）：章名開始一章，收它之後到下一個章名之前的項目；第一個章名之前的項目各自成章。只有一層章名。
內容項目（筆記、資料夾、附件、影片）上限 100，章名另計，上限也是 100；`id` 在所有項目（含章名）間不可重複。`compilationChapters` 是章結構的唯一來源，`contentItems` 去掉章名；目錄摘要的 `itemCount` 只算內容項目，有章名時另給 `chapterCount`。
筆記項目可以帶 `anchor`（去頭尾空白後 1–200 字，不含控制字元），比對方式與 `#標題` 連結相同（`headingSlug`，同名取第一個），只顯示該標題到下一個同級或更高級標題之間的內容；其他種類的項目不接受 `anchor`。標題改名不會改寫 `anchor`，項目顯示找不到並提供開啟整篇筆記。帶 `anchor` 的項目不在合輯裡就地編輯，編輯時在放大檢視開啟整篇筆記並捲到該標題；學習把同一篇筆記的多個段落算成一篇，白板則每個項目各是一張卡片。
動態合輯可以設 `group: folder`（只能搭配 `source`），每個有成員的資料夾成為一章：伺服器以 `group=folder` 分頁，章的順序是資料夾來源本身的筆記、再依側欄的資料夾順序，未列入側欄的資料夾依路徑排在後面；手動順序只在各章內比較。章名項目只存在於瀏覽器，學習不受影響；白板以 `{ folder, x, y }` 記資料夾區塊的位置。
章名、`anchor` 與 `group` 都不需要遷移，檔案 `version` 仍是 1。舊版用戶端讀到這三者會把合輯標為無效並附原因，仍列出標題，除了搬移時改寫 `path`、`source.path` 與 `manualOrder` 之外不會改寫檔案；Pro 與社群版要一起升級。
最外層可選填 `description`，須為字串，去掉頭尾空白後最多 500 字；空字串視同未填。
合輯標題下方與目錄摘要都會帶出這段說明。
MyGitNotes 允許不認得的最外層欄位（例如部落格用的 `translationKey`）；合輯項目內仍只接受該種類定義的欄位。
App 儲存合輯時先寫已知欄位，再依原順序寫回不認得的欄位，保留其 YAML 值。
保留的是值，不是寫法：任何重寫（包括搬移與修改標籤、狀態）都會把不認得的欄位移到已知欄位之後，不保證保留註解、錨點與別名，也可能改變值的排版（例如 `[x]` 寫成 `[ x ]`）。
複製合輯時不帶不認得的欄位：其中可能有識別原合輯的值（例如部落格的 `translationKey`，兩本書共用會讓部落格建置失敗），MyGitNotes 分辨不出來，所以複本從乾淨開始；`description` 照樣複製。
`description:` 沒有值或是空字串，都當作沒有說明。

舊版 `.github-notes-screen.yaml` 只由 `migrate-workspace`（schema 2 → 3）讀取：每條河道轉成 `<筆記本根目錄>/<slug(名稱)>.compilation.yml`，名稱衝突加 `-2`、`-3`，保留 `id`、排列、項目或來源、排序、學習設定與關聯圖位置（現在以白板讀取），並和新建合輯一樣帶入所屬筆記本的第一個狀態；Focus 的 `lane` 分頁改為指向新檔的路徑分頁，河道已不存在的分頁刪除；每個儲存庫提交一個遷移 commit。
`SUPPORTED_SCHEMA_VERSION` 為 3，本機啟動遇到 schema 2 會拒絕並指向 `pnpm migrate-workspace`。

### 卡片盒筆記法

卡片是普通的 Markdown 筆記，寫入走 `useBoardNoteCreation` 的 `createCard`（和 `createBoardNote` 同一條寫入、回復收據與 git 狀態更新）。檔名是當地時間 `<YYYYMMDDHHmmss>.md`，同一秒已有就試 `-2`、`-3`……（`apps/web/src/lib/new-card.ts` 的 `cardStem`、`cardCandidates`），frontmatter `id` 等於檔名；不受未命名筆記 20 篇上限（`untitledCandidates`）限制。檔名不跟標題（擁有者決定 E3）：`isCardPath` 認得卡片檔名，`useNoteMove` 的改名對卡片只寫標題、不搬檔，標題欄位與「重新命名」對話框的「檔名」一行都經 `titledPath` 顯示實際檔名；其他筆記照舊檔名跟著標題。新增筆記與白板的卡片工具仍用 `untitled` 檔名。
卡片寫到哪裡由 core 的 `cardFolder` 決定：資料夾合輯是它自己的資料夾，否則是合輯的 `cards.folder`，再否則是筆記本根目錄下的 `inbox`（`inboxFolder`）；資料夾不必先存在。一般篩選的合輯不收新卡片。即時編輯的儲存庫裡（`newNotesLive`），卡片要成為自訂合輯項目時由呼叫端拒絕並說明原因（`card.customLive`，擁有者決定 E2）；寫進收件匣、資料夾或標籤合輯時，`createCard` 照樣以時間命名，寫成 Git 檔案（本機）或瀏覽器草稿（遠端）。
`cards: { folder }` 是合輯檔最外層的選填欄位（`compilation-format.ts`），資料夾必須在合輯儲存庫的某個筆記本內，否則檔案無效並指出 `cards.folder`；寫在 `focus` 之後，搬移資料夾時 `relocateCompilation` 一併改寫，複製保留，合併時整個值當一個單位。欄位與範例見 [MCP 說明](../mcp/index.md#cards)。舊版 core 把它當作不認得的最外層欄位原樣寫回，不拒絕也不丟棄，只是新卡片一律進收件匣，所以沒有先讀後寫的發版。
放進合輯、快速卡片與接續這張卡共用 core 的 `compilation-filing.ts`：`compilationsContaining`（筆記在哪些合輯）、`filingPlan`（要寫的項目、要加的標籤、要搬到的資料夾，或拒絕原因）與 `suggestCompilations`（卡片盒優先，再依連結與共同標籤計分）；web 的清單是 `CompilationPicker`。放進合輯只寫合輯檔、加標籤或搬筆記，接續這張卡不改被接續的筆記。
快速卡片的快捷鍵是 `card.quick`：macOS 的 Mod+Alt+N（Cmd+Option+N），其他系統的 Alt+Shift+N，因為那裡的 Ctrl+Alt 是 AltGr。手機的「＋」點一下開快速卡片、長按 500ms 新增完整筆記；`site.webmanifest` 的 `shortcuts` 與 `share_target` 指向 `./capture`，路由打開筆記頁的表單後把網址換成筆記頁，上一頁不會重開表單。
「連結」分頁（`NoteLinksPanel`）的連到這裡來自筆記連結圖（`backlinks`，疊上草稿）；提到但沒連先用清單搜尋找最多 50 則候選，再讀內文用 `findUnlinkedMention` 確認；加連結打開那則筆記，等編輯器就緒後在它的編輯器裡用 `linkMention` 替換（`lib/mention-links.tsx`、`lib/editor-write.ts`），和加入大綱一樣是那則筆記自己的草稿。

### 學習資料所有權

工作區根目錄 `.github-notes-study.yaml` 保存使用者的卡片對應、排程與事件。Core 維護及更新保留此檔案；示範正文位於 `examples/study/`，測試學習紀錄建立於隔離工作區。使用方式見 [學習指南](../study.md)。

### Focus 配置所有權

具名 Focus 是 `arrangement: focus` 的自訂合輯檔（見「合輯所有權」），和其他合輯一樣屬於筆記本、由 Git 追蹤；預設 Focus（程式內 `CURRENT_FOCUS`）與作用窗格等檢視狀態只存在瀏覽器。
工作區根目錄的舊檔 `.github-notes-focus.yaml` 是轉換前的具名 Focus，只為「轉換舊的具名 Focus」與唯讀顯示保留讀取（`FOCUS_DOCUMENT`，三種 version 都讀）；`/api/focus-page` 仍保留（較舊的分頁可能還會寫入，未轉換的儲存庫要讀），收回是之後的清理，由使用者決定。
轉換是 core 的純函式（`packages/core/src/focus-conversion.ts` 的 `convertFocusPage`），全部或全不做：每個 Focus 寫成它筆記本根目錄下的 `<名稱>.compilation.yml`（路徑不重複，`id` 沿用，已被占用才換新），tab 依窗格順序成為筆記項目 `n1`、`n2`⋯，再刪掉舊檔。本機模式由 `POST /api/focus-page/convert`（`apps/local-server/src/focus-conversion.ts`）先檢查所有目標再寫入工作目錄、不提交；遠端模式成為瀏覽器草稿與一筆刪除，從變更一起提交。
以下是舊檔的格式。它保存具名 Focus 的名稱，以及窗格分割樹：節點是窗格（`id`、tab）或分割（`id`、方向、子節點），節點 `id` 在一個 Focus 內不重複；窗格最多 8 個、分割巢狀最多 4 層。
窗格或分割節點可帶 `size`（1–100 的整數，是同一分割內兄弟節點的份額，只在每個兄弟都有時才生效，只存在 version 3）；平常拖曳出的大小是各裝置的檢視狀態，不存在檔案裡。App 內的結構編輯（例如拆分窗格）會丟掉它動到的分割的 `size`。
檔案格式為 version 2，帶 `size` 時為 version 3（`size` 只在 version 3 讀入，version 1、2 維持嚴格；舊版 core 把 version 3 當成較新的版本而拒絕，需要 core 0.13.8 以上，否則該倉庫的筆記搬移也會被擋）；version 1（劃分加窗格清單）讀入時依劃分決定性地轉成樹（窗格 `p1`…，分割 `id` 取自劃分名稱），同一個檔案讀兩次結果相同。
寫入時，只要每個 Focus 都剛好是七種舊劃分之一且沒有 `size`，仍寫成 version 1，讓只認得 version 1 的部署繼續運作；任何一個 Focus 成為其他形狀，整個檔案就寫成 version 2；任何一個節點有 `size`，整個檔案寫成 version 3。收回這個 version 1 寫入要等所有部署都跨過 phase 1，由使用者決定。
Core 不得追蹤真實配置，工作區更新必須保留此檔案；測試配置只建立於隔離暫存工作區。
舊檔的每個 Focus 記錄 `notebookId`，tab 以路徑參照筆記或合輯。

### Focus 顯示與開啟規則

URL 的 `focus` 參數以 `id` 指定顯示的具名 Focus；沒有時，`useNoteFocus` 在 render 時改用該筆記本上次顯示的 Focus（`view.last`），沒有就用預設 Focus，不把它寫回 URL，避免先畫出瀏覽區再跳成 Focus。URL 指定的 Focus 已不存在時同樣改顯示預設。
不要用 effect 補寫 URL 來決定畫面；react-router 與 nuqs 的更新都包在 `startTransition`，`useLayoutEffect` 也擋不住中間畫面。
預設 Focus 不能關閉，只能清除（`clear`）：清成單一空窗格，立即清除；具名 Focus 可以關閉，關閉與刪除後都顯示預設，清除則先確認。偏好設定不再有 `defaultFocusMode`，舊清單留著該鍵仍可載入，儲存時不會寫回。
窗格內點選的 `[[link]]` 開在同一窗格的 tab；合輯分頁裡卡片盒或白板的卡片開在最近使用的另一窗格，只有一個窗格時，桌面改為向右分割出新窗格；瀏覽區點選開在作用窗格。
拖放到窗格主體的邊緣四分之一分割該窗格，中央與 tab 列則加入或搬動 tab；平板與手機只顯示部分窗格，不分割，只在中央與 tab 列放下。
關閉窗格的最後一個 tab、或把它搬走，窗格就移除；清掉已不存在的筆記（`pruneFocus`）不移除窗格，避免筆記還在載入時窗格消失。
平板顯示根分割的第一個子節點與其餘各窗格，手機把所有窗格併成一個顯示窗格；這只是顯示，不改檔案。

### 工作區文件

學習資料與 Focus 配置登錄在 `packages/core/src/workspace-documents.ts`，登錄決定可提交的範圍、大小上限、格式驗證，以及搬移筆記或資料夾時如何更新參照。
登錄可附 `write`，把記憶體中的值轉成要存的版本（Focus 用它維持 version 1 寫入）；存檔一律經 `serializeWorkspaceDocument(document, value)`。
新增工作區根目錄的使用者檔案時，加入登錄與上述所有權清單（`scripts/lib/workspace-conversion.mjs`）。
