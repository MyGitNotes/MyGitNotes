import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CommittedNote } from './working-notes.js';

/** Two copies of the module are two browser tabs: they share nothing but the channel. */
class Channel {
  static open = new Set<Channel>();
  onmessage?: (event: { data: unknown; }) => void;
  constructor(readonly name: string) {
    Channel.open.add(this);
  }
  postMessage(data: unknown) {
    for (const other of Channel.open) if (other !== this && other.name === this.name) other.onmessage?.({ data: structuredClone(data) });
  }
  close() {
    Channel.open.delete(this);
  }
}
const tab = async () => {
  vi.resetModules();
  return await import('./committed-notes.js');
};
const notes = [{ sent: { path: 'notes/a.md' }, onto: 'r0' }] as CommittedNote[];

beforeEach(() => void vi.stubGlobal('BroadcastChannel', Channel));
afterEach(() => vi.unstubAllGlobals());

it.each([['with an editor', true], ['without an editor', false]])('tells the editors of this tab and of the others once what a commit stored, sent from a tab %s open', async (_name, listening) => {
  const [here, there] = [await tab(), await tab()];
  const heardHere = vi.fn(), heardThere = vi.fn();
  const stop = [there.subscribeCommittedNotes(heardThere), ...(listening ? [here.subscribeCommittedNotes(heardHere)] : [])];
  here.announceCommittedNotes('scope', notes);
  expect(heardThere.mock.calls).toEqual([['scope', notes, true]]);
  expect(heardHere.mock.calls).toEqual(listening ? [['scope', notes, false]] : []);
  stop.forEach(end => end());
  expect(Channel.open.size).toBe(0);
});
