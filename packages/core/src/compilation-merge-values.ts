/** The three-way merge of compilation values: equality of parsed YAML and which side's change stands. */

export const plain = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(value));

/**
 * Deep equality of parsed YAML values; an absent key equals one holding `undefined`. Maps compare by typed key, so `1`
 * and `"1"` stay apart; dates by time, binary by bytes. Any other object equals only itself, so an unknown kind of value
 * reads as changed and conflicts rather than merging away.
 */
export function sameCompilationValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((value, index) => sameCompilationValue(value, b[index]));
  if (a instanceof Map || b instanceof Map) return a instanceof Map && b instanceof Map && a.size === b.size && [...a].every(([key, value]) => b.has(key) && sameCompilationValue(value, b.get(key)));
  if (a instanceof Set || b instanceof Set) return a instanceof Set && b instanceof Set && a.size === b.size && [...a].every(value => b.has(value));
  if (a instanceof Date || b instanceof Date) return a instanceof Date && b instanceof Date && a.getTime() === b.getTime();
  if (ArrayBuffer.isView(a) || ArrayBuffer.isView(b)) return ArrayBuffer.isView(a) && ArrayBuffer.isView(b) && sameCompilationValue([...new Uint8Array(a.buffer, a.byteOffset, a.byteLength)], [...new Uint8Array(b.buffer, b.byteOffset, b.byteLength)]);
  if (plain(a) && plain(b)) return [...new Set([...Object.keys(a), ...Object.keys(b)])].every(key => sameCompilationValue(a[key], b[key]));
  return false;
}

/** A conflict, or the merged value; `undefined` means absent. */
export type Merged<T> = { conflict: true; } | { conflict: false; value: T | undefined; };
export const CONFLICT = { conflict: true } as const;

/** Which side's value stands: one side changed it, that side; both changed it alike, local; both differently, neither. */
export function winner(base: unknown, local: unknown, remote: unknown): 'local' | 'remote' | undefined {
  if (sameCompilationValue(local, remote) || sameCompilationValue(base, remote)) return 'local';
  if (sameCompilationValue(base, local)) return 'remote';
}

/** The value of the side that stands, taken whole. */
export function mergeWhole<T>(base: T | undefined, local: T | undefined, remote: T | undefined): Merged<T> {
  const side = winner(base, local, remote);
  return side ? { conflict: false, value: side === 'local' ? local : remote } : CONFLICT;
}
