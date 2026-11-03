/**
 * Binary and Gray code stripe patterns: n patterns split the projector image into 2ⁿ vertical stripes, and the
 * sequence of bright and dark values a camera pixel sees over the n frames tells which stripe lit it.
 *
 * Conventions:
 *  - Stripe s ∈ [0, 2ⁿ) covers projector columns [s, s + 1) · W_p / 2ⁿ, left to right.
 *  - Pattern i = 0 … n − 1 shows bit i of the stripe's code word, counted from the most significant bit: pattern 0 is
 *    the coarsest (left half dark, right half bright for the binary code), pattern n − 1 the finest.
 *  - The Gray code of s is g = s ⊕ (s >> 1); neighboring stripes differ in exactly one bit.
 *  - Bits are read by comparing each image with a threshold: either a fixed value or, per pixel, the mean of an image
 *    with the projector fully on (white) and one with it off (black). Pixels where white − black is below a minimum
 *    contrast are not lit by the projector (shadow) and get no stripe, −1.
 */

import type { Plane } from '../../src/shared/image';

export type Code = 'binary' | 'gray';

export const toGray = (s: number) => s ^ (s >> 1);

/** Inverse of toGray: b₀ = g₀ and bᵢ = bᵢ₋₁ ⊕ gᵢ from the most significant bit down. */
export function fromGray(g: number): number {
  let s = g;
  for (let shift = g >> 1; shift; shift >>= 1) s ^= shift;
  return s;
}

export const codeWord = (s: number, code: Code) => (code === 'gray' ? toGray(s) : s);
export const decodeWord = (w: number, code: Code) => (code === 'gray' ? fromGray(w) : w);

/** Bit i of an n-bit word, counted from the most significant bit. */
export const bitOf = (w: number, i: number, n: number) => (w >> (n - 1 - i)) & 1;

export function stripeOf(up: number, projectorWidth: number, n: number): number {
  return Math.min((1 << n) - 1, Math.max(0, Math.floor((up / projectorWidth) * (1 << n))));
}

/** Brightness of pattern i at projector column u_p. */
export function pattern(i: number, n: number, code: Code, projectorWidth: number): (up: number) => number {
  return (up) => bitOf(codeWord(stripeOf(up, projectorWidth, n), code), i, n);
}

export interface Threshold {
  mode: 'fixed' | 'adaptive';
  /** For mode 'fixed'. */
  value: number;
  minContrast: number;
}

/** The bit a pixel reads from one pattern image: 1, 0, or −1 if the projector does not reach it. */
export function readBits(image: Plane, white: Plane, black: Plane, t: Threshold): Int8Array {
  return Int8Array.from(image.data, (v, i) => {
    if (white.data[i] - black.data[i] < t.minContrast) return -1;
    const threshold = t.mode === 'fixed' ? t.value : (white.data[i] + black.data[i]) / 2;
    return v > threshold ? 1 : 0;
  });
}

/**
 * The stripe of every pixel from the bits of the first k patterns: with k < n only the region of the first k bits
 * is known, one of 2ᵏ. Converting a Gray code prefix only needs the prefix itself, since bᵢ depends on g₀ … gᵢ only.
 */
export function decode(bits: readonly Int8Array[], k: number, code: Code): Int32Array {
  const out = new Int32Array(bits[0].length);
  for (let p = 0; p < out.length; p++) {
    let w = 0;
    for (let i = 0; i < k && w >= 0; i++) w = bits[i][p] < 0 ? -1 : (w << 1) | bits[i][p];
    out[p] = w < 0 ? -1 : decodeWord(w, code);
  }
  return out;
}
