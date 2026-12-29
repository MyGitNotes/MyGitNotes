import { useEffect, useState } from 'react';
import type { NoteListItem, NoteRef } from '@mygitnotes/core/note-query';
import { FocusConversionNotice, type FocusConversionState } from '../components/FocusConversionNotice.js';
import type { CompilationActions } from '../lib/compilation-actions.js';
import { listCompilations as listWorkspaceCompilations } from '../lib/compilation-lookup.js';
import { conversionAsked, convertHosted, convertLocally, focusDeletionPending, recordConversionAsked } from '../lib/old-focus-conversion.js';
import type { FocusPageController } from '../lib/use-focus-page.js';
import type { DocumentRepository } from '../lib/use-workspace-document.js';

/** How long the notice of a finished conversion stays. */
const DONE_MS = 10_000;

interface Params {
  /** The old Focus file of the open notebook's repository, as this person sees it. */
  legacy: FocusPageController;
  owner: DocumentRepository | undefined;
  remote: boolean;
  /** The notebooks of that repository, by key. */
  notebooks: readonly { id: string; root: string; }[];
  /** Drafts a new file online, and knows the ids of the files the listing does not have yet. */
  actions: Pick<CompilationActions, 'create' | 'draftedIds'>;
  /** Drops a draft the conversion staged online. */
  discard: (ref: NoteRef) => Promise<void> | void;
  /** Whether this browser holds a draft at `ref`. */
  hasDraft: (ref: NoteRef) => boolean;
  /** Every compilation of the workspace as listed; the workspace's listing by default. */
  listCompilations?: () => Promise<NoteListItem[]>;
  flushEditors: () => Promise<boolean>;
  /** Reads the notes and the Changes count again once the files are written. */
  after: () => Promise<void>;
  /** Whether the Notes page is shown, the only page that asks; true by default. */
  notesPage?: boolean;
}

/**
 * The conversion of the old Focus file in the app (spec 2026-11-29-focus-compilation, slice 26): offered to a person who
 * can write the repository while its old file holds named Focuses (never a reader, nor a demo visitor, whose demo is
 * converted where it is made), asked once per device on the first load of the Notes page, and run in one click: through
 * the local server in a worktree, as drafts and a draft deletion online.
 */
export function useOldFocusConversion({ legacy, owner, remote, notebooks, actions, discard, hasDraft, listCompilations = listWorkspaceCompilations, flushEditors, after, notesPage = true }: Params) {
  const [state, setState] = useState<Exclude<FocusConversionState, { kind: 'ask'; }> | null>(null);
  // The repository this page load asks about; a later load does not ask again.
  const [asking, setAsking] = useState<string | null>(null);
  const repository = owner?.id;
  const count = legacy.loading || legacy.error ? 0 : legacy.page.focuses.length;
  const converted = Boolean(owner && remote && focusDeletionPending(owner));
  const offered = Boolean(owner && !owner.demo && legacy.writable && count > 0 && !converted);
  useEffect(() => {
    if (!offered || !notesPage || !repository || conversionAsked(repository)) return;
    recordConversionAsked(repository);
    /* eslint-disable react/set-state-in-effect -- The device records the question once; this load keeps asking until it is answered. */
    setAsking(repository);
    /* eslint-enable react/set-state-in-effect */
  }, [offered, notesPage, repository]);
  useEffect(() => {
    if (state?.kind !== 'done') return;
    const timer = setTimeout(() => setState(null), DONE_MS);
    return () => clearTimeout(timer);
  }, [state]);

  const convert = async () => {
    if (!owner || !offered || state?.kind === 'running' || !await flushEditors()) return;
    setState({ kind: 'running' });
    try {
      const files = remote ? await convertHosted({ repository: owner, page: legacy.page, notebooks, listCompilations, hasDraft, draftedIds: () => notebooks[0] ? actions.draftedIds?.(notebooks[0].id) ?? [] : [], create: actions.create, discard }) : await convertLocally(owner.id);
      setAsking(null);
      await legacy.reload();
      await after();
      setState({ kind: 'done', count: files.length });
    } catch (error) {
      setState({ kind: 'failed', count, error: error instanceof Error ? error.message : String(error) });
    }
  };
  const shown: FocusConversionState | null = state ?? (offered && asking === repository ? { kind: 'ask', count } : null);
  const element = shown && <FocusConversionNotice state={shown} onConvert={() => void convert()} onLater={() => setAsking(null)} onDismiss={() => setState(null)} />;
  return { offer: offered ? { count, onConvert: () => void convert() } : undefined, element };
}
export type OldFocusConversion = ReturnType<typeof useOldFocusConversion>;
