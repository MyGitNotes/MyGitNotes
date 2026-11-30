import type { NoteListItem } from '@mygitnotes/core/note-query';

/** The attribute that marks an element whose links open in a note panel: the 合輯 page's display area. */
const ATTRIBUTE = 'data-note-panel-links';

/** Opens a note in the panel; false when the panel cannot show it (a note of another repository), leaving the link to the page. */
type OpenInPanel = (note: NoteListItem) => boolean;
const panels = new WeakMap<Element, OpenInPanel>();

/**
 * Makes links followed inside `element` open in a note panel through `open`, until the returned function is called. The
 * link handler of the workspace sits above every page, so it asks here with the clicked link before opening a note itself.
 */
export function registerNotePanelLinks(element: HTMLElement, open: OpenInPanel): () => void {
  panels.set(element, open);
  element.setAttribute(ATTRIBUTE, '');
  return () => {
    if (panels.get(element) !== open) return;
    panels.delete(element);
    element.removeAttribute(ATTRIBUTE);
  };
}

/** Opens `note` in the note panel of the display the link `source` was followed in; false where there is none or it cannot show it. */
export function openInNotePanel(source: Element | undefined, note: NoteListItem): boolean {
  const host = source?.closest(`[${ATTRIBUTE}]`);
  const open = host && panels.get(host);
  return open ? open(note) : false;
}
