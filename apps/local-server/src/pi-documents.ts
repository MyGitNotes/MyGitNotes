import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * The documents Pi showed with `show_doc`, as the panel reads them. The page names one by its id and never by a path:
 * the ids come from Pi's own tool calls (the running session's, and those its earlier session files in the same
 * folder record) and from the list pi-better-show publishes. Nothing is copied: each read is of the file as it is now.
 */

/** The largest document and the largest file beside one that is sent to a page. */
export const MAX_DOCUMENT_BYTES = 2 * 1024 * 1024;
export const MAX_ASSET_BYTES = 8 * 1024 * 1024;
const SHOW_TOOL = 'show_doc';
const MAX_PATHS = 64;
const MAX_PATH_LENGTH = 4096;
const TITLE_BYTES = 64 * 1024;
const READ_CHUNK = 1024 * 1024;
/** A session line longer than this (a pasted image) is skipped; no show_doc call is that long. */
const MAX_LINE_BYTES = 16 * 1024 * 1024;
const PAGE_SERVER_TIMEOUT_MS = 10_000;

export type DocumentKind = 'markdown' | 'html' | 'react' | 'image' | 'text';

/** Why a document or a file beside it is not sent. */
export type DocumentProblem = 'unavailable' | 'unknown' | 'gone' | 'moved' | 'too-large' | 'binary' | 'refused';

export class DocumentError extends Error {
  constructor(readonly problem: DocumentProblem) {
    super(problem);
  }
}

/** One time Pi showed a document; `call` and `index` name the tool call and its place in the call's paths. */
export interface DocumentShow {
  call?: string;
  index: number;
  at: number;
  reason: string;
}

export interface DocumentSummary {
  id: string;
  title: string;
  /** How pi-better-show names it: relative to the working folder, else from the home folder, else its base name. */
  display: string;
  kind: DocumentKind;
  /** `gone` when no file is there any more, `moved` when its path now leads to another file than the one shown. */
  state: 'ok' | 'gone' | 'moved';
  /** Oldest first. */
  shows: DocumentShow[];
}

export interface DocumentContent {
  id: string;
  title: string;
  display: string;
  kind: DocumentKind;
  /** Changes with the document's bytes. */
  rev: string;
  /** The file has not changed since the `rev` the page sent, so nothing else is. */
  unchanged?: true;
  text?: string;
  /** An image's bytes in base64, with its type. */
  data?: string;
  mime?: string;
  /** A React page's bundle, built by pi-better-show; absent, `text` is its source. */
  script?: string;
}

interface ShownDocument {
  id: string;
  /** The absolute path as Pi named it, symlinks not followed. */
  path: string;
  /** The real path when this process saw it shown; a past session does not record one. */
  real?: string;
  display?: string;
  /** `edit` when Pi asked for the person's editor, which decides whether a script file reads as a page or as text. */
  view: string;
  shows: DocumentShow[];
}

/** An entry of pi-better-show's own list (contract version 2), which carries no path. */
interface PublishedDocument {
  display: string;
  reason: string;
  capability?: string;
}

const IMAGE_TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp', '.svg': 'image/svg+xml', '.avif': 'image/avif' };
/** What an HTML page may also load from its own folder. */
const PAGE_TYPES: Record<string, string> = { ...IMAGE_TYPES, '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf' };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const hash = (value: string | Buffer, length: number) => createHash('sha256').update(value).digest('base64url').slice(0, length);

const realOr = (file: string): string => {
  try {
    return fs.realpathSync(file);
  } catch {
    return file;
  }
};

function kindOf(file: string, view: string): DocumentKind {
  const extension = path.extname(file).toLowerCase();
  if (extension === '.md' || extension === '.markdown') return 'markdown';
  if (extension === '.html' || extension === '.htm') return 'html';
  if (extension in IMAGE_TYPES) return 'image';
  // A script file is a page only when it was shown as one; otherwise the person's editor opened its source.
  return (extension === '.tsx' || extension === '.jsx') && view === 'page' ? 'react' : 'text';
}

/** A path with macOS's own top-level links (`/tmp`, `/var`, `/etc`) written out, the only links accepted unverified. */
const withoutSystemLinks = (file: string) => process.platform === 'darwin' && /^\/(tmp|var|etc)\//.test(file) ? `/private${file}` : file;

const HTML_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** The title a document gives itself, its first heading or `<title>`, else its file name. */
export function documentTitle(file: string, kind: DocumentKind, head: string): string {
  const name = path.basename(file);
  if (kind === 'markdown') return /^#\s+(.+?)\s*#*\s*$/m.exec(head.replace(/^(```|~~~)[\s\S]*?^\1/gm, ''))?.[1].replace(/[*_`]/g, '').trim() || name;
  if (kind !== 'html') return name;
  const raw = /<title[^>]*>([\s\S]*?)<\/title\s*>/i.exec(head)?.[1] ?? '';
  return raw.replace(/&(\w+);/g, (whole, entity: string) => HTML_ENTITIES[entity.toLowerCase()] ?? whole).replace(/\s+/g, ' ').trim() || name;
}

/** The page server of pi-better-show: a loopback http address of one of its documents, or undefined. */
export function pageServerAddress(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 2048) return undefined;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return undefined;
  }
  const loopback = url.protocol === 'http:' && url.hostname === '127.0.0.1' && url.port !== '' && !url.username && !url.password && !url.search && !url.hash;
  return loopback && /^\/[^/]+\/doc\/[^/]+\/[^/]+$/.test(url.pathname) ? url.href : undefined;
}

/**
 * Reads the regular file at real path `real`, at most `limit` bytes. The file is opened without following a final link
 * and compared with what the path leads to afterwards, so one swapped in meanwhile is not sent.
 */
async function readRegular(real: string, limit: number): Promise<Buffer> {
  let handle: fs.promises.FileHandle;
  try {
    handle = await fs.promises.open(real, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  } catch {
    throw new DocumentError('gone');
  }
  try {
    const opened = await handle.stat();
    if (!opened.isFile()) throw new DocumentError('refused');
    if (opened.size > limit) throw new DocumentError('too-large');
    const parts: Buffer[] = [];
    let size = 0;
    for (;;) {
      const length = Math.min(READ_CHUNK, limit + 1 - size);
      const { bytesRead, buffer } = await handle.read(Buffer.alloc(length), 0, length, null);
      if (!bytesRead) break;
      size += bytesRead;
      if (size > limit) throw new DocumentError('too-large');
      parts.push(buffer.subarray(0, bytesRead));
    }
    const now = await fs.promises.stat(real).catch(() => undefined);
    if (await fs.promises.realpath(real).catch(() => undefined) !== real || now?.ino !== opened.ino || now.dev !== opened.dev) throw new DocumentError('moved');
    return Buffer.concat(parts);
  } finally {
    await handle.close();
  }
}

interface ShowCall {
  paths: string[];
  reason: string;
  view?: string;
}

/** The arguments of a show_doc call that names documents, or undefined (another shape, or its `help`). */
function showCall(args: unknown): ShowCall | undefined {
  if (!isRecord(args) || args.help === true || !Array.isArray(args.paths)) return undefined;
  const paths = args.paths.slice(0, MAX_PATHS);
  if (!paths.every((entry): entry is string => typeof entry === 'string' && entry.length > 0 && entry.length <= MAX_PATH_LENGTH && !/[\0\r\n]/.test(entry))) return undefined;
  return { paths, reason: typeof args.reason === 'string' ? args.reason.slice(0, 2048) : '', ...typeof args.view === 'string' ? { view: args.view } : {} };
}

const openedNames = (details: unknown): unknown[] => isRecord(details) && Array.isArray(details.opened) ? details.opened : [];

/** One session file as far as it was read; a file only grows, so the next look reads on from `offset`. */
interface SessionLog {
  offset: number;
  /** Whether its header records this workspace's folder; undefined until the header was read. */
  own?: boolean;
  calls: Map<string, ShowCall>;
  shown: { call: ShowCall; id: string; at: number; opened: unknown[]; }[];
}

export class PiDocuments {
  private readonly cwd: string;
  private readonly home: string;
  /** What this process saw shown. */
  private readonly live = new Map<string, ShownDocument>();
  private readonly calls = new Map<string, ShowCall>();
  private readonly logs = new Map<string, SessionLog>();
  private readonly titles = new Map<string, { key: string; title: string; }>();
  private published: PublishedDocument[] = [];
  private scanning: Promise<Map<string, ShownDocument>> | undefined;
  /** Whether Pi has `show_doc` from a pi-better-show that speaks the contract; without it nothing is listed or read. */
  available = false;

  /** `sessionFile` answers the file Pi records the conversation in, whose folder holds the earlier ones. */
  constructor(cwd: string, private readonly sessionFile: () => string | undefined, home = os.homedir(), private readonly fetchPage: typeof fetch = fetch) {
    this.cwd = realOr(cwd);
    this.home = realOr(home);
  }

  /** Reads what the extension relayed of pi-better-show (see pi-trust-extension.mjs); answers whether a new runtime of Pi's extensions sent it. */
  relay(text: unknown): boolean {
    let value: unknown;
    try {
      value = typeof text === 'string' ? JSON.parse(text) : undefined;
    } catch {
      value = undefined;
    }
    this.available = isRecord(value) && value.available === true;
    this.published = !this.available || !isRecord(value) || !Array.isArray(value.documents) ? [] : value.documents.flatMap(entry => {
      if (!isRecord(entry) || typeof entry.display !== 'string') return [];
      const capability = pageServerAddress(entry.capability);
      return [{ display: entry.display, reason: typeof entry.reason === 'string' ? entry.reason.slice(0, 2048) : '', ...capability ? { capability } : {} }];
    });
    for (const entry of this.published) this.noteWithoutCall(entry);
    return isRecord(value) && value.started === true;
  }

  /** Notes a finished show_doc from the session's events; answers whether the record may have changed a document. */
  observe(record: Record<string, unknown>): boolean {
    if (!this.available || typeof record.toolCallId !== 'string') return false;
    if (record.type === 'tool_execution_start' && record.toolName === SHOW_TOOL) {
      const call = showCall(record.args);
      if (call) this.calls.set(record.toolCallId, call);
      return false;
    }
    if (record.type !== 'tool_execution_end') return false;
    const call = this.calls.get(record.toolCallId);
    this.calls.delete(record.toolCallId);
    if (call && record.isError !== true) {
      this.note(this.live, call, record.toolCallId, Date.now(), openedNames(isRecord(record.result) ? record.result.details : undefined), true);
      return true;
    }
    return record.toolName === 'write' || record.toolName === 'edit' || record.toolName === 'bash';
  }

  /** Every document shown in this workspace, the most recently shown first. */
  async list(): Promise<DocumentSummary[]> {
    const records = await this.records();
    const summaries = await Promise.all([...records.values()].map(async (record): Promise<DocumentSummary> => {
      const kind = kindOf(record.path, record.view);
      const base = { id: record.id, kind, display: this.displayOf(record), shows: record.shows };
      try {
        const real = this.resolve(record);
        return { ...base, title: await this.titleOf(real, kind), state: 'ok' };
      } catch (error) {
        return { ...base, title: path.basename(record.path), state: error instanceof DocumentError && error.problem === 'moved' ? 'moved' : 'gone' };
      }
    }));
    return summaries.sort((a, b) => b.shows.at(-1)!.at - a.shows.at(-1)!.at || a.shows.at(-1)!.index - b.shows.at(-1)!.index);
  }

  /** The document `id` as its file is now; `rev` is what the page already shows. */
  async read(id: unknown, rev?: unknown): Promise<DocumentContent> {
    const records = await this.records();
    const record = this.find(records, id);
    const real = this.resolve(record);
    let kind = kindOf(record.path, record.view);
    const bytes = await readRegular(real, kind === 'image' ? MAX_ASSET_BYTES : MAX_DOCUMENT_BYTES);
    const head = { id: record.id, display: this.displayOf(record), rev: hash(bytes, 16) };
    if (kind === 'image') return { ...head, kind, title: path.basename(record.path), ...rev === head.rev ? { unchanged: true } : { data: bytes.toString('base64'), mime: IMAGE_TYPES[path.extname(record.path).toLowerCase()] } };
    if (bytes.includes(0)) throw new DocumentError('binary');
    const text = bytes.toString('utf8');
    const title = documentTitle(record.path, kind, text);
    if (kind === 'react') {
      // A page's bundle also holds what the page imports, so its own bytes do not say whether it changed.
      const script = await this.bundle(real, records);
      if (script !== undefined) {
        const built = hash(script, 16);
        return { ...head, kind, title, rev: built, ...rev === built ? { unchanged: true } : { script } };
      }
      kind = 'text';
    }
    return { ...head, kind, title, ...rev === head.rev ? { unchanged: true } : { text } };
  }

  /** A file a document refers to, inside the document's own folder: an image for Markdown, and for an HTML page also its styles, scripts and fonts. */
  async asset(id: unknown, reference: unknown): Promise<{ mime: string; data: string; }> {
    const record = this.find(await this.records(), id);
    const kind = kindOf(record.path, record.view);
    const types = kind === 'markdown' ? IMAGE_TYPES : kind === 'html' ? PAGE_TYPES : {};
    if (typeof reference !== 'string' || !reference || reference.length > MAX_PATH_LENGTH || /[\0\\]/.test(reference)) throw new DocumentError('refused');
    const folder = path.dirname(this.resolve(record)), asked = path.resolve(folder, reference);
    /** The type of a file this document may load; a name that starts with a dot covers `..` and hidden files alike. */
    const typeOf = (file: string) => {
      const inside = path.relative(folder, file);
      return inside && !path.isAbsolute(inside) && !inside.split(path.sep).some(part => part.startsWith('.')) ? types[path.extname(file).toLowerCase()] : undefined;
    };
    // Refused by its name alone, so the answer does not say whether such a file exists.
    if (path.isAbsolute(reference) || !typeOf(asked)) throw new DocumentError('refused');
    let real: string;
    try {
      real = fs.realpathSync(asked);
    } catch {
      throw new DocumentError('gone');
    }
    const mime = typeOf(real);
    // A link that leads elsewhere answers as one that leads nowhere, for the same reason.
    if (!mime) throw new DocumentError('gone');
    return { mime, data: (await readRegular(real, MAX_ASSET_BYTES)).toString('base64') };
  }

  private find(records: Map<string, ShownDocument>, id: unknown): ShownDocument {
    if (!this.available) throw new DocumentError('unavailable');
    const record = typeof id === 'string' ? records.get(id) : undefined;
    if (!record) throw new DocumentError('unknown');
    return record;
  }

  /** pi-better-show's name for a real path (`nameFor` in its controller.ts). */
  private nameFor(real: string): string {
    const inside = path.relative(this.cwd, real);
    if (!inside.startsWith('..') && !path.isAbsolute(inside)) return inside;
    const fromHome = path.relative(this.home, real);
    return fromHome.startsWith('..') || path.isAbsolute(fromHome) ? path.basename(real) : path.join('~', fromHome);
  }

  private displayOf(record: ShownDocument): string {
    return record.display ?? this.nameFor(record.path);
  }

  /**
   * The real path of a document, when it still leads to the file that was shown. This process recorded the real path
   * of what it saw shown. A past session recorded only the name pi-better-show gave the real path: a name with a folder
   * in it says which file it was; a bare name does not, so then the path must hold no link at all.
   */
  private resolve(record: ShownDocument): string {
    let real: string;
    try {
      real = fs.realpathSync(record.path);
      if (!fs.statSync(real).isFile()) throw new DocumentError('gone');
    } catch {
      throw new DocumentError('gone');
    }
    const same = record.real !== undefined ? real === record.real : real === withoutSystemLinks(record.path) || Boolean(record.display?.includes('/') && this.nameFor(real) === record.display);
    if (!same) throw new DocumentError('moved');
    return real;
  }

  private note(records: Map<string, ShownDocument>, call: ShowCall, id: string, at: number, opened: unknown[], live: boolean) {
    call.paths.forEach((named, index) => {
      const display = opened[index];
      this.add(records, path.resolve(this.cwd, named), { call: id, index, at, reason: call.reason }, { ...typeof display === 'string' ? { display } : {}, view: call.view ?? 'edit' }, live);
    });
  }

  private add(records: Map<string, ShownDocument>, file: string, show: DocumentShow, { display, view }: { display?: string; view: string; }, live: boolean) {
    const id = hash(file, 22);
    const known = records.get(id);
    records.set(id, { id, path: file, ...live ? { real: realOr(file) } : {}, ...display === undefined ? {} : { display }, view, shows: [...known?.shows ?? [], show] });
  }

  /**
   * A document pi-better-show opened by itself (a proposed spec) has no tool call. Its name leads to its file only when
   * it holds a folder; a bare name may be a file outside the home folder, so it is left out.
   */
  private noteWithoutCall({ display, reason }: PublishedDocument) {
    if (!display.includes('/') || path.isAbsolute(display) || /[\0\r\n]/.test(display)) return;
    const file = display.startsWith('~/') ? path.join(this.home, display.slice(2)) : path.resolve(this.cwd, display);
    const real = realOr(file);
    if ([...this.live.values()].some(record => record.real === real) || [...this.calls.values()].some(call => call.paths.some(named => realOr(path.resolve(this.cwd, named)) === real))) return;
    if (this.nameFor(real) === display) this.add(this.live, file, { index: 0, at: Date.now(), reason }, { display, view: 'page' }, true);
  }

  private async titleOf(real: string, kind: DocumentKind): Promise<string> {
    if (kind !== 'markdown' && kind !== 'html') return path.basename(real);
    const { mtimeMs, size } = await fs.promises.stat(real);
    const key = `${mtimeMs}:${size}`;
    const known = this.titles.get(real);
    if (known?.key === key) return known.title;
    const handle = await fs.promises.open(real, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    try {
      const { bytesRead, buffer } = await handle.read(Buffer.alloc(TITLE_BYTES), 0, TITLE_BYTES, 0);
      const title = documentTitle(real, kind, buffer.subarray(0, bytesRead).toString('utf8'));
      this.titles.set(real, { key, title });
      return title;
    } finally {
      await handle.close();
    }
  }

  /** The bundle pi-better-show builds of a React page, while its page server serves the page; undefined otherwise. */
  private async bundle(real: string, records: Map<string, ShownDocument>): Promise<string | undefined> {
    const display = this.nameFor(real);
    const listed = this.published.filter(entry => entry.display === display && entry.capability);
    // Two files may share a bare name; then the list does not say which one the address serves.
    const sharing = new Set([...records.values()].map(record => realOr(record.path)).filter(file => this.nameFor(file) === display));
    if (listed.length !== 1 || sharing.size !== 1) return undefined;
    try {
      const response = await this.fetchPage(`${listed[0].capability}?bundle`, { redirect: 'error', signal: AbortSignal.timeout(PAGE_SERVER_TIMEOUT_MS) });
      if (response.status !== 200 || !response.body) return undefined;
      const parts: Uint8Array[] = [];
      let size = 0;
      for await (const part of response.body as unknown as AsyncIterable<Uint8Array>) {
        size += part.length;
        if (size > MAX_ASSET_BYTES) return undefined;
        parts.push(part);
      }
      return Buffer.concat(parts).toString('utf8');
    } catch {
      return undefined;
    }
  }

  /** What the session files record with what this process saw on top, as one record per path. */
  private async records(): Promise<Map<string, ShownDocument>> {
    if (!this.available) return new Map();
    this.scanning ??= this.scan().finally(() => {
      this.scanning = undefined;
    });
    const records = new Map(await this.scanning);
    for (const record of this.live.values()) {
      const past = records.get(record.id);
      const calls = new Set(record.shows.map(show => show.call));
      records.set(record.id, { ...past, ...record, shows: [...past?.shows.filter(show => !calls.has(show.call)) ?? [], ...record.shows].sort((a, b) => a.at - b.at) });
    }
    return records;
  }

  private async scan(): Promise<Map<string, ShownDocument>> {
    const current = this.sessionFile();
    const records = new Map<string, ShownDocument>();
    if (!current) return records;
    const folder = path.dirname(current);
    const entries = await fs.promises.readdir(folder, { withFileTypes: true }).catch(() => []);
    const names = entries.filter(entry => entry.isFile() && entry.name.endsWith('.jsonl')).map(entry => path.join(folder, entry.name));
    for (const known of this.logs.keys()) if (!names.includes(known)) this.logs.delete(known);
    const shown: SessionLog['shown'] = [];
    for (const file of names) {
      const log = await this.readLog(file).catch(() => undefined);
      if (log?.own) shown.push(...log.shown);
    }
    for (const { call, id, at, opened } of shown.sort((a, b) => a.at - b.at)) this.note(records, call, id, at, opened, false);
    return records;
  }

  /** Reads what a session file gained since the last look, line by line, keeping only its show_doc calls and results. */
  private async readLog(file: string): Promise<SessionLog> {
    const handle = await fs.promises.open(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    try {
      const { size } = await handle.stat();
      let log = this.logs.get(file);
      if (!log || size < log.offset) log = { offset: 0, calls: new Map(), shown: [] };
      this.logs.set(file, log);
      if (log.own === false) return log;
      let pending: Buffer[] = [], pendingSize = 0, position = log.offset;
      while (position < size) {
        const length = Math.min(READ_CHUNK, size - position);
        const { bytesRead, buffer } = await handle.read(Buffer.alloc(length), 0, length, position);
        if (!bytesRead) break;
        const chunk = buffer.subarray(0, bytesRead);
        let start = 0;
        for (let end = chunk.indexOf(10); end >= 0; end = chunk.indexOf(10, start)) {
          pendingSize += end - start;
          if (pendingSize <= MAX_LINE_BYTES) this.readLine(log, Buffer.concat([...pending, chunk.subarray(start, end)]));
          else log.own ??= false;
          pending = [];
          pendingSize = 0;
          start = end + 1;
          log.offset = position + start;
          if (!log.own) return log;
        }
        pendingSize += chunk.length - start;
        if (pendingSize <= MAX_LINE_BYTES) pending.push(chunk.subarray(start));
        else pending = [];
        position += bytesRead;
      }
      return log;
    } finally {
      await handle.close();
    }
  }

  private readLine(log: SessionLog, line: Buffer) {
    // Most lines are no show_doc, so they are passed over without parsing.
    if (log.own !== undefined && !line.includes(SHOW_TOOL)) return;
    let entry: unknown;
    try {
      entry = JSON.parse(line.toString('utf8'));
    } catch {
      entry = undefined;
    }
    if (log.own === undefined) {
      log.own = isRecord(entry) && entry.type === 'session' && typeof entry.cwd === 'string' && realOr(entry.cwd) === this.cwd;
      return;
    }
    const message = isRecord(entry) && entry.type === 'message' && isRecord(entry.message) ? entry.message : undefined;
    if (message?.role === 'assistant' && Array.isArray(message.content)) {
      for (const block of message.content) {
        const call = isRecord(block) && block.type === 'toolCall' && block.name === SHOW_TOOL && typeof block.id === 'string' ? showCall(block.arguments) : undefined;
        if (call) log.calls.set((block as { id: string; }).id, call);
      }
    }
    if (message?.role !== 'toolResult' || message.toolName !== SHOW_TOOL || message.isError === true || typeof message.toolCallId !== 'string') return;
    const call = log.calls.get(message.toolCallId);
    if (!call) return;
    log.calls.delete(message.toolCallId);
    const at = Date.parse(String((entry as { timestamp?: unknown; }).timestamp));
    log.shown.push({ call, id: message.toolCallId, at: Number.isFinite(at) ? at : 0, opened: openedNames(message.details) });
  }
}
