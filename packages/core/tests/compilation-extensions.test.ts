import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import YAML from 'yaml';
import { compilationFields, compilationFile, compilationRow, copyCompilation, knownCompilationKeys, moveCompilationItem, parseCompilation, relocateCompilation, serializeCompilation, writtenCompilationFields } from '../src/compilation.js';
import { takeCompilationExtensions, writeCompilationYaml } from '../src/compilation-yaml.js';
import { replaceFileTags, serializeNoteFile } from '../src/note-file.js';

const raw = readFileSync(new URL('./fixtures/causal-lessons.compilation.yml', import.meta.url), 'utf8');
const owner = { notebookId: 'blog', path: 'blog/src/content/posts/causal/lessons/causal-lessons.compilation.yml' };
const description = '從機率與背景條件講起，一課一個概念，每課附可操作的因果模型。';
const translation = 'translationKey: causal-lessons\n';
const reordered = raw.replace(translation, '') + translation;
const extensions = 'publisher: { editions: [zh, en], available: true }\npriority: 10\n2: null\n1: [draft, published]\n';

it('reads the unchanged blog compilation and exposes its description', () => {
  const file = parseCompilation(raw);
  expect(file.description).toBe(description);
  expect(file.items).toHaveLength(13);
  expect(compilationRow(file, owner)).toMatchObject({ description });
  const summary = compilationFields(raw, owner.path);
  expect(summary.invalid).toBeUndefined();
  expect(summary.metadata).toMatchObject({ description });
  expect(summary.metadata).not.toHaveProperty('translationKey');
});

it('keeps the exact description and translationKey lines on save, with the extension after known fields', () => {
  expect(serializeCompilation(compilationFile(compilationRow(parseCompilation(raw), owner)))).toBe(reordered);
});

it('keeps unknown scalar, sequence and mapping values in source order, including numeric keys', () => {
  const saved = serializeCompilation(parseCompilation(raw.replace(translation, translation + extensions)));
  const entries = [...YAML.parse(saved, { mapAsMap: true }).entries()];
  expect(entries.slice(-5)).toEqual([['translationKey', 'causal-lessons'], ['publisher', new Map<string, unknown>([['editions', ['zh', 'en']], ['available', true]])], ['priority', 10], [2, null], [1, ['draft', 'published']]]);
  expect(entries.at(-6)?.[0]).toBe('items');
});

it('keeps the blog fields through rename, arrangement, reorder, add and remove', () => {
  const row = compilationRow(parseCompilation(raw), owner);
  if (row.kind !== 'custom') throw new Error('Expected the blog compilation to have pinned items');
  const items = row.items;
  const [reorderedRow] = moveCompilationItem({ rows: [row] }, items[0].id, row.id, 1).rows;
  const changes = [[{ ...row, name: '新版講義' }, { title: '新版講義' }], [{ ...row, view: 'graph' as const }, { arrangement: 'graph' }], [reorderedRow, { items: [expect.objectContaining({ id: items[1].id }), expect.objectContaining({ id: items[0].id }), ...items.slice(2).map(item => expect.objectContaining({ id: item.id }))] }], [{ ...row, items: [...items, { id: 'appendix', kind: 'heading' as const, title: '附錄' }] }, { items: expect.arrayContaining([{ id: 'appendix', kind: 'heading', title: '附錄' }]) }], [{ ...row, items: items.slice(1) }, { items: expect.not.arrayContaining([expect.objectContaining({ id: items[0].id })]) }]] as const;
  for (const [next, expected] of changes) {
    const saved = serializeCompilation(compilationFile(next));
    expect(saved).toContain(`description: ${description}\n`);
    expect(saved.endsWith(translation)).toBe(true);
    expect(parseCompilation(saved)).toMatchObject(expected);
  }
});

it('keeps extensions where they are on backend metadata, tag writes and relocation, without changing their values', () => {
  const saved = serializeNoteFile(owner.path, { status: 'review' }, raw, false, new Date(), raw);
  const tagged = replaceFileTags(raw, owner.path, ['causal']);
  const relocated = relocateCompilation(raw, path => path.replace('/lessons/', '/chapters/'))!;
  // A metadata or tag write replaces only its own field's source.
  expect(saved).toBe(raw.replace('status: draft\n', 'status: review\n'));
  expect(tagged).toBe(raw.replace('status: draft\n', 'tags:\n  - causal\nstatus: draft\n'));
  // A relocation rewrites only the paths that moved.
  expect(relocated).toBe(raw.replaceAll('/causal/lessons/', '/causal/chapters/'));
  expect(parseCompilation(saved).status).toBe('review');
  expect(parseCompilation(tagged).tags).toEqual(['causal']);
  expect(parseCompilation(relocated).items).toEqual(expect.arrayContaining([expect.objectContaining({ path: expect.stringContaining('/chapters/') })]));
});

it('round-trips YAML directives and typed external values such as timestamps and binary data', () => {
  const typed = `%YAML 1.1\n---\n${raw}release: !!timestamp 2026-11-24\nblob: !!binary YQ==\nready: yes\n`;
  const text = serializeCompilation(parseCompilation(typed));
  expect(YAML.parse(text, { mapAsMap: true })).toEqual(YAML.parse(typed, { mapAsMap: true }));
  expect(text).toContain('release: !!timestamp 2026-11-24\n');
  expect(text).toContain('blob: !!binary YQ==\n');
});

it('preserves external values that share anchors with fields MGN changes', () => {
  const anchored = raw.replace('title: 因果模型講義', 'title: &title 因果模型講義').replace('status: draft', 'archiveStatus: &archive draft\nstatus: *archive').replace(translation, 'originalTitle: *title\n');
  const saved = serializeNoteFile(owner.path, { status: 'review' }, anchored, false, new Date(), anchored);
  expect(saved).toBe(anchored.replace('status: *archive', 'status: review'));
  expect(YAML.parse(saved)).toMatchObject({ archiveStatus: 'draft', originalTitle: '因果模型講義' });
  expect(parseCompilation(saved).status).toBe('review');
  expect(parseCompilation(saved).title).toBe('因果模型講義');
});

it('trims descriptions and omits blank ones, still requiring a bounded string', () => {
  const withDescription = (line: string) => reordered.replace(`description: ${description}`, `description: ${line}`);
  expect(parseCompilation(withDescription('"  First chapter  "')).description).toBe('First chapter');
  const blank = parseCompilation(withDescription('"  "'));
  expect(blank.description).toBeUndefined();
  expect(serializeCompilation(blank)).not.toContain('description:');
  expect(() => parseCompilation(withDescription('[not, a, string]'))).toThrow('description:');
  expect(() => parseCompilation(withDescription('a'.repeat(501)))).toThrow('description:');
});

it('still rejects unknown keys inside a pinned item', () => {
  expect(() => parseCompilation(raw.replace('    kind: note\n', '    kind: note\n    extra: true\n'))).toThrow(/items\.0: Unrecognized key\(s\) in object: 'extra'/);
});

it('reads a description key left without a value as no description', () => {
  const blank = raw.replace(/^description: .*$/m, 'description:');
  expect(parseCompilation(blank).description).toBeUndefined();
  expect(compilationFields(blank, owner.path).invalid).toBeUndefined();
});

it('starts a copy without the unknown fields, which may identify the original (a shared translationKey breaks the blog build), keeping its description', () => {
  const copy = serializeCompilation(copyCompilation(parseCompilation(raw.replace(translation, translation + extensions)), []));
  const parsed = YAML.parse(copy, { mapAsMap: true });
  expect(parsed.get('description')).toBe(description);
  for (const key of ['translationKey', 'publisher', 'priority', 1, 2]) expect(parsed.has(key)).toBe(false);
  expect(parseCompilation(copy).title).toBe('因果模型講義 copy');
});

it('keeps cards as an external field in a Core that does not know it, writing it back untouched (release E has no read-first release)', () => {
  const block = 'cards:\n  folder: blog/src/content/posts/causal/cards\n';
  const withCards = raw.replace(translation, block + translation);
  // An older Core: the same schema without the field.
  const older = new Set([...knownCompilationKeys].filter(key => key !== 'cards'));
  const document = YAML.parseDocument(withCards);
  const extensions = takeCompilationExtensions(document, older);
  expect(extensions?.entries.map(pair => String(pair.key))).toEqual(['cards', 'translationKey']);
  const { cards, ...known } = writtenCompilationFields(parseCompilation(withCards));
  expect(cards).toEqual({ folder: 'blog/src/content/posts/causal/cards' });
  // What it writes after a change of its own keeps the block as it was; this Core reads it back.
  const written = writeCompilationYaml({ ...known, title: '新版講義' }, extensions);
  expect(written.endsWith(block + translation)).toBe(true);
  expect(parseCompilation(written)).toMatchObject({ title: '新版講義', cards: { folder: 'blog/src/content/posts/causal/cards' } });
});
