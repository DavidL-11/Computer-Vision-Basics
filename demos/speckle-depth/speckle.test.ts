import { describe, expect, it } from 'vitest';
import { createPlane } from '../../src/shared/image';
import { random } from '../../src/shared/noise';
import { bestShift, costsAt, depthFromShift, dotPattern, shiftCosts, shiftFromDepth, shiftMap } from './speckle';

describe('shift and depth', () => {
  it('has no shift on the reference plane, positive shifts in front of it', () => {
    expect(shiftFromDepth(1.2, 250, 0.1, 1.2)).toBeCloseTo(0, 12);
    expect(shiftFromDepth(0.8, 250, 0.1, 1.2)).toBeGreaterThan(0);
    expect(shiftFromDepth(2, 250, 0.1, 1.2)).toBeLessThan(0);
  });

  it('inverts depth to shift', () => {
    for (const z of [0.6, 1, 1.7]) expect(depthFromShift(shiftFromDepth(z, 250, 0.08, 1.1), 250, 0.08, 1.1)).toBeCloseTo(z, 12);
  });

  it('draws dots with the given density', () => {
    const p = dotPattern(100, 100, 0.25, 3);
    let on = 0;
    for (let v = 0; v < 100; v++) for (let u = 0; u < 100; u++) on += p(u + 0.5, v + 0.5);
    expect(on / 10000).toBeCloseTo(0.25, 1);
    expect(p(10.2, 20.7)).toBe(p(10.9, 20.1));
  });
});

describe('matching', () => {
  const W = 64, H = 24;
  const rand = random(5);
  const ref = createPlane(W, H);
  ref.data.forEach((_, i) => (ref.data[i] = rand()));
  /** The reference moved by s, with gain and bias: I(x, y) = 0.5 · ref(x − s, y) + 0.2. */
  function shifted(s: (x: number) => number) {
    const I = createPlane(W, H);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) I.data[y * W + x] = 0.5 * ref.data[y * W + Math.min(W - 1, Math.max(0, x - s(x)))] + 0.2;
    return I;
  }

  it('finds integer shifts of both signs, independent of gain and bias', () => {
    const I = shifted((x) => (x < 32 ? 3 : -4));
    const s = shiftMap(shiftCosts(I, ref, -6, 6, 3), 0.5);
    for (let y = 4; y < H - 4; y++) {
      expect(s[y * W + 12]).toBeCloseTo(3, 1);
      expect(s[y * W + 50]).toBeCloseTo(-4, 1);
    }
  });

  it('costs 0 for the true shift and Infinity outside the reference', () => {
    const c = shiftCosts(shifted(() => 2), ref, -3, 3, 2);
    const at = costsAt(c, 30, 10);
    // Not exactly 0: a small constant keeps the NCC of flat windows finite.
    expect(at[2 + 3]).toBeCloseTo(0, 3);
    expect(Math.min(...at)).toBe(at[2 + 3]);
    expect(costsAt(c, 1, 10)[3 + 3]).toBe(Infinity);
  });

  it('refines the minimum with a parabola and rejects weak matches', () => {
    const costs = [-1, 0, 1, 2].map((s) => 0.1 + (s - 0.3) ** 2);
    expect(bestShift(costs, -1, 0)).toBeCloseTo(0.3, 12);
    expect(bestShift([0.9, 0.8, 0.95], 0, 0.5)).toBeNaN();
  });
});
