import { expect, it } from 'vitest';
import { keptOrder } from './filing-rows.js';

const id = (key: string) => key;

it('keeps the shown rows where they were, drops those gone and appends new ones in their own order', () => {
  expect(keptOrder(['b', 'a', 'c'], ['a', 'd', 'b', 'e'], id)).toEqual(['b', 'a', 'd', 'e']);
});

it('takes the given order when nothing was shown yet', () => {
  expect(keptOrder([], ['c', 'a', 'b'], id)).toEqual(['c', 'a', 'b']);
});
