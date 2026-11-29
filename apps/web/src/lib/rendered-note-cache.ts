import { type NoteRenderOptions, renderNote } from './markdown.js';
import type { YouTubeLabels } from './youtube-embed.js';

/** How many renderings are kept: a long book and a lane of the same compilation, with room to spare. */
export const RENDERED_NOTE_LIMIT = 200;

const kept = new Map<string, string>();

/**
 * `renderNote`, kept for the same arguments: a compilation shown again (the book after its board or lane, a lane after its book)
 * draws its notes from the renderings it made before instead of parsing, sanitising and typesetting every note again. The rendering
 * is a function of its arguments alone, so a changed note renders afresh. The least recently used renderings go first.
 */
export function renderNoteKept(content: string, notePath: string, tableLabel?: string, youtubeLabels?: YouTubeLabels, notebookId?: string, options?: NoteRenderOptions): string {
  const key = JSON.stringify([content, notePath, tableLabel ?? null, youtubeLabels ?? null, notebookId ?? null, options ?? null]);
  const hit = kept.get(key);
  if (hit !== undefined) {
    kept.delete(key);
    kept.set(key, hit);
    return hit;
  }
  const html = renderNote(content, notePath, tableLabel, youtubeLabels, notebookId, options);
  kept.set(key, html);
  if (kept.size > RENDERED_NOTE_LIMIT) kept.delete(kept.keys().next().value!);
  return html;
}
