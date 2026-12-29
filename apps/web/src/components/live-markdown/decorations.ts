import { Decoration, type DecorationSet } from '@codemirror/view';
import type { EditorState, Range } from '@codemirror/state';
import { syntaxTree } from '@codemirror/language';
import { marked } from 'marked';
import { findDirectiveBlocks } from '../../lib/directive-editing.js';
import { headingSlug, resolveWorkspaceHref } from '../../lib/workspace-links.js';
import { parseYouTubeUrl } from '@mygitnotes/core/compilation';
import { isOutlinePath } from '@mygitnotes/core/outline';
import { DONE_EMOJI, DUE_EMOJI, findToken, isTaskLine, START_EMOJI, TIMESTAMP_EMOJI } from '../../lib/task-tokens.js';
import type { I18nContextValue } from '../../lib/i18n/index.js';
import { LiveMarkdownDirective } from '../LiveMarkdownDirective.js';
import { LiveMarkdownInfographic } from '../LiveMarkdownInfographic.js';
import { LiveMarkdownArgumentMap } from '../LiveMarkdownArgumentMap.js';
import { LiveMarkdownAnnotate } from '../LiveMarkdownAnnotate.js';
import { isAnnotateName } from '../../lib/annotations/parse.js';
import { isArgumentMapName } from '../../lib/argument-maps/parse.js';
import { isInfographicKind } from '../../lib/infographics/model.js';
import { LiveMarkdownTable, tableUIState } from '../LiveMarkdownTable.js';
import { findMath, mathTailLength } from '../../lib/math.js';
import { type AnnotateOffer, BulletMarker, DateAdder, ExternalLink, MathFormula, MdxImportWidget, MermaidDiagram, PageBreak, PageFooter, RenderedMarkdown, TaskCheckbox, TokenChip, TokenEditor, YouTubeWidget } from './widgets.js';
import { chipEditState } from './chip-editing.js';
import { findCitations, formatCitation } from '@mygitnotes/core/citations';
import { CitationChip, citationLibrary } from './citations.js';
import { mermaidFenceAt } from './mermaid-fence.js';
import { editorSlideStructure, slideNote } from './slide-structure.js';
import { SlideDirectiveChip, SlideDirectiveLine } from './slide-widgets.js';
import { drawsNothingOutsideDeck } from '../../lib/slides/directives.js';
import { blockLabelText, headingLabelText, type SlideLabelWording } from '../../lib/slides/structure.js';
import { addInlineIcons } from './inline-icons.js';
import { addInlineQrCodes, leafQrCode, QrCodeWidget } from './qrcode-widgets.js';
import { bookPageWidget } from './book-page-widgets.js';
import { directiveHeadings, leafBookPage } from '../../lib/directives.js';
import { LiveMarkdownComponent, noteComponentImports } from '../LiveMarkdownComponent.js';
import { componentBlocks } from '../../lib/mdx-components/blocks.js';
import { componentImports } from '../../lib/mdx-components/imports.js';

/** Inline/reference destinations interpret character references once; bare/autolinks do not. */
function decodeDestinationEntities(href: string): string {
  return href.replace(/&(?:#[xX][\da-fA-F]{1,6}|#\d{1,7}|[a-zA-Z][a-zA-Z0-9]{1,31});/g, entity => {
    // Only a single character reference reaches this inert element, never source HTML.
    return new DOMParser().parseFromString(entity, 'text/html').body.textContent ?? entity;
  });
}

export function liveDecorations(state: EditorState, focused: boolean, notePath: string, linkLabel: string, tableLabel: string, pageLabel: string, youtubeOwner: string, t: I18nContextValue['t'], notebookId?: string, continuous = false, bodyFrom = 0, noteLang?: string): DecorationSet {
  const marks: Range<Decoration>[] = [];
  const mermaidRanges: { from: number; to: number; }[] = [];
  // Source the math scan must not read: code keeps its dollars, and tables and directives render their own math.
  const nonMath: { from: number; to: number; }[] = [];
  let pageNumber = 1;
  const references = marked.lexer(state.doc.toString()).links;
  const active = (from: number, to: number) => focused && !state.readOnly && state.selection.ranges.some(range => state.doc.lineAt(range.from).from <= to && state.doc.lineAt(range.to).to >= from);
  const hide = (from: number, to: number) => {
    if (from < to) marks.push(Decoration.replace({}).range(from, to));
  };
  const link = (from: number, to: number, href: string) => {
    const target = resolveWorkspaceHref(href, notePath);
    if (!target) return;
    marks.push(Decoration.mark({ attributes: { 'data-workspace-link': href, 'data-source-path': notePath, role: 'link', tabindex: '0', title: linkLabel } }).range(from, to));
    marks.push(Decoration.widget({ widget: new ExternalLink(href, linkLabel, notePath, target.kind !== 'external'), side: 1 }).range(to));
  };
  const docText = state.doc.toString();
  // A slide note's `---` are blocks, its `##` and `###` slides and pages, and its slide directives draw as a deck reads them.
  const slides = state.facet(slideNote);
  const directiveBlocks = findDirectiveBlocks(docText, slides);
  // A component block of a `.mdx` note draws as its component while the caret is outside its lines; one inside a directive is the directive's.
  const isMdx = /\.mdx$/i.test(notePath);
  const noteComponents = isMdx ? noteComponentImports(docText, notePath) : undefined;
  const componentSpans = noteComponents?.components.size ? componentBlocks(docText, noteComponents.components.keys()).map(block => ({ block, from: state.doc.lineAt(block.from).from, to: state.doc.lineAt(block.to).to })).filter(span => !directiveBlocks.some(b => span.from >= b.from && span.to <= b.to)) : [];
  const collapsedComponents = componentSpans.filter(span => !active(span.from, span.to));
  const collapsedDirectives = directiveBlocks.filter(b => !active(b.from, b.to) && !collapsedComponents.some(span => b.from >= span.from && b.to <= span.to));
  // Every block drawn as one widget: nothing inside it is decorated on its own.
  const collapsedBlocks = [...collapsedDirectives, ...collapsedComponents];
  // A block showing its source draws no heading for a title written as one: its opening line carries the slug a `#` link looks for.
  // A block inside an unclosed container is none of `directiveBlocks`, yet its title is a heading.
  for (const heading of docText.includes(':::') ? directiveHeadings(docText) : []) {
    const line = state.doc.line(heading.start + 1);
    if (!collapsedBlocks.some(block => line.from >= block.from && line.to <= block.to)) marks.push(Decoration.line({ attributes: { 'data-heading-slug': headingSlug(heading.title) } }).range(line.from));
  }
  const slideStructure = editorSlideStructure(state, directiveBlocks);
  const wording: SlideLabelWording = (key, params) => t(key, params);
  const blockLabel = (block: number | undefined) => block === undefined ? '' : blockLabelText(block, wording);
  // The slide directive lines a widget stands for while the caret is elsewhere: every one in a slide note, and in any other note the `::block`, `::slide` and `::background` that draw nothing there.
  const drawnSlideLines = slideStructure.lines.filter(line => (slides || drawsNothingOutsideDeck(line.name, line.form)) && !active(line.from, line.to) && !collapsedComponents.some(span => line.from >= span.from && line.to <= span.to));
  // A nested quote line carries one QuoteMark per level; each reveal is taken out of flow to the
  // same spot (see .live-md-quote-mark-reveal), so adjacent marks are merged into one span here —
  // otherwise a depth-2+ line's revealed markers would render on top of each other.
  let quoteReveal: { from: number; to: number; } | null = null;
  // Markdown has no underline syntax; an inline `<u>` and the next `</u>` in the same parent draw one.
  let underlineOpen: { from: number; to: number; parent: number; } | null = null;
  const flushQuoteReveal = () => {
    if (quoteReveal) marks.push(Decoration.mark({ class: 'live-md-quote-mark-reveal' }).range(quoteReveal.from, quoteReveal.to));
    quoteReveal = null;
  };

  syntaxTree(state).iterate({
    enter(node) {
      const { from, to, name } = node;
      if (collapsedBlocks.some(b => from >= b.from && to <= b.to)) {
        return false;
      }
      if (drawnSlideLines.some(line => from >= line.from && to <= line.to)) return false;
      const editing = active(from, to);
      if (/^(ATXHeading|SetextHeading)[1-6]$/.test(name)) {
        const line = state.doc.lineAt(from).from, heads = continuous || !slides ? undefined : slideStructure.headings.get(line);
        marks.push(Decoration.line({ class: `live-md-heading live-md-h${name.at(-1)}`, attributes: { 'data-heading-slug': headingSlug(state.sliceDoc(from, to).split('\n')[0]), ...(heads && { 'data-slide-label': headingLabelText(heads.label, heads.level, wording) }) } }).range(line));
      }
      if (name === 'Blockquote') {
        let depth = 1;
        for (let p = node.node.parent; p; p = p.parent) if (p.name === 'Blockquote') depth++;
        // Nested Blockquote nodes are visited separately below, each owning their own lines;
        // skip lines claimed by a nested quote so a line only gets the deepest level's indent.
        const nestedRanges = node.node.getChildren('Blockquote').map(n => ({ from: n.from, to: n.to }));
        for (let line = state.doc.lineAt(from); line.from < to; line = state.doc.line(line.number + 1)) {
          if (!nestedRanges.some(r => line.from < r.to && line.to > r.from)) {
            marks.push(Decoration.line({ class: 'live-md-quote', attributes: { style: `--quote-depth:${depth}` } }).range(line.from));
          }
          if (line.number === state.doc.lines) break;
        }
      }
      if (name === 'FencedCode' && !editing) {
        const fence = mermaidFenceAt(state, node.node);
        if (fence) {
          const labels = { edit: t('mermaid.edit'), error: t('mermaid.error'), title: t('mermaid.editorTitle'), source: t('mermaid.source'), preview: t('mermaid.preview'), save: t('common.save'), cancel: t('common.cancel'), conflict: t('mermaid.saveConflict') };
          // Inside a quote or list item the widget takes the opening line's prefix with it, so no half line is left behind.
          const start = state.doc.lineAt(from).from;
          mermaidRanges.push({ from: start, to });
          marks.push(Decoration.replace({ widget: new MermaidDiagram(fence.source, state.readOnly, labels), block: true }).range(start, to));
          return false;
        }
      }
      if (name === 'FencedCode' || name === 'CodeBlock' || name === 'InlineCode' || name === 'HTMLBlock' || name === 'CommentBlock') nonMath.push({ from, to });
      if (name === 'FencedCode' || name === 'CodeBlock') {
        for (let line = state.doc.lineAt(from); line.from < to; line = state.doc.line(line.number + 1)) {
          marks.push(Decoration.line({ class: 'live-md-codeblock' }).range(line.from));
          if (line.number === state.doc.lines) break;
        }
      }
      const styles: Record<string, string> = { StrongEmphasis: 'live-md-strong', Emphasis: 'live-md-emphasis', Strikethrough: 'live-md-strike', InlineCode: 'live-md-code', Link: 'live-md-link' };
      if (styles[name] && from < to) marks.push(Decoration.mark({ class: styles[name] }).range(from, to));
      if (name === 'HTMLTag') {
        const tag = state.sliceDoc(from, to).toLowerCase(), parent = node.node.parent?.from ?? -1;
        if (tag === '<u>') underlineOpen = { from, to, parent };
        else if (tag === '</u>' && underlineOpen?.parent === parent) {
          if (underlineOpen.to < from) marks.push(Decoration.mark({ class: 'live-md-underline' }).range(underlineOpen.to, from));
          if (!active(underlineOpen.from, to)) {
            hide(underlineOpen.from, underlineOpen.to);
            hide(from, to);
          }
          underlineOpen = null;
        }
      }
      // In a slide note every thematic break starts a block, and is labelled with the block that ends there.
      // The collab editor's frontmatter fences (before `bodyFrom`) are no page breaks.
      if (from < bodyFrom && name === 'HorizontalRule') return false;
      if (!continuous && name === 'HorizontalRule' && node.node.parent?.name === 'Document' && (slides || state.sliceDoc(from, to).trim() === '---')) {
        const currentPage = pageNumber;
        pageNumber++;
        const label = slides ? blockLabel(slideStructure.blocks.get(state.doc.lineAt(from).from)) : `${pageLabel} ${currentPage}`;
        if (editing) marks.push(Decoration.line({ class: 'live-md-page-divider', attributes: { 'data-page-break': String(currentPage), 'data-page-label': label } }).range(state.doc.lineAt(from).from));
        else marks.push(Decoration.replace({ widget: new PageBreak(from, label, currentPage), block: true }).range(from, to));
        return false;
      }
      if (!isOutlinePath(notePath) && name === 'Paragraph' && node.node.parent?.name !== 'ListItem') {
        const text = state.sliceDoc(from, to).trim();
        const match = text.match(/^\[([^\]]*)\]\(([^)]+)\)$/);
        const url = match ? match[2].trim() : text.replace(/^<|>$/g, '');
        const video = parseYouTubeUrl(url);
        if (video) {
          if (!editing) {
            marks.push(Decoration.replace({ widget: new YouTubeWidget(youtubeOwner, video.videoId, video.start, url, from, { play: t('youtube.play'), player: t('youtube.player'), modes: t('youtube.modes'), thumbnail: t('youtube.thumbnail'), medium: t('youtube.medium'), theater: t('youtube.theater'), copy: t('youtube.copy'), copied: t('youtube.copied'), copyFailed: t('youtube.copyFailed') }, notebookId), block: true }).range(from, to));
            return false;
          }
        }
      }
      if (name === 'Table' && node.node.parent?.name === 'Document') {
        nonMath.push({ from, to });
        marks.push(Decoration.replace({ widget: new LiveMarkdownTable(state.sliceDoc(from, to), notePath, from, state.readOnly, t, state.field(tableUIState).get(from), notebookId), block: true }).range(from, to));
        return false;
      }
      if (!editing && (name === 'Image' || name === 'Table' || name === 'HorizontalRule')) {
        let offer: AnnotateOffer | undefined;
        if (name === 'Image') {
          const line = state.doc.lineAt(from);
          if (line.text.trim() === state.sliceDoc(from, to).trim()) {
            marks.push(Decoration.line({ class: 'live-md-image-line' }).range(line.from));
            // An image alone on its line of a writable note, outside every container block, can become an annotated image.
            if (!state.readOnly && !directiveBlocks.some(block => line.from >= block.from && line.to <= block.to) && line.text === line.text.trimStart() && line.text.trim() === line.text) offer = { from: line.from, to: line.to, label: t('imageAnnotation.editor.annotate') };
          }
        }
        marks.push(Decoration.replace({ widget: new RenderedMarkdown(state.sliceDoc(from, to), notePath, from, name !== 'Image', linkLabel, tableLabel, notebookId, offer), block: name !== 'Image' }).range(from, to));
        return false;
      }
      if (!editing && name === 'TaskMarker') {
        marks.push(Decoration.replace({ widget: new TaskCheckbox(state.sliceDoc(from, to).toLowerCase() === '[x]', from, state.readOnly) }).range(from, to));
        return false;
      }
      if (!editing && name === 'ListMark' && node.node.parent?.parent?.name === 'BulletList') {
        if (node.node.parent.getChild('Task')) hide(from, to + 1);
        else marks.push(Decoration.replace({ widget: new BulletMarker() }).range(from, to));
      }
      // Bare URLs and angle-bracket autolinks have URL nodes without a Link parent.
      if (name === 'URL' && !['Link', 'Image', 'LinkReference'].includes(node.node.parent?.name ?? '')) link(from, to, state.sliceDoc(from, to));
      if (name === 'Link') {
        const url = node.node.getChild('URL');
        if (url) {
          const href = state.sliceDoc(url.from, url.to).replace(/^<|>$/g, '');
          link(from, to, decodeDestinationEntities(href));
          const source = state.sliceDoc(from, to);
          const start = source.indexOf('[') + 1;
          const end = source.indexOf('](', start);
          if (!editing && end >= start) {
            hide(from, from + start);
            hide(from + end, to);
            // The collapsed link skips child traversal; still hide source escapes in its label.
            for (const escape of node.node.getChildren('Escape')) if (escape.to <= from + end) hide(escape.from, escape.from + 1);
            return false;
          }
        } else {
          const source = state.sliceDoc(from, to);
          const reference = source.match(/^\[([^\]]+)\](?:\[([^\]]*)\])?$/);
          const target = reference && references[(reference[2] || reference[1]).replace(/\s+/g, ' ').toLowerCase()];
          if (target) {
            link(from, to, decodeDestinationEntities(target.href));
            if (!editing) {
              hide(from, from + 1);
              hide(from + 1 + reference![1].length, to);
              for (const escape of node.node.getChildren('Escape')) if (escape.to <= from + 1 + reference![1].length) hide(escape.from, escape.from + 1);
              return false;
            }
          }
        }
      }
      if (editing && name === 'QuoteMark') {
        // Reveal the '> ' source on the active line, but take it out of the text flow (see
        // .live-md-quote-mark-reveal) so it hangs in the gutter instead of shifting the line's text.
        let end = to;
        if (state.sliceDoc(to, to + 1) === ' ') end++;
        if (quoteReveal && quoteReveal.to === from) quoteReveal.to = end;
        else {
          flushQuoteReveal();
          quoteReveal = { from, to: end };
        }
      } else if (!editing && /^(HeaderMark|EmphasisMark|StrikethroughMark|CodeMark|QuoteMark)$/.test(name)) {
        // Keep fenced code delimiters visible so language and boundaries remain editable.
        if (name === 'CodeMark' && node.node.parent?.name === 'FencedCode') return;
        let end = to;
        if ((name === 'HeaderMark' || name === 'QuoteMark') && state.sliceDoc(to, to + 1) === ' ') end++;
        hide(from, end);
      } else if (!editing && name === 'Escape') {
        // `\*` reads as a literal `*`, as the rendered note shows it.
        hide(from, from + 1);
      }
    },
  });
  flushQuoteReveal();
  const mathRanges: { from: number; to: number; }[] = [];
  for (const span of findMath(maskRanges(docText, [...nonMath, ...mermaidRanges, ...collapsedBlocks]))) {
    if (active(span.from, span.to)) continue;
    const first = state.doc.lineAt(span.from), last = state.doc.lineAt(span.to);
    // A display formula alone on its lines is drawn as a block in their place; any other formula stays in the text flow.
    const block = span.display && !first.text.slice(0, span.from - first.from).trim() && !last.text.slice(span.to - last.from).trim();
    // The punctuation right after an inline formula is drawn with it, so the two never break apart.
    const tailLength = block || span.display ? 0 : mathTailLength(docText, span.to);
    const from = block ? first.from : span.from, to = block ? last.to : span.to + tailLength;
    mathRanges.push({ from, to });
    marks.push(Decoration.replace({ widget: new MathFormula(span.tex, span.display, block, docText.slice(span.to, to)), block }).range(from, to));
  }

  // The prefix hiding and list bullet decorations of a drawn fence's opening line sit inside its widget's range, and so
  // do the emphasis or escape marks the Markdown parser finds inside a formula's TeX.
  for (let i = marks.length - 1; i >= 0; i--) {
    const { from, to, value } = marks[i];
    if (!(value.spec.widget instanceof MermaidDiagram) && mermaidRanges.some(range => from >= range.from && to <= range.to)) marks.splice(i, 1);
    else if (!(value.spec.widget instanceof MathFormula) && mathRanges.some(range => from < to ? from >= range.from && to <= range.to : from > range.from && from < range.to)) marks.splice(i, 1);
  }

  // In a thesis-toolkit project a citation reads as the PDF prints it; its source returns with the caret, and the text never changes.
  const library = state.facet(citationLibrary);
  if (library) {
    const taken = [...nonMath, ...mermaidRanges, ...mathRanges, ...collapsedBlocks];
    const citationRanges: { from: number; to: number; }[] = [];
    for (const citation of findCitations(docText)) {
      const { from, to } = citation;
      if (taken.some(range => from < range.to && to > range.from)) continue;
      // A bare `@name` is a citation only for a key of the bibliography, and on a task line it is an assignee.
      if (citation.kind === 'narrative' && (!library.get(citation.items[0].key) || isTaskLine(state.doc.lineAt(from).text))) continue;
      const text = formatCitation(citation, library);
      if (text === undefined) {
        const key = citation.items.find(item => !library.get(item.key))!.key;
        marks.push(Decoration.mark({ class: 'live-md-citation-missing', attributes: { title: t('citation.missingKey', { key }) } }).range(from, to));
        continue;
      }
      if (active(from, to)) continue;
      citationRanges.push({ from, to });
      marks.push(Decoration.replace({ widget: new CitationChip(text, docText.slice(from, to)) }).range(from, to));
    }
    // What the Markdown parser made of the brackets (a reference link's styling, hidden marks, its open-link button) goes with the source.
    for (let i = marks.length - 1; i >= 0; i--) {
      const { from, to, value } = marks[i];
      if (value.spec.widget instanceof CitationChip) continue;
      if (citationRanges.some(range => from < to ? from >= range.from && to <= range.to : from > range.from && (from < range.to || (from === range.to && value.spec.widget instanceof ExternalLink)))) marks.splice(i, 1);
    }
  }

  // `:icon{name="User"}` reads as the icon while the caret is outside it.
  addInlineIcons(marks, state, [...nonMath, ...mermaidRanges, ...mathRanges, ...collapsedBlocks], focused && !state.readOnly);
  // `:qrcode{url="…"}` reads as its code too, and a `::qrcode{…}` line below.
  addInlineQrCodes(marks, state, [...nonMath, ...mermaidRanges, ...mathRanges, ...collapsedBlocks], focused && !state.readOnly);

  for (const block of collapsedDirectives) {
    // The infographic kinds, the argument map and the image annotation are classes of their own, with their own widgets.
    const widget = isAnnotateName(block.type) ? new LiveMarkdownAnnotate(block.rawText, notePath, block.from, state.readOnly, t, notebookId) : isArgumentMapName(block.type) ? new LiveMarkdownArgumentMap(block.rawText, notePath, block.from, state.readOnly, t, notebookId) : isInfographicKind(block.type) ? new LiveMarkdownInfographic(block.rawText, notePath, block.from, state.readOnly, block.type, t, notebookId, noteLang) : new LiveMarkdownDirective(block.rawText, notePath, block.from, state.readOnly, block.type, block.attrs.variant, t, notebookId, slides, noteLang);
    marks.push(Decoration.replace({ widget, block: true }).range(block.from, block.to));
  }
  for (const { block, from, to } of collapsedComponents) {
    const entry = noteComponents!.components.get(block.name)!;
    const widget = new LiveMarkdownComponent(docText.slice(block.from, block.to), noteComponents!.lines, block.name, 'file' in entry ? entry.file : undefined, entry.exported, notePath, notebookId, t);
    marks.push(Decoration.replace({ widget, block: true }).range(from, to));
  }

  const editingChips = state.field(chipEditState);
  const addDueLabel = t('editor.addDueDate'), addStartLabel = t('editor.addStartDate');
  const TOKENS: [string, boolean][] = [[DUE_EMOJI, false], [DONE_EMOJI, false], [TIMESTAMP_EMOJI, true], [START_EMOJI, false]];
  for (let lineNumber = 1; lineNumber <= state.doc.lines; lineNumber++) {
    const line = state.doc.line(lineNumber);
    if (collapsedBlocks.some(b => line.from >= b.from && line.to <= b.to)) {
      continue;
    }
    const slideLine = drawnSlideLines.find(drawn => drawn.from === line.from);
    if (slideLine) {
      if (!slides) marks.push(Decoration.replace({ widget: new SlideDirectiveChip(slideLine.text, line.from) }).range(line.from, line.to));
      else marks.push(Decoration.replace({ widget: new SlideDirectiveLine(slideLine.text, notePath, line.from, notebookId), block: true }).range(line.from, line.to));
      continue;
    }
    // A `::qrcode{url="…"}` line draws as its code while the caret is elsewhere, unless it is code or in a drawn block.
    const leafSpec = leafQrCode(line.text);
    const qrcode = leafSpec && !active(line.from, line.to) && !nonMath.some(range => line.from >= range.from && line.to <= range.to) && !mermaidRanges.some(range => line.from >= range.from && line.to <= range.to) ? leafSpec : null;
    if (qrcode) {
      marks.push(Decoration.replace({ widget: new QrCodeWidget(qrcode, line.text, true), block: true }).range(line.from, line.to));
      continue;
    }
    // A `::page{n="…"}` line draws as the book page marker while the caret is elsewhere, unless it is code or in a drawn block.
    const page = leafBookPage(line.text);
    if (page && !active(line.from, line.to) && !nonMath.some(range => line.from >= range.from && line.to <= range.to) && !mermaidRanges.some(range => line.from >= range.from && line.to <= range.to)) {
      marks.push(Decoration.replace({ widget: bookPageWidget(page, t), block: true }).range(line.from, line.to));
      continue;
    }
    // MDX import statement: low-key display when not active/editing
    if (/^[ \t]*import\s+.*?(?:from\s+['"][^'"]+['"]|['"][^'"]+['"]);?[ \t]*$/.test(line.text)) {
      if (!active(line.from, line.to)) {
        // A component import says whether its file is found; any other import line is the chip it always was.
        const component = isMdx ? componentImports(line.text, notePath)[0] : undefined;
        const target = component && { file: 'file' in component ? component.file : null, notebookId };
        marks.push(Decoration.replace({ widget: new MdxImportWidget(line.text.trim(), line.from, target, t) }).range(line.from, line.to));
      }
      continue;
    }
    for (const [emoji, withTime] of TOKENS) {
      const token = findToken(line.text, emoji, withTime);
      if (!token) continue;
      const from = line.from + token.start, to = line.from + token.end;
      if (editingChips.has(from)) marks.push(Decoration.replace({ widget: new TokenEditor(emoji, withTime, token.value, line.from, line.to, from), side: 1 }).range(from, to));
      else marks.push(Decoration.replace({ widget: new TokenChip(emoji, token.value, from, state.readOnly) }).range(from, to));
    }
    if (!state.readOnly && isTaskLine(line.text)) {
      if (!findToken(line.text, DUE_EMOJI)) {
        if (editingChips.has(line.to)) marks.push(Decoration.widget({ widget: new TokenEditor(DUE_EMOJI, false, undefined, line.from, line.to, line.to), side: 2 }).range(line.to));
        else marks.push(Decoration.widget({ widget: new DateAdder(DUE_EMOJI, line.to, addDueLabel), side: 2 }).range(line.to));
      }
      if (!findToken(line.text, START_EMOJI)) {
        // Identity key is line.from (not the render position) so it stays distinct from the due-date adder's line.to key.
        if (editingChips.has(line.from)) marks.push(Decoration.widget({ widget: new TokenEditor(START_EMOJI, false, undefined, line.from, line.to, line.from), side: 3 }).range(line.to));
        else marks.push(Decoration.widget({ widget: new DateAdder(START_EMOJI, line.from, addStartLabel), side: 3 }).range(line.to));
      }
    }
  }
  if (!continuous) marks.push(Decoration.widget({ widget: new PageFooter(pageNumber, slides ? blockLabel(slideStructure.end) : `${pageLabel} ${pageNumber}`), side: 1, block: true }).range(state.doc.length));
  return Decoration.set(marks, true);
}

/** `text` with every character in `ranges` except line breaks turned into a space, so positions stay the same. */
function maskRanges(text: string, ranges: { from: number; to: number; }[]): string {
  const parts: string[] = [];
  let pos = 0;
  for (const { from, to } of [...ranges].sort((a, b) => a.from - b.from)) {
    if (to <= pos) continue;
    const start = Math.max(from, pos);
    parts.push(text.slice(pos, start), text.slice(start, to).replace(/[^\n]/g, ' '));
    pos = to;
  }
  parts.push(text.slice(pos));
  return parts.join('');
}
