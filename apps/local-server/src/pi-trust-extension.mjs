// Loaded into the bridged Pi with `--extension`. Pi decides project trust itself (an extension's project_trust
// handler, then ~/.pi/agent/trust.json, then defaultProjectTrust), and RPC has no command that reports the
// result, so this reports it as a status line the bridge reads into the session info instead of showing it.
// It also relays pi-mcp-adapter's MCP server snapshot the same way, so the panel can list the servers.
// It relays the documents pi-better-show lists too (its event contract, version 2), and tells pi-better-show that a
// MyGitNotes page shows them, so a version that listens opens no browser tab on this computer beside it.
// /reload is a TUI built-in that RPC mode lacks, so this registers it as an extension command the panel can send.
export const TRUST_STATUS_KEY = 'mygitnotes-project-trust';
export const MCP_STATUS_KEY = 'mygitnotes-mcp-servers';
/** pi-mcp-adapter's versioned status event; its snapshot is sanitized and never connects to a server. */
const MCP_STATUS_EVENT = 'pi-mcp-adapter/status/v1';
export const DOCUMENTS_STATUS_KEY = 'mygitnotes-documents';
/** The command the bridge sends once a page that shows documents is attached, and with `absent` once none is (kept equal to DOCUMENTS_VIEWER_COMMAND in pi-session.ts). */
export const DOCUMENTS_VIEWER_COMMAND = 'mygitnotes-documents-viewer';
/** pi-better-show's document contract; another version is not read. */
const DOCUMENTS_VERSION = 2;
const DOCUMENTS_EVENT = 'better-show:documents';
const DOCUMENTS_REQUEST_EVENT = 'better-show:documents-request';
const DOCUMENTS_VIEWER_EVENT = 'better-show:viewer';

export default function reportProjectTrust(pi) {
  let ui;
  let mcpServers;
  const reportMcp = () => ui && mcpServers && ui.setStatus(MCP_STATUS_KEY, JSON.stringify(mcpServers));
  pi.events.on(MCP_STATUS_EVENT, snapshot => {
    if (!Array.isArray(snapshot?.servers)) return;
    mcpServers = snapshot.servers.map(({ name, status, toolCount, blockedReason }) => ({ name, status, toolCount, ...(blockedReason ? { blockedReason } : {}) }));
    reportMcp();
  });
  // Documents are offered only where Pi itself may call show_doc: a bridge that limits Pi's tools leaves it out.
  let starting = false;
  const reportDocuments = documents => {
    if (!ui) return;
    const started = starting;
    starting = false;
    const available = documents !== undefined && pi.getActiveTools().includes('show_doc');
    ui.setStatus(DOCUMENTS_STATUS_KEY, JSON.stringify({ available, started, documents: available ? documents.map(({ display, reason, capability }) => ({ display, reason, capability })) : [] }));
  };
  pi.events.on(DOCUMENTS_EVENT, list => {
    if (list?.version === DOCUMENTS_VERSION && Array.isArray(list.documents)) reportDocuments(list.documents);
  });
  pi.on('session_start', (event, ctx) => {
    ui = ctx.ui;
    ui.setStatus(TRUST_STATUS_KEY, ctx.isProjectTrusted() ? 'trusted' : 'untrusted');
    reportMcp();
    // pi-better-show answers at once; without an answer it is missing or speaks another version.
    starting = true;
    pi.events.emit(DOCUMENTS_REQUEST_EVENT, { version: DOCUMENTS_VERSION });
    if (starting) reportDocuments(undefined);
    // The reload replaced this runtime, so the new one confirms it; the old context is gone by then.
    if (event?.reason === 'reload') ui.notify('Reloaded extensions, skills, prompt templates, settings and context files.', 'info');
  });
  pi.registerCommand(DOCUMENTS_VIEWER_COMMAND, { description: 'Used by MyGitNotes: documents open in its page', handler: async args => pi.events.emit(DOCUMENTS_VIEWER_EVENT, { version: DOCUMENTS_VERSION, ...(args?.trim() === 'absent' ? { present: false } : { present: true, images: true }) }) });
  pi.registerCommand('reload', {
    description: 'Reload extensions, skills, prompt templates, settings and context files',
    handler: async (_args, ctx) => {
      // A reload mid-run would swap the tools out from under it, so it waits for the run to end.
      await ctx.waitForIdle();
      await ctx.reload();
    },
  });
}
