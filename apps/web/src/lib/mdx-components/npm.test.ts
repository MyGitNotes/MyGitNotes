import { describe, expect, it, vi } from 'vitest';
import { linkComponent, npmSpecifier, packageJsonPaths, type ReadPackageJson, resolveNpm } from './npm.js';
import type { ComponentSource } from './source.js';

const FILE = 'notes/blog/components/GroundDemo.tsx';

/** A reader over `files` (path → package.json text); a path above `notebookRoot` is refused as outside the notebook. */
function reader(files: Record<string, string>, notebookRoot = 'notes'): ReadPackageJson & ReturnType<typeof vi.fn> {
  return vi.fn(async (path: string): Promise<ComponentSource> => {
    if (notebookRoot && !path.startsWith(`${notebookRoot}/`)) return { error: 'outside-notebook' };
    return path in files ? { content: files[path], hash: 'h' } : { error: 'missing' };
  });
}

const deps = (dependencies: Record<string, string>, more: Record<string, unknown> = {}) => JSON.stringify({ dependencies, ...more });

describe('npmSpecifier', () => {
  it('splits a bare specifier into the package name and its subpath, scoped or not', () => {
    expect(npmSpecifier('recharts')).toEqual({ name: 'recharts', subpath: '' });
    expect(npmSpecifier('logic-atlas/ground')).toEqual({ name: 'logic-atlas', subpath: '/ground' });
    expect(npmSpecifier('logic-atlas/ground/cases')).toEqual({ name: 'logic-atlas', subpath: '/ground/cases' });
    expect(npmSpecifier('@scope/pkg')).toEqual({ name: '@scope/pkg', subpath: '' });
    expect(npmSpecifier('@scope/pkg/sub/x.css')).toEqual({ name: '@scope/pkg', subpath: '/sub/x.css' });
    expect(npmSpecifier('lodash.debounce')).toEqual({ name: 'lodash.debounce', subpath: '' });
  });

  it('is null for anything that names no npm package', () => {
    for (const specifier of ['./a.tsx', '../a', '/a', 'node:fs', 'http://x.com/a.js', 'https://esm.sh/a', '@scope', '@scope/', 'a/../b', 'a//b', 'a/./b', 'a b', 'a?x=1', 'a#b', '.hidden', '_private', '']) expect(npmSpecifier(specifier), specifier).toBeNull();
  });
});

describe('packageJsonPaths', () => {
  it("lists each folder's package.json from the component's folder up to the repository root, nearest first", () => {
    expect(packageJsonPaths(FILE)).toEqual(['notes/blog/components/package.json', 'notes/blog/package.json', 'notes/package.json', 'package.json']);
    expect(packageJsonPaths('A.tsx')).toEqual(['package.json']);
  });
});

describe('resolveNpm', () => {
  it('builds the esm.sh URL from the version in the nearest package.json, with React left to the frame', async () => {
    const read = reader({ 'notes/blog/package.json': deps({ 'logic-atlas': '0.27.0' }) });
    expect(await resolveNpm('logic-atlas/ground', FILE, read)).toEqual({ url: 'https://esm.sh/logic-atlas@0.27.0/ground?external=react,react-dom' });
    expect(await resolveNpm('logic-atlas', FILE, read)).toEqual({ url: 'https://esm.sh/logic-atlas@0.27.0?external=react,react-dom' });
  });

  it('resolves a scoped package with a subpath', async () => {
    const read = reader({ 'notes/blog/components/package.json': deps({ '@visx/scale': '3.12.0' }) });
    expect(await resolveNpm('@visx/scale/lib/x', FILE, read)).toEqual({ url: 'https://esm.sh/@visx/scale@3.12.0/lib/x?external=react,react-dom' });
  });

  it('takes the nearest package.json, even one that lacks the package, and names it', async () => {
    const read = reader({ 'notes/blog/components/package.json': deps({ 'logic-atlas': '0.27.0' }), 'notes/blog/package.json': deps({ 'logic-atlas': '0.20.0', recharts: '2.15.0' }) });
    expect(await resolveNpm('logic-atlas/ground', FILE, read)).toEqual({ url: 'https://esm.sh/logic-atlas@0.27.0/ground?external=react,react-dom' });
    expect(await resolveNpm('recharts', FILE, read)).toEqual({ error: 'npm-missing', package: 'recharts', packageJson: 'notes/blog/components/package.json' });
  });

  it('reads dependencies, then peerDependencies, then devDependencies', async () => {
    const read = reader({ 'notes/package.json': JSON.stringify({ devDependencies: { a: '3.0.0', b: '3.0.0', c: '3.0.0' }, peerDependencies: { a: '2.0.0', b: '2.0.0' }, dependencies: { a: '1.0.0' } }) });
    expect(await resolveNpm('a', FILE, read)).toEqual({ url: 'https://esm.sh/a@1.0.0?external=react,react-dom' });
    expect(await resolveNpm('b', FILE, read)).toEqual({ url: 'https://esm.sh/b@2.0.0?external=react,react-dom' });
    expect(await resolveNpm('c', FILE, read)).toEqual({ url: 'https://esm.sh/c@3.0.0?external=react,react-dom' });
  });

  it('passes a range or tag through, escaped only where a URL needs it, and follows an npm: alias', async () => {
    const read = reader({ 'notes/package.json': deps({ caret: '^0.27.0', tilde: '~1.2.0', range: '>=1 <2', tag: 'latest', alias: 'npm:@scope/real@^4.1.0' }) });
    expect(await resolveNpm('caret/x', FILE, read)).toEqual({ url: 'https://esm.sh/caret@^0.27.0/x?external=react,react-dom' });
    expect(await resolveNpm('tilde', FILE, read)).toEqual({ url: 'https://esm.sh/tilde@~1.2.0?external=react,react-dom' });
    expect(await resolveNpm('range', FILE, read)).toEqual({ url: 'https://esm.sh/range@%3E%3D1%20%3C2?external=react,react-dom' });
    expect(await resolveNpm('tag', FILE, read)).toEqual({ url: 'https://esm.sh/tag@latest?external=react,react-dom' });
    expect(await resolveNpm('alias/sub', FILE, read)).toEqual({ url: 'https://esm.sh/@scope/real@^4.1.0/sub?external=react,react-dom' });
  });

  it('gives a stylesheet its raw URL, without ?external', async () => {
    const read = reader({ 'notes/package.json': deps({ 'logic-atlas': '0.27.0' }) });
    expect(await resolveNpm('logic-atlas/causal/style.css', FILE, read)).toEqual({ url: 'https://esm.sh/logic-atlas@0.27.0/causal/style.css' });
  });

  it('refuses a version esm.sh cannot load', async () => {
    const read = reader({ 'notes/package.json': deps({ w: 'workspace:*', f: 'file:../f', g: 'github:u/g', s: 'u/s', l: 'link:../l', e: '' }) });
    for (const name of ['w', 'f', 'g', 's', 'l', 'e']) expect(await resolveNpm(name, FILE, read)).toMatchObject({ error: 'npm-spec', package: name, packageJson: 'notes/package.json' });
  });

  it('names every package.json it looked for when none lists the package, and says where reading stopped at the notebook', async () => {
    expect(await resolveNpm('recharts', FILE, reader({}))).toEqual({ error: 'npm-none', package: 'recharts', searched: ['notes/blog/components/package.json', 'notes/blog/package.json', 'notes/package.json'], outside: true });
    const read = reader({}, 'notes/blog');
    expect(await resolveNpm('recharts', FILE, read)).toEqual({ error: 'npm-none', package: 'recharts', searched: ['notes/blog/components/package.json', 'notes/blog/package.json'], outside: true });
    expect(read).not.toHaveBeenCalledWith('package.json');
    expect(await resolveNpm('recharts', 'Top.tsx', reader({}, ''))).toEqual({ error: 'npm-none', package: 'recharts', searched: ['package.json'], outside: false });
  });

  it('says a package.json that is not JSON', async () => {
    const read = reader({ 'notes/package.json': '{ "dependencies": ' });
    expect(await resolveNpm('recharts', FILE, read)).toMatchObject({ error: 'package-json', packageJson: 'notes/package.json', message: expect.any(String) });
  });
});

describe('linkComponent', () => {
  const read = () => reader({ 'notes/package.json': deps({ 'logic-atlas': '0.27.0', recharts: '^2.15.0' }) });

  it('points each npm import at esm.sh and leaves React and URL imports as they are', async () => {
    const code = "import { useState } from 'react';\nimport { jsx } from \"react/jsx-runtime\";\nimport { GroundChecker } from 'logic-atlas/ground';\nimport * as R from 'recharts';\nimport u from 'https://esm.sh/u@1';\nexport { getGroundCase } from 'logic-atlas/ground/cases';\nconst lazy = () => import('recharts');\n";
    const linked = await linkComponent(code, FILE, read());
    expect(linked).toEqual({ stylesheets: [], code: "import { useState } from 'react';\nimport { jsx } from \"react/jsx-runtime\";\nimport { GroundChecker } from 'https://esm.sh/logic-atlas@0.27.0/ground?external=react,react-dom';\nimport * as R from 'https://esm.sh/recharts@^2.15.0?external=react,react-dom';\nimport u from 'https://esm.sh/u@1';\nexport { getGroundCase } from 'https://esm.sh/logic-atlas@0.27.0/ground/cases?external=react,react-dom';\nconst lazy = () => import(\"https://esm.sh/recharts@^2.15.0?external=react,react-dom\");\n" });
  });

  it('turns a CSS import, bare or by URL, into a stylesheet for the frame and drops it from the module', async () => {
    const code = "import 'logic-atlas/causal/style.css';\nimport \"logic-atlas/ground/style.css\";\nimport 'https://cdn.example.com/a.css?v=2';\nexport default 1;\n";
    expect(await linkComponent(code, FILE, read())).toEqual({ code: ';\n;\n;\nexport default 1;\n', stylesheets: ['https://esm.sh/logic-atlas@0.27.0/causal/style.css', 'https://esm.sh/logic-atlas@0.27.0/ground/style.css', 'https://cdn.example.com/a.css?v=2'] });
  });

  it('lists relative, http:, node: and bound CSS imports as imports a frame may not load', async () => {
    const code = "import a from './a.tsx';\nimport b from 'http://example.com/b.js';\nimport fs from 'node:fs';\nimport styles from 'logic-atlas/causal/style.css';\nexport { e } from '../e.js';\n";
    expect(await linkComponent(code, FILE, read())).toEqual({ error: 'imports', specifiers: ['./a.tsx', 'http://example.com/b.js', 'node:fs', 'logic-atlas/causal/style.css', '../e.js'] });
  });

  it('answers the first npm failure', async () => {
    expect(await linkComponent("import x from 'left-pad';\n", FILE, read())).toEqual({ error: 'npm-missing', package: 'left-pad', packageJson: 'notes/package.json' });
  });

  it('reads each package.json once for several imports of one package', async () => {
    const counted = read();
    await linkComponent("import 'logic-atlas/causal/style.css';\nimport { a } from 'logic-atlas/ground';\nimport { b } from 'logic-atlas/ground/cases';\n", FILE, counted);
    expect(counted.mock.calls.map(([path]) => path)).toEqual(['notes/blog/components/package.json', 'notes/blog/package.json', 'notes/package.json']);
  });
});
