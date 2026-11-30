import type { NoteFilters } from '@mygitnotes/core/note-filters';
import type { FolderItem, NotebookConfig } from './types.js';

/** The Notes list's filters: it lists notes or outlines; compilations are listed on the 合輯 page. */
export type ListFilters = Omit<NoteFilters, 'kind'> & { kind?: 'note' | 'outline'; };

export interface FilterControls {
  /** `value.notebookId` is the query scope: `'all'` while `allNotebooks` is on. */
  value: ListFilters;
  neighbors: boolean;
  notebooks: NotebookConfig[];
  folders: FolderItem[];
  tags: string[];
  statuses: string[];
  /** Matching notes, or null while the count is still being answered. */
  count: number | null;
  onChange: (patch: Partial<ListFilters> & { neighbors?: boolean; }) => void;
  allNotebooks: boolean;
  onAllNotebooksChange: (value: boolean) => void;
  onClear: () => void;
  /** The workspace has a repository with a live editor, so its notes can be filtered by live state (編輯中, 未歸檔). */
  liveAvailable?: boolean;
}
