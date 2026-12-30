import path from 'node:path';
import { agentEditMessage, agentSystemHint, callAgentSystem, callNoteShell, configuredNoteStatuses, DEFAULT_NOTE_STATUSES, inAssetScope, isNotebookContent, keptNoteMetadata, listTemplates, liveBase, type LiveNoteState, NOTE_DESCRIPTION_LIMIT, notebookKey, noteFromTemplate, type NoteItem, type NoteMetadata, type NoteMetadataEdits, type NoteSearchOptions, noteShellWrites, noteSummary, noteWebPath, presignR2Object, r2PreviewType, r2ReferenceKeys, RemoteSource, searchNotes, serializeNoteContent, skillFile, SourceError, TemplateError, textSearchRegex, versionFileChanges, withNoteEdits } from '@mygitnotes/core';
import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { type AssetUpload, deleteR2Asset, envToolAssets, listR2Assets, type ToolAssets, uploadR2Asset } from './tools/assets.js';
import { TEMPLATE_GUIDANCE } from './template-guidance.js';

type Schema = { [key: string]: unknown; type?: string | string[]; properties?: Record<string, Schema>; required?: string[]; additionalProperties?: boolean; items?: Schema; minItems?: number; maxItems?: number; minLength?: number; maxLength?: number; minimum?: number; maximum?: number; };
const str = (description: string, extra: Schema = {}): Schema => ({ type: 'string', description, ...extra });
const int = (description: string, minimum: number, maximum: number): Schema => ({ type: 'integer', description, minimum, maximum });
const bool = (description: string): Schema => ({ type: 'boolean', description });
const object = (properties: Record<string, Schema>, required = Object.keys(properties), additionalProperties = false): Schema & { required: string[]; } => ({ type: 'object', properties, required, additionalProperties });
const array = (items: Schema): Schema => ({ type: 'array', items });
const pathField = str('Exact repository-relative path inside a configured notebook.', { minLength: 1, maxLength: 1024 });
const filePathField = str('Repository-relative path of a note inside a configured notebook, of a skill file (<dir>/.agents/skills/<name>/...) from list_skills or invoke_skill, or of a template file (<notebook root>/.templates/<name>.md) from list_templates.', { minLength: 1, maxLength: 1024 });
const hintField = str('Present when the note has an agent system: call get_system_prompt and list_skills before creating or editing notes there.');
const targetFields = { notebookId: str('Notebook key (<alias>~<id>, as list_notebooks names it); targets the notebook root.'), path: str('Note or folder path inside a notebook; a note path works before the note exists. Pass notebookId or path, not both.', { minLength: 1, maxLength: 1024 }) };
const skillSummary = { name: str('Skill name, equal to its directory name'), description: str('Frontmatter description'), path: str('Path of the SKILL.md file'), directory: str('Skill directory') };
const revisionField = str('Opaque workspace revision returned by reads (or a bare SHA for a one-repository workspace). A stale target repository rejects the mutation.', { minLength: 1, maxLength: 8192 });
const contentField = str('UTF-8 file text. Shell tools include YAML frontmatter in file content and line numbers.', { maxLength: 5 * 1024 * 1024 });
const patternField = str('Repository-relative Bash glob, e.g. notes/example/**/*.md. Supports *, **, ?, brackets and braces.', { maxLength: 256, minLength: 1 });
const metadata: Schema = { type: 'object', additionalProperties: true };
/** The edit dates a note read or listing carries (`edit-dates.ts` in core). */
const editDates: Record<string, Schema> = { lastCommitAt: str('ISO 8601 UTC author date of the newest commit that changed the note text; a commit that only moved or renamed it does not count, nor does one the repository lists in .git-blame-ignore-revs. Absent for a note Git does not hold yet, or while the server is still dating the repository.'), updated: str('ISO 8601 UTC edit date of the note: lastCommitAt; while the note has uncommitted live typing, the later of it and the frontmatter updated; without lastCommitAt, the frontmatter updated. Absent when none is known. Sort by and judge staleness with this.') };
/** The note, summary and receipt schemas: as they were before live notes, or with what the live editor adds. */
function noteSchemas(live: boolean) {
  const liveNote: Record<string, Schema> = live ? { live: { type: 'object', additionalProperties: true, description: 'Present while the note is 編輯中: the text is the live text.' } } : {};
  const noteSchema = object({ id: str('Note identifier'), path: pathField, notebookId: str('Notebook key'), title: str('Title'), content: str('Markdown body'), metadata, tags: array(str('Tag')), revision: str('Read commit SHA'), ...editDates, ...liveNote }, ['path', 'title', 'content', 'metadata', 'revision'], true);
  const liveSummary: Record<string, Schema> = live ? { live: { type: 'object', additionalProperties: true, description: 'Present while the note is 編輯中 (checked out to the live editor).' } } : {};
  const noteSummarySchema = object({ id: str('Note identifier'), path: pathField, notebookId: str('Notebook key'), title: str('Title'), description: str(`Frontmatter description, else the opening body line, at most ${NOTE_DESCRIPTION_LIMIT} characters`), status: { type: ['string', 'null'], description: 'Note status' }, tags: array(str('Tag')), metadata, size: int('Bytes of the file', 0, Number.MAX_SAFE_INTEGER), ...editDates, ...liveSummary }, ['path', 'title', 'notebookId', 'description', 'tags', 'metadata'], true);
  const receiptSchema = live ? object({ success: { const: true }, committed: bool('Whether a Git commit was made; false when the text landed in the live editor'), pushed: bool('Whether the remote branch moved'), live: { const: true, description: 'Present when the text landed in the live editor of a note that is 編輯中 (checked out); check_in_note commits it.' }, liveRevision: str('The live editor revision after the write; present with live'), repository: str('Repository project path'), branch: str('Updated branch'), revision: str('Resulting commit SHA, or the unchanged branch head for a live write'), changedPaths: array(pathField), commit: object({ commitHash: str('Resulting commit SHA'), message: str('Program-generated commit message') }) }, ['success', 'committed', 'pushed', 'repository', 'branch', 'revision', 'changedPaths'], true) : object({ success: { const: true }, committed: { const: true }, pushed: { const: true }, repository: str('Repository project path'), branch: str('Updated branch'), revision: str('Resulting commit SHA'), changedPaths: array(pathField), commit: object({ commitHash: str('Resulting commit SHA'), message: str('Program-generated commit message') }) }, undefined, true);
  const noteReceiptSchema = object({ ...receiptSchema.properties, path: pathField, url: str('Web page of the note; present when the app URL is configured.') }, [...receiptSchema.required || [], 'path'], true);
  return { noteSchema, noteSummarySchema, receiptSchema, noteReceiptSchema };
}
const nullableInteger: Schema = { type: ['integer', 'null'] };
/** What reads say of a note checked out to the live editor (編輯中). */
const liveSchema: Schema = object({ since: str('When the note was checked out'), activeEditors: int('People editing it now', 0, 10000), pending: { const: true, description: 'A note created in the live editor that has no Git path yet' }, editorUrl: str("The live editor's page of the note") }, ['since', 'activeEditors', 'editorUrl']);
/** One sentence each note-writing and file tool adds about notes that are being edited live. */
const LIVE_WRITES = ' On a note that is 編輯中 (checked out to the live editor), text writes land in the live editor; mv records where it moves at its next check-in (at once when nobody else edits it), and other file operations are refused until check_in_note.';
const noteWriteTools = new Set(['write', 'append', 'edit', 'save_note', 'update_note_metadata']);

const mutatingTools = new Set(['save_note', 'delete_note', 'add_asset', 'delete_asset', 'replace_notes', 'update_note_metadata', 'check_in_note']);

export function isMutationTool(name: string) {
  return mutatingTools.has(name) || noteShellWrites.has(name);
}

function tool(name: string, description: string, properties: Record<string, Schema>, required: string[], output: Schema): Tool {
  const mutation = isMutationTool(name);
  return { name, description, inputSchema: object(properties, required) as Tool['inputSchema'], outputSchema: output as Tool['outputSchema'], annotations: { title: name, readOnlyHint: !mutation, destructiveHint: ['write', 'edit', 'mv', 'rm', 'cp', 'save_note', 'delete_note', 'delete_asset', 'replace_notes', 'add_asset', 'update_note_metadata', 'update_folder_metadata', 'mkdir'].includes(name), idempotentHint: !mutation, openWorldHint: true } };
}

/** How long a download URL stays valid, as the `/r2-assets` redirect's does, and how many one call answers. */
const DOWNLOAD_URL_SECONDS = 300;
const DOWNLOAD_PAGE_DEFAULT = 20;
const DOWNLOAD_PAGE_MAX = 50;

const page = { offset: int('Zero-based result offset.', 0, 100000), limit: int('Maximum returned entries; default 100.', 1, 500) };
const transfer = { source: pathField, destination: str('Destination path; an existing directory receives the source basename.'), revision: revisionField, recursive: bool('Required for copying or moving a directory.'), overwrite: bool('Explicitly allow replacement of destination files; default false.') };

/**
 * The hosted tools and the legacy ones still answered: as they were before live notes, or, for a request with a live
 * editor view, with check_in_note, the 編輯中 sentences and the live fields of reads and receipts. With `discard`, an
 * adapter that discards empty drafts: check_in_note also says it may discard one.
 */
function buildRemoteTools(live: boolean, discard = false) {
  const { noteSchema, noteSummarySchema, receiptSchema, noteReceiptSchema } = noteSchemas(live);
  const legacy: Tool[] = [tool('get_folder_metadata', 'Read display metadata for a notebook folder (_dir.yml).', { path: pathField }, ['path'], object({ path: pathField, notebookId: str('Notebook key'), title: str('Folder title'), order: int('Order', -1000000, 1000000), description: str('Folder description') })), tool('update_folder_metadata', 'Update display metadata for a notebook folder (_dir.yml) and create one remote commit.', { path: pathField, title: str('Optional display title for the folder.'), order: int('Optional sort order number.', -1000000, 1000000), description: str('Optional folder description.'), metadata, revision: revisionField }, ['path', 'revision'], receiptSchema), tool('get_note_metadata', 'Fast read for note frontmatter metadata and available statuses without loading the markdown body.', { path: pathField }, ['path'], object({ path: pathField, notebookId: str('Notebook key'), title: str('Note title'), status: { type: ['string', 'null'], description: 'Note status' }, tags: array(str('Tag name')), metadata, ...editDates, revision: str('Read commit SHA'), availableStatuses: array(str('Status name')) }, ['path', 'notebookId', 'title', 'status', 'tags', 'metadata', 'revision', 'availableStatuses'])), tool('update_note_metadata', 'Fast update for note frontmatter metadata without re-sending markdown body.', { path: pathField, status: str('Optional status to update to'), tags: array(str('Tag name')), title: str('Optional title to update'), hidden: bool('Optional hidden boolean flag'), metadata: object({}, [], true), revision: str('Optional commit SHA. Defaults to current HEAD.') }, ['path'], { ...noteReceiptSchema, properties: { ...noteReceiptSchema.properties, note: noteSchema }, required: [...noteReceiptSchema.required, 'note'] }), tool('render_template', "Render a notebook's note template without writing any file: its placeholders are filled from title, the clock ({{date}}, {{time}}) and values, declared defaults serve the rest, and unfilled lists the placeholders left as literal {{name}} text. save_note with template renders and saves in one call.", { notebookId: str('Notebook key'), templateId: str('Template id from list_templates'), title: str('Title to substitute for {{title}}'), values: { type: 'object', additionalProperties: true, description: 'Placeholder values by name; a name the template does not have is refused.' } }, ['notebookId', 'templateId', 'title'], object({ metadata, content: str('Rendered Markdown body without frontmatter'), unfilled: array(str('A placeholder left as literal {{name}} text')) }, ['metadata', 'content', 'unfilled']))];

  const tools: Tool[] = [tool('ls', 'List a notebook directory like ls. Start with path "." to list notebooks. Returns the revision for a subsequent write.', { path: str('Directory path; default "." lists notebook roots.'), ...page }, [], object({ revision: revisionField, path: str('Listed directory'), entries: array(object({ path: pathField, type: { type: 'string', enum: ['file', 'directory'] }, size: int('Bytes', 0, Number.MAX_SAFE_INTEGER) }, ['path', 'type'])), total: int('Total entries', 0, 100000), nextOffset: nullableInteger })), tool('glob', 'Find note paths using a Bash glob without reading each file. Use before read, find, cp, mv or rm.', { pattern: patternField, ...page }, [], object({ revision: revisionField, paths: array(pathField), total: int('Total matches', 0, 100000), nextOffset: nullableInteger })), tool('read', 'Read a note, AGENTS.md or skill file like sed -n, using one-based lines including YAML frontmatter. Defaults to 200 lines. Returns the revision and next line.', { path: filePathField, startLine: int('First line, inclusive; default 1.', 1, 1000000), maxLines: int('Maximum lines; default 200.', 1, 500) }, ['path'], object({ path: pathField, revision: revisionField, startLine: int('First returned line', 1, 1000000), endLine: int('Last returned line', 0, 1000000), totalLines: int('Total file lines', 0, 1000000), content: str('Exact text of returned lines'), truncated: bool('More lines remain'), nextLine: nullableInteger, hint: hintField }, ['path', 'revision', 'startLine', 'endLine', 'totalLines', 'content', 'truncated', 'nextLine'])), tool('find', 'Search literal text like grep -n across note files matched by a glob. Returns paths, one-based line numbers and bounded excerpts. Refine the pattern when truncated.', { query: str('Literal text to find.', { minLength: 1, maxLength: 1000 }), pattern: patternField, caseSensitive: bool('Default false.'), maxResults: int('Maximum matches; default 100.', 1, 500), fileOffset: int('File offset from the previous page.', 0, 100000), maxFiles: int('Files to scan per call; default 25.', 1, 100) }, ['query'], object({ revision: revisionField, matches: array(object({ path: pathField, line: int('One-based line', 1, 1000000), text: str('Matching line, at most 2000 characters') })), scannedFiles: int('Files searched', 0, 100), truncated: bool('The search was bounded; refine query or continue with nextFileOffset'), nextFileOffset: nullableInteger })), tool('write', 'Create or replace a complete UTF-8 note, AGENTS.md or skill file; writing <dir>/.agents/skills/<name>/SKILL.md creates a skill. One successful call creates one program-named Git commit marked as an agent edit and updates the remote branch. Overwrites file content. To create a new note, check list_templates first and prefer save_note with a template.', { path: filePathField, content: contentField, revision: revisionField, createOnly: bool('Reject an existing target instead of replacing it.') }, ['path', 'content', 'revision'], noteReceiptSchema), tool('append', 'Append text to a note, AGENTS.md or skill file, creating it if absent. One successful call creates one commit marked as an agent edit and updates the remote branch.', { path: filePathField, content: contentField, revision: revisionField }, ['path', 'content', 'revision'], noteReceiptSchema), tool('edit', 'Replace an inclusive line range in a previously read note, AGENTS.md or skill file. Use endLine = startLine - 1 for insertion, or empty content for deletion. Preserves surrounding text and commits once remotely, marked as an agent edit.', { path: filePathField, startLine: int('First replaced line, inclusive.', 1, 1000000), endLine: int('Last replaced line, inclusive; startLine - 1 inserts.', 0, 1000000), content: contentField, revision: revisionField }, ['path', 'startLine', 'endLine', 'content', 'revision'], noteReceiptSchema), tool('mkdir', 'Create a notebook folder using a _dir.yml metadata file or update existing folder metadata. Parent directories are created as needed. Creates one remote commit.', { path: pathField, title: str('Folder display title; defaults to the basename.'), order: int('Sort order number; defaults to 0.', -1000000, 1000000), description: str('Optional folder description.'), metadata, overwrite: bool('Allow updating folder metadata if folder already exists; default false.'), revision: revisionField }, ['path', 'revision'], receiptSchema), tool('cp', 'Copy a note or, with recursive true, a note directory. Keeps the source. One atomic remote commit, marked as an agent edit, covers all destination files. overwrite true can replace existing notes.', transfer, ['source', 'destination', 'revision'], receiptSchema), tool('mv', 'Move or rename a note or note directory. Removes old paths and adds new paths in one atomic remote commit marked as an agent edit. Relative links keep their original file text.', transfer, ['source', 'destination', 'revision'], receiptSchema), tool('rm', 'Remove explicitly listed notes or skill files, or directories with recursive true; a skill directory removes the skill. Notes and skill files go in separate calls. One atomic remote commit covers all removals. Use glob first to review the exact targets.', { paths: { ...array(filePathField), minItems: 1, maxItems: 200 }, recursive: bool('Required to delete a directory and its note files.'), revision: revisionField }, ['paths', 'revision'], receiptSchema), tool('get_workspace_config', 'Read the configured workspace manifest, with each notebook named by its key, and the notebooks with key, local id, title and repository.', {}, [], object({ config: metadata, notebooks: array(metadata) })), tool('list_notebooks', 'List configured notebooks: each with its key (<alias>~<id>), which other tools take as notebookId, its local id, title and repository.', {}, [], object({ notebooks: array(metadata) })), tool('list_folders', 'List notebook folder display metadata, or inspect display metadata for a specific folder if path is provided.', { path: str('Optional relative path of a specific notebook folder to inspect.') }, [], object({ folders: array(metadata) })), tool('list_notes', 'List note summaries one page at a time. Each entry carries a short description instead of the Markdown body; read the body of a chosen note with read or read_note. Continue from nextOffset while it is not null.', { notebookId: str('Optional notebook key.'), ...page }, [], object({ revision: revisionField, notes: array(noteSummarySchema), count: int('Notes on this page', 0, 500), total: int('Notes matching before paging', 0, 100000), nextOffset: nullableInteger })), tool('read_note', 'Read a parsed note, including metadata and the body without frontmatter (or metadata only if metadataOnly is true). Use read for line-based edits of the complete file.', { path: pathField, metadataOnly: bool('If true, returns note metadata and valid statuses without markdown body.') }, ['path'], object({ note: noteSchema, hint: hintField }, ['note'])), tool('save_note', `Create or replace a parsed note body and optional frontmatter, or update metadata only if content is omitted. On an existing note, frontmatter keys left out of metadata keep their values. With template, creates a new note from that template of the notebook (notebookId, or the notebook of path), filling its placeholders from values: path may be left out when the template declares a path pattern, an existing note at the path is refused, content, metadata, tags, status and title given here win over the template, the note records the template as template: <id>, and the result lists the unfilled placeholders left as literal {{name}} text. ${TEMPLATE_GUIDANCE} Commits once and updates the remote branch with a program-generated message marked as an agent edit.`, { path: { ...pathField, description: 'Exact repository-relative path inside a configured notebook. Required unless template declares a path pattern.' }, content: str('Markdown body without frontmatter; if omitted, preserves existing content and updates metadata only (with template, keeps the template body).'), status: str('Optional status shortcut'), tags: array(str('Tag name')), title: str('Optional note title'), revision: revisionField, metadata, createOnly: bool('Reject existing paths.'), template: str('A template id from list_templates; creates the note from that template.', { minLength: 1, maxLength: 256 }), values: { type: 'object', additionalProperties: true, description: 'Placeholder values by name for template, e.g. { "book": "Dune" }; title, date and time may be given too. A name the template does not have is refused.' } }, ['revision'], { ...noteReceiptSchema, properties: { ...noteReceiptSchema.properties, note: noteSchema, template: str('The template the note was created from'), unfilled: array(str('A placeholder left in the note as literal {{name}} text')) }, required: [...noteReceiptSchema.required, 'note'] }), tool('list_templates', `List the note templates of a notebook, or of every notebook: its manifest-registered templates and the Markdown files in its .templates/ folder, each with the placeholders it exposes and when it was last used. The most recently used come first, then the never-used by name; query narrows the list and limit cuts it. With notebookId and templateId, returns that one template with its file text as content, which is how to read a template; edit a template file with read, write or edit. ${TEMPLATE_GUIDANCE}`, { notebookId: str('Optional notebook key whose templates to list.'), query: str('Words to match against template id, name and description; every word must match, whatever the case.', { maxLength: 256 }), templateId: str('With notebookId: return this one template, with its file text as content.', { minLength: 1, maxLength: 256 }), limit: int('Maximum returned templates; default 20.', 1, 100) }, [], object({ revision: revisionField, templates: array(object({ notebookId: str('Notebook key'), id: str('Template id: the file name without .md, or the manifest id'), name: str('Name shown in menus'), description: str('What the template is for'), source: { type: 'string', enum: ['file', 'manifest'], description: 'file: found in .templates/; manifest: registered in the workspace manifest' }, file: str('Repository-relative path of the template file'), path: str('Path pattern of the created note, relative to the notebook root, when the template declares one; save_note fills it when path is left out.'), lastUsed: { type: ['string', 'null'], description: 'When a note was last created from the template: the newest created (else updated) date of the notes stamped template: <id>; null when none is.' }, content: str('The template file text, frontmatter included; present when templateId asked for the one template.'), placeholders: array(object({ name: str('Placeholder name, written {{name}} in the template'), description: str('What to fill in'), default: str('Value used when none is given'), declared: bool('Whether the template declares it; an undeclared one was found in its text.'), builtin: bool('Present on title, date and time, which are filled without a value.') }, ['name', 'declared'])) }, ['notebookId', 'id', 'name', 'source', 'file', 'lastUsed', 'placeholders'])), total: int('Templates that matched, before the limit', 0, 100000), truncated: bool('More matches remain beyond the limit') }, ['templates', 'total', 'truncated'])), tool('delete_note', 'Delete a note file by path, creating an atomic commit.', { path: pathField, revision: str('Optional commit SHA. Defaults to current HEAD.') }, ['path'], object({ success: { const: true }, path: pathField, commit: object({ commitHash: str('Commit SHA'), message: str('Commit message') }, undefined, true) })), tool('list_assets', 'List notebook assets and their URLs, including the objects held in private R2 storage when it is configured. Each entry names where it lives and the reference a note links it by.', { notebookId: str('Optional notebook key.') }, [], object({ assets: array(metadata) })), tool('add_asset', 'Upload an asset file (base64 encoded) to a notebook, with optional subfolder path. With private R2 storage configured the file goes to the bucket and the response carries an r2:<object-key> reference to put in a note; otherwise it is committed into the notebook assets directory.', { notebookId: str('Notebook key, e.g. notes~default'), filename: str('Asset filename, e.g. screenshot.png'), base64Content: str('Base64-encoded binary content of the asset file'), directory: str('Optional subdirectory path within assets/ folder'), revision: str('Optional commit SHA. Defaults to current HEAD.') }, ['notebookId', 'filename', 'base64Content'], object({ success: { const: true }, storage: { type: 'string', enum: ['git', 'r2'], description: 'Where the asset was stored' }, filename: str('Asset filename'), reference: str('Link target to use in a note: an r2:<object-key> for R2, otherwise a notebook-relative path'), markdownRef: str('Markdown reference for embedding the asset'), key: str('R2 object key; present for R2 storage'), path: pathField, commit: object({ commitHash: str('Commit SHA'), message: str('Commit message') }, undefined, true) }, ['success', 'storage', 'filename', 'reference', 'markdownRef'], true)), tool('delete_asset', 'Delete an asset from a notebook. A repository path is removed in an atomic commit; an r2:<object-key> reference deletes that bucket object, which is refused while a note still links it unless force is true.', { path: str('Repository-relative asset path, or an r2:<object-key> reference.', { minLength: 1, maxLength: 1024 }), force: bool('Delete an R2 object even though notes still reference it; default false.'), revision: str('Optional commit SHA. Defaults to current HEAD.') }, ['path'], object({ success: { const: true }, storage: { type: 'string', enum: ['git', 'r2'], description: 'Where the asset was deleted from' }, path: pathField, key: str('R2 object key; present for R2 storage'), reference: str('The deleted r2:<object-key> reference; present for R2 storage'), commit: object({ commitHash: str('Commit SHA'), message: str('Commit message') }, undefined, true) }, ['success', 'storage'], true)), tool('download_assets', `Download with images: answers a short-lived URL (${DOWNLOAD_URL_SECONDS} seconds) for each private R2 object the note at path references, so a caller can save the note's images and files; GET a URL with no credential. Only keys the note itself references are answered, at most ${DOWNLOAD_PAGE_MAX} per call; continue from nextOffset while it is not null.`, { path: pathField, offset: int('Zero-based offset into the referenced keys.', 0, 100000), limit: int(`Maximum returned URLs; default ${DOWNLOAD_PAGE_DEFAULT}.`, 1, DOWNLOAD_PAGE_MAX) }, ['path'], object({ path: pathField, assets: array(object({ key: str('R2 object key'), reference: str('The r2:<object-key> reference the note links it by'), url: str('Presigned GET URL; expires after expiresIn seconds'), expiresIn: int('Seconds the URL stays valid', 1, 3600), contentType: str('Content type by file extension') })), total: int('Keys the note references inside the storage scope', 0, 100000), nextOffset: nullableInteger }, ['path', 'assets', 'total', 'nextOffset'])), tool('get_statuses', 'Get all valid note statuses including default, configured, and observed statuses across notes.', { notebookId: str('Optional notebook key') }, [], object({ notebookId: str('Notebook key'), defaultStatuses: array(str('Status name')), configuredStatuses: array(str('Status name')), observedStatuses: array(str('Status name')), allStatuses: array(str('Status name')) })), tool('search_notes', 'Ranked note search for finding notes by topic, phrase, citation key, slug, tag or status. Space-separated words match independently across title, path, frontmatter and body; notes covering more words rank first, and the exact phrase ranks highest. Chinese phrases also match partially. Filters narrow before ranking; filters alone list matching notes. Returns snippets and metadata so read is needed only for chosen notes. Try synonyms or English and Chinese variants when results are weak.', { query: str('Words or phrase; optional when a filter is given. With isRegex, a regular expression over title and body.', { maxLength: 1000 }), notebookId: str('Optional notebook key to search within'), status: str('Optional exact frontmatter status, e.g. reading'), tags: array(str('Tag that must be present (case-insensitive)')), pattern: patternField, isRegex: bool('Whether query is a regular expression; default false'), caseSensitive: bool('Whether search is case-sensitive; default false'), limit: int('Maximum ranked notes returned; default 20.', 1, 200) }, [], object({ query: str('Search query'), isRegex: bool('Whether query was treated as regex'), matches: array(object({ path: pathField, title: str('Note title'), notebookId: str('Notebook key'), status: { type: ['string', 'null'], description: 'Note status' }, tags: array(str('Tag')), matchCount: int('Number of title and body matches for query words', 0, Number.MAX_SAFE_INTEGER), score: { type: 'number', description: 'Relevance score; higher is better' }, matchedTerms: array(str('Matched query term')), snippet: str('Best matching body line, at most 240 characters') })), total: int('Notes matching before the limit', 0, 1000000), truncated: bool('More matching notes exist beyond limit'), totalMatches: int('Total title and body match count across returned notes', 0, Number.MAX_SAFE_INTEGER) })), tool('replace_notes', 'Search and replace text or regular expressions across note files in one atomic commit marked as an agent edit.', { search: str('Search text or regular expression to match'), replace: str('Replacement text (supports $1, $2 capture groups for regex)'), notebookId: str('Optional notebook key to limit replacement scope'), isRegex: bool('Whether search is a regular expression; default false'), caseSensitive: bool('Whether search is case-sensitive; default false'), dryRun: bool('If true, previews matches without saving or committing; default false'), revision: str('Optional commit SHA. Defaults to current HEAD.') }, ['search', 'replace'], object({ success: bool('Success status'), dryRun: bool('Dry run flag'), search: str('Search pattern'), replace: str('Replacement text'), matchedFiles: array(pathField), totalFiles: int('Count of matched files', 0, 100000), commit: object({ commitHash: str('Commit SHA'), message: str('Commit message') }, undefined, true) }, ['success', 'dryRun', 'search', 'replace', 'matchedFiles', 'totalFiles'])), tool('get_system_prompt', 'Read the system prompt of a notebook or note: every AGENTS.md from the repository root down to its folder, root first. Read it before creating or editing notes there.', targetFields, [], object({ revision: revisionField, target: str('Target directory'), files: array(object({ path: str('AGENTS.md path'), content: str('File text') })), content: str('Files joined in order') })), tool('list_skills', 'List the skills that apply to a notebook or note: .agents/skills/<name>/SKILL.md in each directory from its folder up to the repository root, the nearest winning a shared name. Without a target, lists every skill in the workspace.', targetFields, [], object({ revision: revisionField, target: { type: ['string', 'null'], description: 'Target directory, or null for the workspace' }, skills: array(object(skillSummary)) })), tool('invoke_skill', 'Load a skill: its SKILL.md instructions and the supporting files to read with read. With a target, resolves the nearest skill with that name. Edit skill files with read, write, append, edit and rm.', { name: str('Skill name from list_skills', { minLength: 1, maxLength: 256 }), ...targetFields }, ['name'], object({ revision: revisionField, ...skillSummary, content: str('SKILL.md body without frontmatter'), files: array(str('Supporting skill file path')) }))];

  /** 「立即簽回」: a mutation, so a read-only grant does not see it. */
  if (live) tools.push(tool('check_in_note', `Check a note that is being edited live (編輯中) back into Git now (「立即簽回」): its live text is committed with every editor named, Git changes made meanwhile merged in (on a conflict the live text wins and the commit names what it overwrote), and the live note is closed. A note created live and not yet filed is filed at the path its rule names. When people are still editing it the text is committed and the note stays open; read the note again after a check-in that committed, since the branch moved.${discard ? ' A live note not yet filed whose text holds nothing beyond the text it was created with but whitespace, punctuation or Markdown marks is discarded instead: nothing is committed and the note is gone.' : ''}`, { path: str('Path of the note as reads name it: its repository path, or the virtual path of a live note not yet filed.', { minLength: 1, maxLength: 1024 }) }, ['path'], object({ path: str("The note's Git path; for a note this check-in filed, where it was filed"), committed: bool('Whether a commit was made; false when Git already held the live text'), commit: str('The commit made'), released: bool('Whether the live note was closed'), reason: discard ? { type: 'string', enum: ['leased', 'released', 'unfiled', 'active', 'changed', 'not-synced', 'empty', 'uncommittable'], description: "Why the note stayed open: leased (a check-in runs elsewhere), unfiled (its path rule lacks a value), active (people are still editing; the commit was made, and the note is closed once they have left, by the idle check-in or tonight's), changed (typed during the check-in), not-synced, uncommittable (no credential of its editors or of this grant may write to the repository; nothing was committed and the text stays live); with discarded, empty (the draft was empty)" } : { type: 'string', enum: ['leased', 'released', 'unfiled', 'active', 'changed', 'not-synced'], description: "Why the note stayed open: leased (a check-in runs elsewhere), unfiled (its path rule lacks a value), active (people are still editing; tonight's check-in closes it), changed (typed during the check-in), not-synced" }, activeEditors: int('People still editing, with reason active', 0, 10000), filedPath: pathField, ...(discard ? { discarded: bool('Present when the live note was an empty draft and was discarded, with nothing committed') } : {}), revision: revisionField }, ['path', 'committed', 'released'], true)));

  // Path-only operations can be disambiguated when notebook roots coincide across repositories.
  for (const definition of [...tools, ...legacy]) {
    if (live) {
      if (['write', 'append', 'edit', 'save_note', 'update_note_metadata', 'mv', 'cp', 'rm', 'delete_note', 'replace_notes'].includes(definition.name)) definition.description += LIVE_WRITES;
      if (['read', 'get_note_metadata'].includes(definition.name)) (definition.outputSchema!.properties as Record<string, Schema>).live = liveSchema;
      if (definition.name === 'search_notes') ((definition.outputSchema!.properties as Record<string, Schema>).matches.items!.properties as Record<string, Schema>).live = liveSchema;
    }
    if (!isMutationTool(definition.name) && definition.outputSchema?.properties) {
      (definition.outputSchema.properties as Record<string, Schema>).revision ??= revisionField;
      (definition.outputSchema.properties as Record<string, Schema>).unavailable ??= array(object({ repository: str('Unavailable repository ID'), message: str('Reason') }));
    }
    if (['read', 'read_note', 'check_in_note', 'write', 'append', 'edit', 'save_note', 'delete_note', 'mkdir', 'cp', 'mv', 'rm', 'get_folder_metadata', 'update_folder_metadata', 'get_note_metadata', 'update_note_metadata', 'delete_asset', 'download_assets', 'ls', 'list_folders'].includes(definition.name)) {
      (definition.inputSchema.properties as Record<string, Schema>).notebookId ??= str('Optional notebook key to disambiguate a path shared by repositories.');
    }
  }
  return { tools, legacy };
}

const plainTools = buildRemoteTools(false);
const liveTools = buildRemoteTools(true);
const liveDiscardTools = buildRemoteTools(true, true);
export const legacyRemoteTools: Tool[] = plainTools.legacy;
export const remoteTools: Tool[] = plainTools.tools;
/** The tools a request lists when one of its repositories has a live editor view. */
export const liveRemoteTools: Tool[] = liveTools.tools;
/** Those tools where the live editor discards empty drafts (`LiveServiceCalls.discard`). */
export const liveDiscardRemoteTools: Tool[] = liveDiscardTools.tools;
/** The tool definition a reader answers: one without a live editor view knows no check_in_note, as before live notes. */
const definitionOf = (reader: RemoteSource, name: string) => {
  const { tools, legacy } = reader.liveView ? reader.liveView.discards ? liveDiscardTools : liveTools : plainTools;
  return tools.find(t => t.name === name) || legacy.find(t => t.name === name);
};

function validate(value: unknown, schema: Schema, label: string) {
  if (schema.type === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} must be an object.`);
    const object = value as Record<string, unknown>;
    for (const key of schema.required || []) if (!Object.hasOwn(object, key)) throw new Error(`${label}.${key} is required.`);
    for (const [key, item] of Object.entries(object)) {
      const child = schema.properties?.[key];
      if (child) validate(item, child, `${label}.${key}`);
      else if (schema.additionalProperties === false) throw new Error(`Unknown argument ${key}.`);
    }
  } else if (schema.type === 'array') {
    if (!Array.isArray(value) || (schema.minItems !== undefined && value.length < schema.minItems) || (schema.maxItems !== undefined && value.length > schema.maxItems)) throw new Error(`${label} has an invalid array length.`);
    value.forEach((item, index) => validate(item, schema.items!, `${label}[${index}]`));
  } else if (schema.type === 'string') {
    if (typeof value !== 'string' || (schema.minLength !== undefined && value.length < schema.minLength) || (schema.maxLength !== undefined && value.length > schema.maxLength)) throw new Error(`${label} has an invalid string value.`);
  } else if (schema.type === 'boolean') {
    if (typeof value !== 'boolean') throw new Error(`${label} must be boolean.`);
  } else if (schema.type === 'integer') {
    if (!Number.isInteger(value) || Number(value) < (schema.minimum ?? -Infinity) || Number(value) > (schema.maximum ?? Infinity)) throw new Error(`${label} is outside its integer range.`);
  }
}

/** Where a written note's web page is: the app origin and the alias that keys the repository's notebooks in its routes. */
export interface NotePages {
  appUrl: string;
  alias: string;
}

/**
 * A note read points to the agent system that governs the note; a note write reports its path and, when the app origin is
 * known, its web page. The repository's tools see local notebook ids; only the page route names the notebook by key.
 */
export async function callRemoteTool(reader: RemoteSource, name: string, args: Record<string, unknown>, write: boolean, pages?: NotePages, assets: ToolAssets = envToolAssets()): Promise<Record<string, unknown>> {
  const result = await runRemoteTool(reader, name, args, write, assets);
  if (name === 'read' || name === 'read_note') {
    const file = String(args.path);
    const hint = skillFile(file, (await reader.config()).notebooks) ? undefined : await agentSystemHint(reader, file);
    const checkout = name === 'read' ? await reader.liveCheckout?.(file) : undefined;
    const live = checkout ? liveField({ since: checkout.since, activeEditors: checkout.activeEditors, ...(checkout.path === null ? { pending: true as const } : {}), editorUrl: checkout.editorUrl! }) : {};
    return { ...result, ...live, ...(hint ? { hint } : {}) };
  }
  if (!noteWriteTools.has(name)) return result;
  const file = (result.changedPaths as string[])[0];
  const notebooks = (await reader.config()).notebooks;
  const notebook = skillFile(file, notebooks) ? undefined : notebooks.find((nb) => file.startsWith(`${nb.root}/`));
  const url = pages && notebook && path.posix.basename(file) !== '_dir.yml' ? pages.appUrl.replace(/\/$/, '') + noteWebPath(notebookKey(pages.alias, notebook.id), file.slice(notebook.root.length + 1)) : undefined;
  return { ...result, path: file, ...(url ? { url } : {}) };
}

/*
 * The live calls on a reader are made optionally (`reader.liveCheckout?.(…)`): a reader that is not a `RemoteSource`
 * subclass, such as a test double, has none and is never live.
 */
/** A live note's state as the hosted tools answer it. */
const liveField = (live: LiveNoteState | undefined) => live ? { live: { since: live.since, activeEditors: live.activeEditors, ...(live.pending ? { pending: true } : {}), editorUrl: live.editorUrl } } : {};

/** The status, tags and title edits a note tool received. */
function metadataEdits(args: Record<string, unknown>): NoteMetadataEdits {
  return { status: args.status === undefined ? undefined : String(args.status), tags: args.tags as string[] | undefined, title: args.title as string | undefined };
}

/** The revision a mutation names, defaulting to the current branch head. */
async function revisionArg(reader: RemoteSource, args: Record<string, unknown>) {
  const snapshot = await reader.getSnapshot();
  return String(args.revision || snapshot.sha);
}

async function findFolder(reader: RemoteSource, requested: unknown) {
  const folders = await reader.folders();
  const norm = String(requested).replace(/\/(_dir\.yml)?$/, '');
  const folder = folders.find((f) => f.path === norm || `${f.notebookId}/${f.path}` === norm || norm.endsWith(`/${f.path}`));
  if (!folder) throw new Error(`Folder not found: ${requested}`);
  return { ...folder, path: norm };
}

/** A note with its configured statuses, as returned by the metadata tools. */
/** Notes with their Git edit dates (`lastCommitAt`, `updated`); a reader that is not a `RemoteSource`, such as a test double, dates none. */
async function datedNotes(reader: RemoteSource, notes: NoteItem[]): Promise<NoteItem[]> {
  return reader.dated ? reader.dated(notes) : notes;
}

async function noteMetadata(reader: RemoteSource, file: unknown, dated = false) {
  const read = await reader.note(String(file));
  const note = dated ? (await datedNotes(reader, [read]))[0] : read;
  const nb = (await reader.config()).notebooks.find((n) => n.id === note.notebookId);
  return { note, availableStatuses: configuredNoteStatuses(nb) };
}

function metadataResult({ note, availableStatuses }: Awaited<ReturnType<typeof noteMetadata>>) {
  return { path: note.path, notebookId: note.notebookId, title: note.title, status: note.status || null, tags: note.tags, metadata: note.metadata, ...(note.lastCommitAt ? { lastCommitAt: note.lastCommitAt } : {}), ...(note.updated ? { updated: note.updated } : {}), revision: note.revision, availableStatuses, ...liveField(note.live) };
}

/** Rewrites a note's metadata without resending its body; `hidden` is honored only when `allowHidden`. */
async function updateNoteMetadata(reader: RemoteSource, args: Record<string, unknown>, allowHidden: boolean) {
  const { note, availableStatuses } = await noteMetadata(reader, args.path);
  if (args.status !== undefined && args.status !== '' && !availableStatuses.includes(String(args.status))) {
    throw new Error(`Invalid status '${args.status}'. Available statuses: ${availableStatuses.join(', ')}`);
  }
  const updated = withNoteEdits({ ...note.metadata, ...args.metadata as NoteMetadata }, metadataEdits(args));
  if (allowHidden && args.hidden !== undefined) updated.hiden = Boolean(args.hidden);
  // A note being edited live was just read fresh: its metadata is written on that read's revision, whatever was given.
  const live = reader.liveRecord?.(note.path);
  return reader.save(note.path, note.content, updated, live ? liveBase(live) : await revisionArg(reader, args), false, true);
}

/** Creates a note from a template of its notebook, filled by name; an existing note at the path is refused. */
async function saveNoteFromTemplate(reader: RemoteSource, args: Record<string, unknown>) {
  const notebooks = (await reader.config()).notebooks;
  // The notebook is the named one; a path alone names the notebook that holds it.
  const notebook = args.notebookId !== undefined ? notebooks.find((nb) => nb.id === args.notebookId) : notebooks.find((nb) => typeof args.path === 'string' && args.path.startsWith(`${nb.root}/`));
  if (!notebook) throw new Error(args.notebookId !== undefined ? `Notebook '${args.notebookId}' is not configured.` : 'Name the notebook of the template as notebookId, or a path inside it.');
  const template = await reader.template(notebook.id, String(args.template));
  let made: ReturnType<typeof noteFromTemplate>;
  try {
    made = noteFromTemplate(notebook, template, { templateId: template.entry.id, path: args.path as string | undefined, title: args.title as string | undefined, values: args.values, content: args.content as string | undefined, metadata: args.metadata as NoteMetadata | undefined });
  } catch (error) {
    if (error instanceof TemplateError) throw new Error(error.message);
    throw error;
  }
  // A template's path makes a note, never a template file or another dot path, as the local tool refuses them too.
  if (!made.path.startsWith(`${notebook.root}/`) || !isNotebookContent(made.path.slice(notebook.root.length + 1), notebook)) throw new Error(`${made.path} is not a note path of notebook '${notebook.id}'.`);
  const receipt = await reader.save(made.path, made.content, withNoteEdits(made.metadata, { status: args.status === undefined ? undefined : String(args.status), tags: args.tags as string[] | undefined }), String(args.revision), true, true);
  return { ...receipt, template: template.entry.id, unfilled: made.unfilled };
}

async function runRemoteTool(reader: RemoteSource, name: string, args: Record<string, unknown>, write: boolean, assets: ToolAssets): Promise<Record<string, unknown>> {
  const definition = definitionOf(reader, name);
  if (!definition) throw new Error('This operation is unavailable for a remote source.');
  validate(args, definition.inputSchema as Schema, 'arguments');
  if (isMutationTool(name) && !write) throw new Error('This agent grant is read-only.');

  switch (name) {
    case 'get_workspace_config':
      return { config: await reader.config() };
    case 'list_notebooks':
      return { notebooks: (await reader.config()).notebooks };
    case 'list_folders':
      return args.path ? findFolder(reader, args.path) : { folders: await reader.folders() };
    case 'get_folder_metadata':
      return findFolder(reader, args.path);
    case 'list_notes': {
      const notebooks = (await reader.config()).notebooks.filter((nb) => !args.notebookId || nb.id === args.notebookId);
      const offset = args.offset === undefined ? 0 : Number(args.offset);
      const limit = args.limit === undefined ? 100 : Number(args.limit);
      // Paths come from the snapshot tree, so only the listed page is ever read.
      const paths: string[] = [];
      for (const nb of notebooks) paths.push(...(await reader.notePaths(nb)).sort((a, b) => a.localeCompare(b)));
      const listed = paths.slice(offset, offset + limit);
      await reader.prefetchFiles(listed);
      await reader.prefetchLive?.(listed);
      const read: NoteItem[] = [];
      for (let i = 0; i < listed.length; i += 6) read.push(...await Promise.all(listed.slice(i, i + 6).map((file) => reader.note(file))));
      const next = offset + read.length;
      return { revision: (await reader.getSnapshot()).sha, notes: (await datedNotes(reader, read)).map(noteSummary), count: read.length, total: paths.length, nextOffset: next < paths.length ? next : null };
    }
    case 'read_note':
      return args.metadataOnly ? metadataResult(await noteMetadata(reader, args.path, true)) : { note: (await datedNotes(reader, [await reader.note(String(args.path))]))[0] };
    case 'save_note': {
      if (args.template !== undefined) return saveNoteFromTemplate(reader, args);
      if (args.values !== undefined) throw new Error('values fill a template: name one as template.');
      if (typeof args.path !== 'string') throw new Error('arguments.path is required.');
      if (args.content === undefined) return updateNoteMetadata(reader, args, false);
      // A save that leaves metadata out keeps the note's frontmatter; given keys replace their values.
      const file = String(args.path);
      const existing = args.createOnly !== true && ((await reader.getSnapshot()).entries.some(entry => entry.path === file && entry.type === 'blob') || await reader.liveCheckout?.(file)) ? (await reader.readFile(file)).toString('utf8') : undefined;
      const kept = keptNoteMetadata(file, existing, args.metadata as NoteMetadata | undefined);
      const edited = args.status !== undefined || args.tags !== undefined || args.title !== undefined;
      const finalMetadata = edited ? withNoteEdits({ ...kept }, metadataEdits(args)) : kept;
      return reader.save(file, String(args.content), finalMetadata, String(args.revision), args.createOnly === true, true);
    }
    case 'check_in_note': {
      if (!reader.checkInLive) throw new Error('This note is not being edited live (編輯中).');
      const file = String(args.path);
      const { path: filed, committed, commit, released, reason, activeEditors, filed: wasFiled, discarded, revision } = await reader.checkInLive(file);
      return { path: filed ?? file, committed, ...(commit ? { commit } : {}), released, ...(reason ? { reason } : {}), ...(activeEditors !== undefined ? { activeEditors } : {}), ...(wasFiled && filed ? { filedPath: filed } : {}), ...(discarded ? { discarded } : {}), revision };
    }
    case 'delete_note': {
      const file = String(args.path);
      const receipt = await reader.commitChanges([{ path: file, sha: null }, ...versionFileChanges((await reader.getSnapshot()).entries, [file], entry => entry, entry => entry === file)], await revisionArg(reader, args), 'delete', 'notes');
      return { success: true, path: String(args.path), commit: receipt.commit };
    }
    case 'list_templates': {
      if (args.templateId !== undefined) {
        if (args.notebookId === undefined) throw new Error("templateId needs notebookId: a template id is its notebook's.");
        const template = await reader.template(String(args.notebookId), String(args.templateId));
        const listed = (await reader.listedTemplates(template.notebook.id)).find((candidate) => candidate.id === template.entry.id);
        if (!listed) throw new Error('Template is not configured for this notebook.');
        return { templates: [{ ...listed, content: template.raw }], total: 1, truncated: false };
      }
      return { ...listTemplates(await reader.listedTemplates(args.notebookId as string | undefined), args) };
    }
    case 'render_template':
      return { ...await reader.renderTemplate(String(args.notebookId), String(args.templateId), String(args.title), { values: args.values }) };
    case 'list_assets': {
      const config = await reader.config();
      const ids = config.notebooks.filter((n) => !args.notebookId || n.id === args.notebookId).map((n) => n.id);
      return { assets: [...(await reader.assets(args.notebookId as string | undefined)).map((asset) => ({ storage: 'git', ...asset })), ...await listR2Assets(assets, ids) || []] };
    }
    case 'add_asset': {
      // A bucket checks no person's right, so it is asked before the object is touched, as `/api/r2` does.
      await reader.assertWritable();
      const config = await reader.config();
      const nb = config.notebooks.find((n) => n.id === args.notebookId) || config.notebooks[0];
      // SAFETY: the tool schema requires filename and base64Content; uploadR2Asset reads only those fields.
      const uploaded = await uploadR2Asset(assets, nb.id, args as unknown as AssetUpload);
      if (uploaded) return uploaded;
      const res = await reader.mutateAsset('upload', { ...args, revision: await revisionArg(reader, args) });
      const dest = String(res.path);
      const markdownRel = dest.slice(nb.root.length + 1);
      return { ...res, storage: 'git', filename: path.posix.basename(dest), path: dest, reference: markdownRel, markdownRef: `![${path.posix.basename(dest)}](${markdownRel})` };
    }
    case 'delete_asset': {
      await reader.assertWritable();
      const config = await reader.config();
      const removed = await deleteR2Asset(assets, String(args.path), config.notebooks.map((n) => n.id), async () => new Map((await reader.markdownNotes()).map((note) => [note.path, note.content])), args.force === true);
      if (removed) return removed;
      const res = await reader.mutateAsset('delete', { ...args, revision: await revisionArg(reader, args) });
      return { success: true, storage: 'git', path: String(args.path), commit: res.commit };
    }
    case 'download_assets': {
      // The same check as `/r2-assets`: the caller reads the note with their own permission, the note references the key, and the key lies in their scope.
      const note = await reader.note(String(args.path));
      const scope = await assets.scope();
      if (!scope) throw new Error('R2 storage is not configured.');
      const keys = r2ReferenceKeys(note.content).filter((key) => inAssetScope(scope, key));
      const offset = args.offset === undefined ? 0 : Number(args.offset);
      const listed = keys.slice(offset, offset + (args.limit === undefined ? DOWNLOAD_PAGE_DEFAULT : Number(args.limit)));
      const next = offset + listed.length;
      return { path: note.path, assets: await Promise.all(listed.map(async (key) => ({ key, reference: `r2:${key}`, url: await presignR2Object(scope.settings, key, DOWNLOAD_URL_SECONDS), expiresIn: DOWNLOAD_URL_SECONDS, contentType: r2PreviewType(key).contentType }))), total: keys.length, nextOffset: next < keys.length ? next : null };
    }
    case 'get_statuses': {
      const config = await reader.config();
      const defaultStatuses = [...DEFAULT_NOTE_STATUSES];
      const nb = args.notebookId ? config.notebooks.find((n) => n.id === args.notebookId) : config.notebooks[0];
      const configuredStatuses = configuredNoteStatuses(nb);
      const notes = await reader.notes(args.notebookId as string | undefined);
      const observedStatuses = Array.from(new Set(notes.map((n) => n.status).filter(Boolean))) as string[];
      const allStatuses = Array.from(new Set([...configuredStatuses, ...observedStatuses]));
      return { notebookId: nb?.id || 'default', defaultStatuses, configuredStatuses, observedStatuses, allStatuses };
    }
    case 'get_note_metadata':
      return metadataResult(await noteMetadata(reader, args.path, true));
    case 'update_note_metadata':
      return updateNoteMetadata(reader, args, true);
    case 'search_notes': {
      const snapshot = await reader.getSnapshot();
      const notes = await reader.notes(args.notebookId as string | undefined, snapshot);
      const result = searchNotes(notes, args as NoteSearchOptions);
      const live = new Map(notes.filter(note => note.live).map(note => [note.path, note.live]));
      const matches = live.size ? result.matches.map(match => ({ ...match, ...liveField(live.get(match.path)) })) : result.matches;
      return { revision: snapshot.sha, query: String(args.query ?? ''), isRegex: Boolean(args.isRegex), ...result, matches, totalMatches: result.matches.reduce((acc, m) => acc + m.matchCount, 0) };
    }
    case 'replace_notes': {
      const notes = await reader.notes(args.notebookId as string | undefined);
      const search = String(args.search);
      const replace = String(args.replace);
      const isRegex = Boolean(args.isRegex);
      const caseSensitive = Boolean(args.caseSensitive);
      const dryRun = Boolean(args.dryRun);
      const regex = textSearchRegex(search, isRegex, caseSensitive);
      const modified: { path: string; metadata: any; content: string; frontmatterInvalid?: true; }[] = [];
      for (const note of notes) {
        if (regex.test(note.content)) {
          regex.lastIndex = 0;
          const newContent = note.content.replace(regex, replace);
          modified.push({ path: note.path, metadata: note.metadata, content: newContent, ...(note.frontmatterInvalid ? { frontmatterInvalid: true as const } : {}) });
        }
      }
      if (dryRun) {
        return { success: true, dryRun: true, search, replace, matchedFiles: modified.map((n) => n.path), totalFiles: modified.length };
      }
      if (modified.length === 0) {
        return { success: true, dryRun: false, search, replace, matchedFiles: [], totalFiles: 0 };
      }
      const rev = await revisionArg(reader, args);
      // A note whose frontmatter cannot be read holds it in its content, which is written as it is: a rendered block would go in front of it.
      // The stored text is the source of each key's style, so a frontmatter key keeps how the note wrote it (a bare date stays bare).
      await reader.prefetchFiles(modified.map((n) => n.path));
      const changes = await Promise.all(modified.map(async (n) => ({
        path: n.path,
        content: n.frontmatterInvalid ? n.content : serializeNoteContent(
          n.metadata,
          n.content,
          false,
          new Date(),
          await reader.readFile(n.path).then((raw) => raw.toString('utf8'), error => {
            if (!(error instanceof SourceError && error.status === 404)) throw error;
            return undefined;
          }),
        ),
      })));
      // Marked as an agent edit, as every note text an agent commits, so history shows who changed the notes.
      const receipt = await reader.commitChanges(changes, rev, 'replace', 'notes', agentEditMessage(`docs(notes): replace "${search}" across ${modified.length} notes`));
      return { success: true, dryRun: false, search, replace, matchedFiles: modified.map((n) => n.path), totalFiles: modified.length, commit: receipt.commit };
    }
    case 'get_system_prompt':
    case 'list_skills':
    case 'invoke_skill':
      return callAgentSystem(reader, name, args);
    default:
      return callNoteShell(reader, name, args, write);
  }
}
