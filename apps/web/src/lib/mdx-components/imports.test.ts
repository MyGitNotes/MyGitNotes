import { describe, expect, it } from 'vitest';
import { componentImports, withComponentImports } from './imports.js';

describe('componentImports', () => {
  it('reads default, named and renamed imports of a component file', () => {
    const source = ["import Chart from '../components/Chart.tsx'", 'import { Timeline, Gauge as G } from "./parts/Widgets.jsx";', "import Main, { Side } from './Layout.tsx'", '', '# Note'].join('\n');
    expect(componentImports(source, 'notes/essays/note.mdx')).toEqual([{ local: 'Chart', exported: 'default', file: 'notes/components/Chart.tsx' }, { local: 'Timeline', exported: 'Timeline', file: 'notes/essays/parts/Widgets.jsx' }, { local: 'G', exported: 'Gauge', file: 'notes/essays/parts/Widgets.jsx' }, { local: 'Main', exported: 'default', file: 'notes/essays/Layout.tsx' }, { local: 'Side', exported: 'Side', file: 'notes/essays/Layout.tsx' }]);
  });

  it('ignores Astro, bare npm, alias and .ts imports, as today', () => {
    const source = ['import YouTubeEmbed from "@/components/YouTubeEmbed.astro";', "import { LineChart } from 'recharts'", "import X from '@/components/X.tsx'", "import helper from './helper.ts'", "import './style.css'", "import * as All from './All.tsx'", "import type { Props } from './Chart.tsx'"].join('\n');
    expect(componentImports(source, 'notes/a/n.mdx')).toEqual([]);
  });

  it('resolves `../` against the note folder', () => {
    expect(componentImports("import C from '../../components/C.tsx'", 'notes/a/b/n.mdx')).toEqual([{ local: 'C', exported: 'default', file: 'notes/components/C.tsx' }]);
    expect(componentImports("import C from './x/../C.tsx'", 'n.mdx')).toEqual([{ local: 'C', exported: 'default', file: 'C.tsx' }]);
  });

  it('reports a specifier that leaves the repository root as an error entry', () => {
    expect(componentImports("import C from '../../C.tsx'", 'notes/n.mdx')).toEqual([{ local: 'C', exported: 'default', error: 'outside-repository', specifier: '../../C.tsx' }]);
    expect(componentImports("import C from '/abs/C.tsx'", 'notes/n.mdx')).toEqual([{ local: 'C', exported: 'default', error: 'outside-repository', specifier: '/abs/C.tsx' }]);
  });

  it('skips import lines inside code', () => {
    const source = "```js\nimport C from './C.tsx'\n```\n\n    import D from './D.tsx'\n";
    expect(componentImports(source, 'notes/n.mdx')).toEqual([]);
  });
});

describe('withComponentImports', () => {
  it("puts a .mdx note's component import lines before a part of it, and leaves code, other imports and other notes alone", () => {
    const source = ["import Chart from '../components/Chart.tsx'", "import { LineChart } from 'recharts'", '', '```mdx', "import Fake from './Fake.tsx'", '```', '', '## Later', '', '<Chart />'].join('\n');
    expect(withComponentImports(source, '<Chart />', 'notes/a/n.mdx')).toBe("import Chart from '../components/Chart.tsx'\n\n<Chart />");
    expect(withComponentImports(source, '<Chart />', 'notes/a/n.md')).toBe('<Chart />');
    expect(withComponentImports('# Plain', 'Body', 'notes/a/n.mdx')).toBe('Body');
  });
});
