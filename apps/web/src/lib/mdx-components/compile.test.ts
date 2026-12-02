import { describe, expect, it } from 'vitest';
import { compileComponent, compileInstance } from './compile.js';

const CHART = "import { useState } from 'react';\n\ninterface Props { data: number[]; title?: string; }\n\nexport default function Chart({ data, title }: Props) {\n  const [n] = useState<number>(data.length);\n  return <figure><figcaption>{title}</figcaption>{n}</figure>;\n}\n";

describe('compileComponent', () => {
  it('compiles TSX to a module that imports the automatic JSX runtime', async () => {
    const result = await compileComponent('nb', 'notes/components/Chart.tsx', { content: CHART, hash: 'h1' });
    expect('code' in result).toBe(true);
    const { code } = result as { code: string; };
    expect(code).toContain('from "react/jsx-runtime"');
    expect(code).toContain("from 'react'");
    expect(code).not.toContain('interface Props');
    expect(code).not.toMatch(/<figure/);
  });

  it('reads a .jsx file as JavaScript', async () => {
    const result = await compileComponent('nb', 'notes/components/Hi.jsx', { content: 'export const Hi = ({ who }) => <b>{who}</b>;\n', hash: 'h' });
    expect((result as { code: string; }).code).toContain('react/jsx-runtime');
  });

  it('lists each import a frame may not load, and leaves an npm package for the link step', async () => {
    const source = "import a from './a.tsx';\nimport b from 'lodash';\nimport c from 'http://example.com/c.js';\nimport d from 'https://esm.sh/d@1';\nimport { createRoot } from 'react-dom/client';\nexport { e } from '../e.js';\nconst f = () => import('node:fs');\nexport default () => <i>{String(a ?? b ?? c ?? d ?? createRoot ?? f)}</i>;\n";
    expect(await compileComponent('nb', 'notes/x/Bad.tsx', { content: source, hash: 'h' })).toEqual({ error: 'imports', specifiers: ['./a.tsx', 'http://example.com/c.js', '../e.js', 'node:fs'] });
  });

  it('reports a syntax error with its message', async () => {
    const result = await compileComponent('nb', 'notes/x/Broken.tsx', { content: 'export default () => <div>;\n', hash: 'h' });
    expect(result).toMatchObject({ error: 'compile', message: expect.stringMatching(/\(\d+:\d+\)/) });
  });

  it('answers the same result for a second compile of the same file and hash, and compiles a new hash again', async () => {
    const first = await compileComponent('nb', 'notes/components/Same.tsx', { content: CHART, hash: 'same' });
    expect(await compileComponent('nb', 'notes/components/Same.tsx', { content: CHART, hash: 'same' })).toBe(first);
    expect(await compileComponent('nb', 'notes/components/Same.tsx', { content: CHART, hash: 'other' })).not.toBe(first);
    expect(await compileComponent('other-nb', 'notes/components/Same.tsx', { content: CHART, hash: 'same' })).not.toBe(first);
  });
});

describe('compileInstance', () => {
  it('builds the instance module of a self-closing tag, which passes no children', async () => {
    const result = await compileInstance('<Chart data={[3, 1, 4]} title="π" format={(v) => v > 1 ? `${v}%` : "<1"} />', 'Chart', 'default');
    const { code } = result as { code: string; };
    expect(code).toContain("import Chart from '@mgn/component';");
    expect(code).toContain('react/jsx-runtime');
    expect(code).toContain('export default (children) =>');
    expect(code).toContain('data: [3, 1, 4]');
    expect(code).not.toContain('children:');
  });

  it("passes children to a tag that has them and imports a named export under the note's name", async () => {
    const { code } = await compileInstance('<T start="2026-01">', 'T', 'Timeline') as { code: string; };
    expect(code).toContain("import { Timeline as T } from '@mgn/component';");
    expect(code).toMatch(/children: children/);
  });

  it("drops Astro's client: and server: directives and passes any other namespaced attribute as a prop of that name", async () => {
    const openTag = '<GroundFigure client:visible as="table"\n  rows={[{ id: "eiffel-self", pair: ["eiffel", "eiffel"] }]} server:defer xml:lang="zh" data:on={1 > 0} />';
    const result = await compileInstance(openTag, 'GroundFigure', 'default');
    expect(result).not.toHaveProperty('error');
    const { code } = result as { code: string; };
    expect(code).not.toContain('client');
    expect(code).not.toContain('server');
    expect(code).toContain('as: "table"');
    expect(code).toContain('"xml:lang": "zh"');
    expect(code).toContain('"data:on": (1 > 0)');
  });

  it('refuses an open tag that is not one tag of the name, a bad name, and an import inside the tag', async () => {
    expect(await compileInstance('<Chart />; fetch("https://x")', 'Chart', 'default')).toEqual({ error: 'tag' });
    expect(await compileInstance('<Other />', 'Chart', 'default')).toEqual({ error: 'tag' });
    expect(await compileInstance('<chart />', 'chart', 'default')).toEqual({ error: 'tag' });
    expect(await compileInstance('<Chart />', 'Chart', 'a-b')).toEqual({ error: 'tag' });
    expect(await compileInstance('<Chart a={import("./x.tsx")} />', 'Chart', 'default')).toEqual({ error: 'imports', specifiers: ['./x.tsx'] });
  });
});
