import type { Availability, CommandSpec } from '../lib/commands/registry.js';
import { useRegisterCommands } from '../lib/commands/registry.js';
import { requestFormat } from '../lib/format-request.js';
import type { I18nContextValue } from '../lib/i18n/index.js';
import type { WorkspaceTab } from '../lib/routes.js';

interface Params {
  t: I18nContextValue['t'];
  setActiveTab: (tab: WorkspaceTab) => void;
  /** Settings → 檔案, where the former Files page lives. */
  openFiles: () => void;
  canCreateNote: boolean;
  createNote: () => void;
  /** Puts the cursor in the Notes toolbar search, opening Notes first and the field on narrow screens. */
  focusNoteSearch: () => void;
  /** The page stays put while a note is zoomed, so commands that would leave it are unavailable. */
  noteEditorOpen: boolean;
  /** Commands the displayed page adds, such as the Focus commands. */
  pageCommands: readonly CommandSpec[];
  /** 快速卡片: opens the capture sheet over any page, a zoomed note included; `available` while the notebook may be written. */
  quickCard: { available: boolean; open: () => void; };
}

const available = (enabled: boolean, reason: string): Availability => enabled ? { enabled: true } : { enabled: false, reason };

/** The app's own palette commands: pages, new note, 快速卡片, the note text search, and the page's commands. */
export function useAppCommands({ t, setActiveTab, openFiles, canCreateNote, createNote, focusNoteSearch, noteEditorOpen, pageCommands, quickCard }: Params) {
  const go = (id: string, tab: WorkspaceTab, title: string, description: string): CommandSpec => ({ id, group: 'goTo', title, description, run: () => setActiveTab(tab) });
  const commands: CommandSpec[] = [go('nav.notes', 'notes', t('nav.notes'), t('shortcuts.describe.notes')), go('nav.compilations', 'compilations', t('command.nav.compilations'), t('command.nav.compilations.describe')), { id: 'nav.assets', group: 'goTo', title: t('nav.assets'), description: t('shortcuts.describe.assets'), run: openFiles }, go('nav.agent', 'agent', t('nav.agent'), t('shortcuts.describe.agent')), go('nav.settings', 'settings', t('nav.settings'), t('shortcuts.describe.settings')), { id: 'note.new', group: 'general', title: t('header.newNote'), description: t('shortcuts.describe.newNote'), availability: () => available(canCreateNote, t('shortcuts.requiresWriteAccess')), run: createNote }, { id: 'note.searchList', run: focusNoteSearch }, ...pageCommands];
  // A zoomed note keeps the page where it is; a command already unavailable keeps its own reason.
  const closedNoteOnly = (command: CommandSpec): CommandSpec => ({
    ...command,
    availability: () => {
      const own = command.availability?.();
      return own && !own.enabled ? own : available(false, t('shortcuts.requiresClosedNote'));
    },
  });
  useRegisterCommands(noteEditorOpen ? commands.map(closedNoteOnly) : commands);
  // The editor's own keys act on the editor that has the caret; from the palette the element focused before it opened says which.
  useRegisterCommands([{ id: 'format.qrcode', run: ({ previousFocus }) => void (previousFocus && requestFormat(previousFocus, 'qrcode')) }]);
  // A quick card stays over the page it was written on, so a zoomed note does not take it away.
  useRegisterCommands([{ id: 'card.quick', availability: () => available(quickCard.available, t('shortcuts.requiresWriteAccess')), run: () => quickCard.open() }]);
}
