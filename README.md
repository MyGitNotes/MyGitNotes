# MyGitNotes

MyGitNotes is open source (AGPL-3.0) and built for developers who want to run it themselves: a local-first workspace for Markdown notes, outlines, compilations, whiteboards, and flashcards. Your content stays in Git. Self-host it with Docker, Docker Compose, or Vercel, each of which serves an MCP endpoint for your agents, or run it in local mode, which also puts the Pi agent beside your notes.

Don't want to run it yourself? Use the hosted service at [mygitnotes.com](https://mygitnotes.com): no setup, sign in with Google or GitHub.

[English](README.md) · [繁體中文](README.zh-TW.md)

[Live Demo](https://my-gh-core.vercel.app) · [Flashcard Demo](https://my-gh-core.vercel.app/notes/study?notebook=learning&path=notes%2Flearning%2F%E5%AD%B8%E7%BF%92-%E4%B8%80%E6%AC%A1%E4%B8%80%E5%BC%B5%E5%8D%A1%E7%89%87.compilation.yml) · [Example Workspace](https://github.com/MyGitNotes/MyGitNotes/tree/main)

![MyGitNotes architecture](docs/assets/mygitnotes-architecture-en.png)

## Why combine both sides

Local-first tools keep files on your device; cloud-document tools give you a browser and multi-device experience. MyGitNotes points both ways of working at the same Markdown and Git workspace. There is no second cloud copy to export, import, or reconcile.

## How it works

Markdown is the content source, Git records and publishes changes, and the repository owner controls credentials and access. A local checkout, Docker container, or Vercel deployment provides the interface and MCP endpoint; remote mode reads and writes the selected GitHub or GitLab repository.

One repository uses two branches in separate worktrees:

- **core** contains product source, packages, tests, scripts, and documentation.
- **main** contains workspace configuration, notebooks, assets, and workspace Agent settings.

## Quick start

Requires Node.js 22+, pnpm 12+, and Git 2.42+. Local mode needs no OAuth account.

~~~bash
git clone --branch core --single-branch https://github.com/MyGitNotes/MyGitNotes.git mygitnotes
cd mygitnotes
pnpm install
pnpm build                 # builds the packages the bootstrap script needs
pnpm bootstrap-workspace   # creates the main worktree in ./workspace (ignored by Git), writes MYGITNOTES_LOCAL_PATH to .env, and sets up the upstream remote
pnpm dev
~~~

Bootstrap renames the MyGitNotes remote from `origin` to `upstream` (or adds `upstream` when `origin` is already your repository), so `origin` can be your own repository while `pnpm update-core` keeps fetching Core from `upstream`. To keep your notes in your repository, create an empty one and push both branches:

~~~bash
git remote add origin <your-repository-url>
git push -u origin core main
~~~

Open http://localhost:5173; the new workspace appears in the Notes view.

Already have a workspace? Instead of bootstrap, run from the Core checkout:

~~~bash
pnpm link-workspace "/absolute/path/to/workspace"
pnpm dev
~~~

`link-workspace` validates the existing manifest and schema, then saves `MYGITNOTES_SOURCE=local` and the absolute `MYGITNOTES_LOCAL_PATH` in Core's `.env`, preserving unrelated settings.
It does not change notes or Git remotes, create worktrees, or migrate the workspace.
For an older schema, run `pnpm migrate-workspace --workspace "/absolute/path/to/workspace"` explicitly before linking; for a newer schema, update Core first.
An existing nonempty `REPO_ROOT` in `.env` follows the linked workspace too; an absent or empty value stays unchanged.
Shell environment settings still override `.env`.
`pnpm dev:remote` shares the same local workspace through Tailscale; it does not select a GitHub/GitLab source.
Both dev commands show `link-workspace` guidance if the workspace is missing.

## Deploy

The [deployment guide](docs/deploy.md) covers each path step by step:

- [Vercel through GitHub Actions sparse checkout](docs/deploy.md#vercel-through-github-actions-sparse-checkout-default) (default), or through the Vercel Git integration
- [Docker Compose](docs/deploy.md#docker-compose-with-a-remote-repository) or [plain Docker](docs/deploy.md#plain-docker-with-a-remote-repository) with a remote repository, optionally [behind a reverse proxy](docs/deploy.md#public-access-behind-a-reverse-proxy)
- [A local checkout inside a container](docs/deploy.md#local-checkout-inside-a-container)
- [GitLab as the note source](docs/deploy.md#gitlab-source-overlay)
- [GitHub Enterprise as the note source](docs/deploy.md#github-enterprise-source-overlay)
- [Private R2 assets](docs/deploy.md#optional-private-r2-assets)
- [The agent panel through Pi on your own computer](docs/pi-bridge.md) (`npx mygitnotes-pi-bridge`)

## Update

Run `pnpm update-core` from a clean `core` checkout; it fast-forwards `core` from `upstream/core`. Then `pnpm install && pnpm dev`. Hosted GitHub deployments that name their product repository (`MYGITNOTES_PRODUCT_REPOSITORY`) update from Settings. See [Core updates](docs/deploy.md#core-updates) and [Update and migrate](docs/deploy.md#update-and-migrate).

## Features

- Notes use ordinary Markdown with optional YAML frontmatter; Git preserves history and records explicit commits.
- Browse notes flat (every note under the selected folder, the default), by folder (one level with its subfolders), or on a Kanban board; the notes show as a table where the page has room and as cards where it is narrow (below 720px, such as beside the agent panel; a phone lists two-line rows instead, see Focus below); the note list beside a Focus shows two-line rows instead (see Focus below). The toolbar's sort menu (an icon showing the current order) orders the list; its Group by folder button splits a list spanning subfolders into one group per folder, in the sidebar's folder order, with the sort applied within each group (off by default); clicking a folder's heading collapses its notes. The Notes page shows one notebook, picked in the header, and the sidebar selects one folder at a time; search full text and manage folders and files.
- A notebook can carry an icon and a colour: right-click it in the Notes sidebar and pick 外觀… (Appearance…), or write `icon: dice-5` (a [Lucide](https://lucide.dev/icons) icon name) and `color: red` (one of `green`, `blue`, `amber`, `red`, `purple`, `teal`, `pink`, `gray`, which follow the theme in light and dark) under the notebook in `.mygitnotes.yaml`. The notebook rows, the list header, the phone's switcher and the Focus tabs show it; a notebook without one shows its initial.
- A notebook's statuses in `.mygitnotes.yaml` can carry a display name per UI language: `statuses: [{ name: working, color: blue, label: { en: In progress, zh-TW: 進行中 } }]`, or a plain `label: 進行中`. `name` is still what a note's `status:` stores; the status select, Kanban columns and filters show the label for the current language and fall back to `name`. The default statuses (`inbox`, `working`, `done`, `archived`) show translated names in Traditional Chinese unless the manifest gives a label; English shows the stored name as written. Labels from several notebooks merge per language, the first notebook giving a language winning it.
- A notebook's `path_aliases` in `.mygitnotes.yaml` maps a path prefix to a folder of the repository, so a link written as the published site's URL opens its note: with `path_aliases: { "/posts/*": "blog/src/content/posts/*" }`, a link to `/posts/a/b/` opens `blog/src/content/posts/a/b.md`. A link without a file extension tries `b.md`, `b.mdx`, `b/index.md` and `b/index.mdx`, in that order. In such a notebook a link you insert to one of its notes is written as that site URL, and `published_statuses: [ published, private ]` (a subset of `statuses`) makes a link's card warn when its target will not be reachable once published. Resting the pointer on a link into the workspace, or reaching it with Tab, opens a card under it with the note's title and its text as the read view shows it, scrolled to the link's heading: click the title to follow the link, scroll the text in the card, or use Open in zoom and, in a Focus pane, Add to Focus. A link to a folder, an asset or another file says what it is and opens it, and a missing target says so. Web links have no card and keep their open-link button; on a phone or tablet no card opens, and a link in the live editor keeps its button.
- In the sidebar, drag a folder to reorder it among its siblings or drop it into another folder (with a mouse at once, on touch after a long press), and drop a note from the note list or its cards on a folder or its notebook to move it there (on touch, long-press the note, then drag; letting go without moving selects it); its Move button picks a folder too. A move stops only when the notes it moves hold drafts, and names them; a single moved note takes its own draft along.
- A Focus arranges notes the way an editor arranges files: panes in a split tree, each holding tabs. Drag a note or a tab onto the edge of a pane, or use Split right or Split down in the Pane actions menu at the end of its tab bar (which also holds Add matching, Open in zoom and Hide toolbar, so the bar keeps its width for tabs), to open it in a new pane. A tab keeps about eight characters of its title however many tabs there are; the bar scrolls sideways with the wheel and always brings the shown tab into view, and when its tabs do not fit, the All tabs list beside it shows every tab, opens on the shown one, closes a tab from its × or Delete without closing the list, and reorders tabs by drag. Dragging a tab, within a pane or to another, only moves it: every pane goes on showing its note and the active pane stays (a pane that showed nothing shows the tab, and a pane whose shown tab leaves shows its previous one). Closing a pane's last tab removes the pane, and Merge all panes folds everything back into one. A Focus holds up to 8 panes nested up to 4 splits deep, splits only on screens wide enough to show them all, and is saved in `.github-notes-focus.yaml`. A pane or split in that file may carry a `size` (1–100, a share among its siblings) for the width it opens with; a file with any size is `version: 3`, which core 0.13.8 or later reads, and an older core refuses it as saved by a newer version and blocks note moves in that repository. The Notes page always shows a Focus: the one you used last, else the Default Focus. The Default Focus cannot be closed, only cleared (Clear in its menu empties every pane into one, at once); a named Focus can be closed or cleared (Clear asks first), and closing or deleting it shows the Default. While the shown Focus has no open note, the notes list fills the page in full, as plain browsing lists them, with the browse region's dock and its collapsed state kept as they were; opening a note from it fills the Focus again. The button at the left end of the Notes toolbar (inside the dock, at the end of its folder line, while the dock beside a Focus holds the search) collapses the browse region, the notebook sidebar and the header together, so the Focus gets the whole window, and brings them back with a short animation (none with reduced motion); the Command palette's Collapse/Expand browse panel and header does the same, and Files, Whiteboards, Settings and zoom always show the header. A device starts with them shown and remembers the choice. The browse region keeps its width, and its collapsed state is kept in this browser. Beside a Focus the browse region is a narrow dock (288px by default, 200px at least) that lists each note as a status dot and a title of up to two lines, every row the same height; the dot is a button that opens the status menu (it is inert in a read-only notebook), and the note the active pane shows is marked. Resting the pointer on a row, or focusing it with the keyboard (arrow keys move between rows, the right arrow moves into the card), opens a card beside the dock with the note's status, all its tags, created and updated dates, folder, the opening of its text, and Open in zoom, Move and Delete; Escape or leaving closes it. The dock keeps the notebook sidebar's background, and from the top down holds the list's tools (the search, the order menu, and the hidden-notes and Group by folder toggles), a line with the folder shown, its note count and the button that collapses the dock, and the list; below a divider sit the folders, the status, live and tag chips, and an edition's links, with "Clear all" beside their heading. Drag the divider or move it with the arrow keys; the chevron by the heading folds the folders down to that heading at the foot of the dock. This browser keeps the folders' height and whether they are folded (a height chosen while they sat above the list, through 0.23.1, carries over). Meanwhile the desktop sidebar folds away and the Notes toolbar keeps only the Focus controls, the views and New; with the dock collapsed, the button at its left end reopens the dock, and a search in force shows as a button there that reopens the dock at the search field, and the search shortcut does the same. Without a Focus, and with the board docked above a Focus, the search stays in the Notes toolbar. Below 1101px the sidebar stays a drawer and the chips open it; a full-width list keeps the expanded sidebar. On a phone (below 768px) the Notes page is two screens, a list and a note, and never both. The list screen has one 44px bar (the sidebar drawer, the notebook switcher and the search), the filters in force as chips with a Filter chip that opens a bottom sheet (view, order, hidden notes, then status and tags), the same two-line rows with their status dots, and the bottom navigation, whose centre + is the only way to add a note. A note opens on its own screen under one 44px bar: back to the list, the title, the status dot, an edit/read button, the agent (where the assistant dock is offered) and ⋯. The bar slides away as the text scrolls down and returns on scrolling up; ⋯ opens a bottom sheet with the status, the tags, the right rail's eight tools (each opens as a full-height sheet), and rename, move, add to outline, export, copy and delete (which asks for a second tap). Escape, a tap beside a sheet or a swipe down closes it. The header, the pane tab bar, the word count and the tool rail are not shown on the Notes page, only the bottom navigation.
- A note's top bars: the actions first, then a note row. The actions are the view — one button switches live preview and source (its icon is the mode in use; in zoom and in a Focus pane the leader `Mod+Shift+E` then `M` does the same, beside `F` for find and `/` for the outline), the line numbers toggle and the formatting toolbar toggle — and a `⋯` menu with Add to outline, Move note, and the export and copy items. A Focus pane keeps them at the end of the note row, and puts them in its tab bar only while Hide toolbar hides that row; zoom adds refresh and the document panel and assistant toggles. The note row holds the title (click it to edit in place; Enter or leaving the field renames the note — title and file name together, the new file name shown while you type; a card keeps its timestamp file name and only its title changes — and Escape cancels), the status, the tag chips (remove with ×, add with autocomplete, a `+N` that lists every tag when the row is narrow) and a `{ }` button that opens the full frontmatter, where the Title field renames the same way. A pane's Hide toolbar hides the note row; in zoom the back button, note row and actions share one row. In a Focus pane narrower than 720px the document card drops its frame and margin; a phone has no note row: the note screen's title bar and its ⋯ sheet carry the actions. On a phone the text has no card frame and no line numbers, whatever this device chose for larger screens, and a long word, link or line of code wraps inside the page.
- In a note's editor, live preview and source alike, Tab indents the lines of the selection one level (nesting a list item under the one above) and Shift+Tab outdents them; Escape, then Tab, moves focus out of the editor.
- Settings → Editor turns on Vim keys for this browser in live preview and the file source editor, with Vim's status line below the text; a note's source mode stays a plain text box. `:w` does what the note's Commit does (Save in a note saved by hand), `:q` closes a zoomed note, and `:wq` or `:x` commits, then closes only if the commit succeeded. In normal mode Escape still closes the note's panel. The shortcut help (`Mod+/`) then lists the Vim keys as their own group, which filtering for `vim` shows whole.
- The app has two pages for notes. **Notes** is folders, filters and Focus: its note list always shows the notes the folder and filters pick (the list options' **Kind** switches between Notes, Outlines and All), and the Focus beside it is this device's default Focus or a named Focus. Its one sidebar has two stages, the folders and the note list: picking a notebook or folder shows the list, the back button above the list returns to the folders, `Mod+Shift+\` switches and `Mod+\` hides the sidebar, both remembered in this browser. **Compilations** (合輯) lists every other compilation and shows one with its display (book, Cards or whiteboard) on the right of a sidebar that works the same way: its two stages are the list of compilations and the open one's contents, with the same shortcuts and its own remembered state. See [Compilations](#compilations).
- [Compilations](#compilations) organize notebook content and replace the old Screen lanes; Markdown pages can also become flashcards.
- Local mode offers a [Pi agent](#pi-agent-local-mode) in a dock beside the page, and [`pnpm dev:remote`](#use-it-from-other-devices-pnpm-devremote) opens the workspace from your other devices.
- Run a notebook as a small project with plain text. A task line takes `@name` owners (`@小林` works), one Obsidian Tasks priority emoji (`🔺` highest, `⏫` high, `🔼` medium, `🔽` low, `⏬` lowest) and the existing `🛫` start and `📅` due dates; a note whose frontmatter has `milestone: 2026-11-06` is a milestone. The Todo tool shows owners and priority on each task, filters by person (or Unassigned) and by priority, and can sort by priority; its Gantt tints bars by priority and draws each milestone as a diamond with the note's title (a past milestone whose note has no open task no longer stretches the date range back to its day, whatever People or Priority filter is on), and the Calendar marks milestones on their day. Nothing is stored outside the note, so toggling a task keeps every token.
- Choose from **nine palette families**, each with light and dark variants, or **E-ink (high contrast)**, black on white with larger text and no animation. **Flexoki** is the default, and a BOOX e-reader gets E-ink until you pick a theme; choices are saved in the browser.
- A deployment can offer a **demo** at `/demo/<scenario>`, which opens that notebook's first named Focus, else its `index.md` (its guide), to visitors, signed in or not: they edit, commit with version names and restore in their own browser, with commits shown in the version history beside the repository's own, and everything is cleared 24 hours after their first change. A signed-in person gets the same demo as a visitor: the server ignores their session for requests made by a demo page, so their account, notes and drafts are never read or changed, and the banner's "Open my notes" returns them to their own workspace, still signed in. A community deployment supplies the demo repository through its configuration source (`WorkspaceConfigSource.demo`, see [demo mode](docs/specs/2026-10-25-demo-mode/spec.md)).
- An image in a note can carry review comments: an `:::annotate` block holds the image and one row per annotation, a numbered pin or a framed region with a Markdown comment and an optional resolved flag, and the live editor adds them by clicking or dragging on the image (each edit one undoable change to the note's text). Notes, books, print and public pages show them as markers over the image beside a list, with resolved comments folded away. Clicking the image opens the image preview with the same markers and comments, and where the note is editable the preview takes the same edits (pins, regions, comments, resolve, delete, the same keys), written to the note's text; see [image annotations](docs/specs/2026-10-25-image-annotations/spec.md).
- A PDF takes the same comments on its pages: the block's first line is a link, `[name](path)`, and every row adds `page=N`. The app shows one page at a time with a page bar, chips for the pages that carry comments and a list that turns to the page when a comment is clicked; pdf.js is loaded only when a PDF figure is on screen, and print puts each annotated page in as an image. Editing PDF annotations in the editor and page images on Pro public pages follow in later changes; see [PDF annotations](docs/specs/2026-10-26-pdf-annotations/spec.md).
- A note with `type: slide` in its frontmatter is a slide deck, read by its headings: `---` starts a block, `##` a slide and `###` a further page of it (`::vertical` is an error that says to use `###`). `:::build` reveals its list items, table rows or blocks one step at a time, `:::summary` holds the speaker notes, `::block{minutes=5}` and `::slide{#id}` set a block's attributes and name a slide, and `::background{image="…" credit="…"}` (or `video=`, or `youtube=`, with `poster`, `start`, `end`, `dim` and `position`) gives the page it is written on a backdrop that plays under a dark scrim when presented; the preview shows its still and credit. The preview labels each `---` with the block that ends there and each `##` and `###` with its slide and page, numbers the steps, and shows an error box for a slide directive in the wrong form. The New note menu offers a **Slides** template that shows the structure in a few lines. `slideOptions.structure` is not read here; a blog built with contour-deck reads it, so a note meant for one keeps `structure: headings`, as the template writes it. **Play** in the note's toolbar opens the note as a [contour-deck](https://github.com/wayne930242/contour-deck) deck over the window (outline, steps, pages, notes panel) and **Notes** opens the speaker notes as a script to scroll on a phone; the deck is downloaded on the first Play. See [slide notes](docs/specs/2026-11-12-contour-deck/spec.md).
- `:en[English]` writes the English line of a bilingual page: a small muted line under the Chinese (`0.62em`, `0.8em` when it is a paragraph of its own) in every note, the slide preview and the played deck (contour-deck 0.6.0), with its inline Markdown. In a slide note, `::en`, `:::en` and any attribute are errors; a paragraph of nothing but `:en[…]` belongs to the heading above it and is no content of its page.
- `::page{n="12"}` on a line of its own marks where a printed book's page begins: a small right-aligned "Page 12" (書頁 12 in Traditional Chinese) that `#p-12` links to, in the preview and the live editor, as the blog draws it. `n` is a positive number, one capital letter or a lower-case Roman numeral (`n="xxvii"` reads "Page XXVII", linked as `#p-xxvii`); `kind="illustration"` adds "(full-page illustration)". Any other `n` or `kind` leaves the line as written.
- `:qrcode{url="https://…" size="200"}` in a line of text and `::qrcode{url="https://…"}` on a line of its own draw a QR code of the address (128 px unless `size` says, as the blog draws it) in the preview, in a slide's preview, in the live editor and in the played deck; the code is still a link to the address. **Turn into QR code** (palette, toolbar, Mod+Shift+L) turns the selected text, or the address under the caret, into one: a selection inside a line becomes `:qrcode{…}`, a whole line `::qrcode{…}`, and a Markdown link keeps its link with the code under its line.
- [Infographic directives](docs/infographics.md) draw process flows with fall-backs, decision trees, and nested sets from Markdown lists. Edit these three kinds as Markdown.
- A `.mdx` note can import your own React components from its notebook (`import Chart from '../components/Chart.tsx'`, then `<Chart data={[3, 1, 4]} />`) and show them where the tag stands, in the read view, Split, books and the live editor. Each runs in a sandboxed frame that follows the theme and sizes itself, importing React, `https://` URLs, and npm packages listed in the nearest package.json up to the repository root (loaded from esm.sh, CSS imports included). This works in the local app and in self-hosted deployments that set `MYGITNOTES_MDX_COMPONENTS=on`; see [自訂元件](docs/CONTEXT.md#自訂元件) and [the example](examples/mdx-components/README.md).
- Connect local agents through stdio or remote agents through Streamable HTTP MCP with named read-only or write grants.
- The Files page manages notebook folders, notes, text files, and attachments: 3 MiB uploads, 5 MiB reads and changes, up to 200 changed files per operation.

## Compilations

A compilation is a `<name>.compilation.yml` file in a notebook, tracked and synced by Git like a note.
An optional top-level `description` (up to 500 characters after trimming) appears below the title.
If another tool adds a top-level field such as `translationKey`, MyGitNotes keeps it when you edit the compilation.
Its members are picked by hand (notes, folders, attachments or YouTube videos) from any notebook of the same repository, or gathered dynamically by tag or folder; a book can draw its chapters from several notebooks.
A compilation copied by hand into another notebook must get its own `id`: once both are readable, two files sharing an id are both reported invalid.
Dynamic compilations sort by updated time, created time, title or status, or by your own order.
A compilation has four displays: Focus, a book, Cards (a card row in thumbnail, small or medium size) and a whiteboard (see below). Its `arrangement` is its default display, and it decides the page that lists it.
A custom compilation arranged as `focus` is a **named Focus**: the Notes page's Focus menu lists it, and its panes are kept in the file's `focus` section. Naming the default Focus (**Name this Focus…**) writes one, and its note items follow its tabs.
Every other compilation is listed on the **Compilations** page as tiles, searchable and narrowed by display (All, Book, Whiteboard, Cards); **New compilation** starts a book, a whiteboard or Cards. An open compilation shows its contents in the sidebar (chapters and items, or a dynamic compilation's members, with the list controls; a click goes to that item in the display; the back button above them returns to the list of compilations and leaves this one open), its display with the header's display Select and ⋯, and a note panel on the right where a card's note opens, with **Open in Focus** to take it to the Notes page.
Moving a compilation between the two pages is an explicit conversion: **Turn into a compilation…** in the Focus menu, and **Turn into a Focus** in a compilation's ⋯ (custom compilations of at most 100 notes). It changes `arrangement` in the same file and keeps the items and panes, so converting back restores them; **Undo** takes it back for 10 seconds. Repositories that still hold named Focuses in the old `.github-notes-focus.yaml` are offered a one-click conversion (**Convert old named Focuses**) that writes them as compilation files and deletes the old file.
A book section is a note editor in place; its title opens the note in zoom. A Cards card has no editor: it opens its note in the note panel (in another pane inside a Focus pane, on the note screen on a phone).
A compilation can hold another compilation, one level deep: the open compilation expands its compilation items, theirs are only named, and a named Focus nested anywhere reads as a book.
A book reads as one continuous scroll or one chapter at a time (Paged, with Previous/Next, ← and →, and swipes on a touch screen); the choice is kept in this browser, not in the file.
In a narrow pane or on a phone, Cards stack top to bottom.
A compilation also keeps study settings for reading and reviewing its members; see the [study and flashcard guide](docs/agent/study.md).

A hand-picked compilation can be split into chapters. A `kind: heading` item starts a chapter that holds the items after it, up to the next heading; an item before the first heading is a chapter of its own.
A note item may also carry `anchor: <heading text>`, and then shows only that heading's section of the note.
The book lists chapters in its contents with their items one level in and reads one chapter per page in Paged mode; the card row shows a heading as a divider.
**Arrange contents** reorders items and chapters, adds a chapter after the focused row, renames one in place, and removes a heading while keeping its items. **Add item** can place the new item at the end of a chosen chapter, and can pin one heading of a note.
Editing an anchored item opens the whole note in zoom at its heading; if the heading is renamed later, the item says so and offers to open the whole note.
A dynamic compilation picks its members by tag, by folder, or by a general filter (tags, folders, status, kind and hidden notes), and gets one chapter per folder with `group: folder`, ordered as the sidebar orders folders.
The [MCP guide](docs/agent/mcp/index.md#compilations-named-focuses-and-nesting) describes `arrangement: focus`, the `focus` section, the filter source and compilation items.
At most 100 items and 100 chapter headings fit in one compilation.

```yaml
version: 1
id: meeting-notes
title: Meeting notes
arrangement: book
items:
  - { id: intro, kind: note, path: handbook/meetings/README.md }
  - { id: internal, kind: heading, title: Internal meetings }
  - { id: m1, kind: note, path: handbook/meetings/2026-01-05-weekly.md }
  - { id: m2, kind: note, path: handbook/meetings/2025-weekly.md, anchor: 2025-08-26 Weekly }
  - { id: external, kind: heading, title: External meetings }
  - { id: m3, kind: folder, path: clients/visits/2026-q1 }
```

Saving a compilation from the app rewrites the file in block style and drops its comments.
Clients released before chapters show a file with headings, anchors or `group` as invalid and leave it alone, apart from rewriting moved paths; upgrade every client together.

The old Screen lanes are now compilations.
Running `pnpm migrate-workspace` on a schema 2 workspace turns each lane into a compilation and points Focus lane tabs at the new files.

### Whiteboards

A whiteboard (白板) is a compilation arranged as `board`: its cards sit where you put them, its chapters are sections (titled rectangles that hold their cards), and drawn arrows with optional labels and free text annotate it.
The Compilations page's **Whiteboard** filter lists the notebook's whiteboards, every compilation arranged as a board or holding board data (the old `/boards` address opens it), and **New compilation → Whiteboard** starts one.
A board's tools select, create a note card, place text, draw a section and draw an arrow; the Note library beside the board searches the notebook's notes and drops them onto it, and a selected note card's **+N linked** adds the notes it links to or from.
Links written inside notes show as dashed lines between cards (**Show links inside notes**); they are not arrows, and drawing an arrow writes nothing into a note.
A card opens its note in the note panel on the right; on a phone a board is for looking and opens notes on the note screen.
Positions, sections, text and arrows live in the compilation file's `board` section, one line per entry, so moving a card changes one line; notes are never edited by arranging a board.
The same compilation read as a book shows the sections as chapters, and switching display keeps the board data.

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

The graph arrangement and the force-directed graph page are gone: a compilation arranged as `graph` opens as a board, its graph layout placed as cards, and the next write stores `board` and drops `graph`; `/graph` and the Notes page's `view=graph` open the Compilations page.
The [MCP guide](docs/agent/mcp/index.md#whiteboards) lists the `board` fields an agent writes.

### Cards (slip-box)

For the slip-box method (卡片盒筆記法), a compilation shown as **Cards** (卡片盒) is a box: a structure note that keeps cards in order, each card placed after the one it continues. Focus on the Notes page is the desk where you work on cards; the box on the Compilations page keeps them.

- A **card** is an ordinary Markdown note named by the local time it was written, `20261130153012.md` (then `-2`, `-3` … within the same second), with that stem as its `id`. Its file name never follows its title: retitling a card changes the title only, and the rename field shows the file name it keeps. New note and the whiteboard's card tool still name notes `untitled`.
- **Quick card** (快速卡片) writes a card from any page: the command palette, or Cmd+Option+N on macOS and Alt+Shift+N elsewhere (where Ctrl+Alt is AltGr). Its File into picker (放進) starts at None (inbox) each time, which writes the card to the notebook's `inbox` folder; pick a compilation to file it there instead. On a phone, a tap on the bottom bar's + opens the same sheet and a long-press makes a full note. The installed app's home-screen shortcut and the share sheet open it through `/capture`.
- **New card** (新增卡片), in the contents column's + menu on the Compilations page, writes cards straight into the open compilation; Mod+Enter saves and starts the next card after it.
- **File into compilation** (放進合輯), in a note's ⋯, the phone note sheet and the Notes list's selection bar, lists the notebook's compilations, boxes first, ranked by linked members and shared tags. A hand-picked compilation asks which card the note goes after; a tag compilation adds its tag; a folder compilation moves the note into its folder.
- **Continue this card** (接續這張卡) writes a new card whose body starts with a link to the card it continues, and puts it right after that card in the box.
- The document panel's **Links** tab (連結) lists the notes that link here and the notes that mention this note's title without linking it; **Add link** turns such a mention into a link in that note's own draft.
- A compilation's Edit dialog can set the folder its new cards go to (New cards go in, 新卡片放在), stored as `cards.folder` in the file; the [MCP guide](docs/agent/mcp/index.md#cards) describes the field.

## Outline notes

Use **New → New outline** to create a named `*.outline.md` note, or **Add to outline** from a note or compilation to insert its link into an existing or new outline.
A notebook can contain multiple outlines; list them with **Kind: Outlines** in the Notes list's options and edit them in the normal live/raw note editor.
The Compilations page lists them under **Outlines**, and an outline's ⋯ **Read as a book** opens it there as a book: top-level items are chapters, their children book sections and subsections, a linked note is the section's text and a link-less item a heading. The book's structure is read-only (**Edit outline** opens the outline note on the Notes page), but its notes are edited in place as in any book.
Items can contain text, multiple optional Markdown links, annotations and children.
Enter adds a sibling, Shift+Enter adds an annotation, and Tab/Shift+Tab indent or promote a subtree.
The live editor also supports same-document drag handles and one-step undo; toolbar indentation works without a hardware keyboard, and Escape then Tab leaves the editor.
Deleting an item does not delete linked content.
HTTP(S) links open explicitly with opener isolation, without preview fetching.

Outlines use normal note saves and Changes: local saves write the worktree; remote saves stage browser drafts until you commit.
Managed moves update relative links together with the moved files, scoped to their repository.
Read-only and recovery behavior follows the normal editor.

### Legacy bookmark recovery and import

**New → Import legacy bookmarks** offers exact saved-source export and a read-only preview, including on read-only repositories.
Choose the repository, notebook, new title/path and entry IDs explicitly.
Note, compilation and safe web links can become outline items; old groups become text parents.
Positions, queries and folders remain in the original source with their IDs, labels and reasons shown.
Converting only the representable subset requires **partial import** acknowledgement.
Apply creates a new file only: a local worktree file or one remote commit, as the preview states.
Cancel writes nothing, and uncertain results require inspecting the original destination rather than automatic retry.

The original `.mygitnotes-bookmarks.yaml` is retained and protected; legacy editing and resolver endpoints are retired.
A workspace notice exposes pending browser envelopes from every configured repository, including unavailable repositories and malformed drafts.
Export preserves the exact envelope and its original base/revision; discard requires repository-specific confirmation and refuses a changed draft.
Legacy drafts never autosave, merge into saved source or enter normal Changes.
They remain a file-move blocker until explicitly discarded.

## Pi agent (local mode)

With [Pi](https://github.com/earendil-works/pi) installed, local mode adds the assistant dock: a column below the header, between the page (the Notes page with its Focus, the Compilations page or Settings) and the right panel, so the order is Focus, Agent, document panel, right rail. A zoomed note or compilation has no right panel, so the dock is at the window's right edge beside it.
The agent button in the header and the one at the end of the zoom editor's actions open and close it; they are hidden when `pi` (or the command in `MYGITNOTES_PI_COMMAND`) is not found, and the header then offers the Agents page button in their place.
While the dock is offered, the Agents page opens from the *More* menu in the dock's header, which also holds Pi's status, the workspace switch and *End conversation*.
`Cmd+'` on macOS (``Ctrl+` `` elsewhere) from outside the dock opens it, focuses the message box and starts Pi if none runs; from the message box it returns to the editor the agent names, or closes the dock when no note is open.

- The dock is 380px wide by default. Drag its left edge, or focus the edge and press the arrow keys, to resize it between 320px and half the window; Expand switches to half the window, at most 760px.
  Whether it is open and how wide persist in the browser, separately from the right panel, and a zoomed note or compilation ends at the dock's left edge, so the two sit side by side.
  Below 768px the dock is a full-screen sheet with a close button. On the Notes page and a zoomed note, a swipe to the left that starts in the right half of the screen opens it (mirroring the sidebar drawer, which a swipe to the right from the left half opens), and a swipe to the right on the sheet closes it; swipes in a field, on a wide table or code block, in a Book and on a study page stay theirs.
- `pi --mode rpc` starts in the background when the workspace loads; after a page reload or a `pnpm dev` restart, the dock resumes the same conversation.
- Pi runs in an agent workspace: a folder with its own core instructions (`AGENTS.md`) and skills (`.agents/skills/`), set up on the Agents page.
  It starts at the repository root; click the workspace name in the header to switch, which ends the current conversation.
- MCP servers are configured in Pi itself (`pi mcp add`, or `/mcp` in the chat), never in the repository.
- Each message can name the open file. The context chip above the message box shows the target (`file:line`, the path, or *No file*) and opens a menu: **Line** adds the caret line or selection, **Path only** adds just the path, and **None** adds nothing.
  Paths are relative to the folder Pi runs in.
- Attach images, PDFs and text or code files with the paperclip beside the model select, by pasting into the message box, or by dropping files on it. Attachments wait above the box with a remove button and go with the next message, including one that steers a running reply; Send also works with an attachment and no text.
  Pi's RPC takes PNG, JPEG, GIF and WebP in a prompt's `images` field, at most 5 images of 5 MB each and 10 MB together, and only while the session's model declares image input (a text-only model, such as MyGitNotes Pro's built-in one, refuses an image with a message naming it).
  The RPC has no other attachment type (`@file` arguments are a terminal feature it rejects), so the browser reads every other file itself and puts its text into the message as an `<attached-file name="…">` block after what you typed, which works the same with a bridge whose Pi has no file tools. A PDF (up to 50 MB) goes as the text of each page under a `[page N]` line; a page with no text layer, such as a scan, is drawn as a JPEG and sent among the message's images while the model reads images and the 5 images have room, and otherwise only its page number goes. A text or code file (up to 2 MB, UTF-8, picked by its name such as `.md`, `.csv`, `.json` or `.ts`, or by a `text/*` type) goes as it is. The files of one message add up to at most 200,000 characters; a file that passes it goes in cut, with a line saying so. The conversation shows each file as a chip with its name, not its text.
  Pasting text that comes with an image of it pastes the text. A shell run (`!command`) or built-in (`/new`) takes no attachments and leaves them waiting.
  Images already attached stay if you switch to a model that cannot read them, but sending is refused with a message until you remove them. Messages held while Pi starts are checked against the 16 MB a WebSocket frame may carry before they are sent, and a set that is too large is refused rather than lost.
- What you type in the message box is saved in the browser as you type, one draft per agent workspace, and comes back after a reload, after the dock is closed and opened again, and after switching away from a workspace and back.
  It is removed only when the message is sent (or you empty the box yourself), never when a send is refused or the dock closes; a full or blocked browser storage just means the draft is not kept. A message held while Pi starts keeps its stored draft until it is written to the socket. Signing out removes every saved draft.
  Attached images are not saved, since a few of them would fill the browser's storage quota; they wait only while the dock stays open, and a reload asks you to attach them again.
- Switch the model and thinking level from the selects in the message box's bottom row.
  Replies render as Markdown, links to notes open in the app, nothing in a reply loads from another host until clicked (an image from elsewhere shows as a link to it, so text an agent read cannot leave through an image address; workspace images still show), and questions Pi's extensions ask appear as cards in the conversation.
  Tool calls that follow each other fold into one row (*Read 2 files, ran 1 command*) that opens onto the calls; it stays open while Pi is at it or after a call failed. *Copy* under a reply copies its Markdown.
- Pi can ask and show things with [pi-better-show](https://www.npmjs.com/package/pi-better-show) blocks in its replies: options, forms, checklists, reviews and suggestions to answer in the conversation, and tables, numbers, steps, charts and mermaid diagrams to read.
  An answer goes to Pi as a plain message only when you click, and stays under the block after a reload. If the block's own wording differs from what Pi would get, the exact text is shown first for you to confirm. A mermaid diagram is drawn as an image; one whose source could load something from elsewhere stays its source.
- While Pi works, a row above the message box says what it is doing and for how long, with *Stop* beside it. Messages sent meanwhile wait in the message box; *Take back to edit* puts all of them back without stopping Pi.
- When Pi changes a file on disk, the open editor updates at once.
  Unsaved edits are merged first; if they cannot be merged, the editor blocks and keeps your draft.
- Pi decides from `~/.pi/agent/trust.json` whether to load project settings.
  *Pi status*, in the *More* menu and behind the context usage in the message box, shows the usage, the trust decision, MCP servers and extension status. A warning appears beside the usage only when something needs a look, such as an MCP server that needs sign-in.

Pi runs as your local user and can run any command, so the agent accepts only local connections; through `pnpm dev:remote` it admits only the Tailscale login that owns this machine.
See the [security model](docs/agent/security/index.md).

## Use it from other devices (`pnpm dev:remote`)

`pnpm dev:remote` runs `pnpm dev` and shares it over HTTPS with Tailscale Serve, so a tablet or phone on the same tailnet can open it from another room.
It shares the same local workspace; it does not select a GitHub/GitLab source.
Other tailnet members can open the notes, while the Pi agent stays with the machine's owner; on a phone the dock takes the full screen.
If it does not connect, see [Remote access with Tailscale](#remote-access-with-tailscale) below.

## Documentation

- [Deployment guide](docs/deploy.md)
- [Agent and developer documentation](docs/agent/index.md)
- [Architecture](docs/agent/architecture/index.md)
- [MCP interface and security model](docs/agent/mcp/index.md)
- [Demo workspace](examples/demo-workspace/README.md)
- [Study and flashcard guide](docs/agent/study.md)

## License

The community edition is licensed under [AGPL-3.0](LICENSE). Contributions need the [Contributor License Agreement](CLA.md); see [CONTRIBUTING.md](CONTRIBUTING.md).

## Startup troubleshooting

### Workspace and pnpm

If startup reports a missing workspace, use `pnpm link-workspace "/absolute/path/to/workspace"` for existing notes.
Use `pnpm bootstrap-workspace` only when creating a workspace; it is not a repair command for an existing one.
A pnpm warning about its native executable, followed by successful fallback to the JavaScript CLI, is nonfatal.
If startup exits, check the subsequent error rather than treating that warning as the cause.

### Remote access with Tailscale

- **Same tailnet:** the server and browsing device must join the same tailnet.
  WSL and Windows may run separate Tailscale clients signed into different accounts or tailnets; check both.
- **DNS / `DNS_PROBE_FINISHED_NXDOMAIN`:** enable **Use Tailscale DNS settings** on the browsing device.
  Browser Secure DNS may bypass the system resolver; check the browser's resolver settings (`chrome://settings/security` in Chrome) so the tailnet hostname uses Tailscale DNS.
  Do not disable browser security globally.
- **Browser permission:** if a trusted site's browser prompt requests local-network access, choose **Allow local access**.
  If previously denied, review that site's local-network permission.
  This permission is separate from DNS resolution: granting it does not fix NXDOMAIN, and it is not Tailscale's exit-node LAN-access setting.
- **Serve activation / `node not found`:** ensure the browser's Tailscale admin console is signed into the server's tailnet.
  Check browser local-network permission only if prompted or blocked; it is not a proven universal cause of this message.
  In the correct tailnet, open [DNS settings](https://login.tailscale.com/admin/dns) → **HTTPS Certificates**, following the [official HTTPS instructions][tailscale-https].
- **`Access denied: serve config denied` on Linux/WSL:** an administrator can run the following once on the server to grant the current user local Tailscale management:

  ~~~bash
  sudo tailscale set --operator="$USER"
  ~~~

  This grants Tailscale management privileges to that user; do not run the entire `pnpm dev` or `pnpm dev:remote` command with sudo.
- **Lifecycle:** `dev:remote` runs Serve in the foreground; keep the command running while using the remote page.
  After changing tailnets, stop and rerun `pnpm dev:remote`, then open the newly printed URL rather than an old bookmark.

[tailscale-https]: https://tailscale.com/kb/1153/enabling-https
