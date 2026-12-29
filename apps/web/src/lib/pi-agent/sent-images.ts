import type { PiImage } from './attachments.js';

interface Sent {
  /** The id of the request that carried it. */
  request: string;
  /** What this page sent, before Pi expanded a skill or a prompt template in it. */
  message: string;
  images: readonly PiImage[];
  /** Pi said it holds the message in its queue. */
  queued: boolean;
}

const SKILL = /^\/skill:(\S+)/;
/** Whether Pi can have made `text` of the command `message`. What a prompt template says only Pi knows. */
function expandsTo(message: string, text: string): boolean {
  if (!message.startsWith('/')) return false;
  const skill = SKILL.exec(message)?.[1];
  return skill === undefined ? !text.startsWith('/') && !text.startsWith('<skill ') : text.startsWith(`<skill name="${skill}"`);
}

/** The messages of `before` that are not in `after`, in order. */
function gone(before: readonly string[], after: readonly string[]): string[] {
  const left = [...after];
  return before.filter(text => {
    const at = left.indexOf(text);
    if (at >= 0) left.splice(at, 1);
    return at < 0;
  });
}

/**
 * The images of the messages Pi holds in its queue. Pi gives a message back as text alone, and as the text it made of it, so what this
 * page sent is kept in order, and each text Pi names is matched to the first message it can be.
 */
export class SentImages {
  #sent: Sent[] = [];

  /** Every message is kept, not only one with images, so that a text finds its own message and not another's. */
  add(request: string, message: string, images: readonly PiImage[]): void {
    this.#sent.push({ request, message, images, queued: false });
  }

  /** Pi's answer to a `prompt`: it queued the message, or it started, handled or refused it and there is nothing to give back. */
  answered(request: string, success: boolean, disposition: unknown): void {
    const sent = this.#sent.find(message => message.request === request);
    if (!sent) return;
    // A Pi that names no disposition may have queued it; the queue and the end of the run then tell.
    if (success && disposition === undefined) return;
    if (success && disposition === 'queued') sent.queued = true;
    else this.#sent.splice(this.#sent.indexOf(sent), 1);
  }

  /** The queue changed: a message that left it was read. */
  queueChanged(before: readonly string[], after: readonly string[]): void {
    for (const text of gone(before, after)) this.#take(text);
  }

  /** The images of `texts`, which Pi gave back as all its queue held; those of a queued message no text could be matched to come last. */
  giveBack(texts: readonly string[]): PiImage[] {
    const images = texts.flatMap(text => this.#take(text)?.images ?? []);
    const unmatched = this.#sent.filter(sent => sent.queued);
    this.#sent = this.#sent.filter(sent => !sent.queued);
    return [...images, ...unmatched.flatMap(sent => sent.images)];
  }

  clear(): void {
    this.#sent = [];
  }

  #take(text: string): Sent | undefined {
    const exact = this.#sent.findIndex(sent => sent.message === text);
    const at = exact >= 0 ? exact : this.#sent.findIndex(sent => expandsTo(sent.message, text));
    return at < 0 ? undefined : this.#sent.splice(at, 1)[0];
  }
}
