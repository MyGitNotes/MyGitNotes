import { init, parse } from 'es-module-lexer';
import { expect, it } from 'vitest';
import { mdxFramePlugin } from './mdx-frame-plugin.js';

interface Emitted {
  fileName: string;
  source: string;
}
/** The hooks the build calls, as this plugin defines them. */
interface BuildHooks {
  config(config: { base?: string; }): Promise<{ define: Record<string, string>; }>;
  generateBundle(this: { emitFile(file: Emitted): void; }): void;
}

it('emits one hashed classic script without a top-level import or export, and gives its URL to the app', async () => {
  // SAFETY: the plugin defines config and generateBundle as methods; Vite's Plugin type allows other shapes of them.
  const plugin = mdxFramePlugin() as unknown as BuildHooks;
  const { define } = await plugin.config({});
  const emitted: Emitted[] = [];
  plugin.generateBundle.call({ emitFile: file => void emitted.push(file) });
  expect(emitted).toHaveLength(1);
  const [{ fileName, source }] = emitted;
  expect(fileName).toMatch(/^assets\/mdx-frame-[0-9a-f]{16}\.js$/);
  expect(JSON.parse(define.__MDX_FRAME_RUNTIME__)).toBe(`/${fileName}`);
  await init;
  const [imports, exports] = parse(source);
  expect(imports.filter(entry => entry.d === -1)).toEqual([]);
  expect(exports).toEqual([]);
  // The one dynamic import is the instance module's blob URL; React is inside, in production mode.
  expect(imports.filter(entry => entry.d > -1)).toHaveLength(1);
  expect(source).toContain('createRoot');
  expect(source).not.toContain('process.env.NODE_ENV');
  expect(source).not.toMatch(/react(?:-dom)?\.development/);
}, 120_000);

it('names the runtime under the configured base', async () => {
  const plugin = mdxFramePlugin() as unknown as BuildHooks;
  expect(JSON.parse((await plugin.config({ base: '/app' })).define.__MDX_FRAME_RUNTIME__)).toMatch(/^\/app\/assets\/mdx-frame-[0-9a-f]{16}\.js$/);
}, 120_000);
