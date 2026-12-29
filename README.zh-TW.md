# MyGitNotes

MyGitNotes 是開源專案（AGPL-3.0），寫給想自己架設的開發者：以本機為主的 Markdown 工作區，整合筆記、大綱、合輯、白板與單字卡，內容保存在 Git。你可以用 Docker、Docker Compose 或 Vercel 自行部署，每一種都提供 MCP endpoint 給你的 agent 連線；也可以直接跑本機模式，在筆記旁邊多一個 Pi agent 側欄。

不想自己架？直接使用代管服務 [mygitnotes.com](https://mygitnotes.com)：不用安裝設定，以 Google 或 GitHub 帳號登入即可。

[English](README.md) · [繁體中文](README.zh-TW.md)

[線上展示](https://my-gh-core.vercel.app) · [單字卡展示](https://my-gh-core.vercel.app/notes/study?notebook=learning&path=notes%2Flearning%2F%E5%AD%B8%E7%BF%92-%E4%B8%80%E6%AC%A1%E4%B8%80%E5%BC%B5%E5%8D%A1%E7%89%87.compilation.yml) · [範例工作區](https://github.com/MyGitNotes/MyGitNotes/tree/main)

![MyGitNotes architecture](docs/assets/mygitnotes-architecture-zh-TW.png)

## 為什麼要把兩邊接起來

本機優先工具讓檔案留在自己的裝置；雲端文件工具則提供瀏覽器與多裝置體驗。MyGitNotes 讓兩種使用方式共用同一個 Markdown 與 Git 工作區。不需要匯出、匯入或對帳第二份雲端副本。

## 運作方式

Markdown 是內容來源，Git 記錄並發布變更，儲存庫擁有者管理憑證與存取權。介面與 MCP endpoint 可在本機、Docker 容器或 Vercel 執行；遠端模式讀寫指定的 GitHub 或 GitLab 儲存庫。

同一個儲存庫以兩個分支、兩個 worktree 管理：

- **core** 放置產品程式碼、套件、測試、腳本與文件。
- **main** 放置工作區設定、筆記本、素材與工作區 Agent 設定。

## 快速開始

需要 Node.js 22+、pnpm 12+ 與 Git 2.42+。本機模式不需要 OAuth 帳號。

~~~bash
git clone --branch core --single-branch https://github.com/MyGitNotes/MyGitNotes.git mygitnotes
cd mygitnotes
pnpm install
pnpm build                 # 建置 bootstrap 指令所需的套件
pnpm bootstrap-workspace   # 在 ./workspace 建立 main worktree（已被 Git 忽略）、將 MYGITNOTES_LOCAL_PATH 寫入 .env，並設定 upstream remote
pnpm dev
~~~

Bootstrap 會把 MyGitNotes 的 remote 從 `origin` 改名為 `upstream`（若 `origin` 已是你的儲存庫，則另外新增 `upstream`），讓 `origin` 留給你自己的儲存庫，`pnpm update-core` 則持續從 `upstream` 取得 Core。若要把筆記放在自己的儲存庫，建立一個空儲存庫並推送兩個分支：

~~~bash
git remote add origin <your-repository-url>
git push -u origin core main
~~~

開啟 http://localhost:5173，新建立的工作區會出現在筆記檢視。

已有工作區時，不需要 bootstrap；改在 Core checkout 執行：

~~~bash
pnpm link-workspace "/absolute/path/to/workspace"
pnpm dev
~~~

`link-workspace` 會驗證既有 manifest 與 schema，再將 `MYGITNOTES_SOURCE=local` 及絕對路徑 `MYGITNOTES_LOCAL_PATH` 寫入 Core 的 `.env`，保留其他設定。
它不會修改筆記或 Git remote、建立 worktree，也不會遷移工作區。
若 schema 較舊，先明確執行 `pnpm migrate-workspace --workspace "/absolute/path/to/workspace"` 再連結；若較新，則先更新 Core。
若 `.env` 已有非空的 `REPO_ROOT`，也會同步指向連結的工作區；未設定或空值則保持不變。
Shell 環境變數仍優先於 `.env`。
`pnpm dev:remote` 透過 Tailscale 分享同一個本機工作區，不會切換成 GitHub/GitLab 來源。
兩個 dev 指令都會在缺少工作區時顯示 `link-workspace` 操作指引。

## 部署

[部署指南](docs/deploy.zh-TW.md)逐步說明各種方式：

- [透過 GitHub Actions sparse checkout 部署至 Vercel](docs/deploy.zh-TW.md#透過-github-actions-sparse-checkout-部署至-vercel預設)（預設），或透過 Vercel Git integration
- 以 [Docker Compose](docs/deploy.zh-TW.md#docker-compose-連接遠端儲存庫) 或 [Docker](docs/deploy.zh-TW.md#docker-連接遠端儲存庫) 連接遠端儲存庫，可再加上 [reverse proxy](docs/deploy.zh-TW.md#公開連線使用-reverse-proxy)
- [在容器中開啟本機 checkout](docs/deploy.zh-TW.md#在容器中開啟本機-checkout)
- [以 GitLab 作為筆記來源](docs/deploy.zh-TW.md#gitlab-來源設定)
- [以 GitHub Enterprise 作為筆記來源](docs/deploy.zh-TW.md#github-enterprise-來源設定)
- [私有 R2 素材](docs/deploy.zh-TW.md#選用私有-r2-素材)
- [透過自己電腦上的 Pi 使用 Agent 面板](docs/pi-bridge.zh-TW.md)（`npx mygitnotes-pi-bridge`）

## 更新

在乾淨的 `core` checkout 執行 `pnpm update-core`，它會從 `upstream/core` fast-forward `core`；再執行 `pnpm install && pnpm dev`。指定了產品儲存庫（`MYGITNOTES_PRODUCT_REPOSITORY`）的遠端 GitHub 部署可從「設定」頁更新。詳見 [Core 更新](docs/deploy.zh-TW.md#core-更新)與[更新與遷移](docs/deploy.zh-TW.md#更新與遷移)。

## 功能

- 筆記採用一般 Markdown 與選用的 YAML frontmatter；Git 保存歷程並記錄明確提交的變更。
- 瀏覽筆記可以攤開（列出所選資料夾底下所有筆記，預設）、按資料夾（一次一層，附子資料夾），或用看板；版面夠寬時筆記以表格呈現，窄於 720px（例如旁邊開著 agent 面板）時改成卡片，手機則改列兩行的列（見下方 Focus）；Focus 旁的窄欄則改列兩行的列（見下方 Focus）。工具列的排序選單（圖示顯示目前的排序）決定清單順序；「依資料夾分組」按鈕可把跨子資料夾的清單依資料夾分組，組的順序跟側欄一樣，排序只作用在組內（預設不分組）；點資料夾標題可以收合該資料夾的筆記。筆記頁一次看一本筆記本（在頂部選），側欄一次選一個資料夾；可全文搜尋、管理資料夾與檔案。
- Focus 把筆記排成像編輯器的窗格：窗格排成分割樹，每個窗格持有數個 tab。把筆記或 tab 拖到窗格邊緣，或從窗格 tab 列右端的「窗格動作」選單選「向右分割」「向下分割」，就會在新窗格開啟（這個選單也收著批次加入、以 zoom 開啟與隱藏工具列，tab 列的寬度留給 tab）。tab 再多，每個 tab 都至少留約八個字的標題；tab 列可以用滑鼠滾輪左右捲，目前顯示的 tab 一定會捲進畫面；放不下時，旁邊的「所有 tab」清單列出全部 tab，打開時停在目前那一個，可以用 × 或 Delete 關閉 tab（清單不會跟著關），也可以拖曳排序。拖曳 tab（在同一窗格內或拖到另一個窗格）只會移動它：每個窗格繼續顯示原本的筆記，使用中的窗格也不變（原本空著的窗格會顯示這個 tab；被拖走的正好是某窗格顯示中的 tab 時，那個窗格改顯示上一個 tab）。關閉窗格的最後一個 tab，窗格隨之移除；「合併所有窗格」把全部窗格併回一個。一個 Focus 最多 8 個窗格、巢狀 4 層分割；只有寬到能同時顯示所有窗格的螢幕才能分割；配置存在 `.github-notes-focus.yaml`。筆記頁一定顯示一個 Focus：上次用的，沒有就是「預設」Focus。預設 Focus 不能關閉，只能清除（選單的「清除」把所有窗格清成一個空窗格，立即清除）；具名 Focus 可以關閉或清除（清除先確認），關閉或刪除都會回到預設。所顯示的 Focus 沒有任何開著的筆記時，筆記列表會完整佔滿整頁，如同一般瀏覽，瀏覽區的 dock 與它的收合狀態維持原樣；從列表開啟筆記後，Focus 又照常鋪滿。筆記工具列最左邊的按鈕（Focus 旁的窄欄放著搜尋時，這個按鈕在窄欄裡、目前資料夾那一行的尾端）會把瀏覽區、筆記本側欄和最上方的導覽列一起收合，讓 Focus 佔滿視窗，再按一次則以短暫動畫（系統設定減少動態效果時不播放）全部帶回來；命令面板的「收合／展開瀏覽區與導覽列」做同一件事，檔案、白板、設定和放大檢視一律顯示導覽列。每台裝置一開始是展開的，之後記住上次的選擇。瀏覽區會記住寬度，收合狀態保存在這個瀏覽器。Focus 旁的瀏覽區是一個窄欄（預設 288px，最窄 200px），每篇筆記是一列：狀態色點加最多兩行的標題，每列等高；色點本身是按鈕，點下去開狀態選單（唯讀筆記本不可操作），目前窗格顯示的筆記會標示出來。滑鼠停在列上，或用鍵盤聚焦它（上下鍵在列間移動，右鍵移進卡片），欄旁會浮出卡片，列出該筆記的狀態、全部標籤、建立與更新時間、所在資料夾、內文開頭，以及「以 zoom 開啟」「移動」「刪除」；按 Escape 或移開即關閉。這個窄欄的底色和筆記本側欄相同，由上而下是清單工具（搜尋、排序選單、顯示隱藏筆記與依資料夾分組）、目前資料夾、篇數與收合窄欄按鈕那一行、清單；分隔線下面是資料夾樹、狀態、即時編輯與標籤 chip，以及版本加的連結，標題旁有「全部清除」。分隔線可以拖曳或用方向鍵調整，標題旁的箭頭可以把目錄收到窄欄底部，只剩標題；目錄的高度與收合狀態記在這個瀏覽器（0.23.1 以前目錄在清單上方，當時調過的高度會沿用）。這時桌機的側欄收起，筆記工具列只留 Focus 控制、檢視切換與新增；窄欄收合時，工具列最左邊的按鈕會把它展開，正在搜尋的話工具列會出現一個搜尋按鈕，按下或用搜尋快捷鍵都會展開窄欄並把游標放進搜尋框。沒有 Focus，或看板停靠在 Focus 上方時，搜尋照常在筆記工具列。寬度低於 1101px 時側欄維持抽屜，chip 會開啟它；全寬清單仍是展開的側欄。手機（768px 以下）的筆記頁分成清單與筆記兩個畫面，一次只顯示一個：清單畫面只有一排 44px 的列（側欄抽屜、筆記本切換、搜尋）、以 chip 呈現的篩選條件（「篩選」chip 打開底部抽屜，內有檢視、排序、隱藏筆記，以及狀態與標籤）、兩行的筆記列與可直接點的狀態色點，底部只有導覽列，新增筆記只靠導覽列中間的「＋」。打開筆記後是獨立畫面，上方一排 44px 的列：返回、標題、狀態點、編輯／閱讀切換、Agent（有提供 Agent 時）與「⋯」；內文向下捲時這一排收起，向上捲再出現。「⋯」拉出底部抽屜，內有狀態、標籤、右側欄的八個工具（各自以全高畫面開啟），以及重新命名、移動、加入大綱、匯出、複製與刪除（刪除要再點一次確認）；Escape、點抽屜外或向下滑都能關閉。筆記頁在手機上不顯示標題列、窗格 tab 列、字數列與工具圖示列，只留底部導覽列；內文沒有卡片外框與行號（這台裝置為大螢幕選的行號設定不受影響），長單字、連結與程式碼在版面內換行。
- 每本筆記本可以設一個圖示和一個顏色：在筆記頁側欄對它按右鍵選「外觀…」，或在 `.mygitnotes.yaml` 該筆記本底下寫 `icon: dice-5`（[Lucide](https://lucide.dev/icons) 圖示名稱）和 `color: red`（`green`、`blue`、`amber`、`red`、`purple`、`teal`、`pink`、`gray` 之一，亮色、暗色跟著主題換）。側欄、清單標題、手機的筆記本切換和 Focus 分頁都會顯示；沒設定的筆記本照舊顯示首字。
- 筆記本在 `.mygitnotes.yaml` 的 statuses 可以依介面語言設定顯示名稱：`statuses: [{ name: working, color: blue, label: { en: In progress, zh-TW: 進行中 } }]`，或直接寫 `label: 進行中`。`name` 仍是筆記 `status:` 實際儲存的值；狀態選單、看板欄位與篩選都會顯示目前語言的名稱，找不到對應語言的名稱就退回 `name`。預設的四個狀態（`inbox`、`working`、`done`、`archived`）在 manifest 沒有設 label 時，繁體中文介面會顯示翻譯後的名稱。英文介面顯示儲存的名稱原樣。多個筆記本的 label 依語言合併，同一語言由先給出的筆記本決定。
- 筆記本在 `.mygitnotes.yaml` 的 `path_aliases` 把一段路徑前綴對到 repository 裡的資料夾，用發布網站網址寫的連結也能開到筆記：寫了 `path_aliases: { "/posts/*": "blog/src/content/posts/*" }`，連到 `/posts/a/b/` 就會開 `blog/src/content/posts/a/b.md`。沒有副檔名的連結依序找 `b.md`、`b.mdx`、`b/index.md`、`b/index.mdx`。在這種筆記本裡插入連到同本筆記的連結，會寫成網站網址；再設 `published_statuses: [ published, private ]`（`statuses` 的子集），目標發布後連不到時，連結卡片會提醒。滑鼠停在站內連結上，或用 Tab 移到它，連結下方會出現卡片，列出筆記標題和閱讀模式看到的內文，並捲到連結指定的標題：點標題就照連結開啟，內文可以在卡片裡捲動，也可以按「以 zoom 開啟」，在 Focus 窗格裡還有「加到 Focus」。連到資料夾、資源或其他檔案時，卡片寫出那是什麼並可開啟；目標不存在時就說找不到。網頁連結沒有卡片，保留開啟按鈕；手機和平板不開卡片，即時編輯裡的連結也保留按鈕。
- 在側欄拖曳資料夾可調整它在同層的順序，或放進另一個資料夾（滑鼠直接拖，觸控長按後拖）；把筆記清單或卡片裡的筆記放到資料夾或筆記本上，就會移到那裡（觸控裝置先長按筆記再拖；長按後沒有移動就放開，則是選取），也可以用筆記的移動按鈕選資料夾。只有被移動的筆記本身帶有草稿時，移動才會停下並列出是哪幾則；單一筆記移動時，它自己的草稿會一起帶過去。
- App 用兩頁呈現筆記。**筆記**頁是資料夾、篩選與 Focus：筆記清單一律列出資料夾與篩選挑出的筆記（清單選項的「種類」切換筆記、大綱與全部），旁邊的 Focus 是這台裝置的預設 Focus 或一個具名 Focus。側欄只有一欄，分「資料夾」與「筆記清單」兩階：點筆記本或資料夾就進到清單，清單上方的返回按鈕回到資料夾；`Mod+Shift+\` 切換兩階，`Mod+\` 收起側欄，兩者都記在這台瀏覽器。**合輯**頁列出其他合輯，打開一本時右邊是它的顯示方式（書本、卡片盒或白板），左邊的側欄用法和筆記頁相同：分「合輯清單」與「目錄」兩階，快捷鍵一樣，狀態另外記住。見[合輯](#合輯)。
- [合輯](#合輯)整理筆記本內容，取代舊版的 Screen 河道；Markdown 分頁也能轉成單字卡複習。
- 本機模式可在右側欄使用 [Pi agent](#pi-agent本機模式)，並可透過 [`pnpm dev:remote`](#從其他裝置使用pnpm-devremote) 從其他裝置開啟。
- 用純文字把筆記本當成小型專案來管：任務行可寫 `@名字` 指定負責人（`@小林` 可用）、一個 Obsidian Tasks 優先順序表情符號（`🔺` 最高、`⏫` 高、`🔼` 中、`🔽` 低、`⏬` 最低），以及既有的 `🛫` 開始日與 `📅` 到期日；frontmatter 有 `milestone: 2026-11-06` 的筆記就是里程碑。待辦事項工具在每個任務上顯示負責人與優先順序，可依負責人（或「未指派」）與優先順序篩選，也能依優先順序排序；甘特圖依優先順序為長條上色，並把每個里程碑畫成帶著筆記標題的菱形；行事曆在里程碑當天標示。資料都留在筆記裡，勾選任務時所有標記原樣保留。
- 提供 **九組主題配色**，各有淺色與深色版本，另有黑字白底、字較大且不播動畫的 **電子紙（高對比）** 主題；預設為 **Flexoki**，BOOX 電子閱讀器在你選擇主題前會使用電子紙主題，選擇會保存在瀏覽器。
- 筆記裡的圖片可以附上審閱留言：`:::annotate` 區塊放一張圖和每則標註一列，標註是編號標記點或框選區域，附 Markdown 留言與可選的「已解決」旗標；即時編輯器在圖上點一下或拖曳就能新增，每個動作都是對筆記文字的一次可復原修改。筆記、合輯、列印與公開頁都把它們顯示成圖上的標記加旁邊的清單，已解決的留言預設收合。點圖片會開圖片預覽，預覽同樣顯示標記與留言；筆記可編輯時，預覽也能做同樣的編輯（標記點、區域、留言、標為已解決、刪除，快速鍵相同），並寫回筆記文字；見[圖片標註](docs/specs/2026-10-25-image-annotations/spec.md)。
- PDF 也能在頁面上附同樣的留言：區塊第一行是連結 `[名稱](路徑)`，每一列多一個 `page=N`。App 一次顯示一頁，有頁碼列、有標註的頁面晶片，點清單裡的留言會翻到該頁；只有畫面上出現 PDF 圖框時才載入 pdf.js，列印時每個有標註的頁面會以圖片放入。在編輯器裡編輯 PDF 標註與 Pro 公開頁的頁面圖片會在後續變更提供；見 [PDF 標註](docs/specs/2026-10-26-pdf-annotations/spec.md)。
- frontmatter 寫 `type: slide` 的筆記是一份投影片，依標題讀：`---` 開始區塊，`##` 開始投影片，`###` 開始同一張的下一頁（`::vertical` 是錯誤，會提示改用 `###`）。`:::build` 讓清單項目、表格的列或其他區塊一步一步出現，`:::summary` 放講稿，`::block{minutes=5}` 與 `::slide{#id}` 設定區塊的屬性、替投影片命名，`::background{image="…" credit="…"}`（或 `video=`、`youtube=`，可加 `poster`、`start`、`end`、`dim`、`position`）替它所在的那一頁加背景，播放時在暗色遮罩下顯示，預覽則顯示靜態圖與出處。預覽會在每條 `---` 標出在那裡結束的區塊、替每個 `##`、`###` 標出投影片與頁、替步驟編號，投影片指令寫錯形式時顯示錯誤框。新增筆記選單有**投影片**範本，幾行就示範完這套結構。這裡不讀 `slideOptions.structure`；用 contour-deck 建置的部落格會讀，所以要放上部落格的筆記仍寫 `structure: headings`，範本就是這樣寫的。筆記工具列的**播放**用 [contour-deck](https://github.com/wayne930242/contour-deck) 把筆記開成全視窗的投影片（輪廓、步驟、換頁、講稿面板），**講稿**則開出可以在手機上捲動閱讀的講稿；第一次按播放時才下載投影片的程式。見[投影片筆記](docs/specs/2026-11-12-contour-deck/spec.md)。
- `:en[English]` 寫出雙語頁面的英文行：在 Chinese 之下的小字淺色一行（`0.62em`；單獨成段時 `0.8em`），一般筆記、投影片預覽與播放（contour-deck 0.6.0）都有，行內 Markdown 照常生效。在投影片筆記中，`::en`、`:::en` 與任何屬性都是錯誤；只含 `:en[…]` 的段落屬於上方標題，不算該頁內容。
- 獨占一行的 `::page{n="12"}` 標出印刷書換頁之處：在預覽與即時編輯中顯示靠右的小字「書頁 12」，可用 `#p-12` 連結，與部落格一致。`n` 可填正整數、單一大寫字母或小寫羅馬數字（`n="xxvii"` 顯示「書頁 XXVII」，連結仍是 `#p-xxvii`）；`kind="illustration"` 會在頁碼後加上「（全頁插圖）」。`n` 或 `kind` 不合規則時，該行照原樣顯示。
- 文字行中的 `:qrcode{url="https://…" size="200"}` 與獨占一行的 `::qrcode{url="https://…"}` 會畫出該網址的 QR code（未指定 `size` 時 128 px，與部落格一致），在預覽、投影片預覽、即時編輯與播放中都有；QR code 本身仍是指向該網址的連結。**轉成 QR code**（命令面板、工具列、Mod+Shift+L）會把選取的文字或游標所在的網址轉成 QR code：行內選取變成 `:qrcode{…}`，整行變成 `::qrcode{…}`，Markdown 連結則保留連結、把 QR code 放在該行下方。
- 用 Markdown 清單可畫出帶回流標記的流程圖、判準問答圖及集合包含圖；這三種圖直接改 Markdown，不走資料表格。見[資訊圖語法（英文）](docs/infographics.md)。
- `.mdx` 筆記可以匯入自己寫在筆記本裡的 React 元件（`import Chart from '../components/Chart.tsx'`，再寫 `<Chart data={[3, 1, 4]} />`），在標籤的位置畫出來：閱讀檢視、Split、書本與即時編輯器都有。每個元件在沙箱框架裡執行，顏色跟著主題，高度自動調整；可以匯入 React、`https://` 網址，以及往上到儲存庫根目錄、最近一份 package.json 列出的 npm 套件（從 esm.sh 載入，CSS 匯入也行）。只在本機 App 與設了 `MYGITNOTES_MDX_COMPONENTS=on` 的自架部署執行；見[自訂元件](docs/CONTEXT.md#自訂元件)與[範例](examples/mdx-components/README.md)。
- Agent 可透過本機 stdio 或遠端 Streamable HTTP MCP 連線，並使用具名唯讀或寫入授權。
- 「檔案」頁可管理筆記本資料夾、筆記、文字檔與附件：上傳上限 3 MiB，讀取與修改上限 5 MiB，每次操作最多 200 個異動檔案。

## 合輯

合輯是筆記本裡的 `<名稱>.compilation.yml`，和筆記一樣由 Git 追蹤與同步。
檔案最外層可填 `description`；去掉頭尾空白後最多 500 字，顯示在標題下方。
如果其他工具加了 `translationKey` 之類的最外層欄位，在 MyGitNotes 編輯合輯也會保留。
成員可以從同一儲存庫的任何筆記本手動挑選（筆記、資料夾、附件或 YouTube 影片），也可以依標籤或資料夾動態收集；一本書可以由多個筆記本的內容組成。
手動複製到其他筆記本的彙編要改用自己的 `id`：兩份檔案都能讀取後，共用同一 id 的兩份都會被判為無效。
動態合輯可依更新時間、建立時間、標題或狀態排序，也可以自訂順序。
合輯有四種顯示方式：Focus、書本、卡片盒（卡片列，縮圖、小、中）與白板（見下文）。檔案的 `arrangement` 是它的預設顯示方式，也決定它列在哪一頁。
`arrangement` 是 `focus` 的自訂合輯就是**具名 Focus**：列在筆記頁的 Focus 選單，窗格存在檔案的 `focus` 區段。在 Focus 選單「命名這個 Focus…」就會把預設 Focus 寫成一份，它的筆記項目跟著 tab 走。
其他合輯都列在**合輯**頁，一本一張卡片，可以搜尋，也能用「全部／書本／白板／卡片盒」篩選；「新增合輯」可以開一本書、一塊白板或一個卡片盒。打開一本時，左邊的側欄列出目錄（章與項目，或動態合輯的成員，加上清單控制；點一列就跳到顯示區裡那個項目；上方的返回按鈕回到合輯清單，這本合輯照樣開著），中間是顯示區，標頭有顯示方式選單與「⋯」，右邊的筆記欄開啟卡片的筆記，「開進 Focus」把它帶回筆記頁。
合輯在兩頁之間移動要明確「轉換」：Focus 選單的「轉成合輯…」，以及合輯「⋯」的「轉成 Focus」（筆記不超過 100 則的自訂合輯）。轉換只改同一個檔案的 `arrangement`，項目與窗格都留著，轉回去會還原；10 秒內可以按「復原」。儲存庫裡還有舊檔 `.github-notes-focus.yaml` 的具名 Focus 時，App 會提議一鍵轉換（「轉換舊的具名 Focus」），把它們寫成合輯檔並刪掉舊檔。
書本區段的內文可就地編輯筆記，點標題則在放大檢視中開啟。卡片盒的卡片不能就地編輯，點了在筆記欄開啟（Focus 窗格裡開在另一個窗格，手機到筆記畫面）。
合輯可以收另一本合輯，只有一層：打開的合輯展開它收的合輯，再下一層只列出名稱；具名 Focus 被收進別的合輯時讀成書本。
書本可連續捲動，也可切成「分頁」一次讀一章（上一頁／下一頁、← →、觸控螢幕左右滑動）；選擇只記在這個瀏覽器，不寫進檔案。
窄窗格與手機上，卡片會由上往下排列。
合輯也保存學習設定，用來閱讀與複習成員，見[學習與單字卡指南](docs/agent/study.md)。

手動挑選的合輯可以分章。`kind: heading` 項目開始一章，收它之後、下一個章名之前的項目；第一個章名之前的項目各自成章。
筆記項目也可以加上 `anchor: <標題文字>`，只顯示筆記裡那個標題底下的一段。
書本的目錄列出各章，章裡的項目縮排一層，分頁模式一章一頁；卡片盒把章名顯示成分隔欄。
「編排目錄」可以調整項目與章的順序、在目前所在的列之後新增章、直接改章名，或移除章名而保留項目。「新增項目」可以把新項目放在指定章的最後，也可以只釘選筆記裡的一個標題。
編輯只顯示一段的項目時，會在放大檢視開啟整篇筆記並捲到該標題；之後若標題改名，項目會提示找不到，並提供開啟整篇筆記的按鈕。
動態合輯可以依標籤、資料夾或一般篩選（標籤、資料夾、狀態、種類與隱藏筆記）收集成員，加上 `group: folder` 就依資料夾分章，章的順序與側欄的資料夾順序相同。
`arrangement: focus`、`focus` 區段、篩選來源與合輯項目的欄位見 [MCP 說明（英文）](docs/agent/mcp/index.md#compilations-named-focuses-and-nesting)。
一份合輯最多 100 個項目與 100 個章名。

```yaml
version: 1
id: meeting-notes
title: 會議紀錄
arrangement: book
items:
  - { id: intro, kind: note, path: handbook/meetings/README.md }
  - { id: internal, kind: heading, title: 內部會議 }
  - { id: m1, kind: note, path: handbook/meetings/2026-01-05-weekly.md }
  - { id: m2, kind: note, path: handbook/meetings/2025-weekly.md, anchor: 2025-08-26 週會 }
  - { id: external, kind: heading, title: 外部會議 }
  - { id: m3, kind: folder, path: clients/visits/2026-q1 }
```

在 App 裡儲存合輯會把檔案改寫成區塊格式，註解不會保留。
分章功能推出之前的用戶端，會把含章名、`anchor` 或 `group` 的檔案標為無效，除了搬移時改寫路徑之外不會改動檔案；所有用戶端要一起升級。

舊版 Screen 河道已併入合輯。
schema 2 的工作區執行 `pnpm migrate-workspace` 時，每條河道會轉成一份合輯，Focus 裡的河道分頁改指向新檔。

### 白板

白板是排列為 `board` 的合輯：卡片放在你擺的位置，章就是區塊（有標題、裝著自己卡片的方框），另外可以畫箭頭、加上標籤，也可以放自由文字當註記。
合輯頁的「白板」篩選列出這本筆記本的白板，也就是以白板顯示、或檔案裡有白板資料的合輯（舊網址 `/boards` 會打開這個篩選）；「新增合輯」選白板就開一塊新的。
白板的工具有選取、卡片（新增一篇筆記並放上去）、文字、區塊與箭頭；旁邊的「筆記庫」可搜尋筆記本裡的筆記並拖上白板，選取一張筆記卡後，「＋N 相連」把它連到或被它連到的筆記加進來。
筆記內寫的連結在卡片之間畫成虛線（「顯示筆記內連結」）；虛線不是箭頭，畫箭頭也不會寫進任何筆記。
點卡片會在右邊的筆記欄開啟筆記；手機上白板只供瀏覽，點卡片會到筆記畫面開啟。
位置、區塊、文字與箭頭都存在合輯檔案的 `board` 區段，一筆一行，所以移動一張卡片只改一行；排白板不會改動筆記。
同一份合輯切成書本時，區塊就是章；切換顯示方式會保留白板資料。

```yaml
version: 1
id: chapter-3
title: 第三章：德性與依據
arrangement: board
items:
  - { id: h1, kind: heading, title: 一、問題 }
  - { id: n1, kind: note, path: notes/thesis/第三章導論.md }
  - { id: n2, kind: note, path: notes/thesis/依據關係的因果條件.md }
board:
  sections:
    - { item: h1, x: 0, y: 0, w: 288, h: 384 }
  cards:
    - { item: n1, x: 24, y: 56 }
    - { item: n2, x: 24, y: 216 }
  texts:
    - { id: t8k2m4qz, x: 336, y: 40, w: 200, text: "口試前要定案", color: teal }
  arrows:
    - { id: a3f9q7wx, from: { item: n1 }, to: { item: n2 }, label: 提出 }
```

關聯圖排列與力導向的關聯圖頁已移除：排列為 `graph` 的合輯會以白板開啟，舊的關聯圖位置轉成卡片位置，下次寫入時存成 `board` 並移除 `graph`；`/graph` 與筆記頁的 `view=graph` 會改開合輯頁。
Agent 要寫的 `board` 欄位見 [MCP 說明（英文）](docs/agent/mcp/index.md#whiteboards)。

### 卡片盒筆記法

以「卡片盒」顯示的合輯就是一個盒子：一份結構筆記，按順序收著卡片，每張卡片接在它接續的那張後面。筆記頁的 Focus 是處理卡片的書桌，合輯頁的盒子負責收存。

- **卡片**是普通的 Markdown 筆記，以寫下的當地時間命名，例如 `20261130153012.md`（同一秒內再加 `-2`、`-3`……），`id` 就是這個檔名。檔名不跟著標題：改卡片的標題只改標題，改名欄位的「檔名」一行顯示它保留的檔名。新增筆記與白板的卡片工具仍用 `untitled` 命名。
- **快速卡片**在任何一頁寫一張卡片：從命令面板打開，或按快捷鍵，macOS 是 Cmd+Option+N，其他系統是 Alt+Shift+N（那裡的 Ctrl+Alt 是 AltGr）。「放進」每次都從「不放（收件匣）」開始，卡片寫進筆記本的 `inbox` 資料夾；選一本合輯就改放進那裡。手機點底部導覽列中間的「＋」打開同一個表單，長按則新增完整筆記。安裝成 App 後，主畫面捷徑與分享選單經 `/capture` 打開它。
- **新增卡片**在合輯頁內容欄的「＋」選單，直接把卡片寫進打開的合輯；Mod+Enter 存檔後接著寫下一張，排在前一張後面。
- **放進合輯**在筆記的「⋯」、手機的筆記抽屜與筆記清單的多選列，列出筆記本的合輯，卡片盒在前，再依相連的成員與共同標籤排序。自訂合輯會問要接在哪張卡片後；標籤合輯替筆記加上標籤；資料夾合輯把筆記搬進它的資料夾。
- **接續這張卡**寫一張新卡片，內文以連到原卡片的連結開頭，並放在盒子裡原卡片的正後方。
- 文件面板的「**連結**」分頁列出連到這裡的筆記，以及提到這則筆記標題卻沒連過來的筆記；「**加連結**」把這樣的提及換成連結，改動是那則筆記自己的草稿。
- 合輯的「編輯」對話框可以設定「新卡片放在」哪個資料夾，存成檔案的 `cards.folder`；欄位說明見 [MCP 說明（英文）](docs/agent/mcp/index.md#cards)。

## 大綱筆記

從新增選單選擇「新增大綱」，即可建立具名的 `*.outline.md` 筆記。
也可在筆記或合輯中選擇「加入大綱」，將目前內容的連結插入既有或新建的大綱。
每個筆記本可以保存多份大綱，在筆記清單選項選「種類：大綱」列出，並使用一般筆記的即時／原始碼編輯器。
合輯頁也在「大綱」底下列出它們；大綱「⋯」的「當成書本讀」會在合輯頁把它讀成一本書：最上層項目是章，子項目是節與小節，連到的筆記就是那一節的內文，沒有連結的項目是標題。書的結構唯讀（「編輯大綱」回到筆記頁打開大綱筆記），各節的筆記則和其他書本一樣可以就地編輯。
每個項目都可以包含文字、多個 Markdown 連結、註記與子項目。
Enter 新增同層項目，Shift+Enter 新增同項註記，Tab／Shift+Tab 調整整個子樹的階層。
即時編輯器也可拖曳移動同份大綱的項目，並以一次復原還原；沒有鍵盤時可使用工具列縮排，按 Escape 再按 Tab 可離開編輯器。
刪除項目不會刪除連結指向的內容。
HTTP(S) 連結只在使用者開啟時另開分頁，隔離原分頁存取權限，不會預先抓取預覽。

大綱沿用一般筆記的儲存與變更流程：本機儲存寫入工作目錄；遠端儲存先保留瀏覽器草稿，明確提交後才寫入儲存庫。
經 MyGitNotes 搬移檔案時，會在同次操作中更新所屬儲存庫內的相對連結。
唯讀與草稿復原行為沿用一般編輯器。

### 舊書籤復原與匯入

新增選單中的「匯入舊書籤」可匯出已保存來源的原始內容，並預覽轉換結果；唯讀儲存庫也能使用這兩項功能。
請明確選擇儲存庫、筆記本、新標題與路徑，以及項目 ID。
筆記、合輯與安全的網站連結可轉成大綱項目，舊群組則轉成文字父項目。
精確位置、查詢與資料夾項目保留於原始來源，預覽會列出 ID、標籤及原因。
僅轉換可呈現的部分內容時，必須確認「部分匯入」。
套用只會建立新檔案：本機建立工作目錄檔案，遠端建立一筆提交，確認前會明確說明。
取消不會寫入；結果不明時應先檢查原本指定的目標，系統不會自動重試。

原始 `.mygitnotes-bookmarks.yaml` 會保留並繼續受到保護，舊書籤編輯與解析端點已停用。
工作區通知會列出所有已設定儲存庫的待復原瀏覽器草稿，包含目前不可用的儲存庫與格式損壞的草稿。
匯出保留完整原始資料及原來的基底／版本；捨棄需確認儲存庫 ID，草稿已變更時會拒絕刪除。
舊草稿不會自動儲存、合併到已保存來源，也不會加入一般變更清單。
明確捨棄前，檔案搬移仍會被阻擋。

## Pi agent（本機模式）

裝好 [Pi](https://github.com/earendil-works/pi) 後，本機模式的右側欄會多出 Agent 分頁；找不到 `pi`（或 `MYGITNOTES_PI_COMMAND` 指定的指令）時不顯示。

- 工作區載入時就在背景啟動 `pi --mode rpc`；重新整理頁面或重啟 `pnpm dev` 後，會接回同一段對話。
- Pi 在 Agent 工作區裡執行：一個帶著自己核心指示（`AGENTS.md`）與技能（`.agents/skills/`）的資料夾，在 Agents 頁設定。
  預設是儲存庫根目錄；點標頭的工作區名稱可以切換，切換會結束目前的對話。
- MCP 伺服器在 Pi 裡設定（`pi mcp add`，或在對話中輸入 `/mcp`），不放進儲存庫。
- 每則訊息可以附上目前開啟的檔案：「行號」附游標所在行或選取範圍，「只送路徑」只附路徑，也可以都不附。
  路徑從 Pi 的執行目錄算起。
- 可在面板切換模型與思考強度。
  回覆以 Markdown 呈現，指向筆記的連結在 app 內開啟；回覆裡任何來自其他主機的內容都要點了才會載入（外部圖片顯示成指向它的連結，agent 讀到的文字不會經由圖片網址送出去；workspace 內的圖片照常顯示）；Pi 透過 extension 提問時，問題會以卡片出現在對話中。
- Pi 可以在回覆裡用 [pi-better-show](https://www.npmjs.com/package/pi-better-show) 區塊提問和呈現內容：選項、表單、清單、審閱和建議直接在對話裡回答，表格、數字、步驟、圖表和 mermaid 圖直接看。
  按下去才會把答案以一般訊息送給 Pi，重新整理後答案仍留在區塊下。區塊寫的字和 Pi 會收到的不同時，會先顯示完整內容讓你確認。mermaid 圖以圖片畫出；原始碼可能從別處載入內容的，只顯示原始碼。
- Pi 忙的時候，訊息框上方會寫它正在做什麼、做了多久，旁邊就是「停止」。這時送出的訊息會先排隊，「收回修改」把它們全部放回訊息框，Pi 繼續工作。
- Pi 改了磁碟上的檔案，開著的編輯器會立刻更新。
- 手機上 Agent 是蓋滿畫面的面板：筆記頁與放大檢視的筆記，從畫面右半邊向左滑就能叫出（和側欄抽屜從左半邊向右滑對稱），在面板上向右滑則關閉；輸入框、可左右捲動的表格與程式碼、書本與學習頁上的滑動不受影響。
  你有未儲存的修改時會先合併；無法合併時封鎖編輯器並保留你的草稿。
- 是否載入專案設定由 Pi 自己依 `~/.pi/agent/trust.json` 決定。
  標題列「⋯」選單的「Pi 狀態」列出對話用量、信任狀態、MCP server 與 extension 狀態，點訊息框裡的用量也能打開；有事情需要留意時，用量旁才會出現警告。

Pi 以本機使用者的身分執行，能執行任何指令，所以 Agent 只接受本機連線；透過 `pnpm dev:remote` 時，只開放給這台機器所屬的 Tailscale 帳號。
細節見[安全模型](docs/agent/security/index.md)。

## 從其他裝置使用（`pnpm dev:remote`）

`pnpm dev:remote` 會啟動 `pnpm dev`，並透過 Tailscale Serve 以 HTTPS 分享給同一個 tailnet 的裝置，例如在另一個房間用平板或手機打開。
分享的是同一個本機工作區，不會切換成 GitHub/GitLab 來源。
tailnet 的其他成員可以開啟筆記，Pi agent 則只給本機擁有者使用；手機上的 Agent 會佔滿畫面。
連不上時見下方[透過 Tailscale 遠端連線](#透過-tailscale-遠端連線)。

## 文件

- [部署指南](docs/deploy.zh-TW.md)
- [Agent 與開發者文件](docs/agent/index.md)
- [架構說明](docs/agent/architecture/index.md)
- [MCP 介面與安全模型](docs/agent/mcp/index.md)
- [示範工作區](examples/demo-workspace/README.md)
- [學習與單字卡指南](docs/agent/study.md)

## 授權條款

社群版採用 [AGPL-3.0](LICENSE) 授權。貢獻程式碼前需簽署[貢獻者授權協議](CLA.md)，詳見 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 啟動疑難排解

### 工作區與 pnpm

若啟動時顯示缺少工作區，已有筆記請使用 `pnpm link-workspace "/absolute/path/to/workspace"`。
`pnpm bootstrap-workspace` 用來建立工作區，不是修復既有工作區的指令。
若 pnpm 顯示原生執行檔警告，之後成功改用 JavaScript CLI 繼續執行，該警告不會阻止啟動。
若程序退出，請查看後續錯誤，不要直接將這項警告當作原因。

### 透過 Tailscale 遠端連線

- **同一個 tailnet：** 伺服器與開啟瀏覽器的裝置必須加入同一個 tailnet。
  WSL 與 Windows 可能各自執行 Tailscale client，登入不同帳號或 tailnet；兩邊都要確認。
- **DNS／`DNS_PROBE_FINISHED_NXDOMAIN`：** 在開啟瀏覽器的裝置啟用 **Use Tailscale DNS settings**。
  瀏覽器的 Secure DNS 可能略過系統解析器；請檢查瀏覽器的 DNS 設定（Chrome 為 `chrome://settings/security`），讓 tailnet 主機名稱透過 Tailscale DNS 解析。
  不需要全域關閉瀏覽器安全功能。
- **瀏覽器權限：** 若信任的網站跳出區域網路存取提示，請選 **Allow local access**。
  若之前拒絕過，請檢查該網站的區域網路存取權限。
  這項權限與 DNS 解析分開：允許存取不會修復 NXDOMAIN，也不是 Tailscale 的 exit-node LAN-access 設定。
- **Serve 啟用／`node not found`：** 確認瀏覽器中的 Tailscale 管理介面登入的是伺服器所屬的 tailnet。
  只有出現提示或被封鎖時，才檢查瀏覽器的區域網路權限；不能把它當作這個訊息的通用原因。
  在正確的 tailnet 開啟 [DNS 設定](https://login.tailscale.com/admin/dns) → **HTTPS Certificates**，依[官方 HTTPS 說明][tailscale-https]操作。
- **Linux／WSL 出現 `Access denied: serve config denied`：** 管理者可在伺服器執行一次以下指令，授予目前使用者本機 Tailscale 管理權限：

  ~~~bash
  sudo tailscale set --operator="$USER"
  ~~~

  這會授予該使用者 Tailscale 管理權限；不要用 sudo 執行整個 `pnpm dev` 或 `pnpm dev:remote`。
- **程序生命週期：** `dev:remote` 以前景模式執行 Serve，使用遠端頁面時請保持指令執行。
  切換 tailnet 後，先停止再重新執行 `pnpm dev:remote`，開啟新印出的網址，不要沿用舊書籤。

[tailscale-https]: https://tailscale.com/kb/1153/enabling-https
