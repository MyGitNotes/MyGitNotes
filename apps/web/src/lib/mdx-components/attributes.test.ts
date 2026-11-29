import { describe, expect, it } from 'vitest';
import { jsxAttributeSummary } from './attributes.js';

describe('jsxAttributeSummary', () => {
  it('shows strings, short expressions, booleans and spreads as written', () => {
    expect(jsxAttributeSummary(' data={[3, 1, 4]} title="π" on {...{ a: 1 }} label=\'x y\' />')).toEqual(['data={[3, 1, 4]}', 'title="π"', 'on', '{…}', 'label="x y"']);
  });

  it('folds a long or multi-line expression and keeps braces, quotes and arrows inside it', () => {
    expect(jsxAttributeSummary('\n  format={value => `${value.toFixed(2)} > "x" }`}\n  rows={[\n    { a: 1, b: 2 },\n    { a: 3, b: 4 },\n  ]}\n  f={/* } */ 1}\n/>')).toEqual(['format={…}', 'rows={…}', 'f={/* } */ 1}']);
    expect(jsxAttributeSummary(' rows={[\n 1,\n 2 ]}')).toEqual(['rows={[ 1, 2 ]}']);
  });

  it('stops at what it cannot read', () => {
    expect(jsxAttributeSummary(' a="1" b={unclosed')).toEqual(['a="1"']);
    expect(jsxAttributeSummary(' a="1" b=<x />')).toEqual(['a="1"']);
    expect(jsxAttributeSummary('')).toEqual([]);
  });
});
