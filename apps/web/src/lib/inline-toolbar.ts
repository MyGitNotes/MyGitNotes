import { createContext, useContext } from 'react';
import type { NoteEditorProps } from '../components/NoteEditor.js';

/** When a Focus pane hides its compilation header, its tab bar takes the section actions instead. */
export const CompilationPaneActions = createContext<HTMLElement | null>(null);
export const useCompilationPaneActions = () => useContext(CompilationPaneActions);

/**
 * The one toolbar an open compilation shows for its note slots: the Focus pane's note actions, in the compilation header (or the
 * Focus pane's tab bar). What the compilation adds of its own, such as the Book's reading modes, is a group of its own beside it.
 */
export interface InlineToolbar {
  /** The host's element for the toolbar; null while it has not mounted. */
  target: HTMLElement | null;
  /** The Focus formatting row immediately below the compilation header. */
  formatTarget?: HTMLElement | null;
  /** The slot whose editor puts its toolbar there: the one that has or last had focus, else the one in view. */
  bound: string | null;
  /** The right rail's document panel, which the bound slot's editor shows its document tools in, as a Focus pane's does (the 合輯 page). */
  documentPanel?: NoteEditorProps['documentPanel'];
}

/** The compilation's shared note toolbar; `undefined` outside a host that has one. */
export const InlineToolbarContext = createContext<InlineToolbar | undefined>(undefined);

export const useInlineToolbar = () => useContext(InlineToolbarContext);
