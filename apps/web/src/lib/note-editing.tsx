import { createContext, type ReactNode, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { followedFrom } from './note-follows.js';
import type { NoteItem } from './types.js';
import type { NoteEditorSharedProps } from '../components/note-editor/types.js';

/** What saving an editor's pending edits did: `failed` keeps it as it was, `unchanged` wrote nothing, `saved` wrote the note. */
export type FlushOutcome = 'failed' | 'unchanged' | 'saved';

type Flush = () => Promise<FlushOutcome>;

/** Zoom shows a note with its own editor, or with the editor of the host that owns it moved into `slot`. */
export interface ZoomState {
  /** The zoomed note's `noteRefKey`. */
  key: string;
  borrowed: boolean;
  slot: HTMLElement | null;
}

/**
 * Places that can show a note's editor: Focus panes and inline compilation editors. A note has one mounted editor,
 * owned by the first registered host of its `noteRefKey`; the others show a preview until they claim it. A note the page
 * followed to where it moved (another person moved or renamed it, §20.4) keeps its owner there: until its hosts follow it,
 * the owner of the key it lay at owns it, and each host that follows keeps its place among them.
 */
export class NoteHosts {
  private hosts = new Map<string, string[]>();
  private listeners = new Set<() => void>();
  private version = 0;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  snapshot = () => this.version;
  private emit() {
    this.version++;
    this.listeners.forEach(listener => listener());
  }
  owner(key: string): string | undefined {
    const owner = this.hosts.get(key)?.[0];
    if (owner !== undefined) return owner;
    for (const from of followedFrom(key)) {
      const earlier = this.hosts.get(from)?.[0];
      if (earlier !== undefined) return earlier;
    }
    return undefined;
  }
  /** The key host `id` is registered under. */
  keyOf(id: string): string | undefined {
    for (const [key, ids] of this.hosts) if (ids.includes(id)) return key;
    return undefined;
  }
  /** Host `id` follows its note from `from` to `to`: the owner of the note there owns it here, any other host joins after it. */
  follow(from: string, to: string, id: string) {
    const was = this.hosts.get(from) ?? [];
    const left = was.filter(other => other !== id);
    if (left.length) this.hosts.set(from, left);
    else this.hosts.delete(from);
    const others = (this.hosts.get(to) ?? []).filter(other => other !== id);
    this.hosts.set(to, was[0] === id ? [id, ...others] : [...others, id]);
    this.emit();
  }
  register(key: string, id: string) {
    const ids = this.hosts.get(key) ?? [];
    if (ids.includes(id)) return;
    this.hosts.set(key, [...ids, id]);
    this.emit();
  }
  release(key: string, id: string) {
    const ids = (this.hosts.get(key) ?? []).filter(other => other !== id);
    if (ids.length) this.hosts.set(key, ids);
    else this.hosts.delete(key);
    this.emit();
  }
  /** Makes `id` the owner; it must be registered for `key`. */
  claim(key: string, id: string) {
    const ids = this.hosts.get(key) ?? [];
    if (!ids.includes(id) || ids[0] === id) return;
    this.hosts.set(key, [id, ...ids.filter(other => other !== id)]);
    this.emit();
  }
}

interface NoteEditingValue {
  /** Props every editor of `note` shares; `committed` is the note's committed version when it has a staged draft. */
  editorProps: (note: NoteItem, committed?: NoteItem) => NoteEditorSharedProps;
  hosts: NoteHosts;
  /** Saves the current owner's edits and refreshes the notes, then hands the note `key` to host `id`; false when the save failed. */
  claimEditor: (key: string, id: string) => Promise<boolean>;
  /** Saves the mounted editors of the notes `keys` name (`noteRefKey`), or all of them; false when one could not be saved. */
  flushEditors: (keys?: readonly string[]) => Promise<boolean>;
  /** `flushEditors`, saying whether any editor wrote its note, so a caller reads the notes again only after a write. */
  saveEditors: (keys?: readonly string[]) => Promise<FlushOutcome>;
  /** Settles the note queries, so a host that opens an editor reads the notes as saved. */
  refreshNotes: () => Promise<void>;
  zoom: ZoomState | null;
  setZoom: (zoom: ZoomState | null) => void;
  closeZoom: () => void;
  /** The Add to Focus action for `note`, or undefined when it cannot join a Focus. */
  addToFocus: (note: NoteItem) => (() => void) | undefined;
  /** The Move to folder action for `note`, or undefined when its notebook is read-only. */
  moveNote?: (note: NoteItem) => (() => void) | undefined;
  /**
   * The Rename action for `note`, or undefined when its notebook is read-only. The dialog names the note by its `title`;
   * `name`, a title already typed, prefills the field, else the title does. A compilation passes `applyTitle` to rename
   * itself; when it returns false (the title was refused) the file stays where it is.
   */
  renameNote?: (note: NoteItem, applyTitle?: (title: string) => boolean | void, name?: string) => (() => void) | undefined;
  /** Renames `note` to the typed title, its file name following, without the dialog; absent where renaming is unavailable. */
  renameNoteTo?: (note: NoteItem, title: string) => Promise<void>;
}

const NoteEditingContext = createContext<NoteEditingValue | null>(null);
const RegistryContext = createContext<(key: string, flush: Flush) => () => void>(() => () => {});

export function useNoteEditing(): NoteEditingValue {
  const context = useContext(NoteEditingContext);
  if (!context) throw new Error('useNoteEditing must be used within a NoteEditingProvider');
  return context;
}
/** Lets a mounted editor offer its pending edits to `flushEditors`, under its note's `noteRefKey`. */
export const useEditorRegistry = () => useContext(RegistryContext);

/** Tracks mounted editors so a caller can save their pending edits before it unmounts them. */
export function useNoteEditorRegistry() {
  const editors = useRef(new Set<{ key: string; flush: Flush; }>());
  const register = useCallback((key: string, flush: Flush) => {
    const entry = { key, flush };
    editors.current.add(entry);
    return () => {
      editors.current.delete(entry);
    };
  }, []);
  /** Saves the editors of the notes `keys` name, or all of them: `failed` when one could not be saved, `saved` when one wrote its note. */
  const saveEditors = useCallback(async (keys?: readonly string[]): Promise<FlushOutcome> => {
    let outcome: FlushOutcome = 'unchanged';
    /* eslint-disable unicorn/no-useless-spread -- Snapshot the collection because callbacks may mutate subscriptions or editors during iteration. */
    for (const entry of [...editors.current]) {
      if (keys && !keys.includes(entry.key)) continue;
      const flushed = await entry.flush();
      if (flushed === 'failed') return 'failed';
      if (flushed === 'saved') outcome = 'saved';
    }
    /* eslint-enable unicorn/no-useless-spread */
    return outcome;
  }, []);
  /** Saves the editors of the notes `keys` name, or all of them; false when one could not be saved. */
  const flushEditors = useCallback(async (keys?: readonly string[]) => await saveEditors(keys) !== 'failed', [saveEditors]);
  return { register, flushEditors, saveEditors };
}

export function NoteEditingProvider({ register, children, ...value }: Omit<NoteEditingValue, 'zoom' | 'setZoom' | 'hosts' | 'claimEditor'> & { register: (key: string, flush: Flush) => () => void; children: ReactNode; }) {
  const [zoom, setZoom] = useState<ZoomState | null>(null);
  const [hosts] = useState(() => new NoteHosts());
  const { editorProps, flushEditors, saveEditors, refreshNotes, closeZoom, addToFocus, moveNote, renameNote, renameNoteTo } = value;
  const claims = useRef(new Map<string, Promise<boolean>>());
  // The claiming host opens its editor from the notes it reads, so a save's refetch lands first.
  // Claims for the same note are chained: a claim never runs its own flush and refresh until
  // the previous claim for that note has settled, so concurrent claims cannot land out of order.
  const claimEditor = useCallback((key: string, id: string) => {
    const queued = (claims.current.get(key) ?? Promise.resolve(true)).catch(() => false).then(async () => {
      // A failed flush or refresh leaves the current owner in place.
      try {
        if (!await flushEditors([key])) return false;
        await refreshNotes();
      } catch {
        return false;
      }
      hosts.claim(key, id);
      return true;
    });
    claims.current.set(key, queued);
    queued.finally(() => {
      if (claims.current.get(key) === queued) claims.current.delete(key);
    });
    return queued;
  }, [flushEditors, refreshNotes, hosts]);
  const context = useMemo(() => ({ editorProps, hosts, claimEditor, flushEditors, saveEditors, refreshNotes, closeZoom, addToFocus, moveNote, renameNote, renameNoteTo, zoom, setZoom }), [editorProps, hosts, claimEditor, flushEditors, saveEditors, refreshNotes, closeZoom, addToFocus, moveNote, renameNote, renameNoteTo, zoom]);
  return (
    <RegistryContext.Provider value={register}>
      <NoteEditingContext.Provider value={context}>{children}</NoteEditingContext.Provider>
    </RegistryContext.Provider>
  );
}
