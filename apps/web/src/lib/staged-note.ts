import { compilationFields, isCompilationPath } from '@mygitnotes/core/compilation';
import { parseNoteFile } from '@mygitnotes/core/note-file';
import type { NoteItem } from './types.js';

/**
 * A compilation's metadata as a listing names its committed file: the fields its text gives (`compilationFields`: id,
 * arrangement, counts …), with the tags and status `metadata` names, which are the ones a commit writes. A draft that
 * carries them lists where its file will: a named Focus in the Focus menu, any other compilation on the 合輯 page.
 */
export function listedCompilationMetadata(path: string, content: string, metadata: Record<string, unknown> = {}): Record<string, unknown> {
  const { tags: _tags, status: _status, ...fields } = compilationFields(content, path).metadata;
  const { status, tags: _given, ...given } = metadata;
  const tags = Array.isArray(metadata.tags) ? metadata.tags.map(String) : [];
  // No tags are left out, as `compilationFields` leaves them out of a committed file's: a draft back at its base equals it.
  return { ...given, ...fields, ...(tags.length ? { tags } : {}), ...(typeof status === 'string' && status ? { status } : {}) };
}

/**
 * The list fields of a staged note, derived from what it stages rather than copied from the note it started as: its
 * status, tags and title from its metadata, and the unreadable-frontmatter mark from its text. A save with metadata writes
 * a block that reads, so only a note staged without any keeps a broken block in its body.
 */
export function stagedNoteFields(note: NoteItem): NoteItem {
  // A compilation draft lists as its committed file would (`listedCompilationMetadata`).
  if (isCompilationPath(note.path)) note = { ...note, metadata: listedCompilationMetadata(note.path, note.content, note.metadata) };
  const { frontmatterInvalid: _previous, ...rest } = note;
  const unreadable = Object.keys(note.metadata).length === 0 && parseNoteFile(note.content, note.path).extra.frontmatterInvalid;
  return { ...rest, status: typeof note.metadata.status === 'string' ? note.metadata.status : undefined, tags: Array.isArray(note.metadata.tags) ? note.metadata.tags.map(String) : [], title: typeof note.metadata.title === 'string' && note.metadata.title ? note.metadata.title : note.content.match(/^#\s+(.+)$/m)?.[1] || note.title, ...(unreadable ? { frontmatterInvalid: true as const } : {}) };
}
