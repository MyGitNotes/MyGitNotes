import { createLoader, createParser, createSerializer, parseAsBoolean, parseAsNativeArrayOf, parseAsString, parseAsStringLiteral } from 'nuqs/server';
import { safeFilterPath } from '@mygitnotes/core/note-filters';
import { isSortField, type SortField } from '@mygitnotes/core/note-sort';
import { LIVE_FILTERS } from '@mygitnotes/core/note-query';
import { LIST_KINDS } from './filter-controls.js';

const tagParser = createParser({ parse: value => value.trim() ? value : null, serialize: value => value });
const sortFieldParser = createParser<SortField>({ parse: value => isSortField(value) ? value : null, serialize: value => value });
const pathParser = createParser({ parse: value => safeFilterPath(value) ? value : null, serialize: value => value });
export const filterParsers = { sortField: sortFieldParser, sortOrder: parseAsStringLiteral(['asc', 'desc']), q: parseAsString.withDefault(''), kind: parseAsStringLiteral(LIST_KINDS).withDefault('note'), tag: parseAsNativeArrayOf(tagParser), folders: parseAsNativeArrayOf(pathParser), descendants: parseAsBoolean.withDefault(true), tagMode: parseAsStringLiteral(['any', 'all']).withDefault('any'), status: parseAsString, live: parseAsNativeArrayOf(parseAsStringLiteral(LIVE_FILTERS)), showHidden: parseAsBoolean.withDefault(false), neighbors: parseAsBoolean.withDefault(false), allNotebooks: parseAsBoolean.withDefault(false), groupByFolder: parseAsBoolean.withDefault(false), view: parseAsStringLiteral(['flat', 'list', 'card', 'kanban', 'graph']).withDefault('flat') };
export const readFilterQuery = createLoader(filterParsers);
export const writeFilterQuery = createSerializer(filterParsers);
export type FilterQuery = Awaited<ReturnType<typeof readFilterQuery>>;
