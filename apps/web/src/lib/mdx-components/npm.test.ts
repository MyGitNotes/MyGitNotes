import { describe, expect, it, vi } from 'vitest';
import { linkComponent, npmSpecifier, type PackageJsonEntry, packageJsonPaths, type ReadDependencies, resolveNpm } from './npm.js';

const FILE = 'notes/blog/components/GroundDemo.tsx';

/** The server's answer for `files` (path → its dependency maps), nearest first, as `/api/files/package-dependencies` gives it. */
function answer(files: Record<string, Omit<PackageJsonEntry, 'path'>>): PackageJsonEntry[] {
  return packageJsonPaths(FILE).filter(path => path in files).map(path => ({ path, ...files[path] }) as PackageJsonEntry);
}

/** A dependency reader that answers `files`, counting its calls. */
function reader(files: Record<string, Omit<PackageJsonEntry, 'path'>>) {
  return vi.fn<ReadDependencies>(async () => ({ packages: answer(files) }));
}

const deps = (dependencies: Record<string, string>) => ({ dependencies });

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
  it('builds the esm.sh URL from the version in the nearest package.json, with React left to the frame', () => {
    const packages = answer({ 'notes/blog/package.json': deps({ 'logic-atlas': '0.27.0' }) });
    expect(resolveNpm('logic-atlas/ground', FILE, packages)).toEqual({ url: 'https://esm.sh/logic-atlas@0.27.0/ground?external=react,react-dom' });
    expect(resolveNpm('logic-atlas', FILE, packages)).toEqual({ url: 'https://esm.sh/logic-atlas@0.27.0?external=react,react-dom' });
  });

  it('resolves a scoped package with a subpath', () => {
    const packages = answer({ 'notes/blog/components/package.json': deps({ '@visx/scale': '3.12.0' }) });
    expect(resolveNpm('@visx/scale/lib/x', FILE, packages)).toEqual({ url: 'https://esm.sh/@visx/scale@3.12.0/lib/x?external=react,react-dom' });
  });

  it('takes the nearest package.json, even one that lacks the package, and names it', () => {
    const packages = answer({ 'notes/blog/components/package.json': deps({ 'logic-atlas': '0.27.0' }), 'notes/blog/package.json': deps({ 'logic-atlas': '0.20.0', recharts: '2.15.0' }) });
    expect(resolveNpm('logic-atlas/ground', FILE, packages)).toEqual({ url: 'https://esm.sh/logic-atlas@0.27.0/ground?external=react,react-dom' });
    expect(resolveNpm('recharts', FILE, packages)).toEqual({ error: 'npm-missing', package: 'recharts', packageJson: 'notes/blog/components/package.json' });
    // The order the answer lists them in does not matter: nearness is the path's.
    expect(resolveNpm('recharts', FILE, [...packages].reverse())).toEqual({ error: 'npm-missing', package: 'recharts', packageJson: 'notes/blog/components/package.json' });
  });

  it('takes a package.json above the notebook root, up to the repository root', () => {
    expect(resolveNpm('logic-atlas/ground', FILE, answer({ 'package.json': deps({ 'logic-atlas': '0.27.0' }) }))).toEqual({ url: 'https://esm.sh/logic-atlas@0.27.0/ground?external=react,react-dom' });
  });

  it('reads dependencies, then peerDependencies, then devDependencies', () => {
    const packages = answer({ 'notes/package.json': { devDependencies: { a: '3.0.0', b: '3.0.0', c: '3.0.0' }, peerDependencies: { a: '2.0.0', b: '2.0.0' }, dependencies: { a: '1.0.0' } } });
    expect(resolveNpm('a', FILE, packages)).toEqual({ url: 'https://esm.sh/a@1.0.0?external=react,react-dom' });
    expect(resolveNpm('b', FILE, packages)).toEqual({ url: 'https://esm.sh/b@2.0.0?external=react,react-dom' });
    expect(resolveNpm('c', FILE, packages)).toEqual({ url: 'https://esm.sh/c@3.0.0?external=react,react-dom' });
  });

  it('passes a range or tag through, escaped only where a URL needs it, and follows an npm: alias', () => {
    const packages = answer({ 'notes/package.json': deps({ caret: '^0.27.0', tilde: '~1.2.0', range: '>=1 <2', tag: 'latest', alias: 'npm:@scope/real@^4.1.0' }) });
    expect(resolveNpm('caret/x', FILE, packages)).toEqual({ url: 'https://esm.sh/caret@^0.27.0/x?external=react,react-dom' });
    expect(resolveNpm('tilde', FILE, packages)).toEqual({ url: 'https://esm.sh/tilde@~1.2.0?external=react,react-dom' });
    expect(resolveNpm('range', FILE, packages)).toEqual({ url: 'https://esm.sh/range@%3E%3D1%20%3C2?external=react,react-dom' });
    expect(resolveNpm('tag', FILE, packages)).toEqual({ url: 'https://esm.sh/tag@latest?external=react,react-dom' });
    expect(resolveNpm('alias/sub', FILE, packages)).toEqual({ url: 'https://esm.sh/@scope/real@^4.1.0/sub?external=react,react-dom' });
  });

  it('takes an npm: alias only to a package name npm can have, so nothing reaches the URL unescaped', () => {
    const packages = answer({ 'notes/package.json': deps({ scoped: 'npm:@scope/pkg@^1', plain: 'npm:real@2', query: 'npm:a?target=es5&external=@1', code: "npm:a';globalThis.pwn=1;'@1", hash: 'npm:a#b@1', spaced: 'npm:a b@1', sub: 'npm:a/sub@1', bare: 'npm:a' }) });
    expect(resolveNpm('scoped', FILE, packages)).toEqual({ url: 'https://esm.sh/@scope/pkg@^1?external=react,react-dom' });
    expect(resolveNpm('plain/x', FILE, packages)).toEqual({ url: 'https://esm.sh/real@2/x?external=react,react-dom' });
    for (const name of ['query', 'code', 'hash', 'spaced', 'sub', 'bare']) expect(resolveNpm(name, FILE, packages), name).toMatchObject({ error: 'npm-spec', package: name, packageJson: 'notes/package.json' });
  });

  it('gives a stylesheet its raw URL, without ?external', () => {
    expect(resolveNpm('logic-atlas/causal/style.css', FILE, answer({ 'notes/package.json': deps({ 'logic-atlas': '0.27.0' }) }))).toEqual({ url: 'https://esm.sh/logic-atlas@0.27.0/causal/style.css' });
  });

  it('refuses a version esm.sh cannot load', () => {
    const packages = answer({ 'notes/package.json': deps({ w: 'workspace:*', f: 'file:../f', g: 'github:u/g', s: 'u/s', l: 'link:../l', e: '' }) });
    for (const name of ['w', 'f', 'g', 's', 'l', 'e']) expect(resolveNpm(name, FILE, packages)).toMatchObject({ error: 'npm-spec', package: name, packageJson: 'notes/package.json' });
  });

  it('names every package.json it looked for, up to the repository root, when none is there', () => {
    expect(resolveNpm('recharts', FILE, [])).toEqual({ error: 'npm-none', package: 'recharts', searched: ['notes/blog/components/package.json', 'notes/blog/package.json', 'notes/package.json', 'package.json'] });
  });

  it('says a nearest package.json that is not JSON', () => {
    expect(resolveNpm('recharts', FILE, [{ path: 'notes/package.json', error: 'invalid-json' }, { path: 'package.json', dependencies: { recharts: '2' } }])).toEqual({ error: 'package-json', packageJson: 'notes/package.json' });
  });
});

describe('linkComponent', () => {
  const read = () => reader({ 'notes/package.json': deps({ 'logic-atlas': '0.27.0', recharts: '^2.15.0' }) });

  it('asks for the package versions only when the module imports an npm package', async () => {
    const counted = read();
    await linkComponent("import { useState } from 'react';\nimport u from 'https://esm.sh/u@1';\n", FILE, counted);
    expect(counted).not.toHaveBeenCalled();
  });

  it('says the package versions could not be read', async () => {
    expect(await linkComponent("import x from 'recharts';\n", FILE, async () => ({ error: 'unreadable', message: 'HTTP 500' }))).toEqual({ error: 'npm-read', message: 'HTTP 500' });
  });

  it('points each npm import at esm.sh and leaves React and URL imports as they are', async () => {
    const code = "import { useState } from 'react';\nimport { jsx } from \"react/jsx-runtime\";\nimport { GroundChecker } from 'logic-atlas/ground';\nimport * as R from 'recharts';\nimport u from 'https://esm.sh/u@1';\nexport { getGroundCase } from 'logic-atlas/ground/cases';\nconst lazy = () => import('recharts');\n";
    const linked = await linkComponent(code, FILE, read());
    expect(linked).toEqual({ stylesheets: [], code: 'import { useState } from \'react\';\nimport { jsx } from "react/jsx-runtime";\nimport { GroundChecker } from "https://esm.sh/logic-atlas@0.27.0/ground?external=react,react-dom";\nimport * as R from "https://esm.sh/recharts@^2.15.0?external=react,react-dom";\nimport u from \'https://esm.sh/u@1\';\nexport { getGroundCase } from "https://esm.sh/logic-atlas@0.27.0/ground/cases?external=react,react-dom";\nconst lazy = () => import("https://esm.sh/recharts@^2.15.0?external=react,react-dom");\n' });
  });

  it('turns a CSS import, bare or by URL, into a stylesheet for the frame and drops it from the module', async () => {
    const code = "import 'logic-atlas/causal/style.css';\nimport \"logic-atlas/ground/style.css\";\nimport 'https://cdn.example.com/a.css?v=2';\nexport default 1;\n";
    expect(await linkComponent(code, FILE, read())).toEqual({ code: ';\n;\n;\nexport default 1;\n', stylesheets: ['https://esm.sh/logic-atlas@0.27.0/causal/style.css', 'https://esm.sh/logic-atlas@0.27.0/ground/style.css', 'https://cdn.example.com/a.css?v=2'] });
  });

  it('lists relative, http:, node: and bound CSS imports as imports a frame may not load', async () => {
    const code = "import a from './a.tsx';\nimport b from 'http://example.com/b.js';\nimport fs from 'node:fs';\nimport styles from 'logic-atlas/causal/style.css';\nexport { e } from '../e.js';\n";
    expect(await linkComponent(code, FILE, read())).toEqual({ error: 'imports', specifiers: ['./a.tsx', 'http://example.com/b.js', 'node:fs', 'logic-atlas/causal/style.css', '../e.js'] });
  });

  it('writes each URL as a quoted literal over the whole specifier, and links no alias that would splice code into the module', async () => {
    const linked = await linkComponent('import a from \'recharts\';\nimport b from "recharts";\n', FILE, read());
    expect(linked).toEqual({ stylesheets: [], code: 'import a from "https://esm.sh/recharts@^2.15.0?external=react,react-dom";\nimport b from "https://esm.sh/recharts@^2.15.0?external=react,react-dom";\n' });
    const evil = reader({ 'notes/package.json': deps({ x: "npm:a';globalThis.pwn=1;'@1", y: 'npm:a?target=es5&external=@1' }) });
    expect(await linkComponent("import x from 'x';\n", FILE, evil)).toMatchObject({ error: 'npm-spec', package: 'x' });
    expect(await linkComponent("import y from 'y';\n", FILE, evil)).toMatchObject({ error: 'npm-spec', package: 'y' });
  });

  it('answers the first npm failure', async () => {
    expect(await linkComponent("import x from 'left-pad';\n", FILE, read())).toEqual({ error: 'npm-missing', package: 'left-pad', packageJson: 'notes/package.json' });
  });

  it('asks for the package versions once for several imports', async () => {
    const counted = read();
    await linkComponent("import 'logic-atlas/causal/style.css';\nimport { a } from 'logic-atlas/ground';\nimport { b } from 'recharts';\n", FILE, counted);
    expect(counted).toHaveBeenCalledTimes(1);
  });
});
