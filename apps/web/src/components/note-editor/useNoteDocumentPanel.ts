import { useEffect, useMemo, useRef, useState } from 'react';
import { stringifyFrontmatterYaml } from '@mygitnotes/core/frontmatter';
import { chooseOutlineHeading, findOutlineIndexForLine, findTextMatches, parseMarkdownOutline } from '../../lib/note-navigation.js';
import { isEditableTarget } from '../../lib/keyboard/context.js';
import { matchesCommand } from '../../lib/keyboard/keymap.js';
import type { MarkdownEditorHandle, MarkdownEditorMode } from '../MarkdownEditor.js';
import type { NotePanelMode } from './types.js';
import { insideAssistantDock } from '../../lib/assistant-dock.js';
import { DOCUMENT_PANEL_OPEN_STORAGE_KEY, DOCUMENT_PANEL_STORAGE_KEY } from '../../lib/panel-state.js';
import { vimOwnsEscape } from '../../lib/vim-mode.js';
import { isPhoneViewport } from '../../lib/use-phone.js';
import type { DocumentPanelSeat } from '../../lib/document-panel/rail.js';

export interface UseNoteDocumentPanelParams {
  active: boolean;
  isMarkdown: boolean;
  content: string;
  editorMode: MarkdownEditorMode;
  setEditorMode: (mode: MarkdownEditorMode) => void;
  /** The seat the editor's host holds at the rail's document tools; without one (zoom) the editor keeps its own panel. */
  documentPanel?: DocumentPanelSeat;
  /** Owned by the host `NoteEditor`, which renders the `MarkdownEditor` this ref points to. */
  editorRef: React.RefObject<MarkdownEditorHandle>;
  metadata: Record<string, unknown>;
  notePath: string;
  branch: string;
  draftScope?: string;
  readOnly: boolean;
  /** What Save (Mod+S) does in the active editor, which claims the key even when the note cannot commit; absent, Save is the browser's. */
  onCommitShortcut?: () => void;
  /** The editor's root: a book section owning the rail answers the keys pressed in it or in the rail, and no others. */
  scope?: HTMLElement | null;
}

const PANEL_KEY = DOCUMENT_PANEL_STORAGE_KEY;
const PANEL_OPEN_KEY = DOCUMENT_PANEL_OPEN_STORAGE_KEY;

/** The section the user last opened, else the default for the file. */
function savedPanel(isMarkdown: boolean): NotePanelMode {
  try {
    const saved = localStorage.getItem(PANEL_KEY);
    // The info section now sits under the frontmatter.
    if (saved === 'info') return 'frontmatter';
    if (['find', 'outline', 'frontmatter', 'view', 'history', 'links'].includes(saved || '')) return saved as NotePanelMode;
  } catch { /* Use the default panel when storage is unavailable. */ }
  return isMarkdown ? 'outline' : 'find';
}

/** The document panel's visibility, find/outline navigation, its frontmatter form/tag state, and its keyboard leader menu. */
export function useNoteDocumentPanel({ active, isMarkdown, content, editorMode, setEditorMode, documentPanel, editorRef, metadata, notePath, branch, draftScope, readOnly, onCommitShortcut, scope }: UseNoteDocumentPanelParams) {
  const lastNotePanel = useRef<NotePanelMode>(savedPanel(isMarkdown));
  // A zoomed note reopens its panel as the user left it; an editor seated at the rail follows it, which remembers its own. On a phone the panel is a
  // full-height sheet over the note, which only the person opening it should bring up, so it never starts open nor changes what a larger screen remembers.
  const [ownPanel, updateNotePanel] = useState<NotePanelMode | null>(() => {
    try {
      return !isPhoneViewport() && localStorage.getItem(PANEL_OPEN_KEY) === 'true' ? savedPanel(isMarkdown) : null;
    } catch {
      return null;
    }
  });
  // The host decides where the panel shows (useDocumentPanelOwner): a seated editor's is the rail's while its host owns it, none otherwise.
  const notePanel = documentPanel ? documentPanel.mode : ownPanel;
  const setNotePanel = (next: NotePanelMode | null) => {
    try {
      if (next) {
        lastNotePanel.current = next;
        localStorage.setItem(PANEL_KEY, next);
      }
      if (!documentPanel && !isPhoneViewport()) localStorage.setItem(PANEL_OPEN_KEY, String(next !== null));
    } catch { /* The in-memory preference remains available. */ }
    if (documentPanel) documentPanel.onChange(next);
    else updateNotePanel(next);
  };

  const isFindOpen = notePanel === 'find';
  const isOutlineOpen = notePanel === 'outline';
  const showFrontmatter = notePanel === 'frontmatter';
  const isViewPanelOpen = notePanel === 'view';
  const isHistoryOpen = notePanel === 'history';
  const isLinksOpen = notePanel === 'links';
  const [findQuery, setFindQuery] = useState('');
  const [findIndex, setFindIndex] = useState(0);
  const [outlineIndex, setOutlineIndex] = useState(0);
  const [isEditorLeaderOpen, setIsEditorLeaderOpen] = useState(false);
  const findInputRef = useRef<HTMLInputElement>(null);

  // Frontmatter form state, kept here rather than in NoteFrontmatterPanel so it survives
  // switching to another document-panel tab and back.
  const [newFieldKey, setNewFieldKey] = useState('');
  const [frontmatterViewMode, setFrontmatterViewMode] = useState<'form' | 'yaml'>('form');
  const [yamlText, setYamlText] = useState(() => stringifyFrontmatterYaml(metadata || {}));
  const [yamlError, setYamlError] = useState('');

  // Tag autocomplete state
  const [tagInput, setTagInput] = useState('');
  const [isTagDropdownOpen, setIsTagDropdownOpen] = useState(false);
  const matches = useMemo(() => findTextMatches(content, findQuery), [content, findQuery]);
  const outline = useMemo(() => parseMarkdownOutline(content), [content]);

  const [previousFindQuery, setPreviousFindQuery] = useState(findQuery);
  if (previousFindQuery !== findQuery) {
    setPreviousFindQuery(findQuery);
    setFindIndex(0);
  }
  if (isFindOpen && matches.length > 0 && findIndex >= matches.length) setFindIndex(matches.length - 1);
  if (isOutlineOpen && outline.length > 0 && outlineIndex >= outline.length) setOutlineIndex(outline.length - 1);
  useEffect(() => {
    if (!isFindOpen || matches.length === 0) return;
    const index = Math.min(findIndex, matches.length - 1);
    editorRef.current?.revealRange(matches[index].from, matches[index].to);
  }, [editorMode, editorRef, findIndex, isFindOpen, matches]);

  const openFind = () => {
    setIsEditorLeaderOpen(false);
    setNotePanel('find');
    requestAnimationFrame(() => {
      findInputRef.current?.focus();
      findInputRef.current?.select();
    });
  };
  const toggleEditorMode = () => {
    setIsEditorLeaderOpen(false);
    // The leader switches between live and source; from split it goes back to live.
    setEditorMode(editorMode === 'live' ? 'raw' : 'live');
  };
  const stepFind = (delta: number) => {
    if (matches.length === 0) return;
    setFindIndex(index => (index + delta + matches.length) % matches.length);
  };

  const escapeAction = useRef<() => boolean>(() => false);
  /* eslint-disable react/refs -- The editor keeps current draft and event callbacks in refs for async saves and imperative keyboard handlers. */
  escapeAction.current = () => {
    if (isEditorLeaderOpen) setIsEditorLeaderOpen(false);
    else if (notePanel) setNotePanel(null);
    else return false;
    return true;
  };
  /* eslint-enable react/refs */
  const openOutline = () => {
    const currentLine = editorRef.current?.getCurrentLine() ?? 1;
    setIsEditorLeaderOpen(false);
    setOutlineIndex(findOutlineIndexForLine(outline, currentLine));
    setNotePanel('outline');
  };
  const chooseOutline = (index: number, closeAfter = false) => {
    const target = chooseOutlineHeading(outline, index, { closeAfter });
    if (!target) return;
    setOutlineIndex(index);
    editorRef.current?.goToLine(target.line, { focus: target.focusEditor, smooth: true });
    if (target.shouldClosePanel) setNotePanel(null);
  };
  const moveOutline = (delta: number) => {
    if (outline.length === 0) return;
    const nextIndex = (outlineIndex + delta + outline.length) % outline.length;
    setOutlineIndex(nextIndex);
    chooseOutline(nextIndex, false);
  };
  const shortcutAction = useRef<(event: KeyboardEvent) => boolean>(() => false);
  const answers = useRef<(target: EventTarget | null) => boolean>(() => false);
  const commitShortcut = useRef(onCommitShortcut);
  /* eslint-disable react/refs -- The editor keeps current draft and event callbacks in refs for async saves and imperative keyboard handlers. */
  commitShortcut.current = onCommitShortcut;
  // The active editor answers keys pressed anywhere; a section owning the rail only those pressed in it or in the rail, so the book's
  // own controls (adding a chapter, its contents drawer) keep their Escape.
  answers.current = target => active || (target instanceof Node && Boolean(documentPanel?.target?.contains(target) || scope?.contains(target)));
  // An editor shows its document tools where its host's seat says: its own panel without a seat (zoom), the rail while it owns it.
  const showsTools = !documentPanel || documentPanel.owns;
  shortcutAction.current = event => {
    const slashKey = event.code === 'Slash' || event.key === '/';
    // The leader (Mod+Shift+E in the table) opens the note commands of an editor that shows its document tools: zoom, and the
    // editor owning the rail (the active Focus pane, the 合輯 page's note panel or book section); not another inline editor or an outline.
    if (matchesCommand(event, 'editor.leader')) {
      if (!showsTools) return false;
      setIsEditorLeaderOpen(open => !open);
      return true;
    }
    // Mod+F opens find in the note where the editor shows its document tools; the browser's find misses text the editor has not drawn.
    if (matchesCommand(event, 'editor.leaderFind')) {
      if (!showsTools) return false;
      openFind();
      return true;
    }
    if (isEditorLeaderOpen && !event.ctrlKey && !event.metaKey && !event.altKey) {
      if (event.key.toLowerCase() === 'f') {
        openFind();
        return true;
      }
      if (slashKey) {
        openOutline();
        return true;
      }
      if (isMarkdown && event.key.toLowerCase() === 'm') {
        toggleEditorMode();
        return true;
      }
    }
    if (isOutlineOpen && !event.ctrlKey && !event.metaKey && !event.altKey) {
      if (isEditableTarget(event.target) || (event.target instanceof Element && event.target.closest('[role="tablist"]'))) return false;
      if (event.key.toLowerCase() === 'j' || event.key === 'ArrowDown') {
        moveOutline(1);
        return true;
      }
      if (event.key.toLowerCase() === 'k' || event.key === 'ArrowUp') {
        moveOutline(-1);
        return true;
      }
      if (event.key === 'Enter') {
        chooseOutline(outlineIndex, false);
        return true;
      }
    }
    return false;
  };
  /* eslint-enable react/refs */
  // The active editor listens, and so does the editor owning the rail though it is not the active one (a book section), for the keys
  // of the tools it shows there pressed in it or in the rail (see `answers`), so zoom's keys and the book's own stay theirs.
  const listening = active || Boolean(documentPanel?.owns);
  useEffect(() => {
    if (!listening) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !answers.current(event.target)) return;
      // The assistant, help and quick open own their own keys, Escape included.
      const inOtherScope = insideAssistantDock(event.target) || (event.target instanceof Element && event.target.closest('[data-key-scope="help"], [data-key-scope="palette"]'));
      if (active && commitShortcut.current && matchesCommand(event, 'editor.commit')) {
        // Claim Save before the editor's keymap or the browser, even when the note can't commit.
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat && !event.isComposing && !inOtherScope && !document.querySelector('dialog[open], [role="alertdialog"]')) commitShortcut.current?.();
        return;
      }
      if (inOtherScope || document.querySelector('dialog[open], [role="listbox"]')) return;
      // A field that takes Escape to cancel its own edit keeps it from closing the panel.
      if (event.key === 'Escape' && event.target instanceof Element && event.target.closest('[data-escape-local]')) return;
      if (shortcutAction.current(event)) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      // Vim leaves insert or visual mode, or closes its prompt, with Escape before the note may close its panel with it.
      if (event.key === 'Escape' && !vimOwnsEscape(event.target) && !document.querySelector('dialog[open], [aria-label="Asset preview"]')) {
        if (escapeAction.current()) {
          event.preventDefault();
          event.stopPropagation();
        }
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [listening, active]);

  const [panelIdentity, setPanelIdentity] = useState({ notePath, branch, draftScope, readOnly });
  if (panelIdentity.notePath !== notePath || panelIdentity.branch !== branch || panelIdentity.draftScope !== draftScope || panelIdentity.readOnly !== readOnly) {
    setPanelIdentity({ notePath, branch, draftScope, readOnly });
    setFindQuery('');
    setFindIndex(0);
    setOutlineIndex(0);
    setIsEditorLeaderOpen(false);
    setTagInput('');
    setIsTagDropdownOpen(false);
  }

  // The outline takes the keyboard when it opens, not when this editor takes the rail with it already open (a book section the
  // reader scrolled to): the reader stays where they were.
  const owns = documentPanel ? documentPanel.owns : true;
  const outlineSeen = useRef({ open: false, owned: owns });
  useEffect(() => {
    const inherited = isOutlineOpen && !outlineSeen.current.open && !outlineSeen.current.owned;
    outlineSeen.current = { open: isOutlineOpen, owned: owns };
    if (!isOutlineOpen || outline.length === 0 || inherited) return;
    const index = Math.min(outlineIndex, outline.length - 1);
    if (isEditableTarget(document.activeElement)) return;
    requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(`[data-outline-index="${index}"]`)?.focus());
  }, [isOutlineOpen, outline, outlineIndex, owns]);

  return { editorRef, keepsOwnPanel: !documentPanel, notePanel, setNotePanel, lastNotePanel, isFindOpen, isOutlineOpen, showFrontmatter, isViewPanelOpen, isHistoryOpen, isLinksOpen, findQuery, setFindQuery, findIndex, matches, stepFind, findInputRef, outline, outlineIndex, setOutlineIndex, chooseOutline, moveOutline, openFind, openOutline, toggleEditorMode, isEditorLeaderOpen, setIsEditorLeaderOpen, newFieldKey, setNewFieldKey, frontmatterViewMode, setFrontmatterViewMode, yamlText, setYamlText, yamlError, setYamlError, tagInput, setTagInput, isTagDropdownOpen, setIsTagDropdownOpen };
}

/** The document panel state the editor parts that render it share. */
export type NoteDocumentPanelState = ReturnType<typeof useNoteDocumentPanel>;
