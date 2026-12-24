/** A page's one sidebar as this browser keeps it: the stage last switched to, and whether the person collapsed the sidebar. */
export interface StoredSidebar<Stage extends string> {
  stage: Stage;
  collapsed: boolean;
}

/** The state kept under `key`; a missing or damaged value, or an unknown stage, reads as `fallback`. */
export function readStoredSidebar<Stage extends string>(key: string, stages: readonly Stage[], fallback: StoredSidebar<Stage>, storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): StoredSidebar<Stage> {
  try {
    const value: unknown = JSON.parse(storage?.getItem(key) ?? 'null');
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return fallback;
    const record = value as Record<string, unknown>;
    return { stage: stages.find(stage => stage === record.stage) ?? fallback.stage, collapsed: record.collapsed === true };
  } catch {
    return fallback;
  }
}

export function saveStoredSidebar<Stage extends string>(key: string, state: StoredSidebar<Stage>, storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage): void {
  try {
    storage?.setItem(key, JSON.stringify(state));
  } catch { /* A full or blocked storage only costs the remembered state. */ }
}
