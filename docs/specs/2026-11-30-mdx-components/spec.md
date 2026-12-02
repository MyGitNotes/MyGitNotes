Status: proposed
Proposed at: 2026-11-30
Implemented: 2026-11-30 on branch feat/mdx, slices 1–6 (not yet released); npm packages and CSS imports on branch feat/mdx-npm
Design: the code map of base `3ffa4b9a` (0.54.0) and the owner's three decisions below.

# The owner's own React components in `.mdx` notes

A `.mdx` note can import a React component the workspace owner wrote, as a `.tsx` file in the notebook, and show it where the tag stands: `import Chart from '../components/Chart.tsx'` then `<Chart data={[3, 1, 4]} title="π" />`.
The component runs in a sandboxed frame, never in the app's page.
Only deployments whose workspace owner is the site owner can turn this on: the local app and self-hosted deployments.
Pro (app.mygitnotes.com) keeps today's behaviour, and no workspace content can change that.

## Words

- **Component (自訂元件)**: a `.tsx` or `.jsx` file in a notebook whose default or named export is a React component.
- **Component import**: an `import` line of a `.mdx` note whose specifier is relative (`./`, `../`) and ends in `.tsx` or `.jsx`. Every other import line is ignored as today.
- **Component block**: a JSX element of an imported name that starts a line (up to three spaces of indent) outside code, from `<Name` to its `/>` or matching `</Name>`.
- **Component frame**: the sandboxed `<iframe srcdoc>` one component block runs in.
- **Chip**: today's `⚛ Name attrs` placeholder (`mdx-component-tag`, `apps/web/src/directives/mdx-components.css`).

## Owner decisions

Verbatim request, 2026-11-30: 「我們能不能支援 mdx extension？這樣我可以讓我的個人 notes 有辦法顯示我自己寫的 React component」.
Fixed decisions, not reopened here:

1. Enabled only where the workspace owner is the site owner: the local app (`apps/local-server`), self-hosted deployments (knowledge-base-core on the VPS, notes.wayneh.tw; docs.moldplan on Nomad). Not on Pro (app.mygitnotes.com, multi-tenant), which keeps today's behaviour.
2. Components run in a sandboxed iframe, not in the app's page: theme colours passed in, height measured automatically, and a crashing component cannot break the app.
3. Components live in a `components/` folder of the workspace, one `.tsx` per component, imported from `.mdx` as `import Chart from '../components/Chart.tsx'`. Only React itself and URL imports (for example esm.sh); no npm install.
4. Later the same day, the choice 「npm 自動走 esm.sh＋改 .tsx」: a component file may import an npm package by name; it loads from esm.sh at the version its package.json gives, still with no npm install. See [Import check](#compile-and-cache).
5. Then 「開窄口，只讀套件版本」: the package.json may lie above the notebook root, up to the repository root (a blog's `package.json` beside `src/content/posts`); the server answers its dependency maps and nothing else.

## Today

- Core already treats `.mdx` as a note: `packages/core/src/note-file.ts` (`NOTE_EXTENSIONS`), `classifier.ts`, `note-shell.ts`, `note-template.ts`, the remote snapshot cache (`remote-source/snapshot.ts`), search (`note-search.ts`, which indexes the raw text, JSX included).
- Rendering (`apps/web/src/lib/markdown.ts` `renderNoteIn`): for a `.mdx` path `stripMdxImports` drops import lines, then `transformMdxComponents` (`lib/directives.ts`) draws five built-ins (YouTubeEmbed/YouTube, ProtectedContent, Card, Tag/Badge) and turns any other self-closing capitalised tag into a chip. A capitalised tag with children is left as raw HTML for marked.
- Every read surface mounts that HTML through `components/NoteHtml.tsx`: the read view (`NoteEditorHost.tsx`), Split preview (`SplitView.tsx`), book sections and chapters (`BookSection.tsx`, `BookChapter.tsx`), lane and board cards (`CompilationCard.tsx`, `board/BoardCard.tsx`), the study lane and the agent transcript (`untrusted`). Print (`lib/note-export.ts`) renders into a frame that runs no script. Pro's published pages render the same HTML server-side under jsdom (`createNoteRenderer`, Pro `apps/pro-server/src/publishing/render.ts`).
- Live editor (`components/live-markdown/decorations.ts`): an import line shows as `MdxImportWidget` (an "MDX · Name from …" chip) while the caret is elsewhere; a JSX tag is an HTML block and shows as source. Source mode shows text only. The Files source editor highlights `.tsx` (`FileSourceEditor.tsx`).
- Files outside notes: `GET /api/files/read?notebookId&path` returns any file inside one notebook with its `hash` (`apps/local-server/src/file-manager.ts`; web `lib/files-api.ts` `readFile`). It refuses a path outside that notebook.
- Deployment facts: `GET /api/workspace` answers `WorkspaceStatus` (`packages/core/src/repository.ts`) with `local` and `coreUpdate`; the local answer is built in `apps/local-server/src/local-workspace.ts`. Pro composes `createApp` with `editionSources` and its own membership store (`workspaceChoices: null`); a community deployment where visitors choose their repository has `choosesRepository()` (`repository-choice.ts`). There is no app-wide CSP; every response carries `X-Frame-Options: DENY`; the session cookie is `SameSite=Lax` (`browser-sessions.ts`); `/api` refuses a request whose `Origin` is not the app's.

## What a person sees

```mdx
import Chart from '../components/Chart.tsx'
import { Timeline as T } from './parts/Timeline.tsx'

<Chart data={[3, 1, 4, 1, 5]} title="π" />

<T start="2026-01">
Markdown **children** are allowed.
</T>
```

- **Read view, Split preview, book.** Each component block shows the component, full width of the text column, as tall as it draws. Colours follow the app theme and change with it. A book section mounts its frames when it comes within one screen of view, not during idle pre-render.
- **Errors in place.** A missing file, a compile error, a forbidden import, a throw during render or later, a failed URL import, or no answer within 10 s replaces the frame with an error box: `⚛ Chart`, the message, 「開啟 components/Chart.tsx」 (opens the file in Files), 「重新載入」, and the stack folded. The note around it is untouched.
- **Live editor.** A component block draws as its frame while the caret is outside it; with the caret inside, the block's source shows (as directives do today) and the frame returns when the caret leaves. Editing elsewhere in the note never reloads a frame. The import chip shows the resolved state: ✓ found, ⚠ not found, or 「只在本機與自架版執行」 where the deployment has the feature off.
- **Source mode** is unchanged.
- **Cards, board, lane, overview rail, thumbnails, slides, print/PDF, Pro published pages**: the chip, now with the children rendered below it as Markdown. No frame runs there (see [Surfaces](#surfaces)).
- **Feature off** (Pro, or a deployment that has not turned it on): exactly today's rendering for every tag that is not a component block; a component block shows the chip with its children.
- **Editing a component** happens in Files' source editor. After it is saved (written locally, or committed on a remote repository) every open frame of that file reloads on the next workspace revision.

## The deployment switch

- `MYGITNOTES_MDX_COMPONENTS` = `on` | `off`. Local workspace: default `on`, unless `visitorChoice` or `edition` below holds. Remote deployment: default `off`. Any other value stops the server at start.
- New `apps/local-server/src/mdx-components-setting.ts` `mdxComponentsSetting(env, { local, visitorChoice, edition })`, called once in `createApp`. With `on`, `createApp` **throws at start** when `visitorChoice` (`choosesRepository()`) or `edition` (`services.editionSources` given, or `workspaceChoices === null`) holds: "MDX components run the workspace owner's code in every reader's browser; a deployment whose readers bring their own repositories cannot turn them on." Pro's composition always passes `editionSources`, so Pro cannot start with the switch on.
- `WorkspaceStatus.mdxComponents?: true`, set by `/api/workspace` (remote, `app.ts`) and the local answer (`local-workspace.ts`) only from that setting.
- The web app reads it in `lib/use-workspace-sync.ts` and publishes it to `lib/mdx-components/availability.ts` (`mdxComponentsOn()`), which the hydrator and the editor widget read; CodeMirror widgets have no React context.
- Nothing in a repository turns it on: no manifest field, frontmatter key, or notebook setting is read. A note that writes a placeholder's attributes by hand gains nothing where the switch is off, because the hydrator does not run there.
- Rollout config: knowledge-base-core `deploy/vps/templates/app.env.j2` gets `MYGITNOTES_MDX_COMPONENTS=on`; the docs.moldplan Nomad job gets it after its `.mdx` files are checked (a `.tsx` import with npm packages would turn from chip to error box).

## Rendering

### Imports and blocks

New `apps/web/src/lib/mdx-components/`, pure and shared by the renderer and the editor:

- `imports.ts` `componentImports(source, notePath)`: default, named and `as` imports of a component specifier, each `{ local, exported, file }`. `file` is the specifier resolved against the note's folder with `path.posix`; one that leaves the repository root (`../` past it, absolute) is an error entry. `import X from '@/components/X.astro'`, bare npm specifiers and `.ts` files stay ignored, as today.
- `blocks.ts` `componentBlocks(source, names)`: block spans `{ from, to, name, openTag, children }` for names that were imported. The scanner matches quotes and `{…}` depth so `>` and `=>` inside attributes do not end the tag. Fenced and indented code, inline code and HTML comments are skipped. A tag inside a paragraph line is not a block and stays a chip. An imported name shadows a built-in of the same name.

### The placeholder

`renderNoteIn` (markdown.ts) for a `.mdx` note: `stripMdxImports` still drops the import lines; each component block becomes

```html
<div class="mdx-component" data-mdx-name="Chart" data-mdx-file="notes/components/Chart.tsx" data-mdx-export="default" data-mdx-tag="%3CChart%20data%3D%7B%5B3%2C%201%2C%204%2C%201%2C%205%5D%7D%20title%3D%22%CF%80%22%20%2F%3E">
  <span class="mdx-component-tag">…today's chip…</span>
  <div class="mdx-component-children">…children rendered as Markdown…</div>
</div>
```

- `data-mdx-tag` is the open tag's source verbatim, percent-encoded (`encodeURIComponent`), because DOMPurify drops an attribute whose value holds `-->`, `]>` or `</style`, as `<C f={n => n-->0} />` would; the hydrator decodes it (`componentOpenTag`, `lib/mdx-components/placeholder.ts`), and a missing or undecodable value is an error in place. The frame compiles it, so the app never evaluates an attribute.
- Children are rendered by the same pipeline (sanitised by DOMPurify) and are both the chip view's body and the `children` the component receives.
- `DOMPURIFY_DIRECTIVE_CONFIG` gains `data-mdx-name`, `data-mdx-file`, `data-mdx-export`, `data-mdx-tag`.
- The HTML is the same whether the switch is on or off, so `renderNoteKept`, Pro's server render and print need no flag.

### Props and children

- Attributes are JSX: `title="π"`, `data={[3, 1, 4]}`, `on`, `{...{ a: 1 }}`, arrow functions. Expressions see only globals: no MDX `export const`, no `{expressions}` in body text.
- The frame builds one instance module per block: `import C from '@mgn/component'; export default (children) => <C …attributes…>{children}</C>`, from `data-mdx-tag` with `/>` or `>` closed. A self-closing block passes no children.
- `children` is `<MgnMarkdown html="…" />`: a `div` whose inner HTML is the sanitised children HTML, styled by the frame's small prose sheet over the theme variables.
- A component block inside a component's children is not run there; it stays a chip.

## The component frame

### Compile and cache

- **Where:** in the browser, in the parent page, with `sucrase` (`transforms: ['typescript', 'jsx']`, `['jsx']` for a `.jsx` file, `jsxRuntime: 'automatic'`, `production: true`). It is a parser and emits text; nothing runs in the app. Both the component file and the instance module are compiled this way. `sucrase` and `es-module-lexer` are already in the lockfile (via Tailwind and Vite) and become direct dependencies of `apps/web`, in a lazy chunk loaded with the first component.
- **Not on a server:** the same path then works for local, remote and offline, and the server stays free of a compiler. esbuild-wasm (about 10 MB) buys nothing sucrase lacks here.
- **Import check:** `es-module-lexer` lists the compiled module's imports. Allowed: `react`, `react/jsx-runtime`, `react-dom`, `react-dom/client`, `https://` URLs, and npm packages. Anything else (a relative path, `http:`, `node:`) is an error in place: 「元件只能匯入 react、https:// 網址和 package.json 列出的套件」. The frame's CSP enforces the same for dynamic imports.
- **npm packages** (`lib/mdx-components/npm.ts`, run after the compile, before a frame is made): a bare specifier such as `recharts`, `logic-atlas/ground` or `@scope/pkg/sub` becomes `https://esm.sh/<name>@<version><subpath>?external=react,react-dom`. `<version>` is the package's entry in the nearest package.json, found by walking up from the component file's folder toward the repository root: `dependencies`, then `peerDependencies`, then `devDependencies`. A range or tag passes through as written (`^0.27.0`, `latest`); an `npm:` alias names the real package; a `workspace:`, `file:`, `link:` or git spec is an error. The nearest package.json decides even when it lacks the package, and that is an error naming the package and the package.json. React's four entries never go to esm.sh; they stay the frame's React.
- **Where package.json is read:** `GET /api/files/package-dependencies?notebookId&path` (`apps/local-server/src/package-dependencies.ts`), asked once per component file and kept by revision (`source.ts` `packageDependencies`). `path` must be a `.tsx` or `.jsx` file inside the named notebook, without `.`, `..` or empty segments; the request opens the notebook as `/api/files/read` does, so only a reader of the notebook gets an answer. The server reads the package.json of each folder from the component's folder up to the repository root, inside and above the notebook root, nearest first, and answers `{ packages: [{ path, dependencies?, peerDependencies?, devDependencies? }] }`: string specs under those three maps, nothing else (no `name`, `scripts`, `repository` or other fields). One that is not JSON, or over 1 MiB, is `{ path, error: 'invalid-json' | 'too-large' }`, without its text. A missing one, one that is a symlink or lies behind one, is skipped; nothing above the repository root is read. The route answers 404 where the deployment has MDX components off. It works on a local worktree and on a hosted repository's branch head, live notes included, as the component read does.
- **CSS imports:** a side-effect import of a `.css` file, bare (`import 'logic-atlas/ground/style.css'`, resolved as above but without `?external`; esm.sh serves the raw file, following the package's `exports`) or by `https://` URL, leaves the module and is sent to the frame as `stylesheets`. The runtime links each one before it imports the instance and reports one that does not load as an import error naming its URL. The CSP's `style-src https:` already allows these sheets, so it is unchanged. A CSS import with bindings (`import styles from 'x.css'`) is an import error.
- **Source:** `lib/mdx-components/source.ts` reads the file with `readFile(notebookId, file)` (notebook-scoped; a file outside the note's notebook is the error 「元件檔不在這本筆記本」). Source and compiled output are kept in memory by `notebookId:file@hash`, refetched when the workspace revision changes (remote) or on the workspace refresh that already runs for local edits.
- **Runtime:** `apps/web/src/mdx-frame/runtime.ts` (React 18.3 and ReactDOM client from the app's own dependencies, the error boundary, the resize and theme code) is built by a Vite plugin modelled on `pwa/service-worker-plugin.ts` into one classic IIFE `assets/mdx-frame-<hash>.js`, its URL given to the app as a define. The parent fetches it same-origin once (the service worker keeps it for offline) and holds the text in memory.

### Frame, sandbox and CSP

`lib/mdx-components/frame.ts` creates, per block:

```html
<iframe sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer" loading="lazy" title="Chart" srcdoc="…">
```

- `srcdoc`, never `allow-same-origin`: the frame's origin is opaque (`null`). A separate origin (a subdomain) would give the same isolation but needs DNS and TLS per self-host and does not exist for `localhost`.
- No `allow-top-navigation`, `allow-forms`, `allow-modals`, `allow-downloads`; the frame cannot navigate the app, submit forms, or open dialogs. `allow-popups*` lets a link open a normal new tab.
- No `allow` attribute: camera, microphone, geolocation, clipboard and fullscreen stay off for a cross-origin frame.
- `srcdoc` is a fixed document: a CSP `<meta>`, the base style, and one inline bootstrap under a per-frame nonce. Its policy:

```text
default-src 'none'; script-src 'nonce-<n>' blob: https:; style-src 'unsafe-inline' https:; img-src https: data: blob:; font-src https: data:; media-src https: data: blob:; connect-src https:; frame-src 'none'; form-action 'none'; base-uri 'none'
```

- The bootstrap waits for `init`, turns the runtime text, the compiled component and the instance module into blob URLs of its own origin, runs the runtime as a classic script, adds an import map (same nonce) mapping `react`, `react/jsx-runtime`, `react-dom`, `react-dom/client` to blob shims over the runtime's React and `@mgn/component` to the component, then `import()`s the instance. Nothing is loaded from the app's origin.
- URL imports load straight from their host. A package that imports React must be built against the frame's React, for example `https://esm.sh/recharts@2?external=react,react-dom`; the error box suggests this on React's "Invalid hook call". npm packages get that `?external` from the link step.

### Messages

All messages are `{ mgn: 'mdx', v: 1, frame: <id>, type, … }`. The parent accepts a message only when `event.source` is that frame's `contentWindow` (the origin is `"null"` and proves nothing), and the frame only from `window.parent`.

| From | `type` | Body |
| --- | --- | --- |
| parent | `init` | `runtime`, `component` (compiled and linked), `instance` (compiled), `exported`, `children` (HTML), `stylesheets`, `theme`, `lang` |
| parent | `theme` | `theme` |
| frame | `ready` | — |
| frame | `size` | `height` |
| frame | `error` | `phase` (`import`, `render`, `runtime`), `message`, `stack` |

- **Theme:** `theme` is `{ mode, vars }`: the computed values of the app's `--color-*` custom properties (`lib/themes.ts`), and the font family and size of the text around the block as `--mgn-font-family` and `--mgn-font-size`. The frame sets them on `:root`, sets `color-scheme` and `data-theme-mode`, and keeps a transparent background. For components written for shadcn or Tailwind sites, the frame also sets `data-theme` to the mode and the `dark` class in dark mode, and its base sheet names the app's colours as shadcn's tokens (`--background` ← `--color-bg`, `--foreground` ← `--color-text`, `--border` and `--input` ← `--color-border`, `--muted` ← `--color-surface`, `--muted-foreground` ← `--color-muted`, `--primary`, `--accent` and `--ring` ← `--color-primary`, and the like); a component's own sheet may set them again. The parent resends on the same `data-theme` / `data-theme-mode` MutationObserver `hydrateMermaid` uses.
- **Resize:** once React has committed the component's first draw (so the chip and children show until then, not an empty box), the frame's ResizeObserver on `document.documentElement` posts the root element's own height (`getBoundingClientRect`; `scrollHeight` never reports less than the height the parent set, so a shrinking component would keep its old height); the parent sets the frame's height, clamped to 0–20 000 px. Width follows the column. A component sized in `vh` grows against its own frame; the clamp stops it, and the authoring note in `docs/CONTEXT.md` says to avoid `vh`.
- **Errors:** compile and import-check errors are found in the parent before a frame is made. Frame errors come from the error boundary, `window.onerror` and `unhandledrejection`. Either replaces the frame with the error box; 「重新載入」 builds a new frame. `ready` is the bootstrap's first message, answered by `init`; no `ready` within 10 s of the frame's `load` is the error 「元件沒有回應」 (counted from `load`, so a lazy frame below the view is not timed out before it loads). A second `load` after `ready` is a document the frame navigated to, and is the error 「元件把自己的框架換成了別的網頁」.

## Surfaces

| Surface | Shows | Why |
| --- | --- | --- |
| Read view (`NoteEditorHost`), Split preview, book section and chapter | frame | Where a note is read. |
| Live editor (Focus panes, book sections as editors) | frame while the caret is outside | Same as directives. |
| Board side panel, zoom | frame | They host a note view. |
| Lane and board cards, overview rail, thumbnails, study lane | chip + children | Many small, scaled, gesture-driven views; a frame each would cost and capture the pointer. |
| Slides | chip + children | The deck runtime would need its own frame host; later. |
| Print / PDF (`note-export.ts`) | chip + children | The print frame runs no script ([open question 3](#open-questions)). |
| Agent transcript (`untrusted`) | chip | Never runs anything from chat. |
| Zip export (`note-archive.ts`) | `.mdx` text unchanged | Component files are not bundled. |
| Search, MCP, agent | unchanged | They read source text; the agent can write `components/*.tsx` as files where it can write files. |
| Pro published pages | chip + children | Switch off. |

- `NoteHtml` gains `components?: boolean` (default `false`), and its new hook `lib/use-mdx-components.ts` hydrates `.mdx-component` elements only when `components && mdxComponentsOn()`. The read view (`NoteEditorHost`, which the board side panel's `HostedNoteEditor` and zoom also use), Split preview, book section and chapter pass `true`; every other user leaves the default. A forgotten surface therefore shows the chip, never a frame.
- The editor widget `components/LiveMarkdownComponent.ts` (a `WidgetType` beside `LiveMarkdownDirective`) shares `frame.ts`. `eq` compares block source, file, notebook and hash, so a frame survives unrelated edits. Its `estimatedHeight` comes from a per-session map of the last measured height by block source, so a frame CodeMirror drops off-screen and redraws does not jump.

## Offline

- Local app: the runtime comes from the app bundle, the component file from disk, so a component without URL imports works offline.
- Self-host as a PWA: the runtime asset is kept by the service worker after its first fetch; the component source follows the app's offline reads.
- URL and npm imports use the browser's HTTP cache only (esm.sh serves pinned versions as immutable). A cold offline URL import is the error 「無法載入 https://…」. The opaque-origin frame is not controlled by the app's service worker, and a local proxy would have to rewrite esm.sh's root-relative imports, so a URL-import cache is out of scope.

## Security

What the frame **cannot** reach:

- The app's DOM, `window`, storage, cookies and IndexedDB: opaque origin, no `allow-same-origin`; `localStorage` throws there.
- The app's API with the reader's session: a request from the frame is cross-site, so the `SameSite=Lax` session cookie is not sent; it carries `Origin: null`, which `/api` refuses; and without CORS headers its answer is unreadable. These server checks are the guard, not the frame's CSP: the CSP's `https:`-only sources also exclude the local app's `http://localhost`, but a frame can navigate itself to a document the CSP does not cover (the parent then replaces it with the error box), and that document keeps the opaque origin and the sandbox, so the cookie and `Origin` checks still refuse it.
- Top-level navigation, forms, modal dialogs, downloads, device permissions, nested frames.
- The parent's message handling beyond the five message types, accepted from its own frame only; the parent never evaluates a frame message and only sets a height or shows text.

What a notebook's reader **learns** besides the notebook: the dependency names and version specs of every package.json on the way from one of the notebook's folders up to the repository root, when the deployment runs MDX components. Nothing else from those files, and nothing from any other file outside the notebook.

What the frame **can** do: run the owner's code, its URL imports, and the npm packages its package.json names, which the frame fetches from esm.sh without the note or the component naming that host; reach any `https:` host (load scripts, images and fonts, `fetch`, beacons, which reveal the reader's IP and when the note was read); draw anything inside its box, including a convincing fake sign-in form; open a new tab; spend CPU. A busy loop blocks the app's tab where the browser runs a sandboxed frame in the page's process (Safari, Firefox; Chrome desktop isolates sandboxed frames in their own process). The 10 s watchdog only catches a frame that never became ready.

Why the site owner and nobody else: on the local app and a self-host, the only author of component code is the person who runs the site, and readers trust that site anyway. On Pro, a repository's code would run in every member's and every published page reader's browser, under app.mygitnotes.com's name: phishing UI inside a trusted page, tracking of readers, mining, and the tab hang above, with Pro answerable for content it did not write. Hence the start-time refusal, not a per-workspace setting.

## Tests (failing first)

Each names tests red on base `3ffa4b9a` and green after.

- `apps/local-server/tests/mdx-components-setting.test.ts`: local default on; remote default off; `on`/`off` honoured; an unknown value throws; `on` with `editionSources`, with `workspaceChoices: null`, or with a visitor-choice environment throws at `createApp`; `/api/workspace` carries `mdxComponents: true` only when on; a manifest or note naming `mdxComponents` changes nothing.
- `apps/web/src/lib/mdx-components/imports.test.ts`: default, named, `as`; `.astro`, bare and `.ts` ignored; `../` resolution; escaping the root is an error.
- `apps/web/src/lib/mdx-components/blocks.test.ts`: self-closing and with children; attributes over several lines; `>` and `=>` inside `{}` and quotes; nested same-name elements; fenced code and inline tags skipped; only imported names; an imported `Card` shadows the built-in.
- `apps/web/src/lib/markdown.test.ts` cases: the placeholder's attributes and children HTML; a non-imported capitalised tag and the five built-ins render byte for byte as today; a `.md` note is unchanged.
- `apps/web/src/lib/mdx-components/compile.test.ts`: TSX compiles to a module with `react/jsx-runtime`; each forbidden import listed in the error, an npm package left for the link step; the instance module from an open tag; a second compile of the same hash is a cache hit.
- `apps/local-server/tests/package-dependencies.test.ts`: only the three dependency maps of each package.json from the component's folder to the repository root, nearest first, on a local worktree and a hosted repository; not JSON answered without its text; a symlink skipped; nothing above the repository root; 404 with the switch off; nothing for a notebook the request cannot open or a component outside the named notebook; an escaping or non-component path refused.
- `apps/web/src/lib/mdx-components/npm.test.ts`: subpath and scoped specifiers; the nearest package.json wins, even without the entry; `dependencies` before `peerDependencies` before `devDependencies`; a range, tag and `npm:` alias pass through; a package.json above the notebook root counts; an unloadable spec, a missing entry, and no package.json up to the repository root are errors naming what was searched; a CSS import becomes a stylesheet; relative, `http:` and `node:` imports stay errors.
- `apps/web/src/lib/mdx-components/frame.test.ts`: the iframe's `sandbox` is exactly the three tokens and never contains `allow-same-origin`; `srcdoc` carries the exact CSP and a fresh nonce; a message from another source is ignored; height is clamped; `error` and the 10 s timeout show the error box; `theme` is resent on a theme attribute change.
- `apps/web/pwa/mdx-frame-plugin.test.ts`: the build emits one hashed classic script without top-level `import` or `export`.
- `apps/web/src/components/NoteHtml.test.tsx` cases: hydrates only with `components` and the switch on. `CompilationLane.test.tsx` and a `board/BoardCard` case: a card renders the chip and no iframe with the switch on. `CompilationBook.test.tsx`: a book section mounts its frame only once in view.
- `apps/web/src/components/live-markdown/mdx-components.test.ts`: a block outside the caret is one `LiveMarkdownComponent` widget; with the caret inside, the source; an edit elsewhere keeps the widget (`eq`); the import chip's three states.
- Browser check (manual, local app, recorded in the slice-6 report): a test component that tries `document.cookie`, `parent.document`, `localStorage`, `fetch('/api/workspace')`, `top.location = …` and an `http://localhost` fetch fails each; a throwing component shows the error box and the note keeps working; switching theme recolours the frame; a recharts chart via esm.sh `?external=react,react-dom` draws.

## Slices

Each slice is one worker's branch, merged in order. Every slice ends with `pnpm --filter @mygitnotes/web exec tsc --noEmit` (or the local-server package's type check for slice 1), `pnpm lint`, and its anchor. A slice touching `packages/*` builds them first (`pnpm --filter "./packages/*" run build`).

### 1. The deployment switch

- **Files:** new `apps/local-server/src/mdx-components-setting.ts`; `app.ts` (start check, `/api/workspace`); `local-workspace.ts`; `packages/core/src/repository.ts` (`mdxComponents?: true`); `docs/deploy.md`, `docs/deploy.zh-TW.md` (the variable's row and the refusal).
- **Anchor:** `pnpm --filter "./packages/*" run build && pnpm exec vitest run apps/local-server/tests/mdx-components-setting.test.ts`
- **Depends on:** none. **Workspace:** isolated worktree `feat/mdx-switch`, parallel with slice 2.

### 2. Imports, blocks and the placeholder

- **Files:** new `apps/web/src/lib/mdx-components/imports.ts`, `blocks.ts`; `lib/markdown.ts` (placeholder, children, DOMPurify attributes); `lib/directives.ts` (`transformMdxComponents` leaves component blocks to the new path); `directives/mdx-components.css` (the chip with children).
- **Anchor:** `pnpm exec vitest run apps/web/src/lib/mdx-components apps/web/src/lib/markdown.test.ts apps/web/src/lib/directives.test.ts`
- **Depends on:** none. **Workspace:** isolated worktree `feat/mdx-blocks`, parallel with slice 1.

### 3. Compiler, runtime and frame

- **Files:** new `apps/web/src/lib/mdx-components/compile.ts`, `source.ts`, `frame.ts`, `availability.ts`; new `apps/web/src/mdx-frame/runtime.ts`; new `apps/web/pwa/mdx-frame-plugin.ts` and its registration in `vite.config.ts`; `apps/web/package.json` (`sucrase`, `es-module-lexer` at the lockfile's versions); `lib/use-workspace-sync.ts` (publishes the switch); i18n `en.ts`, `zh-TW.ts` (error texts).
- **Anchor:** `pnpm exec vitest run apps/web/src/lib/mdx-components apps/web/pwa/mdx-frame-plugin.test.ts && pnpm --filter @mygitnotes/web build`
- **Depends on:** slices 1 and 2 merged. **Workspace:** sequential.

### 4. Read surfaces

- **Files:** `components/NoteHtml.tsx` (`components` prop), new `lib/use-mdx-components.ts` (in-view mounting, error box, reload); `NoteEditorHost.tsx`, `SplitView.tsx`, `BookSection.tsx`, `BookChapter.tsx` pass `components`.
- **Anchor:** `pnpm exec vitest run apps/web/src/components/NoteHtml.test.tsx apps/web/src/components/CompilationLane.test.tsx apps/web/src/components/CompilationBook.test.tsx apps/web/src/components/board`
- **Depends on:** slice 3. **Workspace:** isolated worktree `feat/mdx-read`, parallel with slice 5.

### 5. Live editor

- **Files:** new `components/LiveMarkdownComponent.ts`; `live-markdown/decorations.ts` (component blocks collapsed like directives; import chip states); `live-markdown/widgets.ts` (`MdxImportWidget` state); `live-markdown/theme.ts`.
- **Anchor:** `pnpm exec vitest run apps/web/src/components/live-markdown`
- **Depends on:** slice 3. **Workspace:** isolated worktree `feat/mdx-editor`, parallel with slice 4.

### 6. Documentation and the browser check

- **Files:** `docs/CONTEXT.md` (自訂元件: the words, where files go, allowed imports, esm.sh `?external`, no `vh`, which surfaces run them), `README.md`, `README.zh-TW.md` (one feature line), new `examples/mdx-components/` (a `components/Chart.tsx` and a `.mdx` note using it; not in `examples/demo-workspace`, which Pro vendors and shows as chips), this spec's `Implemented` line; then the browser check above on the local app.
- **Anchor:** `pnpm format:check`, and the browser check's results in the report.
- **Depends on:** slices 4 and 5. **Workspace:** sequential.

### Rollout

community `core` release → knowledge-base-core sync and `MYGITNOTES_MDX_COMPONENTS=on` on the VPS → Pro submodule bump with no setting (its `createApp` would refuse one) → docs.moldplan pin, with the switch on only after its `.mdx` imports are checked. Installed locally first for the owner to check.

## Open questions

Each has a default the slices implement unless the owner answers otherwise.

1. **Where component files may live.** Default: anywhere inside the note's notebook, with `components/` at the notebook root as the convention; the read route is notebook-scoped (`/api/files/read`). The alternative, one `components/` for every notebook of a repository, needs a repository-scoped read route.
2. **Network from components.** Default: `connect-src https:`, so a component may fetch public data. The alternative, `connect-src 'none'`, allows URL imports only and stops tracking beacons, at the cost of every data-fetching component.
3. **Print and PDF.** Default: the chip with its children. The alternative snapshots each mounted frame (the component would have to draw to a canvas or serialise its DOM), which is a slice of its own.
4. **Local default.** Default: on in the local app without any setting. The alternative makes the local app opt in with `MYGITNOTES_MDX_COMPONENTS=on` as remote deployments do.

## Out of scope

- Pro, and any deployment where readers bring their own repositories.
- npm install, a bundler, or any registry but esm.sh; imports between component files; `.ts` helpers; CSS modules (a CSS import with bindings).
- Any field of a package.json but its three dependency maps; any other file outside the note's notebook.
- MDX `export` statements and `{expressions}` in body text; inline (mid-paragraph) components; components nested in a component's children.
- Frames in cards, boards, lanes, the overview rail, slides and print.
- Bundling component files into the zip export; a cache or proxy for URL imports.
- Workspace images inside a frame (relative and `/raw-assets` URLs are not sent the reader's session from an opaque origin).
