import { Lexer, Marked, type MarkedExtension } from 'marked';
import markedCjkFriendly from 'marked-cjk-friendly';
import DOMPurify from 'dompurify';
import { parseYouTubeUrl } from '@mygitnotes/core/compilation';
import { isOutlinePath } from '@mygitnotes/core/outline';
import { parseR2Reference, r2AssetUrl, r2PreviewType } from '@mygitnotes/core/r2-references';
import { newTabRel } from './same-origin.js';
import { headingSlug, resolveWorkspaceHref } from './workspace-links.js';
import { directiveBlockSpans, escapeHtml, importedComponentChip, type NoteLanguage, stringsFor, stripMdxImports, transformDirectives, transformMdxComponents } from './directives.js';
import { componentBlocks } from './mdx-components/blocks.js';
import { encodeOpenTag } from './mdx-components/placeholder.js';
import { type ComponentImportEntry, componentImports } from './mdx-components/imports.js';
import type { SlideRendering } from './slides/directives.js';
import { labelSlidePreview } from './slides/structure.js';
import { isMermaidInfo, MERMAID_BLOCK_SELECTOR } from './mermaid.js';
import { createMarkedMath, type MathOutput } from './math.js';
import { DEFAULT_YOUTUBE_LABELS, type YouTubeDisplayMode, type YouTubeLabels } from './youtube-embed.js';

// With `breaks`, marked's inline text rule stops before every `\n` that follows spaces by testing ` *\n` at each position
// of a run of spaces, which reads to the end of the run each time: a line of n spaces costs n² steps, seconds for a
// pasted block of 100k. The test is redundant inside the rule: the non-space character before a run already ends the
// text there (`[^ ](?= *\n)`), and so does the check at the start of the match. Dropping it matches the same text.
const BREAKS_TEXT_RULE = Lexer.rules.inline.breaks.text;
const LINEAR_BREAKS_TEXT_RULE = new RegExp(BREAKS_TEXT_RULE.source.replace('\\b_| *\\n', '\\b_'));
const linearBreaksText: MarkedExtension = LINEAR_BREAKS_TEXT_RULE.source === BREAKS_TEXT_RULE.source ? {} : {
  tokenizer: {
    inlineText(src) {
      if (!this.options.gfm || !this.options.breaks) return false;
      const cap = LINEAR_BREAKS_TEXT_RULE.exec(src);
      return cap ? { type: 'text', raw: cap[0], text: cap[0], escaped: this.lexer.state.inRawBlock } : false;
    },
  },
};

// CommonMark cannot close emphasis when a full-width punctuation mark sits before the delimiter and
// a CJK character after it, so `**二口女（ふたくちおんな）**意象` renders as literal asterisks.
function newMarked(math: MarkedExtension): Marked {
  const marked = new Marked(markedCjkFriendly(), linearBreaksText, math);
  // A mermaid fence renders to a placeholder holding its source as text; sanitized HTML cannot carry the SVG, so each
  // surface draws the diagram once the HTML is mounted (see hydrateMermaid). The source stays in the <pre> because
  // DOMPurify drops an attribute value containing `-->`, which every flowchart edge does.
  marked.use({ renderer: { code: ({ text, lang }) => isMermaidInfo(lang ?? '') ? `<div class="note-mermaid"><pre>${escapeHtml(text)}</pre></div>\n` : false } });
  return marked;
}

const md = newMarked(createMarkedMath('html'));

export const DOMPURIFY_DIRECTIVE_CONFIG = { ADD_TAGS: ['iframe', 'details', 'summary', 'aside', 'section', 'article', 'header', 'footer', 'figure', 'figcaption', 'abbr', 'svg', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'ellipse', 'cite'], ADD_ATTR: ['allow', 'allowfullscreen', 'loading', 'data-video-id', 'data-start', 'data-youtube-mode', 'data-youtube-mode-option', 'data-youtube-session', 'data-youtube-source-url', 'data-youtube-copy', 'data-copy-label', 'data-copied-label', 'data-copy-failed-label', 'controls', 'preload', 'data-type', 'data-variant', 'data-stat', 'data-cols', 'data-col-span', 'data-direction', 'data-arrow', 'data-icon', 'data-qrcode', 'data-size', 'data-ct-background', 'data-ct-credit', 'data-video', 'data-end', 'data-youtube', 'decoding', 'data-component-name', 'data-mdx-name', 'data-mdx-file', 'data-mdx-export', 'data-mdx-tag', 'data-mdx-error', 'data-lucide', 'data-slide-index', 'data-vertical', 'data-label', 'data-card-type', 'open', 'aria-label', 'aria-hidden', 'style', 'viewBox', 'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin'] };

/** Where a chat reply's links resolve from: the folder Pi runs in, repository-relative and on disk. */
export interface ChatLinkBase {
  /** Repository-relative folder Pi runs in; relative links resolve from it. */
  folder: string;
  /** The repository's absolute folder on disk, so a link Pi writes as an absolute path still reaches the note. */
  repositoryRoot: string;
}

/** A reply link as a workspace href: an absolute file path inside the repository becomes repository-rooted. */
function chatHref(href: string, base: ChatLinkBase): string | null {
  if (!href.startsWith('/')) return href;
  return href.startsWith(`${base.repositoryRoot}/`) ? href.slice(base.repositoryRoot.length) : null;
}

/**
 * Pages a reply could be read on, at a host no URL in it can name: a source resolved against one that lands elsewhere
 * names a host of its own. Both schemes, since `https:host` is a path on an https page but a host on an http one.
 */
const WORKSPACE_PROBES = ['https://workspace.invalid/folder/', 'http://workspace.invalid/folder/'];
/** Whether `source` loads from another host, parsed as the browser would (`//host`, `/\host`, `https:host` and any scheme with a host count); `@/`, repository-rooted and relative paths stay in the workspace, and a source with no host at all (`data:`, `r2:`) counts as elsewhere, so it shows as a link. */
function loadsFromElsewhere(source: string): boolean {
  return WORKSPACE_PROBES.some(probe => {
    try {
      return new URL(source, probe).host !== 'workspace.invalid';
    } catch {
      return false;
    }
  });
}
/** Attributes that only name or describe, which nothing reads as CSS; math keeps its TeX source, backslashes and all, in `aria-label`. `src` is a URL, checked on its own below. */
const TEXT_ATTRIBUTE = /^(?:alt|title|aria-[\w-]+)$/;
/** Attributes that load a resource on their own, beside `src`; a reply needs none of them. */
const LOADING_ATTRIBUTES = ['srcset', 'poster', 'background', 'data', 'lowsrc', 'dynsrc', 'formaction', 'ping'];

/**
 * A reply can quote any note an injected instruction told the agent to read, so nothing in it may load from another
 * host without a click: such a load sends whatever its URL carries. An image from elsewhere becomes a link to it (its
 * alt text and address), other media from elsewhere go, and so do the attributes and styles that load by themselves,
 * the PDF figures, which load their `href`, and the mermaid diagrams, which load the images they name. Workspace
 * images stay. `<style>` never gets here: the sanitizer drops it.
 */
function keepLoadsInWorkspace(document: Document) {
  for (const element of document.body.querySelectorAll('*')) {
    for (const name of LOADING_ATTRIBUTES) element.removeAttribute(name);
    if (/url|image|@import|\\/i.test(element.getAttribute('style') ?? '')) element.removeAttribute('style');
    if (element.tagName !== 'A') {
      for (const name of ['href', 'xlink:href']) if (loadsFromElsewhere(element.getAttribute(name) ?? '')) element.removeAttribute(name);
      // SVG reads `fill`, `mask`, `filter`, `clip-path` and the like as CSS, where `url(` and `image-set(` load and an escape can spell either.
      for (const { name, value } of Array.from(element.attributes)) if (!TEXT_ATTRIBUTE.test(name) && name !== 'src' && /url|image|\\/i.test(value)) element.removeAttribute(name);
    }
    if (element.matches('figure.ann-pdf')) element.classList.remove('ann-pdf');
    // Mermaid loads the images a diagram names while it draws it, before anything could clean its SVG, so a reply's
    // diagram stays its source, as a code block.
    if (element.matches(MERMAID_BLOCK_SELECTOR)) {
      const code = document.createElement('code');
      code.className = 'language-mermaid';
      code.textContent = element.textContent;
      const block = document.createElement('pre');
      block.append(code);
      element.replaceWith(block);
      continue;
    }
    const source = element.getAttribute('src');
    if (source === null || !loadsFromElsewhere(source)) continue;
    if (element.tagName !== 'IMG') {
      element.remove();
      continue;
    }
    const alt = element.getAttribute('alt')?.trim();
    const link = document.createElement('a');
    link.href = source;
    link.className = 'chat-external-image';
    link.textContent = alt ? `${alt} (${source})` : source;
    element.replaceWith(link);
  }
}

const PLACING = ['position', 'z-index', 'transform', 'translate', 'scale', 'rotate', 'offset'];

/**
 * Takes the styles out of a reply that would move an element out of its place, over what the app or a block of Pi's shows. The reply's
 * surface also clips it to its own box (see `NoteHtml`), since a class of the app's that a reply names, or a margin, moves it too.
 * A popover, drawn over everything, is left out before this. A background without a text colour of its own goes as well: the theme's text may not be readable on it.
 */
function keepInPlace(document: Document) {
  for (const { style } of document.body.querySelectorAll<HTMLElement>('[style]')) {
    for (const name of PLACING) style.removeProperty(name);
    if (!style.color) { for (const name of [...style].filter(name => name.startsWith('background'))) style.removeProperty(name); }
  }
}

/**
 * HTML for a chat reply, in the notes' Markdown dialect (CJK emphasis, math; a mermaid diagram stays its source). Links are workspace
 * links, so the surrounding WorkspaceLinks opens a note in the app and a web page in a new tab; without a
 * `base` only web links stay. Nothing in it loads from another host until it is clicked.
 */
export function renderChatMarkdown(text: string, base?: ChatLinkBase, { deferImages = false }: { /** Leaves a workspace image's source in `data-image` for a caller that reads the file itself, as for a document whose images only the bridge can reach. */ deferImages?: boolean; } = {}): string {
  const parsed = new DOMParser().parseFromString(DOMPurify.sanitize(md.parse(text, { gfm: true }) as string, { FORBID_TAGS: ['style'], FORBID_ATTR: ['popover', 'popovertarget', 'popovertargetaction'] }), 'text/html');
  keepLoadsInWorkspace(parsed);
  for (const image of deferImages ? parsed.querySelectorAll('img[src]') : []) {
    image.setAttribute('data-image', image.getAttribute('src')!);
    image.removeAttribute('src');
  }
  keepInPlace(parsed);
  const origin = typeof window !== 'undefined' ? window.location.origin : undefined;
  // A file standing in the folder, since relative hrefs resolve from their source file's folder.
  const sourcePath = base ? `${base.folder}/.pi-agent` : '';
  for (const link of parsed.querySelectorAll('a')) {
    const original = link.getAttribute('href') || '';
    const href = base ? chatHref(original, base) : /^https?:\/\//i.test(original) ? original : null;
    const target = href ? resolveWorkspaceHref(href, sourcePath, undefined, origin) : null;
    if (!href || !target || !base && target.kind !== 'external') {
      link.removeAttribute('href');
      continue;
    }
    link.setAttribute('href', href);
    link.dataset.workspaceLink = href;
    link.dataset.sourcePath = sourcePath;
    link.rel = 'noopener noreferrer';
    if (target.kind === 'external') link.target = '_blank';
  }
  for (const table of parsed.querySelectorAll('table')) {
    const scroller = parsed.createElement('div');
    scroller.className = 'markdown-table-scroll';
    table.replaceWith(scroller);
    scroller.append(table);
  }
  return parsed.body.innerHTML;
}

export { loadLucideIcons } from './icons/lucide-registry.js';

/** What a note is rendered with: the HTML parser and the DOMPurify instance of the window it runs in. */
export interface NoteRendererOptions {
  /** `new DOMParser()` of a browser window, or of a jsdom window on a server. */
  parser: DOMParser;
  /** DOMPurify bound to that same window. */
  purify: Pick<typeof DOMPurify, 'sanitize'>;
  /** Links to this origin resolve as workspace links; defaults to the browser's own. */
  origin?: string;
  /** `mathml` draws formulas without inline style, for a page that may carry none; the default is the app's HTML output. */
  mathOutput?: MathOutput;
  /** The language of the labels a note's directives write (annotation and handout labels); the browser's `renderNote` follows the page, a server defaults to English. */
  language?: NoteLanguage;
}

/** What a note is, beyond its text, that changes how it is drawn. */
export interface NoteRenderOptions {
  /** The note's frontmatter `lang` tag, for language-specific figure labels. */
  noteLang?: string;
  /**
   * Set for a `type: slide` note, which contour-deck reads by its headings: a `---` is a block, a `##` a slide and a `###` a page.
   * `preview` draws its slide directives as a reader sees them (labelled notes, numbered steps, an error box for a directive contour-deck
   * refuses) and labels its blocks, slides and pages; `deck` writes them as the markers contour-deck builds a deck from, and throws a
   * `SlideDeckError` for such a directive. Without it a note keeps the general rendering.
   */
  slides?: SlideRendering;
  /**
   * Marks each top-level block of the rendered note with `data-source-line`, the 1-based line of `content` it starts on, for split
   * view's scroll sync. A list, table, code block or directive block is one block; nothing inside a directive block is marked.
   */
  sourceLines?: boolean;
}

/** The attribute of the empty element a marked source puts before each block; rendering moves its line onto the block. */
const SOURCE_MARKER = 'data-source-marker';

/**
 * `content` with an empty `<div>` before each top-level block, carrying the line the block starts on, and the line of `content`
 * each line of the result stands for. The blocks are marked's top-level tokens, minus those inside a directive block, plus each
 * directive block written at the start of a line; a marker and the blank line after it are an HTML block of their own, which
 * may interrupt a paragraph, so the text around them reads as before.
 */
function markSourceLines(content: string, marked: Marked, slides: boolean, components: ReadonlyMap<string, ComponentImportEntry>): { text: string; lineOf: (index: number) => number; } {
  const lines = content.split('\n');
  const lineAt = (offset: number) => content.slice(0, offset).split('\n').length - 1;
  const blocks = componentBlocks(content, components.keys()).map(block => ({ start: lineAt(block.from), end: lineAt(block.to) }));
  const spans = [...directiveBlockSpans(content, slides), ...blocks];
  const inside = new Set<number>();
  const starts = new Set<number>();
  for (const { start, end } of spans) {
    for (let line = start + 1; line <= end; line++) inside.add(line);
    if (/^:{3,}/.test(lines[start])) starts.add(start);
  }
  // A component block is a block of its own, and so is the text right after it, which Markdown would read as part of its HTML.
  for (const { start, end } of blocks) {
    if (!inside.has(start)) starts.add(start);
    if (!inside.has(end + 1) && lines[end + 1]?.trim()) starts.add(end + 1);
  }
  let line = 0;
  for (const token of marked.lexer(content, { gfm: true, breaks: true })) {
    if (token.type !== 'space' && token.type !== 'def' && !inside.has(line)) starts.add(line);
    line += token.raw.split('\n').length - 1;
  }
  const text: string[] = [], origin: number[] = [];
  lines.forEach((source, index) => {
    if (starts.has(index) && source.trim()) {
      text.push(`<div ${SOURCE_MARKER} data-source-line="${index + 1}"></div>`, '');
      origin.push(index, index);
    }
    text.push(source);
    origin.push(index);
  });
  return { text: text.join('\n'), lineOf: index => (origin[index] ?? index) + 1 };
}

/** Moves each marker's line onto the block after it and takes the marker out. */
function placeSourceLines(body: HTMLElement) {
  for (const marker of body.querySelectorAll(`[${SOURCE_MARKER}]`)) {
    const next = marker.nextElementSibling;
    if (next && !next.hasAttribute(SOURCE_MARKER) && !next.hasAttribute('data-source-line')) next.setAttribute('data-source-line', marker.getAttribute('data-source-line')!);
    marker.remove();
  }
}

interface RenderContext {
  marked: Marked;
  parser: DOMParser;
  purify: Pick<typeof DOMPurify, 'sanitize'>;
  origin: string | undefined;
  language?: NoteLanguage;
}

/**
 * The notes' Markdown pipeline (marked, the MyGitNotes directives, KaTeX) bound to a window, so a server can render the
 * same HTML the app does under a jsdom window. The app uses {@link renderNote}.
 */
export function createNoteRenderer({ parser, purify, origin, mathOutput = 'html', language = 'en' }: NoteRendererOptions) {
  const marked = mathOutput === 'html' ? md : newMarked(createMarkedMath(mathOutput));
  return {
    /** `notebookId` names the note's notebook, so an asset URL reaches the right repository when notebook roots repeat across repositories. */
    renderNote: (content: string, notePath: string, tableLabel?: string, youtubeLabels?: YouTubeLabels, notebookId?: string, options?: NoteRenderOptions): string => renderNoteIn({ marked, parser, purify, origin, language }, content, notePath, tableLabel, youtubeLabels, notebookId, options),
  };
}

/** `notebookId` names the note's notebook, so an asset URL reaches the right repository when notebook roots repeat across repositories. */
export function renderNote(content: string, notePath: string, tableLabel?: string, youtubeLabels?: YouTubeLabels, notebookId?: string, options?: NoteRenderOptions): string {
  return renderNoteIn({ marked: md, parser: new DOMParser(), purify: DOMPurify, origin: typeof window !== 'undefined' ? window.location.origin : undefined }, content, notePath, tableLabel, youtubeLabels, notebookId, options);
}

const NO_COMPONENTS: ReadonlyMap<string, ComponentImportEntry> = new Map();

/** The components a `.mdx` note imports, by the name its JSX uses; a lower-case name is an HTML element in JSX, so it names none. */
function noteComponents(content: string, notePath: string): ReadonlyMap<string, ComponentImportEntry> {
  const components = new Map<string, ComponentImportEntry>();
  for (const entry of componentImports(content, notePath)) if (/^[A-Z]/.test(entry.local) && !components.has(entry.local)) components.set(entry.local, entry);
  return components.size ? components : NO_COMPONENTS;
}

/** `text` with the indent its non-blank lines share removed, and the line breaks that open and close it, so children read as Markdown. */
function childrenMarkdown(text: string): string {
  const lines = text.replace(/^[ \t]*\r?\n/, '').replace(/\r?\n[ \t]*$/, '').split('\n');
  const indent = Math.min(...lines.filter(line => line.trim()).map(line => /^[ \t]*/.exec(line)![0].length));
  return Number.isFinite(indent) && indent > 0 ? lines.map(line => line.slice(Math.min(indent, /^[ \t]*/.exec(line)![0].length))).join('\n') : lines.join('\n');
}

/**
 * `source` with each component block replaced by an empty slot on the block's first line, padded so the lines after it keep their
 * numbers, and `fill`, which puts each block's HTML into the slot of the rendered Markdown. A slot is an HTML block of its own, so
 * Markdown leaves it as written: a `<pre>` one, which ends on the line of its close tag, so text on the next line is a paragraph of its
 * own and no line is added. `inert` blocks, those inside a component's children, are the chip and the children only: nothing
 * runs them. `renderChildren` renders the children with the note's pipeline.
 */
function placeComponentBlocks(source: string, components: ReadonlyMap<string, ComponentImportEntry>, renderChildren: (markdown: string) => string, inert: boolean): { text: string; fill: (html: string) => string; } {
  const blocks = componentBlocks(source, components.keys());
  if (blocks.length === 0) return { text: source, fill: html => html };
  let salt = 0;
  while (source.includes(`mdx-slot-${salt}-`)) salt++;
  const slot = (index: number) => `<pre data-mdx-slot="mdx-slot-${salt}-${index}"></pre>`;
  const html: string[] = [];
  let text = '', at = 0;
  blocks.forEach((block, index) => {
    const entry = components.get(block.name)!;
    const chip = importedComponentChip(block.name, block.openTag.slice(block.name.length + 1).replace(/\/?>$/, ''));
    const children = block.children === null ? '' : `<div class="mdx-component-children">${renderChildren(childrenMarkdown(block.children))}</div>`;
    if (inert) html.push(`<div class="mdx-component-inert">${chip}${children}</div>`);
    else {
      const target = 'file' in entry ? ` data-mdx-file="${escapeHtml(entry.file)}"` : '';
      const error = 'error' in entry ? ` data-mdx-error="${escapeHtml(entry.error)}"` : '';
      html.push(`<div class="mdx-component" data-mdx-name="${escapeHtml(block.name)}"${target} data-mdx-export="${escapeHtml(entry.exported)}"${error} data-mdx-tag="${encodeOpenTag(block.openTag)}">${chip}${children}</div>`);
    }
    const lines = source.slice(block.from, block.to).split('\n').length;
    text += source.slice(at, block.from) + slot(index) + '\n'.repeat(lines - 1);
    at = block.to;
  });
  text += source.slice(at);
  const filled = new RegExp(`<pre data-mdx-slot="mdx-slot-${salt}-(\\d+)"></pre>`, 'g');
  return { text, fill: rendered => rendered.replace(filled, (_, index: string) => html[Number(index)]) };
}

function renderNoteIn({ marked, parser, purify, origin, language }: RenderContext, content: string, notePath: string, tableLabel = 'Horizontally scrollable table (Alt + wheel)', youtubeLabels: YouTubeLabels = DEFAULT_YOUTUBE_LABELS, notebookId?: string, { slides, sourceLines, noteLang }: NoteRenderOptions = {}): string {
  const isMdx = /\.mdx$/i.test(notePath);
  const components = isMdx ? noteComponents(content, notePath) : NO_COMPONENTS;
  const imported = new Set(components.keys());
  let preprocessed = content;
  let lineOf = (index: number) => index + 1;
  // Lines are counted as the source editor shows them, where a CR or CRLF ends a line as LF does.
  if (sourceLines) ({ text: preprocessed, lineOf } = markSourceLines(content.replace(/\r\n?/g, '\n'), marked, Boolean(slides), components));
  if (isMdx) {
    preprocessed = stripMdxImports(preprocessed);
  }

  const renderMarkdown = (source: string) => marked.parse(source, { gfm: true, breaks: true }) as string;
  const renderInline = (source: string) => marked.parseInline(source, { gfm: true, breaks: true }) as string;
  const balance = (html: string) => parser.parseFromString(html, 'text/html').body.innerHTML;
  // A component's children are Markdown of the note, drawn by the same pipeline; a component block inside them is not run there.
  const renderChildren = (source: string): string => {
    const placed = placeComponentBlocks(source, components, renderChildren, true);
    const transformed = transformMdxComponents(transformDirectives(placed.text, renderMarkdown, renderInline, language, balance, undefined, noteLang), language, imported);
    return placed.fill(renderMarkdown(transformed));
  };
  const placed = components.size ? placeComponentBlocks(preprocessed, components, renderChildren, false) : undefined;
  if (placed) preprocessed = placed.text;

  preprocessed = transformDirectives(preprocessed, renderMarkdown, renderInline, language, balance, slides && { rendering: slides, lineOf }, noteLang);

  if (isMdx || /<(?:YouTubeEmbed|YouTube|ProtectedContent|Card|Tag|Badge|[A-Z][a-zA-Z0-9_-]*)\b/.test(preprocessed)) {
    preprocessed = transformMdxComponents(preprocessed, language, imported);
  }

  let rawHtml = renderMarkdown(preprocessed);
  if (placed) rawHtml = placed.fill(rawHtml);
  // Only a note with an annotation figure pays for the figure checks below.
  const annotated = rawHtml.includes('ann-figure');
  // So do the checks of a slide's `::background`.
  const backdrop = rawHtml.includes('data-ct-background') || rawHtml.includes('slide-background');
  const parsed = parser.parseFromString(purify.sanitize(rawHtml, DOMPURIFY_DIRECTIVE_CONFIG), 'text/html');
  for (const table of parsed.querySelectorAll('table')) {
    // An infographic's data table is part of its figure.
    if (table.closest('.ig-figure')) continue;
    const scroller = parsed.createElement('div');
    scroller.className = 'markdown-table-scroll';
    scroller.tabIndex = 0;
    scroller.setAttribute('role', 'region');
    scroller.setAttribute('aria-label', tableLabel);
    table.replaceWith(scroller);
    scroller.append(table);
  }
  for (const image of parsed.querySelectorAll('img')) {
    const src = image.getAttribute('src') || '';
    const r2Key = parseR2Reference(src);
    // The image of an annotation figure keeps its place under the overlay and is no link: a click on it annotates.
    if (annotated && image.closest('.ann-stage')) {
      const url = annotationMediaUrl(src, notePath, notebookId);
      if (url !== undefined) image.setAttribute('src', url);
      else dropStageImage(image);
      continue;
    }
    // The still of a slide's `::background` is the page's backdrop, not a picture to open: it is resolved like a figure's image and is no link.
    if (backdrop && image.closest('[data-ct-background], .slide-background')) {
      const url = annotationMediaUrl(src, notePath, notebookId);
      if (url !== undefined) image.setAttribute('src', url);
      else image.remove();
      continue;
    }
    if (r2Key !== null) {
      image.replaceWith(r2Preview(parsed, r2Key, notePath, image.getAttribute('alt') || ''));
      continue;
    }
    const target = resolveWorkspaceHref(src, notePath);
    if (target && target.kind !== 'external') {
      image.dataset.workspaceLink = src;
      image.dataset.sourcePath = notePath;
      image.tabIndex = 0;
      image.setAttribute('role', 'button');
    }
    if (target?.kind === 'path') image.setAttribute('src', `/raw-assets/${target.path.split('/').map(encodeURIComponent).join('/')}${notebookId ? `?notebook=${encodeURIComponent(notebookId)}` : ''}`);
    else if (!target && !/^data:image\//i.test(src)) image.remove();
  }
  // A background video is a file of the notebook or an address, loaded by the deck's core on the stage; one that is neither is left out.
  for (const background of backdrop ? parsed.querySelectorAll<HTMLElement>('[data-ct-background][data-video]') : []) {
    const url = annotationMediaUrl(background.dataset.video ?? '', notePath, notebookId);
    if (url !== undefined) background.dataset.video = url;
    else background.removeAttribute('data-video');
  }
  for (const heading of parsed.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6')) heading.dataset.headingSlug = headingSlug(heading.textContent || '');
  for (const p of parsed.querySelectorAll('p')) {
    if (p.children.length === 1 && p.children[0].tagName.toLowerCase() === 'a') {
      const anchor = p.children[0] as HTMLAnchorElement;
      const href = anchor.getAttribute('href') || '';
      const video = isOutlinePath(notePath) ? null : parseYouTubeUrl(href);
      if (video && (p.textContent || '').trim() === (anchor.textContent || '').trim()) {
        const embed = parsed.createElement('div');
        embed.className = 'note-youtube-embed';
        embed.dataset.videoId = video.videoId;
        embed.dataset.start = String(video.start);
        embed.dataset.youtubeSourceUrl = href;
        p.replaceWith(embed);
      }
    }
  }
  const youtubeEmbeds = [...parsed.querySelectorAll<HTMLElement>('div')].filter(element => element.className.split(/\s+/).includes('note-youtube-embed'));
  for (const [index, embed] of youtubeEmbeds.entries()) {
    embed.dataset.youtubeSession = `${notePath}:${index}:${embed.dataset.videoId}:${embed.dataset.start}`;
    embed.dataset.youtubeMode = 'thumbnail';
    const toolbar = parsed.createElement('div');
    toolbar.className = 'note-youtube-mode-control';
    toolbar.setAttribute('role', 'group');
    toolbar.setAttribute('aria-label', youtubeLabels.modes);
    for (const [mode, label] of [['thumbnail', youtubeLabels.thumbnail], ['medium', youtubeLabels.medium], ['theater', youtubeLabels.theater]] as [YouTubeDisplayMode, string][]) {
      const control = parsed.createElement('button');
      control.setAttribute('type', 'button');
      control.dataset.youtubeModeOption = mode;
      control.textContent = label;
      control.setAttribute('data-t1-label', label);
      control.setAttribute('aria-label', label);
      control.setAttribute('aria-pressed', String(mode === 'thumbnail'));
      toolbar.append(control);
    }
    const copy = parsed.createElement('button');
    copy.setAttribute('type', 'button');
    copy.className = 'note-youtube-copy';
    copy.dataset.youtubeCopy = '';
    copy.dataset.copyLabel = youtubeLabels.copy;
    copy.dataset.copiedLabel = youtubeLabels.copied;
    copy.dataset.copyFailedLabel = youtubeLabels.copyFailed;
    copy.setAttribute('aria-label', youtubeLabels.copy);
    copy.setAttribute('data-t1-label', youtubeLabels.copy);
    copy.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>';
    toolbar.append(copy);
    const poster = parsed.createElement('button');
    poster.setAttribute('type', 'button');
    poster.className = 'note-youtube-poster';
    poster.setAttribute('aria-label', youtubeLabels.play);
    poster.dataset.youtubePlayerLabel = youtubeLabels.player;
    const image = parsed.createElement('img');
    image.setAttribute('src', `https://img.youtube.com/vi/${encodeURIComponent(embed.dataset.videoId || '')}/hqdefault.jpg`);
    image.setAttribute('alt', '');
    image.setAttribute('loading', 'lazy');
    const play = parsed.createElement('span');
    play.className = 'note-youtube-play-btn';
    play.setAttribute('aria-hidden', 'true');
    play.innerHTML = '<svg width="48" height="48" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"></path></svg>';
    poster.append(image);
    poster.append(play);
    embed.append(toolbar);
    embed.append(poster);
  }
  for (const link of parsed.querySelectorAll('a')) {
    // A marker or number of an annotation figure only jumps within the figure; the page-level listener handles the click.
    if (annotated && (link.matches('a.ann-marker, a.ann-ref, a.ann-page-ref'))) continue;
    // A PDF figure's link is the address the page viewer loads: resolved like its image would be, and no workspace link.
    if (annotated && link.matches('.ann-pdf a.ann-open')) {
      const url = annotationMediaUrl(link.getAttribute('href') || '', notePath, notebookId);
      if (url === undefined) link.removeAttribute('href');
      else {
        link.setAttribute('href', url);
        link.setAttribute('target', '_blank');
        link.setAttribute('rel', newTabRel(url));
      }
      continue;
    }
    const href = link.getAttribute('href') || '';
    if (href.startsWith('/r2-assets/')) continue;
    const r2Key = parseR2Reference(href);
    if (r2Key !== null) {
      const r2Url = r2AssetUrl(r2Key, notePath);
      link.setAttribute('href', r2Url);
      link.setAttribute('target', '_blank');
      link.setAttribute('rel', newTabRel(r2Url));
      continue;
    }
    const target = resolveWorkspaceHref(href, notePath, undefined, origin);
    if (!target) {
      link.removeAttribute('href');
      continue;
    }
    link.dataset.workspaceLink = href;
    link.dataset.sourcePath = notePath;
    link.setAttribute('rel', 'noopener noreferrer');
    if (target.kind === 'external') link.setAttribute('target', '_blank');
  }
  if (sourceLines) placeSourceLines(parsed.body);
  if (slides === 'preview') labelSlidePreview(parsed.body, stringsFor(language));
  return purify.sanitize(parsed.body.innerHTML, DOMPURIFY_DIRECTIVE_CONFIG);
}

/**
 * The address an annotation figure loads its image or PDF from, resolved like any note asset but without the link behaviour;
 * undefined when the source is not allowed. The image stage and the PDF viewer both read it, so the two cannot drift.
 */
export function annotationMediaUrl(src: string, notePath: string, notebookId: string | undefined): string | undefined {
  const r2Key = parseR2Reference(src);
  if (r2Key !== null) return r2AssetUrl(r2Key, notePath);
  const target = resolveWorkspaceHref(src, notePath);
  if (target?.kind === 'path') return `/raw-assets/${target.path.split('/').map(encodeURIComponent).join('/')}${notebookId ? `?notebook=${encodeURIComponent(notebookId)}` : ''}`;
  if (!target && !/^data:image\//i.test(src)) return undefined;
  return src;
}

function dropStageImage(image: Element): void {
  // Without its image the stage has nothing to lay the markers over.
  image.closest('.ann-stage')?.querySelector('.ann-overlay')?.remove();
  image.remove();
}

function r2Preview(doc: Document, key: string, notePath: string, label: string): HTMLElement {
  const url = r2AssetUrl(key, notePath);
  const { kind } = r2PreviewType(key);
  const name = label || key.split('/').pop() || key;
  const figure = doc.createElement('figure');
  figure.className = `note-r2-asset note-r2-${kind}`;
  if (kind === 'file') {
    const link = doc.createElement('a');
    link.className = 'note-r2-file-link';
    link.setAttribute('href', url);
    link.setAttribute('target', '_blank');
    link.setAttribute('rel', newTabRel(url));
    const icon = doc.createElement('span');
    icon.className = 'note-r2-file-icon';
    icon.textContent = '📎';
    const text = doc.createElement('span');
    text.className = 'note-r2-file-name';
    text.textContent = name;
    const badge = doc.createElement('span');
    badge.className = 'note-r2-file-badge';
    badge.textContent = 'R2';
    link.append(icon);
    link.append(text);
    link.append(badge);
    figure.append(link);
    return figure;
  }
  const media = doc.createElement(kind === 'pdf' ? 'iframe' : kind === 'image' ? 'img' : kind);
  media.setAttribute('src', url);
  if (kind === 'pdf') {
    media.setAttribute('title', name);
    media.setAttribute('loading', 'lazy');
  } else if (kind === 'image') {
    media.setAttribute('alt', label);
    media.setAttribute('loading', 'lazy');
  } else {
    media.setAttribute('controls', '');
    media.setAttribute('preload', 'metadata');
  }
  const caption = doc.createElement('figcaption');
  const open = doc.createElement('a');
  open.setAttribute('href', url);
  open.setAttribute('target', '_blank');
  open.setAttribute('rel', newTabRel(url));
  open.textContent = name;
  const extIcon = doc.createElement('span');
  extIcon.className = 'note-r2-ext-icon';
  extIcon.textContent = ' ↗';
  open.append(extIcon);
  caption.append(open);
  figure.append(media);
  figure.append(caption);
  return figure;
}
