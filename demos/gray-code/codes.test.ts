import { describe, expect, it } from 'vitest';
import { bitOf, codeWord, decode, fromGray, pattern, readBits, stripeOf, toGray } from './codes';

describe('codes', () => {
  it('builds the 3-bit Gray code', () => {
    expect(Array.from({ length: 8 }, (_, s) => toGray(s))).toEqual([0b000, 0b001, 0b011, 0b010, 0b110, 0b111, 0b101, 0b100]);
  });

  it('inverts the Gray code', () => {
    for (let s = 0; s < 1024; s++) expect(fromGray(toGray(s))).toBe(s);
  });

  it('changes exactly one bit between neighboring stripes in Gray code, up to all bits in binary', () => {
    const ones = (v: number) => v.toString(2).replace(/0/g, '').length;
    for (let s = 0; s < 255; s++) expect(ones(toGray(s) ^ toGray(s + 1))).toBe(1);
    expect(ones(127 ^ 128)).toBe(8);
  });

  it('counts bits from the most significant one', () => {
    expect([0, 1, 2, 3].map((i) => bitOf(0b1011, i, 4))).toEqual([1, 0, 1, 1]);
  });

  it('maps projector columns to stripes', () => {
    expect(stripeOf(0, 512, 3)).toBe(0);
    expect(stripeOf(63.9, 512, 3)).toBe(0);
    expect(stripeOf(64, 512, 3)).toBe(1);
    expect(stripeOf(511.9, 512, 3)).toBe(7);
  });

  it('splits the projector into halves with the first binary pattern', () => {
    const p = pattern(0, 4, 'binary', 512);
    expect([p(10), p(250), p(260), p(500)]).toEqual([0, 0, 1, 1]);
    expect(codeWord(5, 'binary')).toBe(5);
    expect(codeWord(5, 'gray')).toBe(7);
  });
});

describe('decoding', () => {
  const plane = (values: number[]) => ({ width: values.length, height: 1, data: Float32Array.from(values) });

  it('reads bits against a fixed or a per-pixel threshold, and marks unlit pixels', () => {
    const white = plane([0.9, 0.3, 0.2]);
    const black = plane([0.1, 0.1, 0.19]);
    const image = plane([0.6, 0.25, 0.2]);
    expect(Array.from(readBits(image, white, black, { mode: 'fixed', value: 0.5, minContrast: 0.05 }))).toEqual([1, 0, -1]);
    expect(Array.from(readBits(image, white, black, { mode: 'adaptive', value: 0.5, minContrast: 0.05 }))).toEqual([1, 1, -1]);
  });

  it('recovers every stripe from its code word, and the region from a prefix', () => {
    const n = 5;
    for (const code of ['binary', 'gray'] as const) {
      const bits = Array.from({ length: n }, (_, i) => Int8Array.from({ length: 32 }, (_, s) => bitOf(codeWord(s, code), i, n)));
      expect(Array.from(decode(bits, n, code))).toEqual(Array.from({ length: 32 }, (_, s) => s));
      expect(Array.from(decode(bits, 2, code))).toEqual(Array.from({ length: 32 }, (_, s) => s >> 3));
    }
  });

  it('gives −1 when any bit is missing', () => {
    expect(Array.from(decode([Int8Array.of(1, 1), Int8Array.of(0, -1)], 2, 'gray'))).toEqual([3, -1]);
  });

  it('turns one wrong bit at a border into a large error in binary, but at most one stripe in Gray code', () => {
    // A pixel on the border between stripes 7 and 8 that reads each bit from one side or the other.
    const n = 4;
    const worst = (code: 'binary' | 'gray') => {
      let max = 0;
      for (let mask = 0; mask < 16; mask++) {
        const w = Array.from({ length: n }, (_, i) => bitOf(codeWord(mask >> (n - 1 - i) & 1 ? 8 : 7, code), i, n));
        const s = decode(w.map((b) => Int8Array.of(b)), n, code)[0];
        max = Math.max(max, Math.min(Math.abs(s - 7), Math.abs(s - 8)));
      }
      return max;
    };
    expect(worst('binary')).toBe(7);
    expect(worst('gray')).toBe(0);
  });
});
