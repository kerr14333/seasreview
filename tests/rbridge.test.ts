import { describe, expect, it } from 'vitest';
import { chunk, lastJsonLine, parseProgress, rCharVec, rString } from '../src/rbridge';

describe('parseProgress', () => {
  it('parses one or many progress lines in a buffer', () => {
    const text = 'noise\n[seasreview] 1/3 mfg ok\n[seasreview] 2/3 constr error\nMore text [seasreview] 3/3 a.b ok';
    expect(parseProgress(text)).toEqual([
      { i: 1, n: 3, id: 'mfg', status: 'ok' },
      { i: 2, n: 3, id: 'constr', status: 'error' },
      { i: 3, n: 3, id: 'a.b', status: 'ok' },
    ]);
  });
  it('ignores the finalize line', () => {
    expect(parseProgress('[seasreview] finalized 2026-08')).toEqual([]);
  });
});

describe('lastJsonLine', () => {
  it('returns the last parseable JSON object line', () => {
    const text = 'Loading...\n{"ok":false}\n{"ok":true,"version":"0.1.0"} \nNULL';
    expect(lastJsonLine<{ ok: boolean }>(text)).toEqual({ ok: true, version: '0.1.0' });
  });
  it('is undefined when nothing parses', () => {
    expect(lastJsonLine('Error in x: nope')).toBeUndefined();
  });
});

describe('R literals', () => {
  it('turns Windows paths into forward-slash R strings', () => {
    expect(rString('D:\\code\\proj\\seasreview.R')).toBe('"D:/code/proj/seasreview.R"');
    expect(rCharVec(['a', 'b "q"'])).toBe('c("a", "b \\"q\\"")');
  });
});

describe('chunk', () => {
  it('splits into fixed-size chunks', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunk([], 3)).toEqual([]);
    expect(chunk([1, 2], 0)).toEqual([[1], [2]]);
  });
});
