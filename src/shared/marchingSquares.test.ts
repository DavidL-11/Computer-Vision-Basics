import { describe, expect, it } from 'vitest';
import { caseIndex, cellEdges, edgeFraction, edgePoint, isoContour } from './marchingSquares';

describe('caseIndex', () => {
  it('sets bit k for each corner below the iso-value', () => {
    expect(caseIndex([1, 1, 1, 1])).toBe(0);
    expect(caseIndex([-1, 1, 1, 1])).toBe(1);
    expect(caseIndex([1, 1, -1, -1])).toBe(12);
    expect(caseIndex([2, 3, 4, 5], 3.5)).toBe(3);
  });
});

describe('edgeFraction', () => {
  it('interpolates linearly between the two values', () => {
    expect(edgeFraction(5, -1)).toBeCloseTo(5 / 6, 12);
    expect(edgeFraction(-1, 3)).toBeCloseTo(0.25, 12);
    expect(edgeFraction(2, 4, 3)).toBeCloseTo(0.5, 12);
  });
});

describe('cellEdges', () => {
  it('gives one segment for every non-saddle case with a crossing', () => {
    for (let code = 1; code < 15; code++) {
      if (code === 5 || code === 10) continue;
      const f = [0, 1, 2, 3].map((k) => ((code >> k) & 1 ? -1 : 1));
      const edges = cellEdges(f);
      expect(edges).toHaveLength(1);
      // Both edges of the segment are crossed: their end corners differ in sign.
      for (const k of edges[0]) expect(Math.sign(f[k])).not.toBe(Math.sign(f[(k + 1) % 4]));
    }
  });

  it('resolves a saddle with the value at the cell center', () => {
    // Corners 0 and 2 inside. Center mean −0.5 is inside: join them, i.e. cut off corners 1 and 3.
    expect(cellEdges([-3, 1, -3, 1])).toEqual([
      [0, 1],
      [2, 3],
    ]);
    // Center mean +0.5 is outside: the inside corners are separated.
    expect(cellEdges([-1, 2, -1, 2])).toEqual([
      [3, 0],
      [1, 2],
    ]);
    expect(cellEdges([-3, 1, -3, 1], 0, 'separate')).toEqual([
      [3, 0],
      [1, 2],
    ]);
    expect(cellEdges([-1, 2, -1, 2], 0, 'join')).toHaveLength(2);
  });
});

describe('edgePoint', () => {
  it('puts the crossing where the linear interpolant is zero', () => {
    const f = [-1, 3, 3, 3];
    const [x, y] = edgePoint(f, 0);
    expect(x).toBeCloseTo(0.25, 12);
    expect(y).toBe(0);
    expect(edgePoint(f, 0, 0, 'midpoint')).toEqual([0.5, 0]);
  });
});

describe('isoContour', () => {
  it('approximates a circle, the zero set of |x| − r', () => {
    const n = 41;
    const r = 12.3;
    const values = Array.from({ length: n * n }, (_, k) => Math.hypot((k % n) - 20, Math.floor(k / n) - 20) - r);
    const segments = isoContour({ width: n, height: n, values });
    expect(segments.length).toBeGreaterThan(50);
    for (const s of segments) for (const [x, y] of s) expect(Math.abs(Math.hypot(x - 20, y - 20) - r)).toBeLessThan(0.05);
    // Closed curve: every end point is shared by exactly two segments.
    const key = ([x, y]: number[]) => `${x.toFixed(9)},${y.toFixed(9)}`;
    const count = new Map<string, number>();
    for (const s of segments) for (const p of s) count.set(key(p), (count.get(key(p)) ?? 0) + 1);
    for (const c of count.values()) expect(c).toBe(2);
  });

  it('skips cells with unknown values', () => {
    const values = [-1, 1, NaN, -1, 1, 1];
    expect(isoContour({ width: 3, height: 2, values })).toHaveLength(1);
  });
});
