/**
 * Compiles a component file and a block's instance module in the parent page with sucrase, a parser that emits text: nothing here runs
 * the code. es-module-lexer then lists the module's imports, and any import a frame may not load is an error before a frame is made.
 * This module is loaded lazily, with the first component on a page.
 */
import { init, parse } from 'es-module-lexer';
import { transform } from 'sucrase';
import { jsxAttributes } from './attributes.js';
import { componentBlocks } from './blocks.js';
import { npmSpecifier } from './npm.js';
import { FRAME_REACT_IMPORTS } from './protocol.js';
/** The specifier an instance module imports its component from; the frame's import map points it at the compiled component file. */
export const COMPONENT_MODULE = '@mgn/component';

/** A module the parent compiled: its JavaScript text. */
export interface CompiledModule {
  code: string;
}

/** Why a module was not compiled: sucrase's message, or the imports a frame may not load. */
export type CompileFailure = { error: 'compile'; message: string; } | { error: 'imports'; specifiers: string[]; } | { error: 'tag'; };

export type CompileResult = CompiledModule | CompileFailure;

const allowed = (specifier: string, extra?: string, npm = false) => FRAME_REACT_IMPORTS.includes(specifier) || specifier.startsWith('https://') || specifier === extra || (npm && npmSpecifier(specifier) !== null);

/** The imports of `code` a frame may not load: anything but React's four entries, `https://` URLs, `extra`, and with `npm` an npm package, which `linkComponent` resolves. */
async function forbiddenImports(code: string, extra?: string, npm = false): Promise<string[]> {
  await init;
  const [imports] = parse(code);
  // `import.meta` (d -2) names no module; a dynamic import of a computed specifier (no `n`) is left to the frame's CSP.
  const named = imports.filter(entry => entry.d !== -2 && entry.n !== undefined).map(entry => entry.n!);
  return [...new Set(named.filter(specifier => !allowed(specifier, extra, npm)))];
}

/** `source` as JavaScript with React's automatic JSX runtime, or sucrase's message; `.jsx` is read as JavaScript, `.tsx` as TypeScript. */
function compileText(source: string, typescript: boolean): CompiledModule | { error: 'compile'; message: string; } {
  try {
    return { code: transform(source, { transforms: typescript ? ['typescript', 'jsx'] : ['jsx'], jsxRuntime: 'automatic', production: true }).code };
  } catch (error) {
    return { error: 'compile', message: error instanceof Error ? error.message : String(error) };
  }
}

/** A short digest of `text` (FNV-1a), for a cache key when the server answered no hash. */
function digest(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  return (hash >>> 0).toString(16);
}

const components = new Map<string, Promise<CompileResult>>();

/**
 * The compiled component file, kept by `notebookId:file@hash`: a second compile of the same file at the same hash answers the same
 * result object. A module that imports anything but React, `https://` URLs and npm packages is the `imports` failure, listing each such
 * import; the npm packages are left for `linkComponent` (npm.ts), which reads their versions from package.json.
 */
export function compileComponent(notebookId: string, file: string, source: { content: string; hash: string; }): Promise<CompileResult> {
  const key = `${notebookId}:${file}@${source.hash || `fnv:${digest(source.content)}`}`;
  let result = components.get(key);
  if (!result) {
    result = (async () => {
      const compiled = compileText(source.content, !/\.jsx$/i.test(file));
      if ('error' in compiled) return compiled;
      const specifiers = await forbiddenImports(compiled.code, undefined, true);
      return specifiers.length ? { error: 'imports' as const, specifiers } : compiled;
    })();
    components.set(key, result);
  }
  return result;
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

/** Astro's directives on a component (`client:visible`, `server:defer`): instructions to Astro's renderer, which never reach the component. */
const ASTRO_DIRECTIVE = /^(client|server):/;

/**
 * `openTag` (`<name …`) with its namespaced attributes, which MDX accepts and sucrase cannot parse, in a form sucrase reads: Astro's
 * `client:` and `server:` directives dropped, as Astro does, and any other `ns:name` passed as the prop MDX would pass, `{...{"ns:name": value}}`.
 */
function withoutNamespacedNames(openTag: string, name: string): string {
  const start = 1 + name.length;
  const attributes = openTag.slice(start);
  let rewritten = '';
  let at = 0;
  for (const attribute of jsxAttributes(attributes)) {
    if (attribute.kind === 'spread' || !attribute.name.includes(':')) continue;
    const { value } = attribute;
    const prop = value === null ? 'true' : 'string' in value ? JSON.stringify(value.string) : `(${value.expression})`;
    rewritten += attributes.slice(at, attribute.from) + (ASTRO_DIRECTIVE.test(attribute.name) ? '' : `{...{${JSON.stringify(attribute.name)}: ${prop}}}`);
    at = attribute.to;
  }
  return openTag.slice(0, start) + rewritten + attributes.slice(at);
}

/**
 * The instance module of one block: it imports the component as the note named it and default-exports `(children) => <Name …>{children}</Name>`,
 * from the block's open tag with `/>` or `>` closed. A self-closing tag passes no children. The open tag must be one tag of `name` as the
 * block scanner reads it, so a hand-written `data-mdx-tag` cannot append statements; anything else is the `tag` failure.
 */
export async function compileInstance(openTag: string, name: string, exported: string): Promise<CompileResult> {
  if (!/^[A-Z]/.test(name) || !IDENTIFIER.test(name) || !IDENTIFIER.test(exported)) return { error: 'tag' };
  const selfClosing = /\/\s*>$/.test(openTag);
  const element = selfClosing ? openTag : `${openTag}{children}</${name}>`;
  const [block] = componentBlocks(element, [name]);
  if (!block || block.from !== 0 || block.to !== element.length || block.openTag !== openTag) return { error: 'tag' };
  const binding = exported === 'default' ? name : `{ ${exported} as ${name} }`;
  const tag = withoutNamespacedNames(openTag, name);
  const readable = selfClosing ? tag : `${tag}{children}</${name}>`;
  const compiled = compileText(`import ${binding} from '${COMPONENT_MODULE}';\nexport default (children) => (\n${readable}\n);\n`, true);
  if ('error' in compiled) return compiled;
  const specifiers = await forbiddenImports(compiled.code, COMPONENT_MODULE);
  return specifiers.length ? { error: 'imports', specifiers } : compiled;
}
