/**
 * Whether this deployment runs the owner's components (`/api/workspace` `mdxComponents`), and the workspace revision component sources
 * are read at. `use-workspace-sync` publishes both; the hydrator and the editor widget read them here, as CodeMirror widgets have no
 * React context. Nothing in a repository sets them.
 */

interface Availability {
  on: boolean;
  /** Changes whenever a component file may have changed: a repository's revision, or a refresh of a local workspace. */
  revision: string;
}

let current: Availability = { on: false, revision: '' };
const listeners = new Set<() => void>();

/** Whether component blocks run in frames here. */
export const mdxComponentsOn = (): boolean => current.on;

/** The revision component sources are cached at; a new one refetches them. */
export const mdxComponentsRevision = (): string => current.revision;

/** Records what the workspace answered; listeners hear of a change of either value. */
export function publishMdxComponents(next: Availability): void {
  if (next.on === current.on && next.revision === current.revision) return;
  current = { ...next };
  for (const listener of listeners) listener();
}

/** Calls `listener` after each change; the returned function stops it. */
export function subscribeMdxComponents(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
