import { describe, expect, it } from 'vitest';
import { random } from '../../src/shared/noise';
import {
  CLASSES,
  CORNERS,
  EDGES,
  ROTATIONS,
  SYMMETRIES,
  TABLE,
  type V3,
  caseIndex,
  classes,
  classify,
  complement,
  edgeVertex,
  faceSegments,
  popcount,
} from './cubes';

const mid = (e: number): V3 => {
  const [a, b] = EDGES[e].map((k) => CORNERS[k]);
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
};
function normal([a, b, c]: number[]): V3 {
  const [p, q, r] = [mid(a), mid(b), mid(c)];
  const u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
  const v = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
  return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
}

describe('caseIndex', () => {
  it('sets bit k for each corner with f < 0', () => {
    expect(caseIndex([-1, 1, 1, 1, 1, 1, 1, 1])).toBe(1);
    expect(caseIndex([1, 1, 1, 1, 1, 1, 1, -5])).toBe(128);
  });
});

describe('symmetry', () => {
  it('has 24 rotations and 48 symmetries', () => {
    expect(ROTATIONS).toHaveLength(24);
    expect(SYMMETRIES).toHaveLength(48);
  });

  it('reduces the 256 configurations to 15 classes with rotations and complement', () => {
    expect(CLASSES).toHaveLength(15);
    expect(CLASSES.reduce((n, c) => n + c.members.length, 0)).toBe(256);
    for (const c of CLASSES) expect(popcount(c.representative)).toBeLessThanOrEqual(4);
  });

  it('gives the known class counts for the other groups', () => {
    expect(classes(ROTATIONS, false)).toHaveLength(23);
    expect(classes(SYMMETRIES, false)).toHaveLength(22);
    expect(classes(SYMMETRIES, true)).toHaveLength(14);
  });

  it('tells whether a code is a rotated or a complemented representative', () => {
    expect(classify(1)).toEqual({ index: 1, representative: 1, complemented: false });
    expect(classify(128).complemented).toBe(false);
    expect(classify(complement(1)).complemented).toBe(true);
  });
});

describe('TABLE', () => {
  it('has no triangles when all corners agree', () => {
    expect(TABLE[0]).toHaveLength(0);
    expect(TABLE[255]).toHaveLength(0);
  });

  it('cuts off a single corner with one triangle facing away from it', () => {
    expect(TABLE[1]).toHaveLength(1);
    expect(new Set(TABLE[1][0])).toEqual(new Set([0, 3, 8]));
    const n = normal(TABLE[1][0]);
    expect(n[0] + n[1] + n[2]).toBeGreaterThan(0);
    // With corner 0 the only outside corner, the triangle faces corner 0.
    const m = normal(TABLE[254][0]);
    expect(m[0] + m[1] + m[2]).toBeLessThan(0);
  });

  it('uses only crossed edges, each in a closed loop', () => {
    for (let code = 0; code < 256; code++) {
      const used = new Set(TABLE[code].flat());
      for (const e of used) {
        const [a, b] = EDGES[e];
        expect(((code >> a) & 1) !== ((code >> b) & 1)).toBe(true);
      }
      // Every crossed edge is on exactly two face segments.
      const count = new Map<number, number>();
      for (const s of faceSegments(code)) for (const e of s) count.set(e, (count.get(e) ?? 0) + 1);
      for (const c of count.values()) expect(c).toBe(2);
    }
  });

  it('gives a closed, consistently oriented surface on a grid of random cubes', () => {
    const n = 6;
    const rand = random(7);
    const node = (i: number, j: number, k: number) => (i * n + j) * n + k;
    // The outer layer is outside, so the surface must close.
    const f = Array.from({ length: n ** 3 }, (_, idx) => {
      const [i, j, k] = [Math.floor(idx / (n * n)), Math.floor(idx / n) % n, idx % n];
      const border = [i, j, k].some((v) => v === 0 || v === n - 1);
      return border || rand() < 0.5 ? 1 : -1;
    });
    const directed = new Map<string, number>();
    for (let i = 0; i + 1 < n; i++)
      for (let j = 0; j + 1 < n; j++)
        for (let k = 0; k + 1 < n; k++) {
          const ids = CORNERS.map(([x, y, z]) => node(i + x, j + y, k + z));
          const code = caseIndex(ids.map((id) => f[id]));
          // A vertex is named by the global grid edge it lies on.
          const vertex = (e: number) => EDGES[e].map((c) => ids[c]).sort((a, b) => a - b).join('-');
          for (const tri of TABLE[code]) {
            const v = tri.map(vertex);
            for (let s = 0; s < 3; s++) {
              const key = `${v[s]}>${v[(s + 1) % 3]}`;
              directed.set(key, (directed.get(key) ?? 0) + 1);
            }
          }
        }
    expect(directed.size).toBeGreaterThan(100);
    for (const [key, c] of directed) {
      expect(c).toBe(1);
      const [a, b] = key.split('>');
      expect(directed.get(`${b}>${a}`)).toBe(1);
    }
  });
});

describe('edgeVertex', () => {
  it('interpolates linearly, as for the values 5 and −1', () => {
    const f = [5, -1, 1, 1, 1, 1, 1, 1];
    const { t, p } = edgeVertex(f, 0);
    expect(t).toBeCloseTo(5 / 6, 12);
    expect(p[0]).toBeCloseTo(5 / 6, 12);
    expect(edgeVertex(f, 0, false).t).toBe(0.5);
  });
});
