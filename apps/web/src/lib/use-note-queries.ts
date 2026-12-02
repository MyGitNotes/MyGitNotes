import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { keepPreviousData, type QueryClient, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { compilationFields } from '@mygitnotes/core/compilation';
import { DEFAULT_NOTE_QUERY } from '@mygitnotes/core/note-query';
import type { NoteAgenda, NotebookFacets, NoteFacets, NoteListItem, NoteQuery, NoteQueryPage, NoteRef } from '@mygitnotes/core/note-query';
import { noteRefKey } from '@mygitnotes/core/note-query';
import type { NoteGraphData } from '@mygitnotes/core/note-graph';
import type { RepositoryId, RevisionSet } from '@mygitnotes/core/repository';
import { ApiError, fetchAssets, fetchNoteTemplates } from './api.js';
import { noteDrafts, type NoteTemplateInfo, overlayDraftTemplates } from './note-templates.js';
import type { NotebookConfig } from './types.js';
import { fetchNoteAgenda, fetchNoteFacets, fetchNoteGraph, fetchNotePaths, fetchNoteQuery, lookupNotes } from './notes-api.js';
import { draftGraphNotes, overlayDraftAgenda, overlayDraftFacets, overlayDraftLookup, overlayDraftPaths, overlayDraftRows, overlayGraphDrafts, withoutDeletedDrafts } from './draft-overlay.js';
import { sameValue } from './merge-note.js';
import type { CommittedLayer } from './local-commits.js';
import type { WorkingNotes } from './working-notes.js';

/**
 * Every note query is answered by the server for the revisions of the workspace's repositories,
 * so the workspace and those revisions belong in each key: a commit or refresh changes them and
 * the views refetch, while local drafts are overlaid on the answers instead of invalidating them.
 * A local workspace has no revisions.
 */
export interface NoteQueryScope {
  sourceId: string;
  revisions: RevisionSet;
  /** Each notebook's repository, so a query depends only on the revisions it reads. */
  repositories: Record<string, RepositoryId>;
  /**
   * The repositories the workspace loaded, so an answer requested under another membership (a local workspace has no
   * revisions to tell them apart) never fills a query of this one: a hidden repository's results cannot come back.
   */
  members?: string;
  drafts: WorkingNotes;
  /** A demo workspace's local commits: the committed notes the editor merges against, in place of the server's. */
  committed?: CommittedLayer;
  /** Repositories with a live editor: their notes change there without a commit, so their reads refresh on their own. */
  live?: RepositoryId[];
}

/** How often a read of a live repository's notes refreshes, and on window focus (spec §8). */
export const LIVE_REFRESH_MS = 60_000;

/** Refresh options for a query of `notebookIds` (every notebook when undefined): set only where a live repository is read. */
export function liveRefresh(scope: NoteQueryScope, notebookIds?: readonly string[]): { refetchOnWindowFocus?: 'always'; refetchInterval?: number; } {
  if (!scope.live?.length) return {};
  const live = notebookIds === undefined ? true : notebookIds.some(id => scope.live!.includes(scope.repositories[id]));
  return live ? { refetchOnWindowFocus: 'always', refetchInterval: LIVE_REFRESH_MS } : {};
}

const EMPTY_DRAFTS: WorkingNotes = {};
let currentScope: NoteQueryScope = { sourceId: '', revisions: {}, repositories: {}, members: '', drafts: EMPTY_DRAFTS };
const listeners = new Set<() => void>();
const readScope = () => currentScope;

/** Publishes the workspace identity every note query runs against; components read it through `useNoteQueryScope`. */
export function setNoteQueryScope(next: NoteQueryScope): void {
  if (currentScope.sourceId === next.sourceId && (currentScope.members ?? '') === (next.members ?? '') && sameValue(currentScope.revisions, next.revisions) && sameValue(currentScope.repositories, next.repositories) && currentScope.drafts === next.drafts && currentScope.committed === next.committed) return;
  currentScope = next;
  /* eslint-disable unicorn/no-useless-spread -- Snapshot the collection because callbacks may mutate subscriptions or editors during iteration. */
  for (const listener of [...listeners]) listener();
  /* eslint-enable unicorn/no-useless-spread */
}

export function useNoteQueryScope(): NoteQueryScope {
  return useSyncExternalStore(
    listener => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    readScope,
    readScope,
  );
}

/**
 * `revisions` are consistency tokens: the server answers from each branch head and rejects a
 * request that names another one (409), as it rejects a cursor from another query (400).
 * Both mean the same thing here — refresh the workspace and restart the lists from page one.
 */
type StaleListener = (message: string, staleRepositories?: RepositoryId[]) => void;
const staleListeners = new Set<StaleListener>();
let lastStaleReport = 0;

/** Whether a note query's key names a repository revision other than the one the scope reads now. */
function leftRevision(queryKey: readonly unknown[]): boolean {
  const keyed = queryKey[2];
  if (!Array.isArray(keyed)) return false;
  const { revisions } = readScope();
  return keyed.some(entry => Array.isArray(entry) && typeof entry[0] === 'string' && entry[0] in revisions && revisions[entry[0]] !== entry[1]);
}

export function handleNoteQueryError(error: unknown, query: { queryKey: readonly unknown[]; state: { data?: unknown; }; }): void {
  if (query.queryKey[0] !== NOTE_QUERY_KEY[0]) return;
  const status = error instanceof ApiError ? error.status : 0;
  const loadedPages = (query.state.data as { pages?: unknown[]; } | undefined)?.pages?.length ?? 0;
  // A 400 on a first page is a malformed query, not a stale cursor; restarting it would loop.
  if (status !== 409 && !(status === 400 && loadedPages > 0)) return;
  // A query asked at a revision this client has already left (the answer came after the refresh it would ask for) says nothing new.
  if (status === 409 && leftRevision(query.queryKey)) return;
  if (Date.now() - lastStaleReport < 2000) return;
  lastStaleReport = Date.now();
  const message = error instanceof Error ? error.message : '';
  const stale = error instanceof ApiError ? error.staleRepositories : undefined;
  /* eslint-disable unicorn/no-useless-spread -- Snapshot the collection because callbacks may mutate subscriptions or editors during iteration. */
  for (const listener of [...staleListeners]) listener(message, stale);
  /* eslint-enable unicorn/no-useless-spread */
}

/** Runs when a note query was answered for another repository state; `staleRepositories` names the repositories that moved on, when the server said. */
export function useStaleNoteQueries(handler: StaleListener): void {
  const latest = useRef(handler);
  /* eslint-disable react/refs -- Stable query values and current event handlers use refs to preserve subscription identity. */
  latest.current = handler;
  /* eslint-enable react/refs */
  useEffect(() => {
    const listener: StaleListener = (message, stale) => latest.current(message, stale);
    staleListeners.add(listener);
    return () => {
      staleListeners.delete(listener);
    };
  }, []);
}

export const NOTE_QUERY_KEY = ['notes'] as const;
export const NOTE_PAGE_SIZE = 50;
/** Local writes keep the same (empty) revision, so their queries are refetched explicitly. */
export const invalidateNoteQueries = (client: QueryClient) => client.invalidateQueries({ queryKey: NOTE_QUERY_KEY });
/** The note query a list key reads (`query`, `page` and `paths` keys), or undefined for any other key. */
function listedQuery(key: readonly unknown[]): { notebookId?: unknown; kind?: unknown; } | undefined {
  const [, , , kind, params] = key as [unknown, unknown, unknown, string, { query?: { notebookId?: unknown; kind?: unknown; }; notebookId?: unknown; kind?: unknown; } | undefined];
  if (kind === 'query' || kind === 'page') return params?.query;
  if (kind === 'paths') return params;
}
/** A compilation file as a conversion left it: its text, or null once it is gone. */
export interface WrittenNote extends NoteRef {
  content: string | null;
}

/** `item` as its listing reads `written`: title, tags, status and listing metadata from the text, which it carries where it carried text. */
function writtenItem(item: NoteListItem, written: WrittenNote & { content: string; }): NoteListItem {
  const fields = compilationFields(written.content, written.path);
  const { status: _status, invalid: _invalid, ...rest } = item;
  return { ...rest, title: fields.title, tags: fields.tags, metadata: fields.metadata, ...(fields.status ? { status: fields.status } : {}), ...(fields.invalid ? { invalid: fields.invalid } : {}), ...(typeof item.content === 'string' ? { content: written.content } : {}) };
}

/** A cached answer's notes with `written` in place of its row (gone where it is gone), or `data` itself where it holds no row of it. */
function withWritten(data: unknown, written: WrittenNote): unknown {
  const patch = (page: { notes?: unknown; total?: unknown; }) => {
    if (!Array.isArray(page.notes)) return page;
    const notes = page.notes as NoteListItem[];
    const at = notes.findIndex(item => item.notebookId === written.notebookId && item.path === written.path);
    if (at < 0) return page;
    if (written.content === null) return { ...page, notes: notes.filter((_, index) => index !== at), ...(typeof page.total === 'number' ? { total: page.total - 1 } : {}) };
    return { ...page, notes: notes.map((item, index) => index === at ? writtenItem(item, written as WrittenNote & { content: string; }) : item) };
  };
  if (!data || typeof data !== 'object') return data;
  const pages = (data as { pages?: unknown; }).pages;
  if (Array.isArray(pages)) {
    const next = pages.map(page => patch(page as { notes?: unknown; }));
    return next.some((page, index) => page !== pages[index]) ? { ...data, pages: next } : data;
  }
  return patch(data as { notes?: unknown; });
}

/**
 * Shows `written`, the file a conversion just wrote, in the note queries at once and reads them again in the background,
 * so the page the conversion lands on decides by what the file says now, not by what the lists held (轉換 lands on the
 * page the file now belongs to, which redirects by what the listing says). The compilation lists of `notebookIds` (and of
 * every notebook) not on screen are forgotten, so a page opened next reads them afresh; other cached lists stay. Resolves
 * once the queries on screen were read again; nothing needs to wait for that.
 */
export function settleNoteQueries(client: QueryClient, notebookIds: readonly string[], written?: WrittenNote) {
  const concerned = new Set([...notebookIds, 'all']);
  client.removeQueries({
    queryKey: NOTE_QUERY_KEY,
    type: 'inactive',
    predicate: query => {
      const listed = listedQuery(query.queryKey);
      return listed?.kind === 'compilation' && typeof listed.notebookId === 'string' && concerned.has(listed.notebookId);
    },
  });
  if (written) {
    for (const query of client.getQueryCache().findAll({ queryKey: NOTE_QUERY_KEY })) {
      const kind = query.queryKey[3];
      if (kind !== 'query' && kind !== 'page' && kind !== 'lookup') continue;
      const data = query.state.data;
      const next = withWritten(data, written);
      if (next !== data) client.setQueryData(query.queryKey, next);
    }
  }
  return invalidateNoteQueries(client);
}
/** Restarts the note queries that read one of `repositories` from their first page, or every note query when the stale repositories are unknown. */
export const resetStaleNoteQueries = (client: QueryClient, repositories?: RepositoryId[]) => client.resetQueries({ queryKey: NOTE_QUERY_KEY, predicate: query => !repositories || (query.queryKey[2] as [RepositoryId, string][]).some(([id]) => repositories.includes(id)) });

/** The revisions a query over `notebookId` reads: its repository's, or every repository's for `all`. */
export function scopedRevisions(scope: NoteQueryScope, notebookId = 'all'): RevisionSet {
  const id = notebookId === 'all' ? undefined : scope.repositories[notebookId];
  if (!id) return scope.revisions;
  return scope.revisions[id] ? { [id]: scope.revisions[id] } : {};
}

export const noteQueryInput = (query: Partial<NoteQuery>): NoteQuery => ({ ...DEFAULT_NOTE_QUERY, ...query });
const queryKey = (scope: NoteQueryScope, revisions: RevisionSet, kind: string, params: unknown) => [...NOTE_QUERY_KEY, scope.sourceId, Object.entries(revisions).sort(([a], [b]) => a.localeCompare(b)), kind, params, scope.members ?? ''];
const errorText = (error: unknown) => error instanceof Error ? error.message : error ? String(error) : '';

/** Keeps a deeply equal value identical across renders, so inline query objects do not restart queries. */
function useStable<T>(value: T): T {
  const held = useRef(value);
  /* eslint-disable react/refs -- Stable query values and current event handlers use refs to preserve subscription identity. */
  if (!sameValue(held.current as unknown, value as unknown)) held.current = value;
  /* eslint-enable react/refs */
  /* eslint-disable react/refs -- Stable query values and current event handlers use refs to preserve subscription identity. */
  return held.current;
  /* eslint-enable react/refs */
}

export function noteLookupOptions(scope: NoteQueryScope, notes: NoteRef[], content: boolean) {
  const unique = [...new Map(notes.map(note => [noteRefKey(note), { notebookId: note.notebookId, path: note.path }])).values()];
  // Notes may lie in any notebook, so a lookup reads every repository's revision.
  return { queryKey: queryKey(scope, scope.revisions, 'lookup', { notes: unique.map(noteRefKey), content }), queryFn: () => lookupNotes(unique, { content, revisions: scope.revisions }), enabled: unique.length > 0 && Boolean(scope.sourceId) };
}

/** How long a notebook's asset list is reused: an upload changes no revision in a local workspace, so the list is read again after it. */
const ASSET_LIST_STALE_MS = 30_000;

/** A notebook's asset list, for callers that read outside React rendering: a link's click and its preview card share one read. */
export function notebookAssetsOptions(scope: NoteQueryScope, notebookId: string) {
  return { queryKey: queryKey(scope, scopedRevisions(scope, notebookId), 'assets', notebookId), queryFn: () => fetchAssets(notebookId), staleTime: ASSET_LIST_STALE_MS };
}

/** One page of a query, for callers that read outside React rendering. */
export function notePageOptions(scope: NoteQueryScope, query: Partial<NoteQuery>, options: { limit?: number; content?: boolean; } = {}) {
  const input = noteQueryInput(query);
  const revisions = scopedRevisions(scope, input.notebookId);
  return { queryKey: queryKey(scope, revisions, 'page', { query: input, limit: options.limit ?? NOTE_PAGE_SIZE, content: Boolean(options.content) }), queryFn: () => fetchNoteQuery(input, { limit: options.limit ?? NOTE_PAGE_SIZE, content: options.content, revisions }) };
}

export function notePathsOptions(scope: NoteQueryScope, query: Partial<NoteQuery>) {
  const input = noteQueryInput(query);
  const revisions = scopedRevisions(scope, input.notebookId);
  return { queryKey: queryKey(scope, revisions, 'paths', input), queryFn: () => fetchNotePaths(input, revisions), enabled: Boolean(scope.sourceId) };
}

export interface NoteListResult {
  retry: () => void;
  placeholder: boolean;
  notes: NoteListItem[];
  uncommitted: NoteListItem[];
  total: number;
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  error: string;
  loadMore: () => void;
}

export interface NoteListOptions {
  limit?: number;
  content?: boolean;
  hide?: string;
}

/** One page at a time of a server-side query, with staged drafts overlaid onto the loaded pages. */
export function useNoteList(query: Partial<NoteQuery> | null, options: NoteListOptions = {}): NoteListResult {
  const scope = useNoteQueryScope();
  const limit = options.limit ?? NOTE_PAGE_SIZE;
  const content = Boolean(options.content);
  const input = useStable(query ? noteQueryInput(query) : null);
  const revisions = scopedRevisions(scope, input?.notebookId);
  const result = useInfiniteQuery({ queryKey: queryKey(scope, revisions, 'query', { query: input, limit, content }), queryFn: ({ pageParam }) => fetchNoteQuery(input!, { revisions, cursor: pageParam, limit, content }), initialPageParam: undefined as string | undefined, getNextPageParam: (page: NoteQueryPage) => page.nextCursor ?? undefined, enabled: Boolean(input) && Boolean(scope.sourceId), placeholderData: keepPreviousData, ...liveRefresh(scope, input?.notebookId && input.notebookId !== 'all' ? [input.notebookId] : undefined) });
  // A disabled query keeps the previous answer as placeholder data; a view that asked for
  // nothing must still see nothing.
  const rows = useMemo(() => (input ? result.data?.pages.flatMap(page => page.notes) ?? [] : []), [result.data, input]);
  // Drafts belong to the query that was asked; a disabled list overlays nothing.
  const overlay = useMemo(() => (input ? overlayDraftRows(rows, input, noteDrafts(scope.drafts), { hide: options.hide }) : { notes: [], uncommitted: [], removed: 0 }), [rows, input, scope.drafts, options.hide]);
  const fetchNextPage = result.fetchNextPage, hasNextPage = result.hasNextPage, fetchingNext = result.isFetchingNextPage;
  const loadMore = useCallback(() => {
    if (hasNextPage && !fetchingNext) void fetchNextPage();
  }, [hasNextPage, fetchingNext, fetchNextPage]);
  const serverTotal = (input && result.data?.pages[0]?.total) || 0;
  return {
    retry: () => {
      if (result.isFetchNextPageError) loadMore();
      else void result.refetch();
    },
    placeholder: result.isPlaceholderData,
    notes: overlay.notes,
    uncommitted: overlay.uncommitted,
    total: Math.max(0, serverTotal - (options.hide ? 1 : 0) - overlay.removed + overlay.uncommitted.length),
    loading: Boolean(input) && result.isPending,
    loadingMore: fetchingNext,
    hasMore: Boolean(hasNextPage),
    error: errorText(result.error),
    loadMore,
  };
}

/** Every note a query matches, by notebook and path. */
export function useNotePaths(query: Partial<NoteQuery> | null): { notes: NoteRef[]; loading: boolean; error: string; } {
  const scope = useNoteQueryScope();
  const input = useStable(query ? noteQueryInput(query) : null);
  const options = notePathsOptions(scope, input ?? DEFAULT_NOTE_QUERY);
  // A checkout moves no revision, so paths filtered by live state refresh as the list does.
  const result = useQuery({ ...options, enabled: options.enabled && Boolean(input), placeholderData: keepPreviousData, ...liveRefresh(scope, input?.notebookId && input.notebookId !== 'all' ? [input.notebookId] : undefined) });
  const notes = useMemo(() => (input ? overlayDraftPaths(result.data?.notes ?? [], input, noteDrafts(scope.drafts)) : []), [result.data, input, scope.drafts]);
  return { notes, loading: Boolean(input) && result.isPending, error: errorText(result.error) };
}

export function useNoteFacets(showHidden: boolean): { facets: Record<string, NotebookFacets> | undefined; loading: boolean; error: string; } {
  const scope = useNoteQueryScope();
  // One answer carries both views, so every caller shares a single request whichever view it shows.
  const result = useQuery({ queryKey: queryKey(scope, scope.revisions, 'facets', {}), queryFn: () => fetchNoteFacets(scope.revisions), enabled: Boolean(scope.sourceId), placeholderData: keepPreviousData });
  const facets = useMemo(() => {
    const data = result.data as NoteFacets | undefined;
    return data ? overlayDraftFacets(showHidden ? data.withHidden : data.notebooks, noteDrafts(scope.drafts), showHidden) : undefined;
  }, [result.data, scope.drafts, showHidden]);
  return { facets, loading: result.isPending, error: errorText(result.error) };
}

/** A demo workspace's committed notes: those committed in this browser replace the server's, and a deleted one is gone. */
function withLocalCommitted(served: NoteListItem[], refs: NoteRef[], committed: CommittedLayer | undefined): NoteListItem[] {
  if (!committed) return served;
  const byKey = new Map(served.map(note => [noteRefKey(note), note]));
  return refs.flatMap(ref => {
    const key = noteRefKey(ref), local = committed[key];
    if (!local) return byKey.has(key) ? [byKey.get(key)!] : [];
    return local.deleted ? [] : [local.note as NoteListItem];
  });
}

/** `notes` carries staged drafts; `committed` is what the server answered, for use as a merge base. */
/**
 * `paused`: the read waits for the connection (the query runs again once the browser is online), so `loading` will not end until then.
 * `updatedAt` changes with each read; `withheld` keys (`noteRefKey`) the notes asked for that this browser deleted (a
 * draft deletion), which the server would still find. `keep`: while the notes asked for change, the previous answer
 * stands in until the new one comes, so a set of notes that grows by one (a new named Focus file) does not empty first.
 */
export function useNoteLookup(refs: NoteRef[], content: boolean, { keep = false }: { keep?: boolean; } = {}): { notes: NoteListItem[]; committed: NoteListItem[]; loading: boolean; paused: boolean; error: string; updatedAt: number; withheld: string[]; } {
  const scope = useNoteQueryScope();
  const stable = useStable(refs);
  const options = noteLookupOptions(scope, stable, content);
  const result = useQuery({ ...options, ...liveRefresh(scope, stable.map(ref => ref.notebookId)), ...(keep ? { placeholderData: keepPreviousData } : {}) });
  const served = useMemo(() => result.data?.notes ?? [], [result.data]);
  // In a demo the committed note is the one committed in this browser, where there is one.
  const committed = useMemo(() => withLocalCommitted(served, stable, scope.committed), [served, scope.committed, stable]);
  const notes = useMemo(() => overlayDraftLookup(stable, served, scope.drafts), [stable, served, scope.drafts]);
  const withheld = useMemo(() => stable.map(noteRefKey).filter(key => scope.drafts[key]?.deleted), [stable, scope.drafts]);
  return { notes, committed, loading: stable.length > 0 && result.isPending, paused: stable.length > 0 && result.isPending && result.fetchStatus === 'paused', error: errorText(result.error), updatedAt: result.dataUpdatedAt, withheld };
}

/** The query of a notebook's templates as its repository holds them; `useNotebookTemplates` adds the page's working changes. */
export function noteTemplatesOptions(scope: NoteQueryScope, notebookId: string) {
  return { queryKey: queryKey(scope, scopedRevisions(scope, notebookId), 'templates', { notebookId }), queryFn: () => fetchNoteTemplates(notebookId), enabled: Boolean(scope.sourceId) && Boolean(notebookId) };
}

/** A notebook's templates: the manifest's, then the files of its `.templates/` folder, with this page's working changes of them applied. */
export function useNotebookTemplates(notebook: Pick<NotebookConfig, 'id' | 'root' | 'templates'> | undefined): { templates: NoteTemplateInfo[]; loading: boolean; error: string; } {
  const scope = useNoteQueryScope();
  const result = useQuery({ ...noteTemplatesOptions(scope, notebook?.id ?? ''), placeholderData: keepPreviousData });
  const stable = useStable(notebook);
  const templates = useMemo(() => stable && result.data ? overlayDraftTemplates(result.data, stable, scope.drafts) : [], [stable, result.data, scope.drafts]);
  return { templates, loading: Boolean(notebook) && result.isPending, error: errorText(result.error) };
}

export function useNoteAgenda(notebookId: string, showHidden = false): { agenda: NoteAgenda | undefined; loading: boolean; error: string; } {
  const scope = useNoteQueryScope();
  const revisions = scopedRevisions(scope, notebookId);
  const result = useQuery({ queryKey: queryKey(scope, revisions, 'agenda', { notebookId, showHidden }), queryFn: () => fetchNoteAgenda(notebookId, { showHidden, revisions }), enabled: Boolean(scope.sourceId) && Boolean(notebookId), placeholderData: keepPreviousData });
  const agenda = useMemo(() => result.data ? overlayDraftAgenda(result.data, noteDrafts(scope.drafts), { notebookId, showHidden }) : undefined, [result.data, scope.drafts, notebookId, showHidden]);
  return { agenda, loading: result.isPending, error: errorText(result.error) };
}

export function useNoteGraph(enabled = true): { graph: NoteGraphData | undefined; loading: boolean; error: string; } {
  const scope = useNoteQueryScope();
  const result = useQuery({ queryKey: queryKey(scope, scope.revisions, 'graph', {}), queryFn: () => fetchNoteGraph(scope.revisions), enabled: enabled && Boolean(scope.sourceId), placeholderData: keepPreviousData });
  const graph = useMemo(() => (enabled && result.data ? overlayGraphDrafts(withoutDeletedDrafts({ nodes: result.data.nodes, links: result.data.links }, noteDrafts(scope.drafts)), draftGraphNotes(noteDrafts(scope.drafts)), scope.repositories) : undefined), [enabled, result.data, scope.drafts, scope.repositories]);
  return { graph, loading: enabled && result.isPending, error: errorText(result.error) };
}
