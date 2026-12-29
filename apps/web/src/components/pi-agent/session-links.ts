import type { PiSessionInfo } from '../../lib/pi-agent/session.js';
import type { ChatLinks } from '../blocks/BlockMarkdown.js';

/**
 * Where links in what Pi writes resolve: the session folder in repository terms, and the repository on disk,
 * read off the session's absolute folder by dropping that relative folder from its end. Links are scoped to the
 * workspace's repository through one of its notebooks, the one holding the folder when there is one.
 */
export function sessionLinks(session: PiSessionInfo | null, notebooks: { id: string; root: string; }[], repositories: { id: string; notebooks: string[]; }[]): ChatLinks | undefined {
  if (!session) return undefined;
  const { folder, repository } = session.location;
  const owned = repositories.find(candidate => candidate.id === repository)?.notebooks ?? [];
  const candidates = notebooks.filter(notebook => owned.includes(notebook.id));
  const notebook = candidates.find(candidate => folder === candidate.root || folder.startsWith(`${candidate.root}/`)) ?? candidates[0];
  if (!notebook) return undefined;
  const cwd = session.cwd.replace(/\/+$/, '');
  const repositoryRoot = folder ? cwd.endsWith(`/${folder}`) ? cwd.slice(0, -folder.length - 1) : undefined : cwd;
  return repositoryRoot === undefined ? undefined : { notebookId: notebook.id, base: { folder, repositoryRoot } };
}
