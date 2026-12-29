import type { ToolBlock } from '../../lib/pi-agent/tools.js';
import type { TranscriptState } from '../../lib/pi-agent/transcript.js';
import { ToolCall } from './AgentToolCall.js';
import { DocumentCards } from './documents/DocumentCards.js';

/** A document Pi showed with `show_doc`, which stands on its own in the conversation instead of joining the tool calls around it. */
export function AgentShownDocument({ block, transcript }: { block: ToolBlock; transcript: TranscriptState; }) {
  return (
    <DocumentCards block={block} transcript={transcript}>
      <ToolCall block={block} transcript={transcript} />
    </DocumentCards>
  );
}
