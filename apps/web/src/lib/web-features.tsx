import { type ComponentType, createContext, type ReactNode, useContext } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { NoteRef } from '@mygitnotes/core/note-query';
import type { NoteChangeFacts } from './commit-summary.js';
import type { WorkspaceMemberStatus } from './members-api.js';
import { listAvailableRepositories, type RepositoryListSource } from './available-repositories.js';
import { useDemo } from './demo.js';
import type { SendNote } from './edition-commit.js';

export type { EditionCommit, NoteText, OutgoingNote, SendNote } from './edition-commit.js';

export type { AvailableRepositories, AvailableRepository, RepositoryListSource } from './available-repositories.js';

/** A top-level page an edition adds beside the workspace routes. */
export interface FeatureRoute {
  path: string;
  element: ReactNode;
}

/** The groups Settings is divided into, in the order the page and its sidebar show them. */
export const SETTINGS_GROUPS = ['account', 'repositories', 'connections', 'preferences', 'advanced'] as const;

export type SettingsGroup = typeof SETTINGS_GROUPS[number];

/** A section an edition adds to the Settings page, with its sidebar link. */
export interface FeatureSettingsSection {
  /** Anchored as `settings-<id>`. */
  id: string;
  title: ReactNode;
  icon: LucideIcon;
  element: ReactNode;
  /** The group the section belongs to, after the community sections of that group. Left out, the section follows every group under a neutral "Settings" heading. A section that replaces a community section (same `id`) stays in that section's group; replacing `repositories` also removes the chosen-repository switch, which the community section shows under its heading. */
  group?: SettingsGroup;
}

/** Renders the header's sign-in and account controls; `local` is true for a local workspace. Return your own component, such as `<TenantMenu />`. */
export type RenderAccountControls = (props: { local: boolean; }) => ReactNode;

/** Renders extra entries in the signed-in account menu, above sign-out; `close` closes the menu. */
export type RenderAccountMenuItems = (props: { close: () => void; }) => ReactNode;

/** What `commitMessagePolish` is given: the facts of every changed note, and the commit message as it stands (subject, body and trailers). */
export interface CommitPolishInput {
  facts: NoteChangeFacts[];
  message: string;
}

/**
 * Rewrites a commit message's subject and body. Whatever it returns, the trailers are regenerated from the
 * facts afterwards, so a model can neither drop nor invent a `Note-Added`, `Note-Modified` or `Document-Modified` line.
 */
export type CommitMessagePolish = (input: CommitPolishInput) => Promise<string>;

/** The agent workspace an Agents-page section is shown for: a folder of one repository, empty for its root. */
export interface AgentWorkspaceRef {
  repository: string;
  folder: string;
}

/**
 * Renders a section of the Agents page's sidebar for the selected agent workspace, below its skills, such as an
 * edition's MCP server settings. `readOnly` is true when the user may not change that workspace.
 */
export type RenderAgentWorkspaceSection = (props: { workspace: AgentWorkspaceRef; readOnly: boolean; }) => ReactNode;

/** What a note's `publish` slot is given: the note, the editor's body and frontmatter, and where the note lives. */
export interface NotePublishProps {
  note: NoteRef;
  /** The platform repository the note belongs to, as `owner/name`. */
  repository: string;
  content: string;
  metadata: Record<string, unknown>;
  setMetadata: (metadata: Record<string, unknown>) => void;
  /** The session accepts no edit right now. */
  locked: boolean;
  /**
   * Commits the note through a route of the edition's own, such as one that publishes the text it checks in: what is typed is saved first and handed to
   * `send`, and the editor goes on from the commit `send` answers as it does from the app's own, with what was typed meanwhile as an edit of it. Resolves
   * whether something was committed, and rejects as `send` does, or with a `NewerTextError` and nothing sent when another tab changed the note to a text not shown here yet. Absent where the note cannot be committed from this editor.
   */
  commit?: (send: SendNote) => Promise<boolean>;
  /** Reads the note's latest version into the editor, merged with what is typed; a conflict locks the editor until the person picks what to keep. */
  refresh?: () => Promise<void>;
}

/**
 * Renders rows of a note's info panel, below its Gist row, for a writable note of a GitHub repository, such as an
 * edition's public page. Return `<div><dt>…</dt><dd>…</dd></div>` rows, which sit in the panel's `<dl>`.
 */
export type RenderNotePublish = (props: NotePublishProps) => ReactNode;

/** What a repository's hide or remove confirmation is about. */
export interface RepositoryNoticeProps {
  action: 'hide' | 'remove';
  repository: { id: string; alias: string; /** The platform repository as `owner/name`; absent for a worktree. */ repository?: string; };
}

/** Renders extra text in the confirmation before a repository is hidden or removed, such as what becomes of its published pages. */
export type RenderRepositoryNotice = (props: RepositoryNoticeProps) => ReactNode;

/** What an add-repository option is given: the member list it adds to, and how to tell the flow it changed. */
export interface RepositoryAddOptionProps {
  /** The member list's revision to add against. */
  revision: string;
  /** The visible-repository limit leaves no room to show another repository. */
  limitReached: boolean;
  /** The option added a repository: the flow reloads the list and the workspace. */
  onAdded: () => void;
  /** The option's add was refused as stale: await it, which reloads the list so the next try uses its revision; the option then shows `repositories.stale` itself, as the flow's own add does. */
  onStale: () => Promise<void>;
  /** The option's add was refused for the visible-repository limit: the flow shows the message in its limit line, as it does for its own add. */
  onRefused: (message: string) => void;
}

/** What an edition adds to the add-repository flow (Settings → Repositories and the first-run screen). */
export interface RepositoryAddFeature {
  /** Choices shown beside "Add from the platform", such as creating a hosted repository. */
  options?: ComponentType<RepositoryAddOptionProps>;
  /** Shown in place of the platform picker when the signed-in person holds no credential on the workspace's platform. */
  noPlatformNotice?: ComponentType;
  /** Puts the platform picker behind an "advanced" choice under the edition's options, which come first, instead of showing it beside them. */
  platformAdvanced?: boolean;
}

/** The features an edition may gate; `WebFeature.gate` is asked about each by one of these ids. */
export const FEATURE_IDS = { agent: 'agent', r2: 'r2', commitPolish: 'commit-polish' } as const;

/** Whether a feature is open to the signed-in user, and what to show in its place when it is not. */
export interface FeatureGate {
  allowed: boolean;
  /** Shown where the feature would be, such as an upgrade prompt. */
  reason?: ReactNode;
}

/** One of the points the sign-in screen's left panel lists under its description. */
export interface SignInIntroPoint {
  icon: LucideIcon;
  text: string;
}

/**
 * The words of the screens shown before a workspace opens (sign-in, repository choice, the demo's notices). The left
 * panel's text is the edition's, already in the person's language; the two right-panel lines are optional, and each
 * the community wording answers for when left out.
 */
export interface SignInIntro {
  /** The line under the product name. */
  tagline: string;
  /** The paragraph under it. */
  description: string;
  /** The points listed below, each with an icon; the panel shows them on wide screens only. */
  points: readonly SignInIntroPoint[];
  /** The line under the sign-in card's title, in place of "Sign in, then choose where your notes live." */
  signInDescription?: string;
  /** The note under the sign-in buttons about what the sign-in can reach and where it is kept. */
  privacy?: string;
}

/** A link an edition adds to the notes sidebar, the browse dock's filters beside a Focus, and a phone's filter sheet. */
export interface SidebarLink {
  id: string;
  /** Already in the person's language: the row's text. */
  label: string;
  /**
   * An `http:` or `https:` URL, which opens in a new tab without an opener, or a path of this app (`/…`), which the
   * app's router opens in place. Any other link (`javascript:`, `data:`, `//host`, a relative path) is dropped.
   */
  href: string;
  /** Left out, a link icon. */
  icon?: LucideIcon;
}

/** A sidebar link whose `href` was accepted: `external` for a URL, else an in-app path. */
export interface ShownSidebarLink extends SidebarLink {
  external: boolean;
}

/**
 * What another edition adds to the web app at build time (see docs/adr/0002-open-core-editions.md).
 * Slots are added here when an edition needs one; without features the app renders as the community edition.
 */
export interface WebFeature {
  id: string;
  routes?: FeatureRoute[];
  /** Appended after the community sections; one whose id matches a shown community section (such as `repositories`) replaces it in place. */
  settingsSections?: FeatureSettingsSection[];
  /** Replaces the header's sign-in and account controls; the last feature that sets it wins. */
  accountControls?: RenderAccountControls;
  /** Shown under the sign-in buttons of the sign-in screen and the connection screen, such as what signing in with an account gives; the last feature that sets it wins. */
  signInNotice?: ReactNode;
  /** Adds entries to the community account menu, such as recent repositories, without replacing it. */
  accountMenuItems?: RenderAccountMenuItems;
  /** Adds sections to the Agents page for the selected agent workspace; the community edition has none. */
  agentWorkspaceSections?: RenderAgentWorkspaceSection[];
  /** Adds rows to every writable note's info panel, such as its public page; the community edition has none. */
  publish?: RenderNotePublish;
  /**
   * Lists the repositories Settings' add picker offers, where the edition has its own source; the last feature that
   * sets it wins, and without one the picker lists the deployment's `/api/repositories/available`.
   */
  repositoryList?: RepositoryListSource;
  /**
   * Adds text to a confirmation shown before a repository is hidden or removed in Settings → Repositories. With any
   * feature setting it, hiding and removing ask first; without one they act at once, as the community edition does.
   */
  repositoryNotice?: RenderRepositoryNotice;
  /**
   * Adds choices to the add-repository flow, and a notice shown in place of the platform picker for a person with no
   * credential on the workspace's platform (the session's `platformAccess` is false). Every feature's options show.
   */
  repositoryAdd?: RepositoryAddFeature;
  /**
   * Text on a member's row in Settings → Repositories, such as "Hosted"; return nothing for a member without a badge.
   * Every feature's badges show.
   */
  repositoryBadge?: (member: WorkspaceMemberStatus) => string | undefined;
  /** Adds an "AI polish" button to the commit dialog, beside "Generate message"; the last feature that sets it wins. */
  commitMessagePolish?: CommitMessagePolish;
  /**
   * The server runs an agent for a remote deployment too (its `PiAgent` is mounted at `/api/pi`), so the web app
   * asks it for a session there. Without it a remote deployment never asks, as a remote server runs no local Pi.
   */
  agent?: boolean;
  /**
   * Shown in the agent panel in place of the message box while Pi has no model it can call, such as how to add a
   * provider key; the last feature that sets it wins, and without one the panel explains Pi's own setup.
   */
  agentModelSetup?: ReactNode;
  /**
   * Whether the agent panel (`FEATURE_IDS.agent`), the R2 panel (`FEATURE_IDS.r2`) and the polish button
   * (`FEATURE_IDS.commitPolish`) are open to this user. A denied feature shows its `reason` in place instead
   * of being hidden or failing at the server. It is presentation only: the server still enforces every limit.
   */
  gate?: (featureId: string) => FeatureGate;
  /** Replaces the demo banner's call to action ("Sign in to keep your own notes"); the last feature that sets it wins. */
  demoCallToAction?: ComponentType;
  /**
   * The words of the screens before a workspace opens, in place of the community's (see `SignInIntro`); the last
   * feature that sets it wins. It is called while the screen renders, as `gate` is, so it may use hooks such as the
   * edition's own translation.
   */
  signInIntro?: () => SignInIntro;
  /**
   * Links shown in a small group at the bottom of the notes sidebar and in a phone's filter sheet,
   * such as an older list of notes. It is called while those render, as `signInIntro` is, so it may use hooks such as
   * the edition's own translation. Every feature's links show, in feature order; without any the sidebar is unchanged.
   */
  sidebarLinks?: () => readonly SidebarLink[];
}

const FeaturesContext = createContext<readonly WebFeature[]>([]);

export function WebFeaturesProvider({ features, children }: { features: readonly WebFeature[]; children?: ReactNode; }) {
  return <FeaturesContext.Provider value={features}>{children}</FeaturesContext.Provider>;
}

export function useAccountMenuItems(): RenderAccountMenuItems[] {
  return useContext(FeaturesContext).flatMap(feature => feature.accountMenuItems ? [feature.accountMenuItems] : []);
}

export function useSignInNotice(): ReactNode | undefined {
  return useContext(FeaturesContext).reduce<ReactNode | undefined>((found, feature) => feature.signInNotice ?? found, undefined);
}

export function useSettingsSections(): FeatureSettingsSection[] {
  return useContext(FeaturesContext).flatMap(feature => feature.settingsSections ?? []);
}

const LINK_BASE = 'http://sidebar-link.invalid';

/** The link with its `href` normalized, or undefined for one that is neither an http(s) URL nor a path of this app. */
function acceptSidebarLink(link: SidebarLink): ShownSidebarLink | undefined {
  let url: URL;
  try {
    // A path is resolved against a placeholder origin it must keep: the parser drops tabs and newlines as a browser
    // does, so neither `//host` nor `/\t/host` passes as a path. Anything else must be a whole URL on its own.
    url = link.href.startsWith('/') ? new URL(link.href, LINK_BASE) : new URL(link.href);
  } catch {
    return undefined;
  }
  if (link.href.startsWith('/')) return url.origin === LINK_BASE ? { ...link, href: `${url.pathname}${url.search}${url.hash}`, external: false } : undefined;
  return url.protocol === 'http:' || url.protocol === 'https:' ? { ...link, href: url.href, external: true } : undefined;
}

/** Every feature's sidebar links whose `href` is safe to follow, in feature order. */
export function useSidebarLinks(): ShownSidebarLink[] {
  return useContext(FeaturesContext).flatMap(feature => feature.sidebarLinks?.() ?? []).flatMap(link => acceptSidebarLink(link) ?? []);
}

export function useAgentWorkspaceSections(): RenderAgentWorkspaceSection[] {
  return useContext(FeaturesContext).flatMap(feature => feature.agentWorkspaceSections ?? []);
}

export function useAccountControls(): RenderAccountControls | undefined {
  return useContext(FeaturesContext).reduce<RenderAccountControls | undefined>((found, feature) => feature.accountControls ?? found, undefined);
}

export function useRepositoryList(): RepositoryListSource {
  return useContext(FeaturesContext).reduce<RepositoryListSource>((found, feature) => feature.repositoryList ?? found, listAvailableRepositories);
}

export function useRepositoryNotices(): RenderRepositoryNotice[] {
  return useContext(FeaturesContext).flatMap(feature => feature.repositoryNotice ? [feature.repositoryNotice] : []);
}

export function useRepositoryAdd(): RepositoryAddFeature[] {
  return useContext(FeaturesContext).flatMap(feature => feature.repositoryAdd ? [feature.repositoryAdd] : []);
}

export function useRepositoryBadges(): (member: WorkspaceMemberStatus) => string[] {
  const badges = useContext(FeaturesContext).flatMap(feature => feature.repositoryBadge ? [feature.repositoryBadge] : []);
  return member => badges.flatMap(badge => badge(member) ?? []);
}

export function useNotePublish(): RenderNotePublish[] {
  return useContext(FeaturesContext).flatMap(feature => feature.publish ? [feature.publish] : []);
}

export function useCommitMessagePolish(): CommitMessagePolish | undefined {
  return useContext(FeaturesContext).reduce<CommitMessagePolish | undefined>((found, feature) => feature.commitMessagePolish ?? found, undefined);
}

export function useAgentModelSetup(): ReactNode | undefined {
  return useContext(FeaturesContext).reduce<ReactNode | undefined>((found, feature) => feature.agentModelSetup ?? found, undefined);
}

const ServerAgentContext = createContext(false);
/** Supplies what the session probe reported: the server offers an agent to this signed-in person. */
export function ServerAgentProvider({ agent, children }: { agent: boolean; children: ReactNode; }) {
  return <ServerAgentContext.Provider value={agent}>{children}</ServerAgentContext.Provider>;
}

const PlatformAccessContext = createContext(true);
/** Supplies what the session probe reported: whether the signed-in person holds a credential on the workspace's platform. */
export function PlatformAccessProvider({ platformAccess, children }: { platformAccess: boolean; children: ReactNode; }) {
  return <PlatformAccessContext.Provider value={platformAccess}>{children}</PlatformAccessContext.Provider>;
}

/** False for a person signed in without a credential on the platform (an account with only edition repositories); true everywhere else. */
export function usePlatformAccess(): boolean {
  return useContext(PlatformAccessContext);
}

/**
 * Whether the app asks the server for an agent session: always for a local workspace, and for a remote one when an
 * edition's server supplies an agent, or the session probe reported that the deployment's external bridge is open to this person.
 */
export function useAgentEnabled(remote: boolean): boolean {
  const demo = useDemo();
  const hosted = useContext(FeaturesContext).some(feature => feature.agent === true);
  const reported = useContext(ServerAgentContext);
  // A demo visitor has no assistant, whatever the edition supplies.
  return !demo && (!remote || hosted || reported);
}

/** The first denial among the features, or an open gate; the community edition gates nothing. */
export function useFeatureGate(featureId: string): FeatureGate {
  for (const feature of useContext(FeaturesContext)) {
    const gate = feature.gate?.(featureId);
    if (gate && !gate.allowed) return gate;
  }
  return { allowed: true };
}

/** The edition's call to action for the demo banner, or undefined for the community one. */
export function useDemoCallToAction(): { Component: ComponentType; } | undefined {
  const Component = useContext(FeaturesContext).reduce<ComponentType | undefined>((found, feature) => feature.demoCallToAction ?? found, undefined);
  return Component && { Component };
}

/** The edition's words for the screens before a workspace opens, or undefined for the community ones. */
export function useSignInIntro(): SignInIntro | undefined {
  return useContext(FeaturesContext).reduce<(() => SignInIntro) | undefined>((found, feature) => feature.signInIntro ?? found, undefined)?.();
}
