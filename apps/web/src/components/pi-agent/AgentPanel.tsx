import { Tooltip } from '../Tooltip.js';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Check, ChevronDown, FileText, FolderGit2, Maximize2, MessageSquarePlus, Minimize2, Paperclip, Send, SquareTerminal, X } from 'lucide-react';
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Button } from '../Button.js';
import { LoadingStatus } from '../LoadingStatus.js';
import { WorkspaceDialog } from '../WorkspaceDialog.js';
import { Select } from '../Select.js';
import { AgentDialogCard } from './AgentDialogCard.js';
import { AgentActivity } from './AgentActivity.js';
import { AgentNotRunning, AgentStarters } from './AgentIntro.js';
import { AgentPanelMenu } from './AgentPanelMenu.js';
import { AgentStatus, StatusButtons, useAttention, useStatusOpen } from './AgentStatus.js';
import { AgentTranscript, type AnswerBlock } from './AgentTranscript.js';
import { CommandMenu } from './CommandMenu.js';
import { useFeedbackTitle } from './documents/FeedbackMessage.js';
import { PastDocuments } from './documents/PastDocuments.js';
import { sessionLinks } from './session-links.js';
import { useAgentDocuments } from '../../lib/pi-agent/documents.js';
import { BUILTIN_COMMANDS, isSkillCommand, matchCommands, parseComposerInput, type PiCommand, slashQuery } from '../../lib/pi-agent/commands.js';
import { nextStartLocation, type PiEditorText, type PiLocation, usePiAgent } from '../../lib/pi-agent/session.js';
import { draftKey, useAgentDraft } from '../../lib/pi-agent/draft.js';
import { acceptedTypes, addFiles, type Attachment, attachmentFiles, attachmentImages, type AttachmentProblem, imageBytes, thumbnailUrl } from '../../lib/pi-agent/attachments.js';
import { sameWorkspace, workspaceKey, workspaceName } from '../../lib/agent-workspaces.js';
import { activityOf } from '../../lib/pi-agent/tools.js';
import { useAgentInputFocusRequest } from '../../lib/pi-agent/input-focus.js';
import { type AgentFocus, type AttachedFile, focusLabel, selectionPosition } from '../../lib/pi-agent/transcript.js';
import { type TranslationKey, useTranslation } from '../../lib/i18n/index.js';
import { FEATURE_IDS, useAgentModelSetup, useFeatureGate } from '../../lib/web-features.js';
import './pi-agent.css';

type ContextMode = 'line' | 'path' | 'none';
const CONTEXT_MODES: readonly ContextMode[] = ['line', 'path', 'none'];
const CONTEXT_KEY = 'mygitnotes.piAgent.context';
const THINKING_LEVELS = new Set(['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']);
const noSelection = { from: 0, to: 0 };
const noCaret = { subscribe: () => () => {}, get: () => noSelection };

function savedContextMode(): ContextMode {
  try {
    const saved = localStorage.getItem(CONTEXT_KEY);
    return CONTEXT_MODES.includes(saved as ContextMode) ? saved as ContextMode : 'line';
  } catch {
    return 'line';
  }
}

/** Restarts Pi in another agent workspace after the user confirms that the conversation ends with it. */
function SwitchWorkspace({ onDone }: { onDone: () => void; }) {
  const { t } = useTranslation();
  const agent = usePiAgent();
  const { loadWorkspaces } = agent;
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState<PiLocation>(agent.session?.location ?? { repository: agent.defaultRepository, folder: '' });
  // The list is read when the dialog opens, so a workspace added on the Agents page shows up.
  useEffect(() => {
    void loadWorkspaces();
  }, [loadWorkspaces]);
  const name = useWorkspaceName();
  const repositories = [...new Set(agent.workspaces.map(workspace => workspace.repository))];
  const submit = async () => {
    setBusy(true);
    try {
      await agent.switchWorkspace(pick);
      onDone();
    } catch {
      /* The provider shows the error. */
    } finally {
      setBusy(false);
    }
  };
  return (
    <WorkspaceDialog title={t('piAgent.switchWorkspace')} onClose={onDone}>
      <ul className='pi-agent-workspace-list' aria-label={t('piAgent.switchWorkspace')}>
        {repositories.map(repository => (
          <li key={repository}>
            {repositories.length > 1 && <div className='pi-agent-workspace-group'>{name({ repository, folder: '' })}</div>}
            <ul className='pi-agent-workspace-list'>
              {agent.workspaces.filter(workspace => workspace.repository === repository).map(workspace => (
                <li key={workspaceKey(workspace)}>
                  <button
                    type='button'
                    className='pi-agent-workspace-option'
                    aria-pressed={sameWorkspace(workspace, pick)}
                    disabled={busy}
                    onClick={() => setPick({ repository: workspace.repository, folder: workspace.folder })}
                  >
                    <FolderGit2 aria-hidden='true' />
                    <span>{name(workspace)}</span>
                    {workspace.folder && (
                      <Tooltip label={workspace.folder}>
                        <small>{workspace.folder}</small>
                      </Tooltip>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      <p className='pi-agent-hint'>{t('piAgent.switchWarning')}</p>
      <div className='workspace-dialog-actions'>
        <Button type='button' onClick={onDone} disabled={busy}>{t('common.cancel')}</Button>
        <Button type='button' variant='danger' disabled={busy || sameWorkspace(pick, agent.session?.location)} onClick={() => void submit()}>{t('piAgent.switchConfirm')}</Button>
      </div>
    </WorkspaceDialog>
  );
}

/** How a workspace reads in the panel: the workspace title for the home root, the repository for another root, else the folder's name. */
function useWorkspaceName() {
  const agent = usePiAgent();
  return (workspace: PiLocation) => workspaceName(workspace, agent.repositories);
}

/** A file as Pi should read it: relative to the folder Pi runs in when it lies inside, absolute otherwise. */
function fromCwd(absolute: string, cwd: string | undefined): string {
  const base = cwd?.replace(/\/+$/, '');
  return base && absolute.startsWith(`${base}/`) ? absolute.slice(base.length + 1) : absolute;
}

/** The agent panel, or the reason an edition's gate gives for withholding it (an upgrade prompt, say). */
/** Files that come back to the message box with a held or taken-back message; a PDF's page pictures return as images of their own. */
const restoredFiles = (files: readonly AttachedFile[], key: string) => files.map((file, index): Attachment => ({ kind: 'file', id: `${key}-file-${index}`, name: file.name, size: file.text.length, file, images: [] }));

const PI_PROVIDERS_URL = 'https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/providers.md';

/** Takes the message box's place while Pi has no model it can call: the edition's guidance, else Pi's own setup. */
function ModelSetup({ onCheck }: { onCheck: () => void; }) {
  const { t } = useTranslation();
  const edition = useAgentModelSetup();
  return (
    <div className='pi-agent-idle pi-agent-model-setup' role='status'>
      {edition ?? (
        <>
          <p>{t('piAgent.noModel')}</p>
          <p>{t('piAgent.noModel.hint')}</p>
          <a href={PI_PROVIDERS_URL} target='_blank' rel='noreferrer'>{t('piAgent.noModel.docs')}</a>
        </>
      )}
      <Button onClick={onCheck}>{t('piAgent.noModel.check')}</Button>
    </div>
  );
}

/** What the assistant dock adds to the panel's header: widening the dock, the Agents page, and closing it. */
export interface AgentDockControls {
  expanded: boolean;
  /** Absent where the dock cannot widen, as on a phone, whose dock already fills the screen. */
  onToggleExpanded?: () => void;
  onClose: () => void;
  /** Opens the Agents page, whose header button the dock replaces while it is offered. */
  onOpenAgents?: () => void;
  /** The Agents page cannot be opened now, as the header's navigation cannot while a note is zoomed. */
  agentsDisabled?: boolean;
}

/** The dock's Close, at the end of its header whatever state the conversation is in. */
function CloseDock({ onClose }: { onClose: () => void; }) {
  const { t } = useTranslation();
  return (
    <Tooltip label={t('piAgent.dock.close')}>
      <Button size='icon' aria-label={t('piAgent.dock.close')} onClick={onClose}>
        <X aria-hidden='true' />
      </Button>
    </Tooltip>
  );
}

export function AgentPanel({ dock }: { dock?: AgentDockControls; }) {
  const { t } = useTranslation();
  const gate = useFeatureGate(FEATURE_IDS.agent);
  if (gate.allowed) return <AgentConversation dock={dock} />;
  const reason = gate.reason ?? t('feature.unavailable');
  if (!dock) return <section className='pi-agent-panel pi-agent-gate' role='status' aria-label={t('piAgent.title')}>{reason}</section>;
  // In the dock the gate keeps a header, so the dock can still be closed and the Agents page reached.
  return (
    <section className='pi-agent-panel' aria-label={t('piAgent.title')}>
      <header className='pi-agent-header'>
        <div className='pi-agent-heading'>
          <h2 className='pi-agent-session-name'>{t('piAgent.title')}</h2>
        </div>
        {dock.onOpenAgents && <AgentPanelMenu onOpenAgents={dock.onOpenAgents} agentsDisabled={dock.agentsDisabled} />}
        <CloseDock onClose={dock.onClose} />
      </header>
      <div className='pi-agent-gate' role='status'>{reason}</div>
    </section>
  );
}

/** A conversation with the workspace's Pi process, naming the file in focus (see AgentTarget) with each message. */
function AgentConversation({ dock }: { dock?: AgentDockControls; }) {
  const { t } = useTranslation();
  const agent = usePiAgent();
  const target = agent.target;
  // Kept in localStorage per agent workspace, so a reload, a closed panel or another workspace never costs what was typed.
  const [draft, setDraft, storedDraft] = useAgentDraft(draftKey(agent.session?.location));
  // A message that waits for Pi keeps its stored draft until it is on the socket; sent normally, nothing is held and the draft goes at once.
  useEffect(() => {
    if (!agent.held) storedDraft.settle();
  }, [agent.held, draft, storedDraft]);
  /** Images and files waiting to go with the next message, and why the last file offered was left out or cut. */
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [attachProblems, setAttachProblems] = useState<AttachmentProblem[]>([]);
  /** Files still being read, a PDF taking a while; nothing is sent until they are in. */
  const [readingFiles, setReadingFiles] = useState(0);
  const [dragging, setDragging] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState(savedContextMode);
  const [switching, setSwitching] = useState(false);
  const [statusOpen, setStatusOpen] = useStatusOpen();
  const status = useRef<HTMLElement>(null), menuButton = useRef<HTMLButtonElement>(null);
  const statusId = useId();
  /** The keyboard goes to the status once it is drawn, and back to where it was opened from when it closes. */
  const enterStatus = useRef(false), statusOpener = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (statusOpen && enterStatus.current) status.current?.focus();
    enterStatus.current = false;
  }, [statusOpen]);
  const documents = useAgentDocuments(), feedbackTitle = useFeedbackTitle();
  /** The documents shown before, listed over the message box where Pi's status opens too, one at a time. */
  const [pastOpen, setPastOpen] = useState(false);
  /** The document on screen was opened from that list, which is gone by the time the keyboard comes back. */
  const fromPast = useRef(false);
  const { opened } = documents;
  useEffect(() => {
    if (opened !== null || !fromPast.current) return;
    fromPast.current = false;
    if (document.activeElement === document.body) menuButton.current?.focus({ preventScroll: true });
  }, [opened]);
  const showPast = () => {
    setStatusOpen(false);
    setPastOpen(true);
  };
  const showStatus = () => {
    setPastOpen(false);
    statusOpener.current = menuButton.current;
    if (statusOpen) status.current?.focus();
    enterStatus.current = !statusOpen;
    setStatusOpen(true);
  };
  const closeStatus = () => {
    setStatusOpen(false);
    (statusOpener.current?.isConnected ? statusOpener.current : menuButton.current)?.focus();
  };
  const [highlight, setHighlight] = useState(0);
  /** The draft the user closed the command menu on with Esc; the menu stays closed until the draft changes. */
  const [dismissed, setDismissed] = useState<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const panel = useRef<HTMLElement>(null);
  useAgentInputFocusRequest(input);
  const menuId = useId();
  const [file, setFile] = useState<{ path: string; notebookId?: string; absolute?: string; error?: string; } | null>(null);
  const caret = target?.caret ?? noCaret;
  const selection = useSyncExternalStore(caret.subscribe, caret.get);
  const position = target?.caret && target.content ? selectionPosition(target.content(), selection, target.lineNumberOffset) : undefined;
  const { locate, loadCommands, editorText, takeEditorText, noteTools } = agent;

  // An extension (such as robot_hand) placed text in the message box for the user to review and send.
  const [shownEditorText, setShownEditorText] = useState<PiEditorText | null>(null);
  if (editorText && editorText !== shownEditorText) {
    setShownEditorText(editorText);
    // Messages taken back go above what was typed since; an extension's text replaces it.
    setDraft(current => editorText.above && current.trim() ? [editorText.text, current].filter(Boolean).join('\n\n') : editorText.text);
    // The images and files of a message that was held while Pi started come back with its text; a PDF's page pictures come back as images.
    const images = editorText.images ?? [];
    if (images.length || editorText.files?.length) {
      setAttachments(current => [...current, ...images.map((image, index): Attachment => ({ kind: 'image', id: `held-${editorText.serial}-${index}`, name: 'image', size: imageBytes(image), image })), ...restoredFiles(editorText.files ?? [], `held-${editorText.serial}`)]);
    }
  }
  useEffect(() => {
    if (!editorText) return;
    input.current?.focus();
    takeEditorText(editorText);
  }, [editorText, takeEditorText]);

  // Reading is asynchronous, so additions run one after another, each from the list as the one before and any removal left it.
  const latestAttachments = useRef(attachments);
  useEffect(() => {
    latestAttachments.current = attachments;
  }, [attachments]);
  const reading = useRef<Promise<void>>(Promise.resolve());
  const attach = (files: File[]) => {
    if (!files.length) return;
    setReadingFiles(count => count + 1);
    reading.current = reading.current.then(async () => {
      const before = latestAttachments.current;
      const added = await addFiles(before, files, { images: readsImages });
      // Only the new ones are added, to the list as it is now: one sent or removed while a PDF was read stays gone.
      const fresh = added.attachments.slice(before.length);
      setAttachments(current => (latestAttachments.current = [...current, ...fresh]));
      setAttachProblems(added.problems);
      setReadingFiles(count => count - 1);
    });
  };
  const removeAttachment = (id: string) => {
    setAttachments(current => current.filter(attachment => attachment.id !== id));
    setAttachProblems([]);
  };

  const targetPath = target?.path, targetNotebook = target?.notebookId, targetCompilation = target?.compilation;
  // Each file found is kept by notebook and path, so a target that comes back (a book's sections taking turns in view while
  // they lay out) is named at once, not dropped until another request answers.
  const [found, setFound] = useState<Readonly<Record<string, string>>>({});
  const foundKey = (notebookId: string, path: string) => `${notebookId}\0${path}`;
  const known = (notebookId: string | undefined, path: string | undefined) => notebookId === undefined || path === undefined ? undefined : found[foundKey(notebookId, path)];
  const keep = useCallback((notebookId: string, path: string, absolute: string) => setFound(current => current[foundKey(notebookId, path)] === absolute ? current : { ...current, [foundKey(notebookId, path)]: absolute }), []);
  const compilationKnown = targetNotebook !== undefined && targetCompilation !== undefined && foundKey(targetNotebook, targetCompilation) in found;
  // The compilation a section is read in is named apart from it, located the same way.
  useEffect(() => {
    if (targetCompilation === undefined || targetNotebook === undefined || noteTools || compilationKnown) return;
    locate(targetCompilation, targetNotebook).then(absolute => keep(targetNotebook, targetCompilation, absolute), () => {});
  }, [locate, noteTools, targetCompilation, targetNotebook, compilationKnown, keep]);
  useEffect(() => {
    // Pi's note tools take the repository-relative path and notebook as they are, so there is no file to locate.
    if (targetPath === undefined || targetNotebook === undefined || noteTools) return;
    let current = true;
    // One request per note: a refusal is shown, not asked again, until another note is in focus.
    locate(targetPath, targetNotebook).then(absolute => {
      keep(targetNotebook, targetPath, absolute);
      if (current) setFile({ path: targetPath, notebookId: targetNotebook, absolute });
    }, (reason: Error) => current && setFile({ path: targetPath, notebookId: targetNotebook, error: reason.message }));
    return () => {
      current = false;
    };
  }, [locate, noteTools, targetPath, targetNotebook, keep]);

  const chooseMode = (next: ContextMode) => {
    setMode(next);
    try {
      localStorage.setItem(CONTEXT_KEY, next);
    } catch { /* The choice still applies until the panel closes. */ }
  };

  const session = agent.session;
  const model = agent.modelState;
  /** Images are taken, and a PDF page without text drawn as one, only for a model that declares image input. */
  const readsImages = model.images === true;
  const currentModel = model.models.find(option => option.value === model.model);
  const links = useMemo(() => sessionLinks(session, agent.notebooks, agent.repositories), [session, agent.notebooks, agent.repositories]);
  const name = useWorkspaceName();
  const levelName = (level: string) => THINKING_LEVELS.has(level) ? t(`piAgent.level.${level}` as TranslationKey) : level;
  const live = Boolean(session && session.status !== 'exited');
  // Until a start answers there is no session, but nothing for the person to do either.
  const starting = !live && agent.starting;
  const ready = live && agent.connected;
  // The conversation and its controls appear once the session's history has; a reconnect to the same session keeps them.
  const initialized = live && agent.historyLoaded;
  // The composer and session controls wait for history, but a startup dialog may need an answer before history can arrive.
  const loading = starting || (live && !initialized);
  // No session and none ended on its own: the start button wakes Pi, so this is a resting state, not a problem.
  const resting = !live && !starting && session?.status !== 'exited';
  const ended = !live && !starting && !resting;
  // Pi answered with no model at all: no key, no login and no model the edition provides.
  const noModel = ready && model.loaded === true && model.models.length === 0;
  const fileIsTarget = Boolean(target && file?.path === target.path && file.notebookId === target.notebookId);
  const absolute = (fileIsTarget ? file?.absolute : undefined) ?? known(target?.notebookId, target?.path);
  const located = noteTools ? target?.path : absolute && fromCwd(absolute, session?.cwd);
  const compilationAbsolute = target?.compilation === target?.path ? absolute : known(target?.notebookId, target?.compilation);
  const compilation = !target?.compilation ? undefined : noteTools ? target.compilation : compilationAbsolute && fromCwd(compilationAbsolute, session?.cwd);
  const noteFile: AgentFocus = { ...(noteTools && target ? { file: located!, notebookId: target.notebookId } : { file: located! }), ...(compilation ? { compilation } : {}) };
  // Without a caret (a compilation pane), a line request sends the path alone, and the switch says so.
  const effectiveMode: ContextMode = mode === 'line' && !position ? 'path' : mode;
  const focus: AgentFocus | undefined = !located || effectiveMode === 'none' ? undefined : effectiveMode === 'line' && position ? { ...noteFile, ...position } : noteFile;
  const builtins = useMemo<PiCommand[]>(() => BUILTIN_COMMANDS.map(name => ({ name, source: 'builtin', description: t(`piAgent.command.${name}` as const), ...(name === 'name' ? { usage: ` <${t('piAgent.command.nameArgument')}>` } : name === 'compact' ? { usage: ` [${t('piAgent.command.compactArgument')}]` } : {}) })), [t]);
  const query = ready && dismissed !== draft ? slashQuery(draft) : undefined;
  const menuOpen = query !== undefined;
  // The panel runs its built-ins itself, so a Pi command of the same name could never be reached.
  const matches = useMemo(() => query === undefined ? [] : matchCommands([...builtins, ...agent.commands.filter(command => !(BUILTIN_COMMANDS as readonly string[]).includes(command.name))], query), [query, builtins, agent.commands]);
  // Pi's commands change with /reload and installs, so the list is read afresh each time the menu opens.
  useEffect(() => {
    if (menuOpen) loadCommands();
  }, [menuOpen, loadCommands]);
  const active = Math.min(highlight, Math.max(matches.length - 1, 0));
  const shell = parseComposerInput(draft).kind === 'shell';

  const send = () => {
    const text = draft.trim();
    if (!text && !attachments.length) return;
    if (readingFiles) return;
    // A shell run or built-in has nowhere to put images or files, so they stay for the message that follows; files go
    // with a message or a skill only, since another command splits its arguments into words.
    const kind = parseComposerInput(text).kind;
    const carries = kind === 'message' || kind === 'command';
    const carriesFiles = kind === 'message' || isSkillCommand(text);
    const sent = carriesFiles ? attachments : carries ? attachments.filter(attachment => attachment.kind === 'image') : [];
    const images = attachmentImages(sent);
    const files = attachmentFiles(sent);
    // Images kept from a model that read them stay in the box; a model that cannot read them gets nothing until they are removed.
    if (images.length && !agent.modelState.images) {
      setAttachProblems([{ kind: 'model', name: '' }]);
      return;
    }
    if (files.length ? agent.send(text, focus, images, files) : images.length ? agent.send(text, focus, images) : agent.send(text, focus)) {
      storedDraft.retain();
      setDraft('');
      const kept = attachments.filter(attachment => !sent.includes(attachment));
      setAttachments(current => (latestAttachments.current = current.filter(attachment => !sent.includes(attachment))));
      setAttachProblems(carries && kept.some(attachment => attachment.kind === 'file') ? [{ kind: 'command', name: '' }] : []);
    } // A built-in that is not ready to send, /name without a name, waits for its argument.
    else if (kind === 'builtin') setDraft(`${text} `);
  };
  // The message box grows with what is typed, from two rows to two fifths of the panel's height.
  useLayoutEffect(() => {
    const element = input.current;
    if (!element) return;
    element.style.height = 'auto';
    const limit = (panel.current?.clientHeight ?? 0) * 0.4;
    element.style.height = `${limit > 0 ? Math.min(element.scrollHeight, limit) : element.scrollHeight}px`;
  }, [draft, initialized, noModel]);
  const pick = (command: PiCommand) => {
    setDraft(`/${command.name} `);
    setHighlight(0);
    input.current?.focus();
  };

  const activity = initialized ? activityOf(agent.transcript) : undefined;
  const statusName = activity ? activity.kind === 'asking' ? 'asking' : 'working' : initialized ? session!.status : loading ? 'starting' : ended ? 'exited' : 'none';
  const statusLabel = t(`piAgent.status.${statusName}` as const);
  // The name /name sets, else the title an extension gave it, else how the conversation began.
  const firstMessage = initialized ? agent.transcript.entries.find(entry => entry.kind === 'user' && entry.text) : undefined;
  const title = !initialized ? t(resting ? 'piAgent.rest.title' : ended ? 'piAgent.exited.title' : 'piAgent.title') : agent.transcript.name ?? agent.transcript.title ?? (firstMessage?.kind === 'user' ? firstMessage.text.split('\n')[0] : t(agent.transcript.entries.length ? 'piAgent.title' : 'piAgent.newConversation'));
  const workspace = name(session?.location ?? nextStartLocation(agent.defaultRepository));
  const attention = useAttention(session);
  const pickStarter = (text: string) => {
    setDraft(current => current.trim() ? `${current.trimEnd()}\n\n${text}` : text);
    input.current?.focus();
  };
  // Stable, so the replies above are not drawn again each time the agent's state changes.
  const answerBlock = useRef(agent.answerBlock);
  useEffect(() => {
    answerBlock.current = agent.answerBlock;
  });
  const onAnswerBlock = useCallback<AnswerBlock>((answer, text) => {
    const refused = answerBlock.current(answer, text);
    return refused && t(refused === 'offline' ? 'piAgent.answer.offline' : 'piAgent.answer.tooLarge');
  }, [t]);
  // The notes the agent may change: the open one (always, listed first; checking it keeps it after another note opens) and those kept.
  const scopeItems = useMemo(() => {
    if (!noteTools) return [];
    const kept = agent.editable.map(note => ({ ...note, open: false, kept: true }));
    const opened = target ? [{ notebookId: target.notebookId, path: target.path, open: true, kept: agent.editable.some(note => note.notebookId === target.notebookId && note.path === target.path) }] : [];
    return [...opened, ...kept.filter(note => !opened.some(item => item.notebookId === note.notebookId && item.path === note.path))];
  }, [noteTools, agent.editable, target]);
  // A book's section names the compilation it is read in, in the chip's tooltip and menu.
  const compilationName = target?.compilation && target.compilation !== target.path ? t('piAgent.context.compilation', { name: target.compilation.slice(target.compilation.lastIndexOf('/') + 1) }) : undefined;
  const chipText = focus ? focusLabel(focus) : effectiveMode === 'none' ? t('piAgent.context.noFile') : target ? target.path.slice(target.path.lastIndexOf('/') + 1) : '';

  return (
    <section ref={panel} className='pi-agent-panel' aria-label={t('piAgent.title')}>
      <header className='pi-agent-header'>
        {/* The dot's colour says how Pi stands; its label is the tooltip and the accessible name. */}
        <Tooltip label={statusLabel}>
          <span className='pi-agent-status' role='img' aria-label={statusLabel} data-status={statusName} />
        </Tooltip>
        <div className='pi-agent-heading'>
          <Tooltip label={title}>
            <h2 className='pi-agent-session-name'>{title}</h2>
          </Tooltip>
          {/* The workspace name opens the workspace picker; its tooltip names the absolute folder Pi runs in. */}
          <Tooltip label={session?.cwd ? `${t('piAgent.switchWorkspace')}\n${session.cwd}` : t('piAgent.switchWorkspace')}>
            <button type='button' className='pi-agent-cwd' aria-haspopup='dialog' aria-expanded={switching} onClick={() => setSwitching(open => !open)}>
              <span>{workspace}</span>
              <ChevronDown aria-hidden='true' />
            </button>
          </Tooltip>
        </div>
        {initialized && (
          <Tooltip label={t('piAgent.newConversation')}>
            <Button size='icon' aria-label={t('piAgent.newConversation')} disabled={!ready} onClick={agent.newConversation}>
              <MessageSquarePlus aria-hidden='true' />
            </Button>
          </Tooltip>
        )}
        {dock?.onToggleExpanded && (
          <Tooltip label={t(dock.expanded ? 'piAgent.dock.shrink' : 'piAgent.dock.expand')}>
            <Button size='icon' aria-label={t(dock.expanded ? 'piAgent.dock.shrink' : 'piAgent.dock.expand')} onClick={dock.onToggleExpanded}>{dock.expanded ? <Minimize2 aria-hidden='true' /> : <Maximize2 aria-hidden='true' />}</Button>
          </Tooltip>
        )}
        <AgentPanelMenu ref={menuButton} onStatus={live ? showStatus : undefined} onDocuments={documents.available ? showPast : undefined} attention={attention[0] && (attention.length > 1 ? t('piAgent.info.attentionMore', { count: attention.length }) : attention[0])} workspace={workspace} onSwitchWorkspace={() => setSwitching(true)} onOpenAgents={dock?.onOpenAgents} agentsDisabled={dock?.agentsDisabled} onEnd={initialized ? () => void agent.end() : undefined} />
        {dock && <CloseDock onClose={dock.onClose} />}
      </header>
      {switching && <SwitchWorkspace onDone={() => setSwitching(false)} />}
      {agent.error && <p role='alert' className='pi-agent-error'>{agent.error}</p>}
      {loading && <LoadingStatus className='pi-agent-idle'>{t(starting ? 'piAgent.startingSession' : 'piAgent.connecting')}</LoadingStatus>}
      {(resting || ended) && (
        <AgentNotRunning
          // Hiding a repository ends its session on purpose: a notice of what happened, not a failure to show output for.
          reason={resting ? undefined : session?.endedBecause === 'repository-hidden' ? <p>{t('piAgent.endedHidden')}</p> : (
            <>
              <h3>{t('piAgent.exited')}</h3>
              {session?.exit?.stderr && <pre className='pi-agent-pre'>{session.exit.stderr}</pre>}
            </>
          )}
          onStart={() => void agent.start()}
          onSwitchWorkspace={() => setSwitching(true)}
        />
      )}
      {/* Pi's questions scroll with the conversation, so a tall one never pushes the composer out of the panel. */}
      {live && (agent.historyLoaded || agent.transcript.dialogs.length > 0) && <AgentTranscript transcript={agent.transcript} links={links} onAnswer={onAnswerBlock} empty={initialized && !noModel && <AgentStarters target={effectiveMode === 'none' ? null : target} offset={selection.to} onPick={pickStarter} />}>{agent.transcript.dialogs.map(dialog => <AgentDialogCard key={dialog.id} dialog={dialog} onAnswer={answer => agent.answer(dialog, answer)} />)}</AgentTranscript>}
      {documents.available && pastOpen && (
        <PastDocuments
          onClose={opened => {
            setPastOpen(false);
            fromPast.current = opened === true;
            if (!opened) menuButton.current?.focus();
          }}
        />
      )}
      {live && statusOpen && <AgentStatus ref={status} id={statusId} onClose={closeStatus} />}
      {initialized && <AgentActivity />}
      {!initialized ? null : noModel ? <ModelSetup onCheck={agent.checkModels} /> : (
        <form
          className='pi-agent-composer'
          onSubmit={event => {
            event.preventDefault();
            send();
          }}
        >
          <div
            className='pi-agent-composer-card'
            data-dragging={dragging || undefined}
            onDragOver={event => {
              if (!event.dataTransfer.types.includes('Files')) return;
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={event => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
            }}
            onDrop={event => {
              if (!event.dataTransfer.types.includes('Files')) return;
              event.preventDefault();
              setDragging(false);
              attach([...event.dataTransfer.files]);
            }}
          >
            {/* The card's top row says what goes with each message and how full the context is, so the bottom row keeps its room for the model and Send. */}
            <div className='pi-agent-context'>
              {target && (
                <DropdownMenu.Root>
                  <Tooltip label={[absolute ?? (fileIsTarget ? file?.error : undefined), compilationName].filter(Boolean).join('\n') || undefined}>
                    <DropdownMenu.Trigger className='pi-agent-context-chip' aria-label={`${t('piAgent.context')}: ${chipText}`}>
                      <FileText aria-hidden='true' />
                      <span>{chipText}</span>
                      <ChevronDown aria-hidden='true' />
                    </DropdownMenu.Trigger>
                  </Tooltip>
                  <DropdownMenu.Portal>
                    <DropdownMenu.Content className='focus-menu assistant-dock-menu' side='top' align='start' sideOffset={4} collisionPadding={8} aria-label={t('piAgent.context')} onEscapeKeyDown={event => event.stopPropagation()}>
                      <DropdownMenu.RadioGroup
                        value={effectiveMode}
                        onValueChange={value => {
                          const next = CONTEXT_MODES.find(mode => mode === value);
                          if (next) chooseMode(next);
                        }}
                      >
                        {CONTEXT_MODES.map(option => (
                          <DropdownMenu.RadioItem key={option} value={option} disabled={option === 'line' && !target.caret}>
                            <span>{t(`piAgent.context.${option}` as const)}</span>
                            <DropdownMenu.ItemIndicator className='pi-agent-context-check'>
                              <Check aria-hidden='true' />
                            </DropdownMenu.ItemIndicator>
                          </DropdownMenu.RadioItem>
                        ))}
                      </DropdownMenu.RadioGroup>
                      {compilationName && (
                        <>
                          <DropdownMenu.Separator />
                          <Tooltip label={target.compilation}>
                            <DropdownMenu.Label className='pi-agent-scope-label'>{compilationName}</DropdownMenu.Label>
                          </Tooltip>
                        </>
                      )}
                      {noteTools && (
                        <>
                          <DropdownMenu.Separator />
                          <Tooltip label={t('piAgent.scope.hint')}>
                            <DropdownMenu.Label className='pi-agent-scope-label'>{t('piAgent.scope')}</DropdownMenu.Label>
                          </Tooltip>
                          {scopeItems.map(item => (
                            <Tooltip key={`${item.notebookId}\0${item.path}`} label={item.open ? t('piAgent.scope.openHint') : item.path}>
                              <DropdownMenu.CheckboxItem checked={item.kept} onSelect={event => event.preventDefault()} onCheckedChange={on => agent.setEditable({ notebookId: item.notebookId, path: item.path }, on === true)}>
                                <span>{item.path.slice(item.path.lastIndexOf('/') + 1)}{item.open ? ` ${t('piAgent.scope.open')}` : ''}</span>
                                <DropdownMenu.ItemIndicator className='pi-agent-context-check'>
                                  <Check aria-hidden='true' />
                                </DropdownMenu.ItemIndicator>
                              </DropdownMenu.CheckboxItem>
                            </Tooltip>
                          ))}
                        </>
                      )}
                    </DropdownMenu.Content>
                  </DropdownMenu.Portal>
                </DropdownMenu.Root>
              )}
              <StatusButtons
                open={statusOpen}
                attention={attention}
                controls={statusId}
                onToggle={opener => {
                  statusOpener.current = opener;
                  setPastOpen(false);
                  setStatusOpen(!statusOpen);
                }}
              />
            </div>
            {(agent.transcript.queued.length > 0 || agent.held) && (
              <div className='pi-agent-queue'>
                <ul aria-label={t('piAgent.queue')}>
                  {agent.held && (
                    <li>
                      <Tooltip label={t('piAgent.queue.heldHint')}>
                        <span className='pi-agent-badge'>{t('piAgent.queue.held')}</span>
                      </Tooltip>
                      <Tooltip label={agent.held}>
                        <span className='pi-agent-queue-text'>{agent.held}</span>
                      </Tooltip>
                    </li>
                  )}
                  {agent.transcript.queued.map((message, index) => (
                    <li key={index}>
                      <Tooltip label={t(message.kind === 'steer' ? 'piAgent.queue.steerHint' : 'piAgent.queue.followUpHint')}>
                        <span className='pi-agent-badge'>{t(message.kind === 'steer' ? 'piAgent.queue.steer' : 'piAgent.queue.followUp')}</span>
                      </Tooltip>
                      <Tooltip label={message.feedback ? feedbackTitle(message.feedback) : message.text}>
                        <span className='pi-agent-queue-text'>{message.feedback ? feedbackTitle(message.feedback) : message.text}</span>
                      </Tooltip>
                    </li>
                  ))}
                </ul>
                {/* Pi gives its whole queue back at once, so one button takes back all of it. */}
                {agent.transcript.queued.length > 0 && (
                  <Tooltip label={t('piAgent.queue.takeBackHint')}>
                    <button type='button' className='pi-agent-link' disabled={!ready} onClick={agent.takeBack}>{t(agent.transcript.queued.length > 1 ? 'piAgent.queue.takeBackAll' : 'piAgent.queue.takeBack')}</button>
                  </Tooltip>
                )}
              </div>
            )}
            {attachments.length > 0 && (
              <ul className='pi-agent-attachments' aria-label={t('piAgent.attachments')}>
                {attachments.map(attachment => (
                  <li key={attachment.id} data-kind={attachment.kind}>
                    {attachment.kind === 'image'
                      ? (
                        <Tooltip label={attachment.name}>
                          <img src={thumbnailUrl(attachment.image)} alt={attachment.name} />
                        </Tooltip>
                      )
                      : (
                        <Tooltip label={attachment.name}>
                          <span className='pi-agent-attachment-file'>
                            <FileText aria-hidden='true' />
                            <span>{attachment.name}</span>
                          </span>
                        </Tooltip>
                      )}
                    <Tooltip label={t('piAgent.attachment.remove', { name: attachment.name })}>
                      <button
                        type='button'
                        aria-label={t('piAgent.attachment.remove', { name: attachment.name })}
                        onClick={() => removeAttachment(attachment.id)}
                      >
                        <X aria-hidden='true' />
                      </button>
                    </Tooltip>
                  </li>
                ))}
              </ul>
            )}
            {readingFiles > 0 && <LoadingStatus className='pi-agent-attach-reading'>{t('piAgent.attachment.reading')}</LoadingStatus>}
            {attachProblems.length > 0 && <ul role='alert' className='pi-agent-attach-problems'>{attachProblems.map((problem, index) => <li key={index}>{t(`piAgent.attachment.${problem.kind}` as const, { name: problem.name, limit: 'limit' in problem ? problem.limit : '' })}</li>)}</ul>}
            <div className='pi-agent-input'>
              {menuOpen && <CommandMenu id={menuId} commands={matches} highlight={active} onPick={pick} />}
              <textarea
                ref={input}
                rows={2}
                value={draft}
                placeholder={t(ready ? 'piAgent.placeholder' : 'piAgent.connecting')}
                aria-label={t('piAgent.message')}
                aria-controls={menuOpen ? menuId : undefined}
                aria-activedescendant={menuOpen && matches.length ? `${menuId}-${active}` : undefined}
                aria-autocomplete='list'
                onChange={event => {
                  setDraft(event.target.value);
                  setHighlight(0);
                }}
                onPaste={event => {
                  // Pasted text goes in as text, even when the source also put an image of it on the clipboard.
                  const files = [...event.clipboardData.files];
                  if (!files.length || event.clipboardData.getData('text/plain')) return;
                  event.preventDefault();
                  attach(files);
                }}
                onKeyDown={event => {
                  if (event.nativeEvent.isComposing) return;
                  if (menuOpen && matches.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
                    event.preventDefault();
                    setHighlight((active + (event.key === 'ArrowDown' ? 1 : matches.length - 1)) % matches.length);
                    return;
                  }
                  if (menuOpen && event.key === 'Escape') {
                    event.preventDefault();
                    setDismissed(draft);
                    return;
                  }
                  // Tab completes the highlighted command; Enter does too, unless the name is already typed out in full.
                  const chosen = menuOpen ? matches[active] : undefined;
                  if (chosen && (event.key === 'Tab' || (event.key === 'Enter' && !event.shiftKey && chosen.name !== query))) {
                    event.preventDefault();
                    pick(chosen);
                    return;
                  }
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault();
                    send();
                  }
                }}
              />
            </div>
            <div className='pi-agent-dialog-actions pi-agent-composer-bar'>
              <input
                ref={picker}
                type='file'
                hidden
                multiple
                accept={acceptedTypes(readsImages)}
                aria-label={t('piAgent.attach')}
                tabIndex={-1}
                onChange={event => {
                  attach([...event.target.files ?? []]);
                  // The same file chosen again after removing it still fires a change.
                  event.target.value = '';
                }}
              />
              <Tooltip label={t('piAgent.attach')}>
                <Button size='icon' aria-label={t('piAgent.attach')} onClick={() => picker.current?.click()}>
                  <Paperclip aria-hidden='true' />
                </Button>
              </Tooltip>
              {ready && model.models.length > 0 && (
                <div className='pi-agent-model-row'>
                  {/* The button names the model alone, since a provider suffix pushes the part that tells models apart out of view; the menu and tooltip keep it. */}
                  <Select className='pi-agent-model' aria-label={t('piAgent.model')} tooltip={currentModel ? `${t('piAgent.model')}: ${currentModel.label}` : t('piAgent.model')} icon={currentModel?.name} value={model.model ?? ''} onValueChange={agent.setModel} options={model.model && !model.models.some(option => option.value === model.model) ? [{ value: model.model, label: model.model }, ...model.models] : model.models} />
                  {model.levels.length > 1 && <Select className='pi-agent-thinking' aria-label={t('piAgent.thinkingLevel')} tooltip={t('piAgent.thinkingLevel')} icon={model.thinking && t('piAgent.thinkingValue', { level: levelName(model.thinking) })} value={model.thinking ?? ''} onValueChange={agent.setThinking} options={model.levels.map(level => ({ value: level, label: levelName(level) }))} />}
                </div>
              )}
              <Tooltip label={readingFiles > 0 ? t('piAgent.attachment.reading') : undefined}>
                <Button type='submit' variant='primary' disabled={readingFiles > 0 || (!draft.trim() && attachments.length === 0)}>{shell ? <SquareTerminal aria-hidden='true' /> : <Send aria-hidden='true' />}{t(shell ? 'piAgent.run' : agent.transcript.running ? 'piAgent.steer' : 'piAgent.send')}</Button>
              </Tooltip>
            </div>
          </div>
        </form>
      )}
    </section>
  );
}
