/** One comment on a passage of a document. `quote` is empty when the passage could not be read, as in a drawn block. */
export interface DocumentComment {
  id: string;
  quote: string;
  /** Where the quote starts, in characters of the document's shown text without its spaces, which tells repeated passages apart. */
  start?: number;
  text: string;
}

/** What the person sent about one document, in one message. */
export interface DocumentFeedback {
  /** Names the message, so a page that lost the socket or was reloaded can tell whether it went. */
  id: string;
  /** The document's id on the machine Pi runs on. */
  document: string;
  title: string;
  /** How Pi knows the file: relative to its folder, or from the home folder. */
  display: string;
  comments: DocumentComment[];
  overall: string;
}

/** Characters that show nothing or reorder what is shown, which could carry words to Pi that the person never saw; joiners stay, as some scripts and emoji need them. */
const UNSEEN = /(?![\n\t\u200c\u200d])[\p{Cc}\p{Cf}]|[\u{e0100}-\u{e01ef}]/gu;
/** `text` as the person sees it. */
export const visibleText = (text: string): string => text.replace(UNSEEN, '');

const MAX_TITLE = 120;
/** The feedback as it may leave: a title the document gave itself is one short line, and neither it nor a quote holds anything unseen. */
export function sendable(feedback: DocumentFeedback): DocumentFeedback {
  const title = visibleText(feedback.title).replace(/\s+/g, ' ').trim();
  return { ...feedback, title: title.length > MAX_TITLE ? `${title.slice(0, MAX_TITLE - 1)}…` : title, comments: feedback.comments.map(comment => ({ ...comment, quote: visibleText(comment.quote) })) };
}

const OPEN = '<document-feedback>\n';
const PATTERN = /^<document-feedback>\n(\{.*\})\n<\/document-feedback>\n\n/;

const quoted = (text: string) => text.split('\n').map(line => `> ${line}`).join('\n');

/** The message Pi reads: each passage quoted with its comment, then the overall note, as pi-better-show words a page's feedback. */
function feedbackText({ title, display, comments, overall }: DocumentFeedback): string {
  const parts = comments.map(({ quote, text }) => [quote && quoted(quote), text].filter(Boolean).join('\n'));
  if (overall) parts.push(`Overall: ${overall}`);
  return `User feedback on the page "${title}" (${display}):\n\n${parts.join('\n\n')}`;
}

/** The feedback as Pi gets it: its text, under a marker the conversation keeps, from which the panel draws it again. */
export function withDocumentFeedback(feedback: DocumentFeedback): string {
  // No value can close the marker early.
  return `${OPEN}${JSON.stringify(feedback).replaceAll('<', '\\u003c')}\n</document-feedback>\n\n${feedbackText(feedback)}`;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
export const isDocumentComment = (value: unknown): value is DocumentComment => isRecord(value) && ['id', 'quote', 'text'].every(key => typeof value[key] === 'string') && (value.start === undefined || typeof value.start === 'number');

/** Reads the feedback off a message {@link withDocumentFeedback} wrote; another message has none. */
export function splitDocumentFeedback(message: string): { text: string; feedback: DocumentFeedback; } | undefined {
  const match = PATTERN.exec(message);
  if (!match) return undefined;
  try {
    const value: unknown = JSON.parse(match[1]);
    if (!isRecord(value) || !['id', 'document', 'title', 'display', 'overall'].every(key => typeof value[key] === 'string') || !Array.isArray(value.comments) || !value.comments.every(isDocumentComment)) return undefined;
    return { text: message.slice(match[0].length), feedback: value as unknown as DocumentFeedback };
  } catch {
    return undefined;
  }
}
