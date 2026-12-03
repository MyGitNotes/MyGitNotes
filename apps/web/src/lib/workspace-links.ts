import { getWorkspaceNotebooks, notebookOfPath } from '@mygitnotes/core/workspace-links';
import { repositoryNotebooks } from './compilation-rows.js';
import type { NotebookConfig } from './types.js';

export * from '@mygitnotes/core/workspace-links';

/**
 * The notebooks a link written in a note of `notebookId` (else of the notebook whose root holds `path`) is written among: those of
 * its repository in the workspace's registry, so a notebook of another repository with the same root is never taken for its own.
 * The whole registry when the note's notebook is unknown.
 */
export function linkNotebooksOf(path: string, notebookId?: string): NotebookConfig[] {
  const notebooks = getWorkspaceNotebooks();
  const id = notebookId ?? notebookOfPath(path, notebooks)?.id;
  return id === undefined ? notebooks : repositoryNotebooks(notebooks, id);
}
