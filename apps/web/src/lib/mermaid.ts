import type { PaletteMode, PaletteVariant } from './palettes.js';
import { getFamily, resolveMode } from './themes.js';

export const MERMAID_BLOCK_SELECTOR = '.note-mermaid';

export interface MermaidAppearance {
  familyId: string;
  mode: PaletteMode;
}

export type MermaidResult = { ok: true; svg: string; } | { ok: false; message: string; };

export interface MermaidOptions {
  /** Heading shown above a diagram's error message. */
  errorLabel?: string;
  /** Runs after each diagram settles, so a host can re-measure its layout. */
  onSettled?: () => void;
}

/** Blends an `#rrggbbaa` palette colour over its backdrop; Mermaid derives shades with colour maths that expect opaque hex. */
function opaque(color: string, backdrop: string): string {
  if (color.length !== 9) return color;
  const channels = (hex: string) => [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16));
  const alpha = parseInt(color.slice(7), 16) / 255;
  const over = channels(backdrop);
  return `#${channels(color).map((value, index) => Math.round(value * alpha + over[index] * (1 - alpha)).toString(16).padStart(2, '0')).join('')}`;
}

/** Mermaid's theming engine accepts hex only, so every value comes from a palette variant, flattened to opaque hex. */
export function mermaidThemeVariables(variant: PaletteVariant, fontFamily: string): Record<string, string> {
  const code = opaque(variant.codeBackground, variant.background);
  const [accent1, accent2, accent3, accent4, accent5, accent6] = variant.accents;
  return { fontFamily, background: variant.background, textColor: variant.text, lineColor: variant.muted, primaryColor: variant.background, primaryTextColor: variant.text, primaryBorderColor: variant.primary, secondaryColor: code, secondaryTextColor: variant.text, secondaryBorderColor: variant.border, tertiaryColor: variant.sidebar, tertiaryTextColor: variant.text, tertiaryBorderColor: variant.border, mainBkg: variant.background, nodeBorder: variant.primary, nodeTextColor: variant.text, clusterBkg: code, clusterBorder: variant.border, titleColor: variant.text, edgeLabelBackground: variant.surface, labelBackground: variant.surface, labelTextColor: variant.text, noteBkgColor: code, noteTextColor: variant.text, noteBorderColor: variant.border, actorBkg: variant.background, actorBorder: variant.primary, actorTextColor: variant.text, actorLineColor: variant.muted, signalColor: variant.muted, signalTextColor: variant.text, labelBoxBkgColor: variant.surface, labelBoxBorderColor: variant.border, activationBkgColor: code, activationBorderColor: variant.primary, sequenceNumberColor: variant.background, errorBkgColor: variant.danger, errorTextColor: variant.text, pie1: accent1, pie2: accent2, pie3: accent3, pie4: accent4, pie5: accent5, pie6: accent6, pieTitleTextColor: variant.text, pieSectionTextColor: variant.background, pieLegendTextColor: variant.text, pieStrokeColor: variant.surface, pieOuterStrokeColor: variant.border };
}

/** The palette family and mode the app is showing, as `applyTheme` published them on the root element. */
export function currentAppearance(): MermaidAppearance {
  const root = document.documentElement;
  const mode = root.getAttribute('data-theme-mode');
  return { familyId: getFamily(root.getAttribute('data-theme') ?? '').id, mode: mode === 'light' || mode === 'dark' ? mode : resolveMode('system') };
}

export function isMermaidInfo(info: string): boolean {
  return info.trim().split(/\s+/, 1)[0].toLowerCase() === 'mermaid';
}

/** The placeholder a `mermaid` fence renders to; the diagram itself is drawn after the HTML is mounted. */
export function createMermaidBlock(source: string): HTMLElement {
  const block = document.createElement('div');
  block.className = 'note-mermaid';
  block.dataset.mermaidSource = source;
  const pre = document.createElement('pre');
  pre.textContent = source;
  block.append(pre);
  return block;
}

const RESULT_LIMIT = 60;
const results = new Map<string, MermaidResult>();
let queue: Promise<unknown> = Promise.resolve();
let counter = 0;

function resultKey(source: string, appearance: MermaidAppearance, agent: boolean): string {
  return `${agent ? 'agent' : 'note'}\u0000${appearance.familyId}\u0000${appearance.mode}\u0000${source}`;
}

function cached(source: string, appearance: MermaidAppearance, agent: boolean): MermaidResult | undefined {
  const key = resultKey(source, appearance, agent);
  const hit = results.get(key);
  if (hit) {
    results.delete(key);
    results.set(key, hit);
  }
  return hit;
}

/** What Mermaid 12.2.0 read out of a diagram, as far as it can name something to load. */
interface ReadDiagram {
  type: string;
  db: { getData?: () => { nodes: { img?: unknown; shape?: string; }[]; }; getActors?: () => Map<string, { properties?: { icon?: unknown; }; }>; };
}

const imageNodes = ({ db }: ReadDiagram) => db.getData!().nodes.some(node => Boolean(node.img) || node.shape === 'imageSquare');
const nothing = () => false;
/**
 * Whether a diagram an agent wrote names something to load, by its kind, judged on what Mermaid read and not on the text: its own clean-up
 * joins what it cuts out of the text, so a search of the text can be got around. An image node is the one thing Mermaid loads through the
 * page itself, out of reach of the frame an agent's diagram is laid out in ({@link sealedContainer}). A kind that is not here has not been
 * looked at and is not drawn, so a kind a later Mermaid adds needs a look at what it loads first.
 */
const NAMES_A_RESOURCE: Record<string, (diagram: ReadDiagram) => boolean> = { 'flowchart-v2': imageNodes, 'flowchart-elk': imageNodes, swimlane: imageNodes, stateDiagram: imageNodes, classDiagram: imageNodes, er: imageNodes, requirement: imageNodes, mindmap: imageNodes, kanban: imageNodes, sequence: ({ db }) => [...db.getActors!().values()].some(actor => Boolean(actor.properties?.icon)), c4: nothing, gantt: nothing, gitGraph: nothing, journey: nothing, pie: nothing, quadrantChart: nothing, sankey: nothing, timeline: nothing, xychart: nothing };

/** Whether a style in the source names an address. The frame loads none of them, so such a diagram would only be drawn with holes. */
const STYLE_ADDRESS = /\b(?:url|src)\(|image-set\(|@import/i;

/** Mermaid settings a diagram's own source may not change when an agent wrote it: every one that takes CSS, HTML or a sanitizer. */
const AGENT_LOCKED = ['secure', 'securityLevel', 'startOnLoad', 'maxTextSize', 'suppressErrorRendering', 'maxEdges', 'dompurifyConfig', 'htmlLabels', 'flowchart', 'theme', 'themeCSS', 'themeVariables', 'fontFamily', 'altFontFamily'];
/** Fonts the system has, since an SVG shown as an image cannot use the page's own and its labels would not fit. */
const AGENT_FONT = "'PingFang TC', 'Microsoft JhengHei', 'Noto Sans CJK TC', system-ui, sans-serif";

/**
 * Where an agent's diagram is laid out, off screen. In its sandbox mode Mermaid measures inside a frame it adds here, which gets a policy
 * that lets it load and run nothing before anything is drawn in it.
 */
export function sealedContainer(): HTMLElement {
  const container = document.createElement('div');
  container.setAttribute('aria-hidden', 'true');
  container.style.cssText = 'position: fixed; top: 0; left: -9999px; width: 1200px; height: 800px; visibility: hidden;';
  container.appendChild = <T extends Node>(node: T): T => {
    Node.prototype.appendChild.call(container, node);
    if (node instanceof HTMLIFrameElement) {
      const frame = node.contentDocument!;
      const policy = frame.createElement('meta');
      policy.httpEquiv = 'Content-Security-Policy';
      policy.content = "default-src 'none'; style-src 'unsafe-inline'";
      frame.head.append(policy);
    }
    return node;
  };
  document.body.append(container);
  return container;
}

/** The SVG in what Mermaid's sandbox mode answers with: a frame whose address is the page around the SVG. */
function svgOfFrame(html: string): SVGSVGElement | null {
  const data = /;base64,([A-Za-z0-9+/=]+)"/.exec(html)?.[1];
  if (!data) return null;
  const page = new TextDecoder().decode(Uint8Array.from(atob(data), character => character.charCodeAt(0)));
  return new DOMParser().parseFromString(page, 'text/html').querySelector('svg');
}

/**
 * Renders a diagram an agent wrote, as the URL of an image. As an image it runs nothing, follows no link and loads nothing, whatever
 * its source says; it is laid out in a frame that cannot either, with its labels as plain text.
 */
export async function renderAgentMermaid(source: string, appearance: MermaidAppearance): Promise<{ ok: true; url: string; } | { ok: false; message: string; }> {
  if (STYLE_ADDRESS.test(source)) return { ok: false, message: '' };
  const result = await renderMermaid(source, appearance, true);
  if (!result.ok) return result;
  const svg = svgOfFrame(result.svg);
  if (!svg) return { ok: false, message: '' };
  // An image has no size of its own without one in pixels, and the diagram is shown at the size it was laid out for.
  const [, , width, height] = (svg.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number);
  if (width > 0 && height > 0) {
    svg.setAttribute('width', String(Math.ceil(width)));
    svg.setAttribute('height', String(Math.ceil(height)));
  }
  return { ok: true, url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}` };
}

/** Renders one diagram. Mermaid's configuration is global, so renders run one at a time under their own theme. */
export function renderMermaid(source: string, appearance: MermaidAppearance, agent = false): Promise<MermaidResult> {
  const hit = cached(source, appearance, agent);
  if (hit) return Promise.resolve(hit);
  const run = queue.then(async (): Promise<MermaidResult> => {
    const id = `mermaid-diagram-${++counter}`;
    const fontFamily = agent ? AGENT_FONT : getComputedStyle(document.body).fontFamily;
    const container = agent ? sealedContainer() : undefined;
    try {
      // Labels are sized from measured text, so the font faces covering this diagram's characters load first.
      await document.fonts?.load(`16px ${fontFamily}`, source);
      const { default: mermaid } = await import('mermaid');
      mermaid.initialize({ startOnLoad: false, securityLevel: agent ? 'sandbox' : 'strict', suppressErrorRendering: true, theme: 'base', look: 'classic', fontFamily, ...(agent ? { secure: AGENT_LOCKED, htmlLabels: false, dompurifyConfig: { ALLOWED_TAGS: ['br', 'b', 'strong', 'i', 'em'], ALLOWED_ATTR: [] } } : {}), flowchart: { wrappingWidth: 400, useMaxWidth: false, ...(agent ? { htmlLabels: false } : {}) }, themeVariables: mermaidThemeVariables(getFamily(appearance.familyId).variants[appearance.mode], fontFamily) });
      if (agent) {
        // Parsing first puts the source's own settings in force, so that it is judged as it would be drawn.
        await mermaid.mermaidAPI.parse(source);
        const diagram = await mermaid.mermaidAPI.getDiagramFromText(source) as unknown as ReadDiagram;
        if (NAMES_A_RESOURCE[diagram.type]?.(diagram) !== false) return { ok: false, message: '' };
      }
      const { svg } = await mermaid.render(id, source, container);
      return { ok: true, svg };
    } catch (error) {
      document.getElementById(`d${id}`)?.remove();
      return { ok: false, message: error instanceof Error ? error.message : String(error) };
    } finally {
      container?.remove();
    }
  });
  queue = run;
  return run.then(result => {
    results.set(resultKey(source, appearance, agent), result);
    if (results.size > RESULT_LIMIT) results.delete(results.keys().next().value!);
    return result;
  });
}

function showResult(block: HTMLElement, result: MermaidResult, options: MermaidOptions): void {
  block.classList.toggle('note-mermaid-failed', !result.ok);
  block.classList.add('note-mermaid-rendered');
  if (result.ok) {
    const canvas = document.createElement('div');
    canvas.className = 'note-mermaid-canvas';
    canvas.innerHTML = result.svg;
    block.replaceChildren(canvas);
    return;
  }
  const error = document.createElement('div');
  error.className = 'note-mermaid-error';
  error.setAttribute('role', 'alert');
  const heading = document.createElement('strong');
  heading.textContent = options.errorLabel ?? 'Diagram could not be rendered';
  const message = document.createElement('pre');
  message.textContent = result.message;
  error.append(heading, message);
  block.replaceChildren(error);
}

const latest = new WeakMap<HTMLElement, number>();

/** Draws one placeholder from its source; a render superseded by a newer one is dropped. */
export async function renderMermaidBlock(block: HTMLElement, appearance: MermaidAppearance, options: MermaidOptions = {}): Promise<void> {
  const ticket = (latest.get(block) ?? 0) + 1;
  latest.set(block, ticket);
  // The first draw reads the source from the placeholder's <pre>; later draws, and the editor's live preview, use the dataset.
  block.dataset.mermaidSource ??= block.querySelector('pre')?.textContent ?? '';
  const source = block.dataset.mermaidSource;
  const result = await renderMermaid(source, appearance);
  if (latest.get(block) !== ticket) return;
  showResult(block, result, options);
  options.onSettled?.();
}

/** Draws every diagram under `root` and resolves once all of them are in place. */
export async function renderMermaidBlocks(root: ParentNode, appearance: MermaidAppearance, options: MermaidOptions = {}): Promise<void> {
  await Promise.all([...root.querySelectorAll<HTMLElement>(MERMAID_BLOCK_SELECTOR)].map(block => renderMermaidBlock(block, appearance, options)));
}

/** Draws the diagrams under `root` and redraws them when the palette family or light/dark mode changes. */
export function hydrateMermaid(root: ParentNode, options: MermaidOptions = {}): () => void {
  if (!root.querySelector(MERMAID_BLOCK_SELECTOR)) return () => undefined;
  const draw = () => void renderMermaidBlocks(root, currentAppearance(), options);
  draw();
  const observer = new MutationObserver(draw);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-theme-mode'] });
  return () => observer.disconnect();
}
