import { EditorView, layer, RectangleMarker, ViewPlugin } from '@codemirror/view';

// .cm-content is a non-positioned box, so it always paints above drawSelection()'s
// negative-z-index selection layer, hiding the tint. This layer paints the "card" background
// behind the selection layer instead, so .cm-content itself can stay transparent.
// It must be listed after drawSelection() in the extensions array: CodeMirror z-indexes
// same-"above" layers by their order (later = more negative), so this needs the later slot
// to stay behind the selection layer instead of covering it again.
// Line numbers are part of the page: the card starts at the gutter, which the theme keeps beside the text.
export const cardBackgroundLayer = layer({
  above: false,
  class: 'cm-card-background-layer',
  update: () => true,
  markers(view) {
    const contentRect = view.contentDOM.getBoundingClientRect();
    const scrollerRect = view.scrollDOM.getBoundingClientRect();
    const gutters = view.scrollDOM.querySelector<HTMLElement>(':scope > .cm-gutters');
    const from = gutters && gutters.offsetWidth > 0 ? Math.min(gutters.getBoundingClientRect().left, contentRect.left) : contentRect.left;
    const left = from - scrollerRect.left + view.scrollDOM.scrollLeft;
    const top = contentRect.top - scrollerRect.top + view.scrollDOM.scrollTop;
    return [new RectangleMarker('cm-card-background', left, top, contentRect.right - from, contentRect.height)];
  },
});
/**
 * The line-number gutter's width as `--cm-gutter-width` on the editor, 0px without one: the theme keeps the room the gutter
 * takes off the right of the scroller, so turning line numbers on or off leaves the text where it was.
 */
export const gutterWidth = ViewPlugin.fromClass(
  class {
    /** The width last written; the variable's own fallback is 0px, so an editor without a gutter writes nothing. */
    private width = 0;
    constructor(readonly view: EditorView) {
      this.measure();
    }
    update() {
      this.measure();
    }
    private measure() {
      this.view.requestMeasure({
        key: this,
        read: view => view.scrollDOM.querySelector<HTMLElement>(':scope > .cm-gutters')?.offsetWidth ?? 0,
        write: (width, view) => {
          if (width === this.width) return;
          this.width = width;
          view.dom.style.setProperty('--cm-gutter-width', `${width}px`);
          // The text moved without CodeMirror seeing it, which leaves the card where it was: an update after this
          // measure has the card layer read the page again. A width that holds asks no further update.
          queueMicrotask(() => {
            if (view.dom.isConnected) view.dispatch({});
          });
        },
      });
    }
  },
);
export const theme = EditorView.theme({
  '&': { height: '100%', color: 'var(--color-text)', backgroundColor: 'var(--color-bg)' },
  '&.cm-focused': { outline: 'none' },
  // The overview rail in place of the scrollbar asks for room on the right (`--overview-rail-space`, set on the scroller while it shows).
  '.cm-scroller': { overflow: 'auto', fontFamily: 'inherit', lineHeight: '1.8', backgroundColor: 'var(--color-bg)', padding: '24px 16px', paddingRight: 'calc(16px + var(--overview-rail-space, 0px))' },
  // The horizontal inset lives on .cm-line (not .cm-content) because CodeMirror's own
  // selection-rectangle geometry (rectanglesForRange) reads a line's computed padding to
  // find the text edge for whole-line selection spans; padding on .cm-content itself is
  // invisible to that calculation and left the selection tint jutting into the card margin.
  '.cm-content': { padding: '32px 0 0', maxWidth: 'var(--note-content-width, 880px)', fontSize: 'var(--note-font-size, inherit)', margin: '0 auto', minHeight: 'calc(100% - 48px)', flex: '1 1 0', minWidth: '0', caretColor: 'var(--color-primary)' },
  '.cm-card-background': { backgroundColor: 'var(--color-surface)', borderRadius: 'var(--radius-panel)', boxShadow: 'var(--shadow-sm), 0 0 0 1px var(--color-line)' },
  '.cm-line': { padding: '0 40px' },
  '.cm-cursor': { borderLeftColor: 'var(--color-primary)' },
  // Line numbers are controls, not text: a selection that reaches the gutter (easy while a phone reads a note) leaves them out.
  // They sit on the card beside the text (the free room goes before the gutter, not between it and the text) and run as
  // far down as the card does, not to the scroller's end (VQ P3). The text stays where it was without them: the scroller
  // keeps as much room as the gutter takes on its right, out of the margin the text left there, so the card grows to the
  // left by the gutter and the text moves only where that margin is narrower than the gutter.
  '.cm-gutters': { backgroundColor: 'transparent', borderRight: '1px solid var(--color-border)', marginLeft: 'auto', height: 'calc(100% - 48px)', touchAction: 'none', WebkitTouchCallout: 'none', userSelect: 'none', WebkitUserSelect: 'none' },
  '.cm-scroller:has(> .cm-gutters)': { paddingRight: 'calc(16px + var(--overview-rail-space, 0px) + min(var(--cm-gutter-width, 0px), max(0px, (100% - 32px - var(--note-content-width, 880px)) / 2)))' },
  '.cm-gutters ~ .cm-content': { marginLeft: '0' },
  '.cm-lineNumbers': { color: 'var(--color-muted)', fontFamily: 'monospace', fontSize: '11px', opacity: '0.55' },
  // The number takes the body text's line box (its font size at the scroller's 1.8 line height),
  // so it sits centred beside a line's first row instead of at the top of a taller box.
  '.cm-lineNumbers .cm-gutterElement': { lineHeight: 'calc(var(--note-font-size, 1rem) * 1.8)', paddingLeft: '8px', paddingRight: '10px', transition: 'color 150ms' },
  '.cm-lineNumbers .cm-gutterElement:hover': { backgroundColor: 'color-mix(in srgb, var(--color-text) 6%, transparent)', color: 'var(--color-text)' },
  '.cm-lineNumbers .cm-gutterElement.cm-line-copy-selected': { backgroundColor: 'color-mix(in srgb, var(--color-text) 12%, transparent)', color: 'var(--color-text)' },
  // A heading line's number takes the heading's top padding and line box, so it sits beside the heading text.
  '.cm-lineNumbers .cm-heading-gutter': { paddingTop: '12px', lineHeight: 'calc(var(--note-font-size, 1rem) * 1.4)' },
  '.cm-lineNumbers .cm-heading-gutter-1': { lineHeight: 'calc(var(--note-font-size, 1rem) * 1.85 * 1.4)' },
  '.cm-lineNumbers .cm-heading-gutter-2': { lineHeight: 'calc(var(--note-font-size, 1rem) * 1.5 * 1.4)' },
  '.cm-lineNumbers .cm-heading-gutter-3': { lineHeight: 'calc(var(--note-font-size, 1rem) * 1.25 * 1.4)' },
  // Colour and weight only: a growing number reads as the column changing width while the caret moves fast.
  '.cm-lineNumbers .cm-activeLineGutter': { color: 'var(--color-primary)', fontWeight: '700' },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': { backgroundColor: 'var(--color-selection) !important' },
  // CodeMirror's own hideNativeSelection theme makes the native ::selection background
  // transparent (so our .cm-selectionBackground layer shows through) but leaves its text
  // colour alone, which browsers default to a light system colour (e.g. HighlightText) —
  // illegible against our tint. `::selection` inherits from an ancestor's ::selection rule,
  // not from the originating element's own `color`, so `color: inherit` would still resolve
  // to that system default; set the normal text colour explicitly instead, per element type.
  '.cm-line ::selection, .cm-line::selection': { color: 'var(--color-text)' },
  '.live-md-link::selection, .live-md-link *::selection, .live-md-url::selection': { color: 'var(--color-link)' },
  '.live-md-quote::selection, .live-md-quote *::selection': { color: 'var(--color-muted)' },
  '.live-md-heading': { fontWeight: '700', lineHeight: '1.4', paddingTop: '12px', paddingBottom: '8px' },
  '.live-md-heading span': { textDecoration: 'none' },
  // The 1em widget buffers CodeMirror places around the hidden '# ' are text-top aligned, which at a
  // heading's 1.4 line height hangs below the line box and makes it 1px taller than while editing.
  '.live-md-heading .cm-widgetBuffer': { verticalAlign: 'top' },
  '.live-md-h1': { fontSize: '1.85em' },
  '.live-md-h2': { fontSize: '1.5em' },
  '.live-md-h3': { fontSize: '1.25em' },
  '.live-md-strong': { fontWeight: '700' },
  '.live-md-emphasis': { fontStyle: 'italic' },
  '.live-md-strike': { textDecoration: 'line-through' },
  '.live-md-underline': { textDecoration: 'underline' },
  '.live-md-link, .live-md-link span, .live-md-url': { color: 'var(--color-link)', textDecoration: 'underline' },
  // A citation drawn as the PDF prints it; clicking it brings its source back. A missing key keeps its source, underlined.
  '.live-md-citation': { cursor: 'text' },
  '.live-md-citation-missing, .live-md-citation-missing span': { textDecoration: 'underline dotted', textDecorationColor: 'var(--color-warning)', textUnderlineOffset: '3px' },
  // An icon directive drawn as its Lucide icon, sized by the SVG's own width and height; clicking it brings its source back.
  '.live-md-icon': { display: 'inline-block', lineHeight: '0', verticalAlign: '-0.125em', margin: '0 0.1em', cursor: 'text' },
  '.live-md-icon svg': { display: 'block' },
  '.live-md-hr': { color: 'var(--color-text)' },
  '.live-md-code': { fontFamily: 'monospace', backgroundColor: 'var(--color-code-bg)', borderRadius: '4px' },
  // Both sides are explicit (not just the extra indent) because .live-md-codeblock is a .cm-line
  // and would otherwise fall back to .cm-line's own padding for whichever side it doesn't set —
  // now that .cm-line carries the full 40px card inset (previously .cm-content did), leaving
  // paddingRight unset would collapse only the left side, jamming the block against the card edge.
  '.live-md-codeblock': { fontFamily: 'monospace', backgroundColor: 'var(--color-code-bg)', paddingLeft: '54px', paddingRight: '42px' },
  // paddingLeft (38px) + borderLeft (2px) = .cm-line's own 40px inset, so the border hangs at
  // the card's left edge while the quote text lands flush with a plain paragraph line's text.
  // Nesting adds a readable step per level via --quote-depth (set per line in liveDecorations).
  '.live-md-quote': { position: 'relative', borderLeft: '2px solid color-mix(in srgb, var(--color-text) 22%, var(--color-border))', paddingLeft: 'calc(38px + (var(--quote-depth, 1) - 1) * 16px)', color: 'var(--color-muted)' },
  // The revealed '> ' marker on an active quote line is taken out of the text flow so it
  // doesn't push the line's text further right than the lines around it (see liveDecorations).
  '.live-md-quote-mark-reveal': { position: 'absolute', left: '0' },
  '.live-md-mdx-import-chip': { display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '1px 8px', borderRadius: '4px', fontSize: '0.78em', fontFamily: 'monospace', cursor: 'pointer', backgroundColor: 'color-mix(in srgb, var(--color-text) 4%, var(--color-surface))', color: 'var(--color-muted)', border: '1px solid color-mix(in srgb, var(--color-text) 12%, var(--color-border))', opacity: '0.65', transition: 'opacity 120ms ease' },
  '.live-md-mdx-import-chip:hover': { opacity: '1' },
  '.live-md-mdx-import-chip .mdx-chip-badge': { fontSize: '9px', fontWeight: '700', textTransform: 'uppercase', color: 'var(--color-muted)' },
  '.live-md-mdx-import-chip .mdx-chip-name': { color: 'var(--color-text)', fontWeight: '600' },
  '.live-md-mdx-import-chip .mdx-chip-from': { opacity: '0.75' },
  // The component import's state: its file found, not found, or no components on this deployment.
  '.live-md-mdx-import-chip .mdx-chip-state': { fontFamily: 'inherit' },
  '.live-md-mdx-import-chip[data-mdx-import-state="found"] .mdx-chip-state': { color: 'var(--color-success)' },
  '.live-md-mdx-import-chip[data-mdx-import-state="missing"] .mdx-chip-state': { color: 'var(--color-warning)' },
  '.live-md-mdx-import-chip[data-mdx-import-state="off"] .mdx-chip-state': { color: 'var(--color-muted)' },
  // A component block is a directive's box (the text column's inset, padding for its gap); its placeholder adds no margin CodeMirror would not count.
  '.live-md-component': { display: 'flow-root', cursor: 'default' },
  '.live-md-component > .mdx-component': { margin: '0' },
  // The pointer over a frame is the frame's, so the block never shows a hover toolbar: its 「編輯原始碼」 is a slim row above it instead.
  '.live-md-component > .live-directive-toolbar': { position: 'static', justifyContent: 'flex-end', padding: '0 0 2px', border: 'none', background: 'none', boxShadow: 'none', opacity: '0.6', pointerEvents: 'auto' },
  '.live-md-component > .live-directive-toolbar:hover, .live-md-component > .live-directive-toolbar:focus-within': { opacity: '1' },
  '.live-md-component > .live-directive-toolbar button': { height: '22px', padding: '0 8px', cursor: 'pointer' },
  '.live-md-image-line': { lineHeight: '0', paddingTop: '4px', paddingBottom: '4px' },
  '.live-md-rendered': { display: 'inline-block', maxWidth: '100%', cursor: 'text' },
  '.live-md-rendered p': { margin: '0' },
  '.live-md-rendered img': { maxWidth: '100%', maxHeight: '480px', borderRadius: '8px', margin: '0', cursor: 'zoom-in', display: 'block' },
  '.live-md-image-rendered': { display: 'inline-block', verticalAlign: 'top', lineHeight: '0', whiteSpace: 'normal' },
  '.live-md-image-rendered p': { margin: '0', padding: '0', lineHeight: '0' },
  '.cm-content input[type=checkbox]': { accentColor: 'var(--color-primary)', verticalAlign: 'middle', marginRight: '4px' },
  '.live-md-token-chip': { display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '0 6px', borderRadius: '999px', fontSize: '0.85em', cursor: 'pointer', backgroundColor: 'var(--color-sidebar)', color: 'var(--color-muted)', border: '1px solid var(--color-border)' },
  '.live-md-token-editor': { display: 'inline-flex', alignItems: 'center', gap: '4px', marginLeft: '4px', color: 'var(--color-muted)' },
  '.live-md-token-editor input': { fontSize: '0.85em', padding: '1px 4px' },
  '.live-md-token-clear': { cursor: 'pointer', color: 'var(--color-muted)', fontWeight: '700', lineHeight: '1', border: 'none', background: 'none', padding: '0 2px' },
  '.live-md-completion-icon': { display: 'inline-flex', verticalAlign: '-2px', marginRight: '6px', color: 'var(--color-muted)' },
  '.cm-tooltip-autocomplete ul li[aria-selected] .live-md-completion-icon': { color: 'inherit' },
  '.live-md-due-adder': { display: 'inline-flex', alignItems: 'center', gap: '2px', marginLeft: '6px', padding: '0 6px', borderRadius: '999px', fontSize: '0.8em', cursor: 'pointer', color: 'var(--color-muted)', border: '1px dashed var(--color-border)', background: 'none' },
});
