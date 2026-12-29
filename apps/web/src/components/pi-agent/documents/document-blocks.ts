import { hasBlocks } from '../../../lib/pi-agent/has-blocks.js';
import { localReference } from './page-frame.js';

/** What a Markdown document's blocks need before they are drawn, so nothing typed into one is reset by an image that arrives later. */
export interface DocumentBlocks {
  /** Names each block for its answers by its source, so an answered block stays answered while the text around it changes. */
  keys: readonly string[];
  /** The images its reviews show, by the reference in the source. */
  images: ReadonlyMap<string, string>;
}

const NO_BLOCKS: DocumentBlocks = { keys: [], images: new Map() };

/** A 53-bit hash (cyrb53) in base 36: enough to tell the blocks of one document apart. */
function hash(text: string): string {
  let high = 0xdeadbeef, low = 0x41c6ce57;
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    high = Math.imul(high ^ code, 2654435761);
    low = Math.imul(low ^ code, 1597334677);
  }
  high = Math.imul(high ^ (high >>> 16), 2246822507) ^ Math.imul(low ^ (low >>> 13), 3266489909);
  low = Math.imul(low ^ (low >>> 16), 2246822507) ^ Math.imul(high ^ (high >>> 13), 3266489909);
  return (4294967296 * (2097151 & low) + (high >>> 0)).toString(36);
}

export async function documentBlocks(text: string, readImage: (path: string) => Promise<string | undefined>): Promise<DocumentBlocks> {
  if (!hasBlocks(text)) return NO_BLOCKS;
  const { parse } = await import('pi-better-show');
  const keys: string[] = [];
  const seen = new Map<string, number>();
  const references = new Set<string>();
  for (const segment of parse(text)) {
    if (segment.type !== 'block') continue;
    const name = hash(segment.raw), copies = seen.get(name) ?? 0;
    seen.set(name, copies + 1);
    keys[segment.index] = `${name}.${copies}`;
    if (segment.kind === 'review') { for (const { image } of segment.data.items) if (image && localReference(image)) references.add(image); }
  }
  const images = new Map<string, string>();
  await Promise.all([...references].map(async reference => {
    const url = await readImage(localReference(reference)!);
    if (url) images.set(reference, url);
  }));
  return { keys, images };
}
