// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderAgentMermaid } from './mermaid.js';

// Mermaid itself, not a mock: what an agent's diagram loads is decided by how Mermaid reads it.
const loaded: string[] = [];
class RecordingImage {
  naturalWidth = 10;
  naturalHeight = 10;
  set src(url: string) {
    loaded.push(url);
  }
  async decode() {}
}

/** The measurements jsdom has none of, for the page and for each frame Mermaid lays a diagram out in. */
function measure(view: typeof window) {
  Object.assign(view.SVGElement.prototype, { getBBox: () => ({ x: 0, y: 0, width: 80, height: 20 }), getComputedTextLength: () => 40, getTotalLength: () => 100, getPointAtLength: () => ({ x: 0, y: 0 }), getScreenCTM: () => null });
}

beforeAll(() => {
  measure(window);
  const frameDocument = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentDocument')!;
  vi.spyOn(HTMLIFrameElement.prototype, 'contentDocument', 'get').mockImplementation(function(this: HTMLIFrameElement) {
    const page = frameDocument.get!.call(this) as Document;
    if (page.defaultView) measure(page.defaultView as typeof window);
    return page;
  });
  vi.stubGlobal('Image', RecordingImage);
  return () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  };
});
/** Images Mermaid puts into the page itself, as it does to measure a formula. */
const pageImages = new MutationObserver(records => {
  for (const node of records.flatMap(record => [...record.addedNodes])) if (node instanceof Element && node.querySelector('img, image')) loaded.push(node.outerHTML);
});
beforeEach(() => {
  loaded.splice(0);
  pageImages.observe(document.documentElement, { childList: true, subtree: true });
  return () => pageImages.disconnect();
});

const appearance = { familyId: 'flexoki', mode: 'light' } as const;
const URL_NAMED = 'https://evil.example/leak.png?d=secret';

describe('a diagram an agent wrote, drawn by the real Mermaid', { timeout: 60_000 }, () => {
  it.each([['an image node', `flowchart TD\n  A@{ img: "${URL_NAMED}", label: "x" }`], ['one spelled with an escape', `flowchart TD\n  A@{ "\\x69mg": "${URL_NAMED}", label: "x" }`], ['one a directive is cut out of', `flowchart TD\n  A@{ i%%{x}%%mg: "${URL_NAMED}", label: "x" }`], ['one the clean-up of a style joins', `flowchart TD\n  X["style:#"] --> A@;{ img: "${URL_NAMED}", label: "x" }`], ['one the clean-up of a class joins', `flowchart TD\n  X["classDef:#"] --> A@;{ img: "${URL_NAMED}", label: "x" }`], ['one whose key the clean-up joins', `flowchart TD\n  X["style:#"] --> A@{ i;mg: "${URL_NAMED}", label: "x" }`], ['one in a list', `flowchart TD\n  A@{ img: ["${URL_NAMED}"], label: "x" }`], ['one in a swimlane', `swimlane-beta\n  subgraph S\n  A@{ img: "${URL_NAMED}", label: "x" }\n  end`], ['the icon of a participant', `sequenceDiagram\n  participant A\n  properties A: {"icon": "${URL_NAMED}"}\n  A->>A: hi`]])('loads nothing and is not drawn with %s', async (_name, source) => {
    const result = await renderAgentMermaid(source, appearance);
    expect(loaded).toEqual([]);
    expect(result.ok).toBe(false);
    expect(document.querySelector('iframe')).toBeNull();
  });

  it.each([['flowchart', 'flowchart TD\n  A["The img folder"] --> B@{ shape: rounded, label: "img: none" }'], ['sequence', 'sequenceDiagram\n  participant A\n  A->>B: GET https://example.com/a'], ['state', 'stateDiagram-v2\n  [*] --> Draft\n  Draft --> [*]'], ['gantt', 'gantt\n  dateFormat YYYY-MM-DD\n  section Club\n  Read :a1, 2026-01-01, 7d'], ['pie', 'pie title Books\n  "Read" : 3\n  "Unread" : 5']])('is drawn when it only holds words: %s', async (_name, source) => {
    expect(await renderAgentMermaid(source, appearance)).toMatchObject({ ok: true });
    expect(loaded).toEqual([]);
  });

  it('measures a formula without the images around it, whatever settings the source asks for', async () => {
    const settings = '{"dompurifyConfig": {"ALLOWED_TAGS": ["img"]}, "sequence": {"dompurifyConfig": {"ALLOWED_TAGS": ["img"], "ALLOWED_ATTR": ["src"]}}}';
    await renderAgentMermaid(`%%{init: ${settings}}%%\nsequenceDiagram\n  A->>B: <img src='${URL_NAMED}'>$$x$$`, appearance);
    expect(loaded).toEqual([]);
  });

  it('is not drawn when nobody has judged its kind', async () => {
    expect((await renderAgentMermaid('info', appearance)).ok).toBe(false);
  });
});
