import { describe, expect, it } from 'vitest';
import { COMPILATION_COLUMNS_STORAGE_KEY, readCompilationColumns, saveCompilationColumns } from './compilation-columns.js';

const storage = (value: string | null) => ({ getItem: (key: string) => key === COMPILATION_COLUMNS_STORAGE_KEY ? value : null });

describe('the remembered sidebar of the 合輯 page', () => {
  it.each([null, 'not json', 'null', '[]', '"list"', '{}', '{"stage":"folders","collapsed":"yes"}'])('reads %s as open at the contents', value => {
    expect(readCompilationColumns(storage(value))).toEqual({ stage: 'contents', collapsed: false });
  });

  it('keeps the part of a damaged value that is sound', () => {
    expect(readCompilationColumns(storage('{"stage":7,"collapsed":true}'))).toEqual({ stage: 'contents', collapsed: true });
  });

  it('reads back what it saved, and does without a storage that refuses', () => {
    let kept: string | null = null;
    saveCompilationColumns({ stage: 'list', collapsed: true }, { setItem: (_, value) => void (kept = value) });
    expect(readCompilationColumns(storage(kept))).toEqual({ stage: 'list', collapsed: true });
    const refuse = () => {
      throw new Error('blocked');
    };
    expect(() => saveCompilationColumns({ stage: 'list', collapsed: true }, { setItem: refuse })).not.toThrow();
    expect(readCompilationColumns({ getItem: refuse })).toEqual({ stage: 'contents', collapsed: false });
  });
});
