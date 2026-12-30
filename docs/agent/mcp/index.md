# Model Context Protocol (MCP) Server

The `@mygitnotes/mcp-server` package provides an MCP interface for external agents to safely inspect and manipulate a MyGitNotes workspace.

## Transport

Default transport is **stdio** for local agent integration (e.g. Claude Desktop, Codex, Antigravity, or custom agent orchestrators).

## Exposed Tools

1. `get_workspace_config`: Returns parsed `.mygitnotes.yaml` (or legacy `.github-notes.yaml`) workspace manifest. A notebook's `statuses` entries are returned as written: a bare name or `{ name, color, label }`, so a client must read `entry.name` when an entry is an object. `label` is display-only (a string or a map of UI language to string); agents must write `name` to a note's `status:`, never a label.
2. `list_notebooks`: Lists all configured notebooks and their root directories.
3. `list_notes`: Lists note summaries within a notebook, paged by `offset` and `limit` (default 100), returning `total` and `nextOffset`. Each entry carries frontmatter, a file path, a bounded `description` in place of the Markdown body, and the note's edit dates `lastCommitAt` and `updated` (see Edit dates below).
4. `read_note`: Reads a note file and parses its frontmatter and raw Markdown body (supports `metadataOnly: true` to return metadata without the markdown body). Both forms carry `lastCommitAt` and `updated`.
5. `save_note`: Atomically creates or updates a note file with path traversal and branch checks, and commits to Git. A compilation (`*.compilation.yml`) is saved as its YAML like any note; its items are repository-relative paths in any notebook of the same repository, and a folder source must lie in one of them. A custom compilation's `items` may hold `{ id, kind: heading, title }` entries, each starting a chapter of the items after it up to the next heading. A note item may carry `anchor: <heading text>` and then shows only that heading's section, matched like a `#heading` link. A dynamic compilation may set `group: folder` for one chapter per folder. A compilation may also carry a `board` section that lays it out as a whiteboard (see Whiteboards below), a `cards` section naming the folder its new cards go to (see Cards below), and a `focus` section, a `filter` source and compilation items (see Compilations, named Focuses and nesting below). If `content` is omitted, updates frontmatter metadata only. On an existing note, frontmatter keys left out of `metadata` keep their values, so a save without `metadata` keeps the frontmatter. The commit is marked as an agent edit (see below). Returns the note `path`. A creation (`createOnly`, as the web page's commit sends it) is refused with 409 when its name differs only in letter case or Unicode form (NFC, lower case) from another entry of the repository, or from another creation of the same commit, because a case-insensitive file system would make them one; the web chat agent's creations also refuse `AGENTS.md` and `CLAUDE.md` names in any folder. With `template` (a template id of the note's notebook) it creates a note from that template instead; see Note templates below.
   Compilation YAML may include `description` (a trimmed string, up to 500 characters) and additional top-level fields such as `translationKey`.
   Metadata-only updates preserve those fields.
   When replacing the entire YAML, include the extra fields you want to keep.
6. `delete_note`: Removes a note file, together with its version file, and creates a corresponding deletion commit. Paths that are not notes, such as version files under `.mygitnotes/versions`, are refused.
7. `read_agent_resource`: Reads an agent instruction or doc file safely; lists available agent resources (`AGENTS.md`, `docs/agent/**`) if `path` is omitted.
8. `list_assets`: Lists a notebook's assets. With private R2 storage configured the bucket objects are listed alongside the repository files, and every entry names its `storage` and the `reference` a note links it by.
9. `add_asset`: Stores an asset file (with optional subfolder directory) and returns the reference a note links it by. With private R2 storage configured the file is uploaded to `<notebookId>/<directory>/<filename>` in the bucket (below the key prefix of the asset storage's scope when an edition supplies one) and the response carries `storage: "r2"`, the object `key` and an `r2:<object-key>` `reference`; otherwise it is written into the notebook asset directory, committed, and returned as a notebook-relative path. Over `/mcp`, `add_asset` and `delete_asset` need the caller's own write access to the notebook's repository wherever the file lies: a write grant of a person who may only read is refused.
10. `delete_asset`: Removes an asset. A repository path is deleted with a Git commit; an `r2:<object-key>` reference deletes that bucket object, refused while a note still links it unless `force` is true.
11. `get_git_status`: Returns branch name, clean/dirty state, and recent commit history for each available repository; unavailable repositories are reported.
12. `git_commit`: Creates an atomic commit in the repository selected by `notebookId` (optional only in a single-repository workspace). Files cannot span repositories.
13. `update_core`: Performs the guarded Core update workflow, or inspects available updates if `checkOnly: true`.
14. `list_folders`: Returns notebook-relative folder paths and `_dir.yml` display metadata, or inspects a specific folder if `path` is provided.
15. `mkdir`: Creates a notebook folder or updates display metadata (`title`, `order`, `description`, and custom fields) in `_dir.yml` (supports `overwrite: true`), creating an atomic Git commit.
16. `search_notes`: Searches note files using plain text or regular expressions (regex). Hosted sources rank results; see below.
17. `replace_notes`: Searches and replaces plain text or regular expressions across note files and creates an atomic Git commit.
18. `get_statuses`: Returns configured, observed, and available valid note statuses for a notebook or workspace to ensure accurate status tagging. Statuses are names only (colours and labels are dropped), and these names are what an agent writes to `status:`; a notebook with an empty or missing `statuses` list reports the default statuses as its configured ones.
19. `list_templates`: Lists the note templates of a notebook (`notebookId`), or of every notebook, each with the placeholders it exposes and its last use, the most recently used first; `query` narrows the list, `limit` cuts it, and `templateId` returns one template with its file text; see Note templates below.
20. `download_assets`: "Download with images" for one note (`path`): reads the private R2 objects the note references into the checkout's R2 cache and returns, per object, its `key`, `reference`, the cached `file` path, `size` and whether this call `downloaded` it, plus `missing` (`key`, `reason`) for the ones it could not get. Nothing is written into the repository. An object already cached is not read again unless `refresh` is true, and an object over 64 MiB is left out and named in `missing`; see Private R2 downloads below.

> [!NOTE]
> Backward Compatibility: Redundant endpoints (`get_note_metadata`, `update_note_metadata`, `get_folder_metadata`, `update_folder_metadata`, `list_agent_resources`, `check_core_update`) remain supported via tool dispatch aliases for backward compatibility with existing callers.

## Compilations, named Focuses and nesting

A compilation's `arrangement` is its default display: `book`, `lane` (with `size: thumbnail | small | medium`), `board` or `focus`. It also decides where the app lists it: a custom compilation with `arrangement: focus` is a **named Focus**, listed in the Notes page's Focus menu and shown only there; every other compilation is listed on the 合輯 (Compilations) page. A dynamic compilation with `arrangement: focus` is not a named Focus: it stays on the 合輯 page and reads as a book. Named Focuses replace the named Focuses of `.github-notes-focus.yaml`; that file is still read so the app can convert it, and nothing new is written there. No tool is specific to Focuses: an agent reads and writes them with `read_note` and `save_note` like any compilation.

```yaml
version: 1
id: session-prep
title: 當次團務
arrangement: focus
items:
  - { id: n1, kind: note, path: trpg/sessions/2026-11-30.md }
  - { id: n2, kind: note, path: trpg/npcs/innkeeper.md }
focus:
  root:
    kind: split
    id: s1
    orientation: horizontal
    children:
      - { kind: pane, id: p1, tabs: [{ item: n1 }] }
      - { kind: pane, id: p2, tabs: [{ item: n2 }, { path: trpg/rules/combat.md }] }
```

| Field | Shape | Rules |
| --- | --- | --- |
| `focus.root` | a pane `{ kind: pane, id, tabs }` or a split `{ kind: split, id, orientation, children }` (`horizontal` left to right, `vertical` top to bottom), with an optional `size` on any node | The Focus split tree: at most 8 panes, splits nested at most 4 deep, node ids unique. A custom compilation's tab is `{ item: <id> }`, naming one of its note items, or `{ path: <repository path> }`, any note; a dynamic compilation's tabs are `{ path }` only. Any compilation may carry `focus`; only a named Focus shows it. The active pane, shown tab and splitter ratios stay on the device. |
| `source: { kind: filter, … }` | `tags`, `match` (`any` or `all`), `folders`, `recursive`, `status`, `type` (`note`, `outline`, `compilation` or `all`), `hidden` | The general filter of a dynamic compilation, beside `{ kind: tag }` and `{ kind: folder }`: absent fields keep every note; at most 20 tags and 20 folders, the folders in one notebook. The app writes the oldest shape that says the same thing, so one tag or one folder alone stays `kind: tag` or `kind: folder`. |
| a compilation item | a `note` item whose `path` ends in `.compilation.yml` | One level of nesting: the compilation open on the 合輯 page expands its compilation items in their own default display; theirs are only named, never expanded. The app refuses to add a compilation to itself or to add one that itself holds compilation items. A hand-written file that nests deeper or forms a cycle is read; rendering stops at one level. |

- A named Focus's note items follow its tabs in the app: opening a note into it adds a note item, and closing the last tab of a note item removes the item. Its headings, folders, assets and videos stay untouched.
- 轉換 in the app moves a compilation between the two pages by changing `arrangement` (and `size`) in the same file, keeping its path, `id`, `items` and `focus`. An agent may do the same with `save_note`. Only a custom compilation with at most 100 note and compilation items can become a named Focus.
- `list_notes` reports each compilation's `arrangement`, and a custom one's `compilations` count when it holds compilation items.
- An outline note (`*.outline.md`) can be read as a book on the 合輯 page; it has no compilation file, and its structure is edited in the outline note itself.

## Whiteboards

A whiteboard is a compilation with `arrangement: board`; its layout lives in the file's top-level `board` section, written and read with `save_note` and `read_note` like the rest of the YAML. No tool is specific to boards, and arranging a board never edits a note. `list_notes` reports the file's `arrangement` (`board`, or `graph` for a legacy file, which the app opens as a board) and, when the file has a `board` section, `board: { cards, sections, texts, arrows }` with the number of each.

| Field | Shape | Rules |
| --- | --- | --- |
| `board.cards[]` | `{ item, x, y }` (custom) or `{ path, x, y }` (dynamic) | The card's top-left corner in board units (a card is 240 × 128). Custom: `item` names a content item, not a heading, once at most. Dynamic: `path` names a member by repository path; an entry whose path is no member now is kept and not drawn. |
| `board.sections[]` | `{ item, x, y, w, h }` (custom) or `{ folder, x, y }` (dynamic with `group: folder`) | Custom: `item` names a `kind: heading` item, once at most; `w` ≥ 288, `h` ≥ 176. Dynamic: `folder` names a folder chapter, whose size follows its cards. |
| `board.texts[]` | `{ id, x, y, w?, text, color? }` | `id` unique among texts; `w` 80–1200 (default 240); `text` 1–2000 characters, `\n` for a line break; `color` one of `green blue amber red purple teal pink gray`. |
| `board.arrows[]` | `{ id, from, to, label? }` | `id` unique among arrows; `from` and `to` each `{ item: <id> }` (custom: a content or heading item), `{ path: <repository path> }` (dynamic: a member) or `{ text: <id> }`, and not the same; `label` 1–60 characters. |

- A section is a chapter: a custom compilation's sections are its heading items, so a card's chapter is the heading its item follows in `items`, not the rectangle it is drawn in. Put an item under the heading of the section it should sit in.
- Coordinates are integers from −1,000,000 to 1,000,000. Limits: 2,000 cards, 100 sections, 300 texts, 600 arrows, and the file's 512 KiB.
- Write text and arrow ids as eight random characters of `[a-z0-9]`, and each entry as a one-line flow mapping (`- { item: n1, x: 24, y: 56 }`), as the app does: moving a card then changes one line, and the app's merge of two concurrent edits works by entry.
- An item without a card entry is placed automatically when the board is drawn and stored once the person moves it, so an agent may add items without positions.
- The file is checked when it is read, with the field named in the error: a custom entry with `path` or `folder`, a dynamic entry with `item`, a `folder` section without `group: folder`, an `item` that names no item of the right kind, a duplicate, a `text` end naming no text, an arrow from an element to itself, or a value out of range makes the compilation invalid, and the app shows the reason and overwrites nothing. Path ends and dynamic card paths are not checked against membership.
- Removing an item in the app also removes its card, its section and every arrow ending on it.
- A legacy `graph:` layout (`graph.nodes[]`, centre coordinates by path) is read as cards when the file has no `board`; the app's next write stores `board` and drops `graph`. Do not write `graph`.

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

The note graph (`/api/notes/graph`, the links written inside notes) stays available to the API; the app draws it on a board as dashed lines and never turns it into arrows.

## Cards

The app's slip-box actions (卡片盒筆記法: 快速卡片, 新增卡片, 接續這張卡) write a card: an ordinary Markdown note named by the local time it was written, `<YYYYMMDDHHmmss>.md`, then `-2`, `-3` … when that second is taken, with frontmatter `id` equal to that stem. A card keeps its name: retitling it in the app changes its title only, never its file name. An agent that writes a card with `save_note` should name it the same way. No tool is specific to cards.

A compilation may name the folder its new cards go to in the top-level `cards` field:

```yaml
cards:
  folder: notes/zettel/cards
```

| Field | Shape | Rules |
| --- | --- | --- |
| `cards.folder` | a repository path | Required when `cards` is present. It must lie inside a notebook of the compilation's repository, as a folder source's path must, and need not exist yet: the first card's write makes it. A folder outside every notebook, `..`, or an empty `cards` makes the file invalid, with `cards.folder` named in the error. |

- Custom and tag compilations read it; a folder compilation's cards always go to its own folder, and a general-filter compilation takes no new card and ignores the field.
- Without `cards`, a card goes to the inbox folder of the notebook it is written in: `inbox` at the notebook's root.
- The app writes `cards` after `focus`; moving or renaming the folder rewrites `cards.folder`, as it rewrites a folder source; a copied compilation keeps it; a concurrent edit takes one side's whole value, and two different changes conflict.
- A core older than this field keeps `cards` as an unknown top-level field and writes it back untouched, so it never refuses or drops the field; such a core puts new cards in the inbox folder.

## Edit dates

`list_notes` entries, `read_note` (with or without `metadataOnly`) and `get_note_metadata`, stdio and hosted alike, carry a note's edit dates, as do the HTTP routes `/api/notes/query`, `/api/notes/lookup` and `/api/notes/read` (see [Note edit dates](../architecture/index.md#note-edit-dates)). Both are ISO 8601 timestamps in UTC:

- `lastCommitAt`: the author date of the newest commit that changed the note's text. A commit that only moved or renamed the note does not count, nor does one the repository lists in `.git-blame-ignore-revs` (a frontmatter backfill, a reformat): the note is dated by its newest earlier edit, and a note only listed commits changed has no `lastCommitAt`. It is absent for a note Git does not hold yet (an uncommitted new file, a pending live note) and, on a hosted server, for a note it has not dated yet: the first listing after a start dates a large repository in the background for a while. An anonymous reader of a GitHub repository gets no `lastCommitAt`, and a hosted server that hit a provider failure or a low GitHub rate limit leaves notes undated until it may ask again.
- `updated`: the date to sort by and to judge staleness with. It is `lastCommitAt`; while the note has uncommitted changes (a dirty file in a worktree, live typing that is not checked in) the later of `lastCommitAt` and the frontmatter `updated`; without `lastCommitAt`, the frontmatter `updated`. It is absent when none is known.

While a hosted server is still dating a repository (after a start, or after a change to its `.git-blame-ignore-revs`, which dates every note again), notes gain `lastCommitAt` from one request to the next, so a listing sorted by `updated` can reorder between pages: paging by `offset` then may repeat or skip a note. Read the pages again once a repeated listing gains no more `lastCommitAt`, or page in another order.

`metadata.updated` is the frontmatter value as written and may be stale or missing; nothing stamps it for these dates. A client that read `metadata.updated` before should read `updated`. Example `list_notes` entry:

```json
{
  "id": "meeting-2026-11-20",
  "path": "notes/work/meeting-2026-11-20.md",
  "notebookId": "docs~work",
  "title": "Weekly meeting",
  "description": "Decisions on the docs reorganization.",
  "status": "done",
  "tags": ["meeting"],
  "metadata": { "status": "done", "tags": ["meeting"], "updated": "2026-11-01" },
  "size": 2048,
  "lastCommitAt": "2026-11-23T16:37:17.000Z",
  "updated": "2026-11-23T16:37:17.000Z"
}
```

## Note templates

A notebook's templates are the Markdown files directly in `<notebook root>/.templates/` (the id is the file name without `.md`) and the ones its manifest registers under `notebooks[].templates`, the manifest's first; on an id clash the manifest entry wins. A template's frontmatter may carry a `template:` block (`name`, `description`, a `path` pattern relative to the notebook root, and `placeholders` with a description and an optional `default`), which never reaches a created note; every other frontmatter key is copied. A note created from a template carries `template: <template id>` instead: in a template file `template:` is the block, in a note it is this id string, and nothing treats the note differently for it. A placeholder is written `{{name}}` in the frontmatter values or the body; `title`, `date` (`YYYY-MM-DD`) and `time` (`HH:mm`) are built in and read the server's clock in the deployment's `MYGITNOTES_TIMEZONE` (UTC when unset) unless a value names them.

- `list_templates { notebookId?, query?, templateId?, limit? }` returns `templates`, `total` (the matches before the limit) and `truncated`. Per template: `notebookId`, `id`, `name`, `description`, `source` (`file` or `manifest`), `file` (the template file's path), the `path` pattern if any, `lastUsed` (an ISO date or `null`), and `placeholders` (`name`, `description`, `default`, `declared`; the built-in ones carry `builtin: true`). The app's own built-in templates (Slides) are text of the web app and are not listed.
  - `query` matches its words against `id`, `name` and `description`, whatever the case; every word must match.
  - Order: the most recently used first, then the never-used by name. `lastUsed` is the newest `created` (else `updated`) date among the notebook's notes whose frontmatter says `template: <id>`, read from the notes index (`templateLastUse`), never from a note body.
  - `limit` defaults to 20 and is at most 100. A listing of several repositories applies one order and one limit across them (`mergeTemplateLists`).
  - `templateId` with `notebookId` returns that one template with its file text as `content`, which is how an agent reads a template; a `templateId` without a `notebookId` is refused.
- `save_note` with `template` and `values` creates a note: `notebookId` names the notebook (a `path` alone names the notebook that holds it), and `path` may be left out when the template declares a `path` pattern, which is filled from `values`, the built-ins and the declared defaults, each value made safe as a file name. A value fills its placeholder, then the declared default; a placeholder with neither stays as literal `{{name}}` text and is listed in the result's `unfilled`. `content`, `metadata`, `tags`, `status` and `title` given by the caller win over the template's; without a `title` the note is titled by its file name. The call is refused when a value names no placeholder of the template (the message lists the placeholders), when the path pattern has a placeholder without a value, or when a note already exists at the path. The created note carries `template: <id>`, whatever `metadata` the caller gave.
- `render_template { notebookId, templateId, title, values? }` is a legacy hosted tool (`legacyRemoteTools`): `tools/list` no longer offers it, and a client that already calls it is still answered with `metadata`, `content` and `unfilled`. `list_templates` with `templateId` shows a template and `save_note` creates from it.
- The rule for an agent is the product's, not a notebook's: `TEMPLATE_GUIDANCE` (`packages/mcp-server/src/template-guidance.ts`) is part of the `list_templates` and `save_note` descriptions and of the `instructions` both servers answer `initialize` with (stdio `createMCPServer`, hosted `/mcp`). It says to call `list_templates` with a query for the kind of note before creating one, to ask the user whether to use a template that fits, and then to create with `save_note`'s `template` and `values`, filling every declared placeholder it can; a notebook's `AGENTS.md` may say otherwise. The web chat agent's `mygitnotes_list_templates` and `mygitnotes_write_note` say the same.
- The parsed template list is cached by content, never by time, so an edit is seen at once. A worktree keeps each parsed template file in memory while its size, change times and inode are unchanged (`readTemplates` in `packages/core/src/templates.ts`, as `scanNotebookFiles` keeps notes; a file changed within the last two seconds is never kept). A remote source stores the list in the remote cache under a key made of the `.templates` tree SHA and the blob SHAs of the manifest's template files (`RemoteSource.notebookTemplates`), so a commit that leaves the templates alone reads none of them; `lastUsed` is kept with the notes index's derived results (`catalog().memo('template-use')`).
- The hosted `read`, `write`, `append`, `edit` and `rm` accept a template file by its exact path (`<notebook root>/.templates/<name>.md`), so an agent can read and maintain templates; listings, globs and searches never show them, and no other dot folder is reachable.

## Private R2 downloads

`download_assets { path }` is the one tool for taking a note's `r2:` objects out of the bucket, and it only ever reaches keys the note at `path` references (`r2ReferenceKeys`), the check `/r2-assets` makes.

- Hosted `/mcp` (`remoteTools`, also offered to a read-only grant) cannot write the caller's disk, so it answers `{ path, assets, total, nextOffset }`: per object `key`, `reference`, a presigned GET `url`, `expiresIn` (300 seconds, as the `/r2-assets` redirect) and `contentType`. The note is read with the grant's own permission (`reader.note`, so a path that is not a configured note is refused), keys outside the call's asset scope (`AssetStorage`, `inAssetScope`) are left out, and one call answers at most 50 URLs (default 20; `offset` and `limit` page the rest). The caller GETs a URL with no credential. Without a bucket for the call it answers `R2 storage is not configured.`
- The local stdio server writes the objects into the checkout's cache (`r2CacheRoot(productRoot)`: `MYGITNOTES_R2_CACHE_DIR`, else `.cache/r2-assets` in the Core checkout, outside every repository) and answers `{ path, cache, assets, missing }`. The path must be a note of the workspace (`assertNoteResource`, then `classifyResource`), as for `/r2-assets`. Objects come from the call's bucket (`ToolAssets.scope`, the environment's by default), or without one from the hosted deployment `MYGITNOTES_R2_REMOTE_URL` names, asked through its `download_assets` with the agent token `MYGITNOTES_R2_REMOTE_TOKEN` (`hostedR2SourceFromEnv`); a storage that has no bucket for the call is never replaced by the environment's bucket keys.
- The same module (`packages/core/src/r2-local.ts`: `r2Cache`, `bucketR2Source`, `hostedR2Source`, `downloadNoteR2Objects`) backs `pnpm r2-download` and the local server's `/r2-assets` route, which answers a cached object from disk and reads a missing one once (`createLocalR2AssetHandler`). The web app's "Download with images (.zip)" builds its archive in the browser from `/r2-assets` (`apps/web/src/lib/note-archive.ts`).

## Source selection and hosted access

The stdio command is `packages/mcp-server/src/main.ts` (bin `github-notes-mcp`, `pnpm --filter @mygitnotes/mcp-server start [repository]`); the package entry `index.ts` only exports, so an edition that imports or bundles `@mygitnotes/mcp-server` starts no server on its own stdin and stdout. The stdio entry resolves `mygitnotes.server.yaml` (or legacy `github-notes.server.yaml`) from its repository argument.
A local source uses the filesystem tools above; a GitHub or GitLab source exposes
remote read tools against the configured public repositories. Stdio and hosted
sessions resolve each notebook against the repository whose own manifest declares it. Path-only
tools accept an optional `notebookId` to disambiguate identical paths in different
repositories; an unqualified path must lie in exactly one configured notebook.
A path outside every notebook is rejected. `cp` and `mv` cannot cross repositories.
Workspace-wide listings merge available repositories and report unavailable ones.

Hosted `/mcp` uses stateless Streamable HTTP. Settings → Access control creates
named read-only or write grants and shows a complete `/mcp/<token>` connector URL
once. ChatGPT uses that URL with No Authentication. Bearer headers at `/mcp`
remain supported. The URL is a credential scoped to the person who made it, the
deployment's site (`site`, `siteIdentity`) and the canonical audience. `/mcp`
verifies the grant before it resolves a workspace, then asks the configuration
source for the settings of the grant's person (`WorkspaceRequest.person`, with the
browser cookie removed, so a cookie never chooses the person), and every call sees
that person's visible repositories at the time of the call. A grant made before
grants bound to a person carries `source` instead: it is still accepted until its
owner revokes it, reaches only that repository while it is a visible member, and
lists nothing once the repository is hidden or removed. A community deployment where
each visitor chooses a repository keeps that choice in a browser cookie, so a grant
there lists nothing (before this change it answered 503). New grants have no
application TTL and survive logout, session expiry and deployments; owners revoke
individual grants in Settings.
GitLab access tokens, and short-lived GitHub OAuth app tokens issued with a refresh token, refresh through the shared server credential. Revoked provider authorization requires signing in again.
Rejected requests log a secret-free reason (`[mcp] unauthorized: …`, `[auth] credential rejected: …`, or a record sealed with another `SESSION_SECRET`).
A rejected request on an existing grant also keeps its reason and time for seven days as `lastRejection` on the Settings grant list (`GET /api/auth/agent-tokens`).
Legacy session-bound grants retain their original expiry.

An edition's `IdentityService` may also accept a bearer this server did not issue (`bearerGrant`, see [identity service](../../specs/2026-10-19-identity-service/spec.md#outside-bearers)), such as an OIDC access token a trusted service obtained on a person's behalf. A bearer shaped like a stored grant always resolves through the record store. Any other bearer in the `Authorization` header is handed to the identity, which verifies it and names the person, whether the call may write, the site and optionally the author of the call's commits; the call then runs as that person's grant would, with the credential the identity gives its grants. The bearer is not kept, logged or sent to a provider, and a refusal answers the same 401 as a missing grant. The community edition's identity accepts no such bearer.

Hosted tools include `ls`, `glob`, `read`, `find`, `write`, `append`, `edit`,
`mkdir`, `cp`, `mv`, and `rm`, plus the existing remote note and folder tools. Shell reads
and line edits include frontmatter; lines are one-based. `find` performs literal
text search over glob-selected notes. Hosted `search_notes` ranks notes for topic
lookups: space-separated words match independently across title, path,
frontmatter and body, Chinese phrases also match through bigrams, and
`notebookId`, `status`, `tags` and `pattern` filter before ranking (filters alone
list notes). Each match carries status, tags, matched terms and a snippet;
`limit` defaults to 20. Hosted `list_notes` pages note summaries with `offset`
and `limit` (default 100, maximum 500) and returns `total` and `nextOffset`; each
entry carries the frontmatter `description`, or the opening body line, capped at
240 characters, in place of the Markdown body, and the edit dates `lastCommitAt`
and `updated` (see Edit dates above). Hosted reads return an opaque
`revision` for the repositories they cover: `v1.` followed by unpadded base64url
of a UTF-8 JSON object mapping repository identity to 40- or 64-hex commit SHA.
Writes decode this token, require the target repository's entry and check only
that entry; a stale target names its repository. Receipts advance the target
entry while retaining entries received for other repositories. A bare 40- or
64-hex SHA is accepted only when the workspace contains exactly one repository.
Optional revisions default to the target repository's current head. Required
writes need the revision, push permission and the `main` branch. Each
successful mutation creates one program-named commit and updates the remote
branch without force. Multi-file changes share one commit; GitLab uses batch actions with per-file version checks. Stale
revisions reject the operation. Mutations allow at most 200 files and 5 MiB of
new text. Directory operations require recursive consent; protected files and
asset-containing directories reject the complete operation. Moves preserve file
text, including relative links.

### Notes being edited live (編輯中)

A deployment whose edition attaches a live editor (`AppServices.liveNotes`; see
[Live editor](../architecture/index.md#live-editor)) serves a checked-out note
from the editor until it is checked in. For a grant whose person the request
names, `read`, `read_note`, `find`, `list_notes`, `search_notes` and
`get_statuses` see the live text, a pending live note is listed at its virtual
path `<notebook root>/.live/<id>.md`, and `read`, `read_note`,
`get_note_metadata`, `list_notes` entries and `search_notes` matches carry
`live: { since, activeEditors, pending?, editorUrl }`. `editorUrl` is the
editor's page of the note: a framed editor's own page, or for the built-in
editor the note's page in the app, the `APP_URL` origin plus its note route
(`liveNotePageUrl`; a pending note's route names its virtual path), which opens
the note where people type in it. The schema is the same for both kinds of
editor. A read of a checked-out
note returns a `v2.` revision: unpadded base64url of
`{"r": {<repository>: <sha>}, "l": [[repository, path, id, liveRevision, contentHash], …]}`
(at most 32 live entries, the oldest dropped, and 8192 characters). Without a
live entry the token stays `v1.` byte for byte. `write`, `edit`, `save_note` and
`update_note_metadata` on a note still checked out under the entry's link land in
the live editor on that read's revision, which the editor rebases over typing
since; the receipt says `committed: false, pushed: false, live: true` with the
new `liveRevision`, and `revision` stays the branch head. A Git-only revision on
a checked-out note is refused with `code: "checked-out"` and its `paths`: read
it again. `edit` also needs the text it read to be the current one, or it is
refused as changed in the live editor. `append` always lands live.
`update_note_metadata` and `save_note` without `content` read the note fresh and
write on that revision. Where the live editor can move a checked-out note (the
built-in editor, or an adapter with `retarget`), `mv` of it commits nothing: it
answers `committed: false, live: true` with the note's Git `path`, the `target`
its next check-in moves it to (with the links to it rewritten), and a `hint`; the
note reads at the target meanwhile. When nobody else has it open, it is checked in
at once and the answer says `committed: true` with `target: null`. `mv` of a
folder holding such notes commits the rest, leaving them and the links to them
where they lie, and moves each at its check-in; a note it could not take along
stays where it is and is named in `liveLeft` and the `hint`. A
destination that exists is refused. Elsewhere `mv`, and everywhere `cp`, `rm`,
`delete_note`, `replace_notes` and any other commit that would touch a
checked-out note (a move rewriting its links included), are refused with
`code: "checked-out"` and the paths, committing nothing. Read-only grants read live text and write nothing; a note no longer
checked out ignores its live entry and checks the commit.

`check_in_note { path, notebookId? }` (「立即簽回」, write grants only, so a
read-only grant does not list it) checks a note in now: its live text is
committed with every editor named, Git's changes since the checkout merged in or,
on a conflict, overwritten with a `Live-Overwrote` trailer, and the live note
closed. It answers `{ path, committed, commit?, released, reason?,
activeEditors?, filedPath?, revision }`; `path` is where the note now is, and
`filedPath` is present when a pending note was filed. `reason` says why the note
stayed open: `active` (people are still editing; the commit was made, and
the note is closed once they have left, by the idle check-in on a long-running
server, or tonight), `unfiled` (its path rule needs a value the note
lacks), `leased` (a check-in runs elsewhere), `changed`, `not-synced`, or, where
the editor discards drafts, `uncommittable` (no credential of the note's editors
or of the grant's person may write to the repository: nothing was committed, and
the text stays live). After a
check-in that committed, the branch moved: read again before writing. A note
that is not checked out is refused. Where the live editor can discard drafts
(the built-in editor, or an adapter with `discard`), a pending note that is an
empty draft, its text holding nothing beyond the text it was created with but
whitespace, punctuation or Markdown marks, is discarded instead of filed: the
answer carries `discarded: true`, `released: true`, `committed: false` and
`reason: "empty"`, nothing is committed and the note is gone.

A request with no live editor view (no `liveNotes`, nobody signed in, or no
member the editor covers) lists the tools exactly as before live notes: no
`check_in_note`, no 編輯中 sentences, no `live` fields, and receipts with
`committed: true, pushed: true`; calling `check_in_note` there answers as any
unknown tool does.
Note writes (`write`, `append`, `edit`, `save_note`, `update_note_metadata`)
also return the note `path` and, when `APP_URL` is configured, the note's web page `url`.
A caller that wants the person to land in live co-editing links to that `url`
with `?edit` (or `?zoom&edit`), which checks the note out on arrival as 編輯
does, for a writer where the repository has a live editor (see the live editor
web app section of the architecture document).

Hosted agent-system tools read what governs a notebook or note. A target is a
`notebookId` or a note or folder `path` inside a notebook; a note path works
before the note exists. `get_system_prompt` returns every `AGENTS.md` from the
repository root down to the target, root first, and their joined `content`.
`list_skills` returns the `.agents/skills/<name>/SKILL.md` skills of each
directory from the target up to its own repository root, the nearest winning a
shared name, or every available repository's skills without a target. `invoke_skill` returns a skill's
`SKILL.md` body, description and readable supporting files. Skills may live in
the repository root, notebook roots and their ancestors, and folders inside
notebooks; their Markdown and text files and `agents/openai.yaml` are readable.
`read`, `write`, `append`, `edit` and `rm` accept those skill files, so writing
`SKILL.md` creates a skill and a recursive `rm` of its directory deletes it.
Skill mutations commit as `docs(skills): …`, return no web `url`, and cannot
share an `rm` call with notes. `read`, `write`, `append` and `edit` also accept
the `AGENTS.md` files `get_system_prompt` reads; their edits commit as
`docs(agents): …`. `read` and `read_note` on a note return a `hint`
to read the agent system before creating or editing notes when the note has
one.

## Web agent tools

The hosted `/mcp` above is for connectors (ChatGPT, Claude, Codex) and commits every write. The agent in the web panel of a remote workspace edits notes differently: an edition's `PiAgent` created with `createPiAgent({ webTools: true })` starts Pi with `pi-web-tools-extension.mjs`, which registers `mygitnotes_read_note`, `mygitnotes_write_note`, `mygitnotes_edit_note`, `mygitnotes_delete_note`, `mygitnotes_list_changes`, `mygitnotes_list_templates` and the two agent-system tools described below. `mygitnotes_list_templates` lists a notebook's templates as the person sees them (a template that is still a working change included), and `mygitnotes_write_note` takes `template` and `values` as `save_note` does, staging the new note as a working change with the person's local date and time. Each call goes to `POST /api/pi/web-tools` with the session's bearer token (passed to Pi as `MYGITNOTES_WEB_TOOLS_TOKEN`), and the bridge relays it as a `web_tool_request` to the page whose person prompted last, which answers with `web_tool_response` within 30 seconds. That page is the one that sent the latest `prompt`, `steer` or `follow_up` (`PiSession.forward` records it); while none has, or after it has left, the page that attached last answers. A call whose page leaves before it answers fails at once, and the next call goes to the page that attached last.

The page applies the call to its working changes, as its editor does: reads see the person's working change before the committed note (`source: working | committed`), writes and edits stage a working change against the committed note, and a delete stages a deletion that waits in the Changes tool's uncommitted trash until the person commits or restores it (a note that exists only as a working change is dropped instead). Nothing commits. A note whose editor holds typing that is not yet a working change is refused, an open editor shows the agent's change at once, and without an attached page every call fails with a message to open MyGitNotes. Local workspaces do not get these tools: their Pi edits the working tree, which also commits nothing on its own.

The page limits what the agent may change. `mygitnotes_edit_note` and `mygitnotes_delete_note` are refused for any note but the one open in the person's editor when the call arrives (the most recent editor or Focus pane) and the notes the person has kept editable, and so is `mygitnotes_write_note` on a note that exists already: the context chip's menu in the agent panel ("Pi may edit") lists the open note and the kept ones, and checking one keeps it editable after another note opens, for this session, in this tab: the list is the tab's own state, so reloading the page or opening the workspace in another tab starts with an empty list while the Pi session goes on. A note that does not exist yet may be created, though, with `mygitnotes_write_note` by path or from a template, in the notebook of any note in scope (the open note's, or a kept note's); a creation in any other notebook is refused. The page decides "does not exist" when the call arrives, from the sources the tools read: no committed note at the path (read afresh), no working change of it (a deleted one included, as it waits in the trash) and no typing for it in an editor. `stage` looks again after its awaits and refuses a path that has gained one of these meanwhile, so a creation never overwrites. A created path must be a note file of the notebook with no hidden folder or file, no backslash and no `..`, `.` or empty segment, as a template's path must. The created note joins the kept list, so the agent may go on editing and deleting it for the rest of the session in this tab; the menu shows it checked, and unchecking it ends that. It widens nothing else: its notebook was in scope already. The scope in force is the one of the page that answers, which is the page the person prompted from, so it is the open note Pi was told about in `<editor-context>` and the list that page's menu shows, not that of another tab or another owner on a shared session; a note a call creates joins the list of the page that answered it. A refusal is a tool error that names the notes in scope and the notebooks where the agent may create, and tells it to propose the change as text for the person to apply; nothing is staged. Paths match a note exactly (another case, a leading slash or a `..` segment never reaches another note), a note the person moves is the open note under its new path, and a permission kept for the old path does not carry over. Reads are not limited. The check runs in the page, so it holds for the `mygitnotes_*` tools of a Pi started by the local bridge and of an external bridge alike.

The limit covers the `mygitnotes_*` note tools only. Pi's `mcp` gateway and `mcp__<server>__<tool>` tools go from Pi straight to the MCP server and never reach the page, so a server that can write is outside the scope. Never configure MyGitNotes' own `/mcp` connector, which commits every write to any note, or any other write-capable MCP server, in a Pi that runs behind a bridge (the local one, an external one, or an edition's own): the agent could then change notes the page would have refused, and commit them.

A remote Pi starts in an empty directory, so it cannot find the `AGENTS.md` chain and `.agents/skills` that Pi loads on its own in a checkout; two read-only tools bring them from the repository. `mygitnotes_agent_system { path?, notebookId? }` answers what governs a note or folder: the `AGENTS.md` of every agent folder from the repository root down to it (root first, with contents) and the skills of those folders (`name`, `description` from the `SKILL.md` frontmatter, `path`, `directory`), the nearest folder winning a shared skill name, as `callAgentSystem` and Pi's own loading do. `path` is a repository-relative note or folder path inside a notebook (`notebookId` tells notebooks of two repositories apart, and alone names that notebook's root); with neither, it answers for the agent workspace the session runs in. `mygitnotes_read_agent_file { path, notebookId? }` returns the text of an `AGENTS.md` or a skill file (`SKILL.md`, a reference, a script); any other path is refused, and the server's `/api/agent-resources/read` enforces the same allowlist (`agentWorkspaceFile`). Both are answered by the page from `/api/agent-resources` and `/api/agent-resources/read`, so they read the committed repository, not working changes, and need no server route of their own. `PiSession` starts Pi with `MYGITNOTES_AGENT_REPOSITORY` and `MYGITNOTES_AGENT_FOLDER` (the session's `location`; a location change restarts Pi), and the extension adds that workspace to each agent-system call. On `before_agent_start` the extension also asks for the session workspace's agent system and appends it to the system prompt (`event.systemPrompt` plus the `AGENTS.md` files and the skill list, with the instruction to load a skill through `mygitnotes_read_agent_file`); it keeps the text for the Pi process, so `/reload` or a new session reads it again, and when the page is not attached or the call fails the run goes on without it and asks again at the next run. `WEB_TOOLS_PROMPT` tells Pi to call `mygitnotes_agent_system` with the note's path before it creates or edits a note outside its own workspace.

## Agent edits and versions

Every MCP edit of one file — `write`, `append` and `edit` on a note, `AGENTS.md`
or skill file, `save_note` and `update_note_metadata` — is committed as an agent edit: the commit
subject ends with `(Agent, YYYY-MM-DD)` and the message carries an
`Agent-Edit: YYYY-MM-DD` trailer, both with the UTC day, whatever commit message
the caller supplies. The hosted `cp`, `mv` and `replace_notes`, which commit
note text too, are marked the same way. The app's history panel shows these commits as agent
edits. No MCP tool pushes a Gist or changes one's binding: the `gist:` id an
agent writes into a note is pushed by the app's commit routes only to a Gist
bound to that note, or after the person confirms it (see the security notes).
Named versions live in version files under `.mygitnotes/versions`, which
MCP tools never edit directly; a version file moves and is deleted together with
its note.

A hosted commit is authored by the account of the credential the grant uses. Where
an edition's identity gives every person one shared credential, the grant names
the person (`author`, a name and an email) and the commit is authored by them; a
name or email that cannot be written into a commit refuses the write. Co-authors
a caller of `commitChanges` names become `Co-authored-by: Name <email>` trailers
after the `Agent-Edit` trailer, in the same trailer block. No tool names
co-authors yet.

Every hosted tool declares input and output schemas, structured content and
readOnly/destructive/idempotent/openWorld annotations. Read-only grants omit all
mutation tools. Automatic MCP OAuth discovery is not provided. See the
[usage guide](../../../README.md) for setup.

The [hosted acceptance sequence](uat.md) covers connector discovery, revisions,
remote commit receipts, shell operations, note visibility and grant revocation.
