import { createContext, type ReactNode, useContext } from 'react';
import type { NoteRef } from '@mygitnotes/core/note-query';

/** What the 合輯 page's open compilation may ask of the workspace's 轉換: 轉成 Focus, confirmed first. */
export interface CompilationConversionActions {
  /** Opens 轉成 Focus for the compilation at `ref`: its confirmation, or why it cannot. */
  requestToFocus: (ref: NoteRef) => Promise<void>;
}

const CompilationConversionContext = createContext<CompilationConversionActions | null>(null);

export function CompilationConversionProvider({ value, children }: { value: CompilationConversionActions; children: ReactNode; }) {
  return <CompilationConversionContext.Provider value={value}>{children}</CompilationConversionContext.Provider>;
}

/** The workspace's 轉換, or null where none is offered (a view rendered alone). */
export function useCompilationConversionActions(): CompilationConversionActions | null {
  return useContext(CompilationConversionContext);
}
