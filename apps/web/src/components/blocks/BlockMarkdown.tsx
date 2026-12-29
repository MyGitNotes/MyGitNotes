import type { Answer } from 'pi-better-show';
import { Component, lazy, type ReactNode, Suspense, useMemo } from 'react';
import { NoteHtml } from '../NoteHtml.js';
import { type ChatLinkBase, renderChatMarkdown } from '../../lib/markdown.js';
import { hasBlocks } from '../../lib/pi-agent/has-blocks.js';

/** Where links in agent-written text resolve: the session's notebook, which scopes them to its repository, and its folder. */
export interface ChatLinks {
  notebookId: string;
  base: ChatLinkBase;
}

/** The fields of a sent answer, as `pbs-answer` named them. */
export type BlockFields = readonly (readonly [string, string])[];

/**
 * What the surface showing the blocks does for them. A block is named by its index among the text's blocks, which counts valid
 * blocks of every kind from 0, as `pi-better-show` numbers them.
 */
export interface BlockHost {
  /** Answers already sent, by block index; a block listed here is locked and shows its answer. The host keeps them, also over a reload. */
  answers?: Readonly<Record<number, BlockFields>>;
  /**
   * Delivers an answer the person sent, only ever called from their click or key. `text` is the plain text for the agent. It answers
   * with nothing once the answer went (the host then lists it in `answers`), or with the reason it did not, shown under the block, which
   * stays open. Without it the blocks are shown but cannot be answered, as while a reply is still being written.
   */
  onAnswer?: (block: number, answer: Answer, text: string) => string | undefined | Promise<string | undefined>;
  /** The URL a review item's `image` may load, or nothing. Without it only images inside the text itself (raster `data:` URLs) load. */
  imageUrl?: (ref: string) => string | undefined;
  /** The surface loads the images of the prose itself: each keeps its source in `data-image` and loads nothing. */
  deferImages?: boolean;
}

export interface BlockMarkdownProps {
  text: string;
  links?: ChatLinks;
  host?: BlockHost;
  /** The text is still arriving, so its last block is shown as text until it has its closing fence. One to answer always needs that fence. */
  streaming?: boolean;
  /** Added to every stretch of prose. */
  proseClassName?: string;
}

/** Agent-written prose: sanitized Markdown that loads nothing from another host. */
export function AgentProse({ text, links, deferImages, className = '' }: { text: string; links?: ChatLinks; deferImages?: boolean; className?: string; }) {
  const html = useMemo(() => renderChatMarkdown(text, links?.base, { deferImages }), [text, links?.base, deferImages]);
  return <NoteHtml className={`prose-custom ${className}`} html={html} notebookId={links?.notebookId} untrusted />;
}

const BlockSegments = lazy(() => import('./BlockSegments.js'));

/** Shows the text as plain Markdown when the block library cannot load, as after a deployment replaced its file. */
class PlainOnFailure extends Component<{ plain: ReactNode; children: ReactNode; }, { failed: boolean; }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? this.props.plain : this.props.children;
  }
}

/**
 * Agent-written Markdown with its pi-better-show blocks drawn. The library loads the first time a text holds a block; until then, and
 * without one, the text is plain Markdown. Its elements build text nodes only, so nothing the agent writes becomes markup.
 */
export function BlockMarkdown({ text, links, host, streaming, proseClassName }: BlockMarkdownProps) {
  const plain = <AgentProse text={text} links={links} deferImages={host?.deferImages} className={proseClassName} />;
  if (!hasBlocks(text)) return plain;
  return (
    <PlainOnFailure plain={plain}>
      <Suspense fallback={plain}>
        <BlockSegments text={text} links={links} host={host} streaming={streaming} proseClassName={proseClassName} />
      </Suspense>
    </PlainOnFailure>
  );
}
