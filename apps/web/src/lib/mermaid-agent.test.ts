// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mermaidLoads, renderAgentMermaid, renderMermaid } from './mermaid.js';

const mermaid = vi.hoisted(() => ({ initialize: vi.fn(), render: vi.fn() }));
vi.mock('mermaid', () => ({ default: mermaid }));

const appearance = { familyId: 'flexoki', mode: 'light' } as const;
/** What Mermaid's sandbox mode does with the element it is given: it adds a frame, draws in it, and answers with a frame holding the SVG. */
const drawInFrame = (svg: string, seen: (frame: HTMLIFrameElement) => void) => async (id: string, _source: string, container: HTMLElement) => {
  const frame = container.appendChild(container.ownerDocument.createElement('iframe'));
  frame.id = `i${id}`;
  seen(frame);
  const page = String.fromCharCode(...new TextEncoder().encode(`<body style="margin:0">${svg}</body>`));
  return { svg: `<iframe src="data:text/html;charset=UTF-8;base64,${btoa(page)}" sandbox=""></iframe>` };
};

describe('a diagram an agent wrote', () => {
  beforeEach(() => {
    mermaid.initialize.mockReset();
    mermaid.render.mockReset();
  });

  it('is laid out in a frame that may load and run nothing, with settings it cannot change, and becomes an image of its own size', async () => {
    let policy: string | null | undefined;
    mermaid.render.mockImplementation(drawInFrame('<svg viewBox="0 0 120.4 80"><text>讀完？</text></svg>', frame => (policy = frame.isConnected ? frame.contentDocument!.head.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content') : undefined)));
    const result = await renderAgentMermaid('flowchart TD\n  A[讀完？]', appearance);
    expect(policy).toBe("default-src 'none'; style-src 'unsafe-inline'");
    expect(mermaid.initialize.mock.calls[0][0]).toMatchObject({ securityLevel: 'sandbox', htmlLabels: false, secure: expect.arrayContaining(['secure', 'securityLevel', 'dompurifyConfig', 'htmlLabels', 'themeCSS', 'themeVariables']) });
    const url = (result as { url: string; }).url;
    expect(url).toMatch(/^data:image\/svg\+xml;charset=utf-8,/);
    const image = new DOMParser().parseFromString(decodeURIComponent(url.slice(url.indexOf(',') + 1)), 'image/svg+xml').documentElement;
    expect([image.getAttribute('width'), image.getAttribute('height'), image.textContent]).toEqual(['121', '80', '讀完？']);
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('leaves nothing behind in the page when it cannot be drawn', async () => {
    mermaid.render.mockImplementation(async (_id: string, _source: string, container: HTMLElement) => {
      container.appendChild(document.createElement('iframe'));
      throw new Error('Parse error');
    });
    expect(await renderAgentMermaid('flowchart ??', appearance)).toEqual({ ok: false, message: 'Parse error' });
    expect(document.querySelector('iframe')).toBeNull();
  });

  it("does not change how a note's own diagram is drawn", async () => {
    mermaid.render.mockResolvedValue({ svg: '<svg></svg>' });
    expect(await renderMermaid('flowchart TD\n  A', appearance)).toEqual({ ok: true, svg: '<svg></svg>' });
    expect(mermaid.initialize.mock.calls[0][0]).toMatchObject({ securityLevel: 'strict' });
    expect(mermaid.initialize.mock.calls[0][0]).not.toHaveProperty('secure');
    expect(mermaid.render.mock.calls[0][2]).toBeUndefined();
  });

  it.each([
    'flowchart TD\n  A@{ img: "https://evil.example/a.png", label: "x" }',
    'flowchart TD\n  A@{ "\\x69mg": "https://evil.example/a.png" }',
    // What closes the braces for a simple search is only a label here.
    'flowchart TD\n  A@{ label: "}", img: "https://evil.example/a.png" }',
    // Mermaid cuts a directive out of a line, which joins what is around it.
    'flowchart TD\n  A@{ i%%{x}%%mg: "https://evil.example/a.png" }',
    'flowchart TD\n  A@%%{x}%%{ i: 1 }',
    'sequenceDiagram\n  participant A\n  properties A: {"icon": "https://evil.example/a.png"}',
    'flowchart TD\n  A\n  style A fill:url(https://evil.example/a.svg)',
    'flowchart TD\n  A\n  classDef x background:\\75rl(//evil.example)',
    '%%{init: {"themeCSS": "@import \'https://evil.example/a.css\'"}}%%\nflowchart TD\n  A',
    'flowchart TD\n  A\n  style A background:image-set("https://evil.example/a.png" 1x)',
  ])('is not drawn when it could load something: %s', async source => {
    expect(mermaidLoads(source)).toBe(true);
    expect((await renderAgentMermaid(source, appearance)).ok).toBe(false);
    expect(mermaid.render).not.toHaveBeenCalled();
  });

  it.each(['flowchart TD\n  A[Read the URL (once)] -->|yes| B["Line one<br/>line two"]\n  B --> C@{ shape: rounded, label: "Docker" }', 'sequenceDiagram\n  A->>B: GET https://example.com/a\\n200', '%%{init: {"look": "classic"}}%%\nflowchart TD\n  A --> B'])('is drawn when it only holds words: %s', source => {
    expect(mermaidLoads(source)).toBe(false);
  });
});
