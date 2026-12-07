import { createHash } from 'node:crypto';

/** What a project read tells a reader: whether the project is public, and its default branch. */
export interface GitLabProject {
  visibility: string;
  default_branch: string;
}
/** What a branch read tells a reader: its head commit, and whether the reader's credential may push to it. */
export interface GitLabHead {
  sha: string;
  canPush: boolean;
}
/** A value this process read, until when it serves, and the order its read started in. */
interface Held<T> {
  value: T;
  expires: number;
  order: number;
}
interface Reading<T> {
  promise: Promise<T>;
  order: number;
}
/** One branch's heads by credential, as read or being read, and the order of the last time they were forgotten. */
interface Branch {
  held: Map<string, Held<GitLabHead>>;
  reading: Map<string, Reading<GitLabHead>>;
  forgotten: number;
}
interface Memo {
  projects: Map<string, Held<GitLabProject>>;
  projectReads: Map<string, Promise<GitLabProject>>;
  branches: Map<string, Branch>;
  order: number;
}

/** How long a project's visibility and default branch serve the requests of one credential. */
export const PROJECT_TTL = 5 * 60_000;
/** How long a branch head serves the requests of one credential that do not ask for a fresh one. */
export const HEAD_TTL = 10_000;
/** The most projects one process keeps, and the most credentials' heads it keeps of one branch. */
const MAX_HELD = 1000;
/** The most branches one process keeps heads of. */
const MAX_BRANCHES = 100;
/** Kept by the GitLab runtime's `fetch`, as the listings are, so test doubles never share one. */
const memos = new WeakMap<typeof fetch, Memo>();

/** Drops what expired, then the oldest, while `map` holds more than `max`. */
function bound<T>(map: Map<string, T>, max: number, expired: (value: T, now: number) => boolean) {
  if (map.size <= max) return;
  const now = Date.now();
  for (const [key, value] of map) if (expired(value, now)) map.delete(key);
  for (const key of map.keys()) {
    if (map.size <= max) break;
    map.delete(key);
  }
}

/**
 * What this process read of one GitLab project and its branch heads, so requests that each open their own reader do not
 * each ask GitLab: the project for `PROJECT_TTL`, a branch head for `HEAD_TTL`. Every value belongs to one credential,
 * named by its hash, since GitLab answers each token for itself and `can_push` is the token's. Concurrent reads of one
 * value wait for one request. A failed read is not kept, so the next request asks again.
 */
export class GitLabHeads {
  private memo: Memo;
  private credential: string;
  private project: string;
  constructor(request: typeof fetch, url: string, repository: string, token: string | undefined) {
    let memo = memos.get(request);
    if (!memo) memos.set(request, memo = { projects: new Map(), projectReads: new Map(), branches: new Map(), order: 0 });
    this.memo = memo;
    this.credential = token ? createHash('sha256').update(token).digest('hex') : 'anonymous';
    // A JSON array, so no site and project spell the key of two others.
    this.project = JSON.stringify([url, repository.toLowerCase()]);
  }
  private projectKey() {
    return JSON.stringify([this.project, this.credential]);
  }
  private branch(name: string): Branch {
    const key = JSON.stringify([this.project, name]);
    let branch = this.memo.branches.get(key);
    if (!branch) {
      // Room is made first, so the branch added now is not taken for an idle one.
      bound(this.memo.branches, MAX_BRANCHES - 1, (value, now) => !value.reading.size && [...value.held.values()].every(held => held.expires <= now));
      this.memo.branches.set(key, branch = { held: new Map(), reading: new Map(), forgotten: 0 });
    }
    return branch;
  }
  /** The project as `read` returns it, kept for this credential; `cached` says it came from an earlier read. */
  async projectInfo(read: () => Promise<GitLabProject>): Promise<{ project: GitLabProject; cached: boolean; }> {
    const key = this.projectKey(), held = this.memo.projects.get(key);
    if (held && held.expires > Date.now()) return { project: held.value, cached: true };
    let pending = this.memo.projectReads.get(key);
    if (!pending) {
      const order = ++this.memo.order;
      pending = read().then(project => {
        const current = this.memo.projects.get(key);
        if (!current || current.order < order) {
          this.memo.projects.delete(key);
          this.memo.projects.set(key, { value: project, expires: Date.now() + PROJECT_TTL, order });
          bound(this.memo.projects, MAX_HELD, (value, now) => value.expires <= now);
        }
        return project;
      });
      const own = pending;
      this.memo.projectReads.set(key, own);
      const done = () => {
        if (this.memo.projectReads.get(key) === own) this.memo.projectReads.delete(key);
      };
      void own.then(done, done);
    }
    return { project: await pending, cached: false };
  }
  /** Forgets this credential's project, so the next request reads it again. */
  forgetProject() {
    this.memo.projects.delete(this.projectKey());
  }
  /**
   * The head of branch `name` for this credential. A `fresh` head is read from GitLab whatever this process holds, and
   * then serves the requests after it; any other is the one this process read within `HEAD_TTL`, or the read under way.
   */
  head(name: string, read: () => Promise<GitLabHead>, fresh = false): Promise<GitLabHead> {
    const branch = this.branch(name), credential = this.credential;
    if (!fresh) {
      const held = branch.held.get(credential);
      if (held && held.expires > Date.now()) return Promise.resolve(held.value);
      const pending = branch.reading.get(credential);
      if (pending) return pending.promise;
    }
    const order = ++this.memo.order;
    const promise = read().then(head => {
      this.hold(branch, credential, head, order);
      return head;
    });
    // The newest read is the one later requests wait for, a fresh one included.
    const own = { promise, order };
    branch.reading.set(credential, own);
    const done = () => {
      if (branch.reading.get(credential) === own) branch.reading.delete(credential);
    };
    void promise.then(done, done);
    return promise;
  }
  /** Keeps `head` unless its read started before the branch's heads were last forgotten, or a later read or a commit is kept already. */
  private hold(branch: Branch, credential: string, head: GitLabHead, order: number) {
    const current = branch.held.get(credential);
    if (order < branch.forgotten || current && current.order > order) return;
    branch.held.delete(credential);
    branch.held.set(credential, { value: head, expires: Date.now() + HEAD_TTL, order });
    bound(branch.held, MAX_HELD, (value, now) => value.expires <= now);
  }
  /**
   * Forgets every credential's head of branch `name` and the reads under way, so the next request of each asks GitLab;
   * a read that started before still answers its own request but is not kept.
   */
  forgetHeads(name: string) {
    const branch = this.branch(name), order = ++this.memo.order;
    branch.held.clear();
    branch.reading.clear();
    branch.forgotten = order;
    return order;
  }
  /**
   * This credential committed `sha` onto branch `name`: its next requests read that commit as the head, with the push
   * it just made, and every other credential reads the head from GitLab again, which checks its own access.
   */
  committed(name: string, sha: string) {
    const order = this.forgetHeads(name);
    this.branch(name).held.set(this.credential, { value: { sha, canPush: true }, expires: Date.now() + HEAD_TTL, order });
  }
}
