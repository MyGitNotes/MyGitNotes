/**
 * Components and hooks an edition may build its features from, so they look and read like the rest of the app.
 * Kept small on purpose: an export is added here when an edition needs it (see docs/adr/0002-open-core-editions.md).
 */
export { Button } from './components/Button.js';
export { LoadingStatus } from './components/LoadingStatus.js';
export { Select } from './components/Select.js';
export { WorkspaceDialog } from './components/WorkspaceDialog.js';
export { I18nProvider, type Language, useTranslation } from './lib/i18n/index.js';
export { useTheme } from './app/useTheme.js';
export { type DemoContextValue, useDemo } from './lib/demo.js';
export { NewerTextError } from './lib/edition-commit.js';
export { noteTextAt, sameNoteText } from './lib/note-text.js';
