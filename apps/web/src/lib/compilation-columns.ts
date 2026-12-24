import { readStoredSidebar, saveStoredSidebar, type StoredSidebar } from './stored-sidebar.js';

/** The 合輯 page's sidebar is kept apart from the Notes page's (`BROWSE_COLUMNS_STORAGE_KEY`). */
export const COMPILATION_COLUMNS_STORAGE_KEY = 'mygitnotes:compilation-columns';

/** The 合輯 page's sidebar has two stages: the notebook's compilations, or the open one's contents. */
export type CompilationStage = 'list' | 'contents';

export type StoredCompilationColumns = StoredSidebar<CompilationStage>;

const STAGES = ['list', 'contents'] as const;
const DEFAULT: StoredCompilationColumns = { stage: 'contents', collapsed: false };

export const readCompilationColumns = (storage?: Pick<Storage, 'getItem'>): StoredCompilationColumns => readStoredSidebar(COMPILATION_COLUMNS_STORAGE_KEY, STAGES, DEFAULT, storage);
export const saveCompilationColumns = (state: StoredCompilationColumns, storage?: Pick<Storage, 'setItem'>): void => saveStoredSidebar(COMPILATION_COLUMNS_STORAGE_KEY, state, storage);
