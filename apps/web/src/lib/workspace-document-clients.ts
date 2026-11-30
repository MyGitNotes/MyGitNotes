import type { WorkspaceDocumentClient } from './use-workspace-document.js';
import { focusDocumentClient } from './use-focus-page.js';
import { focusDeletionClient } from './old-focus-conversion.js';

/** The workspace documents a remote draft can hold, one file per notebook repository; the old Focus file's deletion is one too. */
export const WORKSPACE_DOCUMENT_CLIENTS = [focusDocumentClient, focusDeletionClient] as WorkspaceDocumentClient<unknown>[];
/** The workspace documents whose online drafts wait in Changes for a commit: every one but this device's own arrangements (`deviceKey`). */
export const CHANGES_DOCUMENT_CLIENTS = WORKSPACE_DOCUMENT_CLIENTS.filter(client => !client.deviceKey);
/**
 * The clients whose drafts a file can have: the one Changes lists first (the old Focus file's deletion), then a device
 * document, whose draft an earlier version may have left.
 */
export const documentClientsOf = (file: string) => [...CHANGES_DOCUMENT_CLIENTS, ...WORKSPACE_DOCUMENT_CLIENTS.filter(client => client.deviceKey)].filter(client => client.document.file === file);
/** The client of a document draft listed in Changes, by its file. */
export const documentClientOf = (file: string) => documentClientsOf(file)[0];
