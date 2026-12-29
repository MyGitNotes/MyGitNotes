import { diff3Merge } from 'node-diff3';
import { mergeCompilationText } from '@mygitnotes/core/compilation-merge';
import { compilationFields } from '@mygitnotes/core/compilation';
import { serializeNoteFile } from '@mygitnotes/core/note-file';

export interface NoteDraft {
  content: string;
  metadata: Record<string, unknown>;
}
const object = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
export function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => sameValue(v, b[i]));
  if (object(a) && object(b)) {
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])];
    return keys.every(key => sameValue(a[key], b[key]));
  }
  return false;
}
function mergeValue(base: unknown, local: unknown, remote: unknown): { conflict: boolean; value?: unknown; } {
  if (sameValue(local, remote) || sameValue(base, remote)) return { conflict: false, value: local };
  if (sameValue(base, local)) return { conflict: false, value: remote };
  if (object(base) && object(local) && object(remote)) {
    const value: Record<string, unknown> = Object.create(null);
    for (const key of new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)])) {
      const result = mergeValue(base[key], local[key], remote[key]);
      if (result.conflict) return result;
      if (result.value !== undefined) value[key] = result.value;
    }
    return { conflict: false, value };
  }
  return { conflict: true };
}
/** Whether two notes' metadata say the same but for `created` and `updated`, which the server stamps on every save. */
export function sameIgnoringTimestamps(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const strip = ({ created: _created, updated: _updated, ...rest }: Record<string, unknown>) => rest;
  return sameValue(strip(a), strip(b));
}
export function mergeNote(base: NoteDraft, local: NoteDraft, remote: NoteDraft): { conflict: true; } | { conflict: false; draft: NoteDraft; } {
  // `updated` is stamped by the server on every save, never the person's own: three different ones are no conflict.
  const stamps = [base, local, remote].map(side => side.metadata.updated);
  const theirs = mergeValue(stamps[0], stamps[1], stamps[2]).conflict;
  const metadata = mergeValue(base.metadata, theirs ? { ...local.metadata, updated: stamps[2] } : local.metadata, remote.metadata);
  if (metadata.conflict) return { conflict: true };
  // A side that did not change gives the other one: the line merge would say the same, and on a long note it takes seconds
  // (every editor reads its note again when it mounts and once a minute, mostly unchanged on both sides).
  if (local.content === remote.content || base.content === remote.content) return { conflict: false, draft: { content: local.content, metadata: metadata.value as Record<string, unknown> } };
  // The head holds this side's own text as a commit stores it, trimmed to one final newline (an outline only gets the newline): the same edit, not another one.
  if ([`${local.content.trim()}\n`, `${local.content}\n`].includes(remote.content)) return { conflict: false, draft: { content: remote.content, metadata: metadata.value as Record<string, unknown> } };
  if (base.content === local.content) return { conflict: false, draft: { content: remote.content, metadata: metadata.value as Record<string, unknown> } };
  // Retain line terminators, including CRLF and the final newline.
  const lines = (text: string) => text.match(/[^\n]*\n|[^\n]+$/g) || [];
  const blocks = diff3Merge(lines(local.content), lines(base.content), lines(remote.content), { excludeFalseConflicts: true });
  if (blocks.some(block => block.conflict)) return { conflict: true };
  return { conflict: false, draft: { content: blocks.flatMap(block => block.ok || []).join(''), metadata: metadata.value as Record<string, unknown> } };
}

/**
 * Merges two drafts of a compilation file by entry rather than by line, so two people moving cards on neighbouring
 * lines both keep their move (`mergeCompilationText`). Each side is the file its commit would store, its YAML carrying
 * the tags and status of its metadata. The draft's metadata takes the merged file's title, tags and status. A side that
 * is not a valid compilation falls back to the line merge; a remote unchanged since the base leaves the draft as it is.
 */
export function mergeCompilation(path: string, base: NoteDraft, local: NoteDraft, remote: NoteDraft): { conflict: true; } | { conflict: false; draft: NoteDraft; } {
  // Unchanged on the remote, the draft stands as it is, as the line merge would leave it.
  if (sameValue({ content: base.content, metadata: base.metadata }, { content: remote.content, metadata: remote.metadata })) return { conflict: false, draft: { content: local.content, metadata: local.metadata } };
  const stored = (draft: NoteDraft) => serializeNoteFile(path, draft.metadata, draft.content, false, new Date());
  let sides: string[];
  try {
    sides = [base, local, remote].map(stored);
  } catch {
    // YAML that cannot even take its metadata, such as one with an alias to no anchor, is not a valid compilation either.
    return mergeNote(base, local, remote);
  }
  const merged = mergeCompilationText(sides[0], sides[1], sides[2]);
  if (!merged) return mergeNote(base, local, remote);
  if (merged.conflict) return merged;
  const { title, tags, status } = compilationFields(merged.text, path);
  const { status: _status, ...metadata } = local.metadata;
  return { conflict: false, draft: { content: merged.text, metadata: { ...metadata, title, tags, ...(status ? { status } : {}) } } };
}
