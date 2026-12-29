import { displayWidth, type RailBlock, type RailBlockKind } from '../../lib/overview-rail/blocks.js';
import type { RailBreak, RailHeading } from '../../lib/overview-rail/landmarks.js';
import type { Extent } from '../../lib/overview-rail/minimap.js';
import { type RailAdapter, type RailChange, textareaRailAdapter } from './adapter.js';
import { editorRailOf } from './codemirror-adapter.js';
import type { RailContent } from './landmarks-of.js';

export interface DomRailOptions {
  /** The view's own entries (a book's chapters and sections): headings whose level sets their depth on the rail, the shallowest 1. */
  entries: string;
}

/**
 * What a synthetic line of the reading view stands for: an element, the gap between two top-level entries (a rail break), or a line of
 * a note's own editor, which its rail places.
 */
type Spot = { element: HTMLElement; unit?: HTMLElement; } | { after: HTMLElement; before: HTMLElement; } | { rail: RailAdapter; line: number; };

/** Where a section's elements lie within it, while the section keeps the size it had when they were measured. */
interface KeptPlaces {
  size: string;
  places: WeakMap<HTMLElement, Extent>;
}

/** The headings a note shows: rendered (`h1`–`h6`), or the live editor's heading lines while a section edits. */
const NOTE_HEADINGS = 'h1,h2,h3,h4,h5,h6,.live-md-heading';
/** Blocks drawn as a picture or a box; nothing inside them is read again. */
const OPAQUE: [string, RailBlockKind][] = [['pre', 'code'], ['table', 'table'], ['img,iframe,video,.katex-display,.mermaid', 'media']];
const OPAQUE_SELECTOR = OPAQUE.map(([selector]) => selector).join(',');
/** A line of prose: a paragraph, a list item that holds its text itself, or a line of the live editor. */
const TEXT = 'p,li,.cm-line';
const BLOCKS = [NOTE_HEADINGS, OPAQUE_SELECTOR, TEXT, 'blockquote'].join(',');
/**
 * A note's own editor, which draws only some of its note as elements: the live editor the lines near the view, the source textarea
 * none. Its note is read whole through its rail. Split view's textarea is not one: the preview beside it draws the note.
 */
const EDITORS = '.cm-editor, [data-markdown-editor] > div > div > textarea';
const NO_LABELS = { page: '', block: () => '' };
/** A jump leaves this much room above the heading it goes to, as the book's scroll padding does. */
const JUMP_MARGIN = 0;

const headingLevel = (element: HTMLElement) => /^H([1-6])$/.exec(element.tagName)?.[1] ?? /\blive-md-h([1-6])\b/.exec(element.className)?.[1] ?? '1';
/** A heading's label as the reader sees it: the live editor's heading line may still show its `#` marks. */
const labelOf = (element: HTMLElement) => (element.textContent ?? '').replace(/\s+/g, ' ').trim().replace(/^#{1,6}\s+/, '');
const reducedMotion = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A list item's own text, without the lists nested in it. */
function ownText(element: HTMLElement): string {
  let text = '';
  for (const node of element.childNodes) {
    if (node instanceof HTMLElement && /^(?:UL|OL)$/.test(node.tagName)) continue;
    text += node.textContent ?? '';
  }
  return text;
}

/** How deep a block sits in lists and quotes, as the note's own minimap counts it: a list item one level in. */
function nesting(element: HTMLElement, root: HTMLElement): number {
  let depth = element.tagName === 'LI' ? 1 : 0;
  for (let parent = element.parentElement; parent && parent !== root; parent = parent.parentElement) {
    if (parent.tagName === 'LI' || parent.tagName === 'BLOCKQUOTE') depth++;
  }
  return depth;
}

/**
 * The rail of a reading view that scrolls rendered HTML, such as the book body (`.compilation-book`). It has no text of its own, so
 * every landmark is an element: its entries (`options.entries`, the book's chapters and note sections) and the headings of the notes
 * they show, the blocks of those notes for the minimap, each given a synthetic line in document order. Heights are the elements' own,
 * and the gap between two top-level entries is a rail break labelled with the entry that ends there, so the popover names the section.
 * Sections load and edit in place: a change to the DOM reads the landmarks again. A note's own editor (`EDITORS`) draws only part of
 * its note, so its note is read whole through the editor's rail and placed where the editor lies.
 */
export function domRailAdapter(scroller: HTMLElement, { entries }: DomRailOptions): RailAdapter {
  /** The spot of each synthetic line, from the last read of the landmarks; line N is `spots[N - 1]`. */
  let spots: Spot[] = [];
  /** Where an element (or an editor's line) was last seen, for one a section's re-render took away before the landmarks are read again. */
  const seen = new WeakMap<object, Extent>();
  const listeners = new Set<(change: RailChange) => void>();
  const notify = (change: RailChange) => {
    for (const listener of listeners) listener(change);
  };

  /** By section: where its elements lie within it, kept while it keeps its size, so a long book is not measured again element by element. */
  const kept = new WeakMap<HTMLElement, KeptPlaces>();
  /**
   * One reading of the view's geometry, for the spots of one call: the scroller, each section and each editor are measured once, and an
   * element is measured only where its section changed size since it last was.
   */
  const measuring = () => {
    const origin = scroller.getBoundingClientRect().top + scroller.clientTop - scroller.scrollTop;
    const units = new Map<HTMLElement, { top: number; kept: KeptPlaces; }>();
    const shifts = new Map<RailAdapter, number>();
    /** An element's top and bottom below `base`, a height in the viewport. */
    const measure = (element: HTMLElement, base: number): Extent => {
      const box = element.getBoundingClientRect();
      let bottom = box.bottom - base;
      // A list item's text ends where its nested list starts.
      const nested = element.tagName === 'LI' ? [...element.children].find(child => /^(?:UL|OL)$/.test(child.tagName)) : undefined;
      if (nested) bottom = Math.min(bottom, nested.getBoundingClientRect().top - base);
      return { top: box.top - base, bottom: Math.max(box.top - base, bottom) };
    };
    const unitOf = (unit: HTMLElement) => {
      let found = units.get(unit);
      if (!found) {
        const box = unit.getBoundingClientRect(), size = `${box.width}:${box.height}`;
        let places = kept.get(unit);
        if (places?.size !== size) kept.set(unit, places = { size, places: new WeakMap() });
        units.set(unit, found = { top: box.top - origin, kept: places });
      }
      return found;
    };
    /** An element's top and bottom within the scroller's content, as `scrollTop` counts them; `unit` is the section that holds it. */
    const extentOf = (element: HTMLElement, unit?: HTMLElement): Extent => {
      if (!element.isConnected) return seen.get(element) ?? { top: 0, bottom: 0 };
      let extent: Extent;
      if (unit?.isConnected) {
        const { top, kept: { places } } = unitOf(unit);
        let place = places.get(element);
        if (!place) places.set(element, place = measure(element, top + origin));
        extent = { top: top + place.top, bottom: top + place.bottom };
      } else extent = measure(element, origin);
      seen.set(element, extent);
      return extent;
    };
    /** A line of a note's editor: where its rail places it within the editor's own scroller, moved to where that scroller lies in the view. */
    const editorLineExtent = (spot: { rail: RailAdapter; line: number; }): Extent => {
      const own = spot.rail.scroller();
      if (!own?.isConnected) return seen.get(spot) ?? { top: 0, bottom: 0 };
      let shift = shifts.get(spot.rail);
      if (shift === undefined) shifts.set(spot.rail, shift = own.getBoundingClientRect().top + own.clientTop - own.scrollTop - origin);
      const [line] = spot.rail.extents([spot.line]);
      const extent = { top: line.top + shift, bottom: line.bottom + shift };
      seen.set(spot, extent);
      return extent;
    };
    return (spot: Spot | undefined): Extent => {
      if (!spot) return { top: 0, bottom: 0 };
      if ('rail' in spot) return editorLineExtent(spot);
      if ('element' in spot) return extentOf(spot.element, spot.unit);
      const y = (extentOf(spot.after).bottom + extentOf(spot.before).top) / 2;
      return { top: y, bottom: y };
    };
  };
  const sectionOf = (entry: HTMLElement) => entry.closest<HTMLElement>('section') ?? entry;

  const landmarks = (): RailContent => {
    const found = [...scroller.querySelectorAll<HTMLElement>(`${entries},${BLOCKS},${EDITORS}`)];
    const isEntry = (element: HTMLElement) => element.matches(entries);
    const entryLevels = found.filter(isEntry).map(element => Number(headingLevel(element)));
    const shallowest = Math.min(...entryLevels);
    const next: Spot[] = [], headings: RailHeading[] = [], breaks: RailBreak[] = [], blocks: RailBlock[] = [];
    /** The entries the walk is inside, the innermost last: a note heading goes one level under its entry. */
    const open: { element: HTMLElement; section: HTMLElement; depth: number; }[] = [];
    /** The note headings under each entry (or under none), held until their shallowest level is known. */
    const noteHeadings = new Map<HTMLElement | null, { base: number; list: { heading: RailHeading; level: number; }[]; }>();
    let topLevel: { section: HTMLElement; label: string; } | null = null;
    const line = (spot: Spot) => next.push(spot);
    /** The note heading `heading`, of level `level`, goes under the entry the walk is inside. */
    const noteHeading = (heading: RailHeading, level: number) => {
      headings.push(heading);
      const owner = open.at(-1) ?? null, group = noteHeadings.get(owner?.element ?? null) ?? { base: owner?.depth ?? 0, list: [] };
      group.list.push({ heading, level });
      noteHeadings.set(owner?.element ?? null, group);
    };
    /** The editor read whole, whose own elements are passed over. */
    let editor: HTMLElement | null = null;
    for (const element of found) {
      if (editor?.contains(element)) continue;
      // Nothing inside a block drawn whole, nor inside an entry's heading (its title).
      const whole = element.parentElement?.closest(OPAQUE_SELECTOR);
      if (whole && scroller.contains(whole)) continue;
      if (!isEntry(element) && element.closest(entries)) continue;
      while (open.length && !open.at(-1)!.section.contains(element)) open.pop();
      if (isEntry(element)) {
        const depth = Number(headingLevel(element)) - shallowest + 1, section = sectionOf(element), label = labelOf(element);
        if (depth === 1) {
          if (topLevel) breaks.push({ line: line({ after: topLevel.section, before: section }), label: topLevel.label });
          topLevel = { section, label };
        }
        headings.push({ line: line({ element, unit: section }), depth, label });
        open.push({ element, section, depth });
        continue;
      }
      if (element.matches(EDITORS)) {
        const rail = element instanceof HTMLTextAreaElement ? textareaRailAdapter(element, false, () => NO_LABELS) : editorRailOf(element);
        // A live editor with no rail to read it by (none in this view) is read by the lines it draws.
        if (!rail) continue;
        editor = element;
        const content = rail.landmarks();
        // Its headings and blocks in the note's order, each a line of the view.
        const marks = [...content.headings.map(heading => ({ at: heading.line, heading })), ...content.blocks.map(block => ({ at: block.line, block }))].sort((a, b) => a.at - b.at);
        for (const mark of marks) {
          if ('heading' in mark) noteHeading({ line: line({ rail, line: mark.heading.line }), depth: 1, label: mark.heading.label }, mark.heading.depth);
          else {
            const { block } = mark, start = line({ rail, line: block.line });
            blocks.push({ ...block, line: start, endLine: block.endLine > block.line ? line({ rail, line: block.endLine }) : start });
          }
        }
        continue;
      }
      // What a note shows is measured within the innermost entry's section that holds it.
      const unit = open.at(-1)?.section;
      if (element.matches(NOTE_HEADINGS)) {
        // A block's title its section marks as the entry's own is listed once, as the entry.
        if (!element.matches('[data-entry-title]')) noteHeading({ line: line({ element, unit }), depth: 1, label: labelOf(element) }, Number(headingLevel(element)));
        continue;
      }
      const opaque = OPAQUE.find(([selector]) => element.matches(selector));
      if (opaque) {
        const at = line({ element, unit });
        blocks.push({ kind: opaque[1], line: at, endLine: at, depth: nesting(element, scroller), length: 0 });
      } else if (element.tagName === 'BLOCKQUOTE') {
        const at = line({ element, unit });
        blocks.push({ kind: 'quote', line: at, endLine: at, depth: nesting(element, scroller), length: 0 });
      } else {
        // A list item whose text sits in paragraphs is drawn by those paragraphs.
        if (element.tagName === 'LI' && [...element.children].some(child => child.tagName === 'P')) continue;
        const text = (element.tagName === 'LI' ? ownText(element) : element.textContent ?? '').replace(/\s+/g, ' ').trim();
        if (!text) continue;
        const at = line({ element, unit });
        blocks.push({ kind: 'text', line: at, endLine: at, depth: element.classList.contains('cm-line') ? 0 : nesting(element, scroller), length: displayWidth(text) });
      }
    }
    // A note's headings go under its entry, its shallowest heading one level down.
    for (const { base, list } of noteHeadings.values()) {
      const least = Math.min(...list.map(item => item.level));
      for (const { heading, level } of list) heading.depth = Math.min(6, base + level - least + 1);
    }
    spots = next;
    return { headings, breaks, endLabel: topLevel?.label ?? null, blocks };
  };

  /** The first paragraph sets the minimap's row: its line height, and how many columns its width holds. */
  const metrics = () => {
    const sample = scroller.querySelector<HTMLElement>('p') ?? scroller;
    const style = getComputedStyle(sample), fontSize = Number.parseFloat(style.fontSize) || 16;
    const lineHeight = Number.parseFloat(style.lineHeight) || fontSize * 1.5;
    // A column is half an em: a wide character takes two and is about an em wide.
    return { lineHeight, columns: Math.max(20, Math.floor((sample.clientWidth || scroller.clientWidth) / (fontSize / 2))) };
  };

  return {
    scroller: () => scroller.isConnected ? scroller : null,
    landmarks,
    tops(places) {
      const extent = measuring();
      return places.map(place => extent(spots[place.line - 1]).top);
    },
    extents(lines) {
      const extent = measuring();
      return lines.map(line => extent(spots[line - 1]));
    },
    metrics,
    cursor: () => null,
    jumpTo(line) {
      // As the contents jump: the heading at the top of the body, smoothly unless the reader asked for less motion.
      const top = Math.max(0, measuring()(spots[line - 1]).top - JUMP_MARGIN);
      if (typeof scroller.scrollTo === 'function') scroller.scrollTo({ top, behavior: reducedMotion() ? 'auto' : 'smooth' });
      else scroller.scrollTop = top;
    },
    remeasure: () => notify('layout'),
    subscribe(listener) {
      listeners.add(listener);
      const layout = () => listener('layout');
      scroller.addEventListener('scroll', layout, { passive: true });
      // Images and editors change heights without a scroll: the content's size is watched along with the body's.
      const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(layout);
      const watch = () => {
        resize?.disconnect();
        resize?.observe(scroller);
        for (const child of scroller.children) resize?.observe(child);
      };
      watch();
      // Sections load, edit and leave in place: the landmarks are read again.
      const mutations = new MutationObserver(() => {
        watch();
        listener('doc');
      });
      mutations.observe(scroller, { childList: true, subtree: true, characterData: true });
      // Typing in a source textarea changes no element.
      const typed = (event: Event) => {
        if (event.target instanceof HTMLTextAreaElement && event.target.matches(EDITORS)) listener('doc');
      };
      scroller.addEventListener('input', typed);
      return () => {
        listeners.delete(listener);
        scroller.removeEventListener('input', typed);
        scroller.removeEventListener('scroll', layout);
        resize?.disconnect();
        mutations.disconnect();
      };
    },
  };
}
