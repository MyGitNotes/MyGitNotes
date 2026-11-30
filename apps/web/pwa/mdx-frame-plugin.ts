import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { build, type Plugin } from 'vite';

const runtimeSource = fileURLToPath(new URL('../src/mdx-frame/runtime.ts', import.meta.url));
const digest = (content: string) => createHash('sha256').update(content).digest('hex').slice(0, 16);

/** The frame runtime built on its own: one minified classic script (IIFE) with React and ReactDOM in production mode. */
export async function buildFrameRuntime(): Promise<{ fileName: string; code: string; }> {
  const result = await build({ configFile: false, logLevel: 'silent', publicDir: false, mode: 'production', define: { 'process.env.NODE_ENV': JSON.stringify('production') }, build: { write: false, minify: true, target: 'es2020', lib: { entry: runtimeSource, formats: ['iife'], name: 'mygitnotesMdxFrame', fileName: () => 'mdx-frame.js' } } });
  const outputs = (Array.isArray(result) ? result : [result]).flatMap(output => 'output' in output ? output.output : []);
  const chunks = outputs.filter(output => output.type === 'chunk');
  if (chunks.length !== 1) throw new Error(`The component frame runtime built into ${chunks.length} chunks; it must be one classic script.`);
  const code = chunks[0].code;
  return { fileName: `assets/mdx-frame-${digest(code)}.js`, code };
}

/**
 * Builds `src/mdx-frame/runtime.ts` into `assets/mdx-frame-<hash>.js` and gives its URL to the app as `__MDX_FRAME_RUNTIME__`. The parent
 * page fetches it same-origin once (the service worker keeps it, as any hashed asset) and hands its text to each component frame, which
 * runs it from a blob URL of its own origin. The dev server serves the same file. A config without this plugin leaves the define unset,
 * and component frames show their error box.
 */
export function mdxFramePlugin(): Plugin {
  let runtime: { fileName: string; code: string; } | undefined;
  let url = '';
  return {
    name: 'mygitnotes-mdx-frame',
    async config(config) {
      runtime = await buildFrameRuntime();
      const base = config.base ?? '/';
      url = `${base.endsWith('/') ? base : `${base}/`}${runtime.fileName}`;
      return { define: { __MDX_FRAME_RUNTIME__: JSON.stringify(url) } };
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (!runtime || (request.url ?? '').split('?')[0] !== url) return next();
        response.setHeader('Content-Type', 'text/javascript; charset=utf-8');
        response.end(runtime.code);
      });
    },
    generateBundle() {
      if (!runtime) throw new Error('The component frame runtime was not built.');
      this.emitFile({ type: 'asset', fileName: runtime.fileName, source: runtime.code });
    },
  };
}
