/**
 * Iso-lines f(x, y) = c of a function sampled on a uniform grid, one cell at a time (marching squares).
 *
 * Conventions:
 *  - The grid has `width` × `height` nodes; node (i, j) is `values[j * width + i]` and lies at (i, j) in grid units.
 *    Callers map grid units to their own coordinates.
 *  - A corner is inside when f < c, as for an implicit function that is negative inside.
 *  - The corners of cell (i, j) are numbered 0: (i, j), 1: (i + 1, j), 2: (i + 1, j + 1), 3: (i, j + 1), and edge k
 *    runs from corner k to corner k + 1 (mod 4). The case index has bit k set when corner k is inside.
 *  - A NaN value marks an unknown node; cells touching one are skipped.
 */

export type Point2 = [number, number];
export type Segment = [Point2, Point2];

/** How the two diagonal corners of an ambiguous (saddle) cell are connected. */
export type SaddleRule = 'center' | 'separate' | 'join';
export type Placement = 'linear' | 'midpoint';

export interface ScalarGrid {
  width: number;
  height: number;
  values: ArrayLike<number>;
}

export interface ContourOptions {
  iso?: number;
  saddle?: SaddleRule;
  placement?: Placement;
}

export const CORNERS: readonly Point2[] = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];

export function caseIndex(f: readonly number[], iso = 0): number {
  return f.reduce((code, v, k) => code | (v < iso ? 1 << k : 0), 0);
}

/** Cases 5 and 10: the two inside corners are diagonal, and the corner values alone do not say how to connect them. */
export const isSaddle = (code: number) => code === 5 || code === 10;

/**
 * Where f = c on the segment from fa to fb, as a fraction of the way from a to b, assuming f is linear in between:
 * t = (c − fa) / (fb − fa).
 */
export function edgeFraction(fa: number, fb: number, iso = 0): number {
  return (iso - fa) / (fb - fa);
}

/**
 * The segments of one cell as pairs of edges. Each segment cuts off one corner: the corner between edges k − 1 and k
 * is corner k. Two crossed edges give one segment; four crossed edges (a saddle) give two, either around the two
 * inside corners ('separate') or around the two outside corners ('join', which connects the inside corners through
 * the cell). 'center' decides with the mean of the four corner values, the value of the bilinear interpolant at the
 * cell center: if the center is inside, the inside corners are joined.
 */
export function cellEdges(f: readonly number[], iso = 0, saddle: SaddleRule = 'center'): [number, number][] {
  const code = caseIndex(f, iso);
  if (code === 0 || code === 15) return [];
  if (isSaddle(code)) {
    const center = (f[0] + f[1] + f[2] + f[3]) / 4;
    const join = saddle === 'join' || (saddle === 'center' && center < iso);
    // Cut off the corners that are inside (separate) or outside (join).
    const cut = [0, 1, 2, 3].filter((k) => ((code >> k) & 1) === (join ? 0 : 1));
    return cut.map((k) => [(k + 3) % 4, k]);
  }
  const crossed = [0, 1, 2, 3].filter((k) => ((code >> k) & 1) !== ((code >> ((k + 1) % 4)) & 1));
  return [[crossed[0], crossed[1]]];
}

/** The point on edge k of the unit cell, in cell coordinates. */
export function edgePoint(f: readonly number[], k: number, iso = 0, placement: Placement = 'linear'): Point2 {
  const t = placement === 'midpoint' ? 0.5 : edgeFraction(f[k], f[(k + 1) % 4], iso);
  const [a, b] = [CORNERS[k], CORNERS[(k + 1) % 4]];
  return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
}

/** Corner values of cell (i, j) in the order 0..3, or null if one of them is unknown. */
export function cellValues(grid: ScalarGrid, i: number, j: number): number[] | null {
  const { width, values } = grid;
  const f = [values[j * width + i], values[j * width + i + 1], values[(j + 1) * width + i + 1], values[(j + 1) * width + i]];
  return f.some(Number.isNaN) ? null : f;
}

/** All segments of the iso-line, in grid units. */
export function isoContour(grid: ScalarGrid, options: ContourOptions = {}): Segment[] {
  const { iso = 0, saddle = 'center', placement = 'linear' } = options;
  const out: Segment[] = [];
  for (let j = 0; j + 1 < grid.height; j++) {
    for (let i = 0; i + 1 < grid.width; i++) {
      const f = cellValues(grid, i, j);
      if (!f) continue;
      for (const [a, b] of cellEdges(f, iso, saddle)) {
        const [pa, pb] = [edgePoint(f, a, iso, placement), edgePoint(f, b, iso, placement)];
        out.push([
          [i + pa[0], j + pa[1]],
          [i + pb[0], j + pb[1]],
        ]);
      }
    }
  }
  return out;
}
