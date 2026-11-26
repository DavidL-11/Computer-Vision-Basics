/**
 * Implicit functions f(x, y) for the marching squares demo and their samples on a uniform grid.
 *
 * Conventions: f < 0 inside the shape, f > 0 outside. The domain is x ∈ [−4, 4], y ∈ [−3, 3] (y up). Grid node (i, j)
 * lies at (x0 + i·h, y0 + j·h), stored row-major as in marchingSquares.ts.
 */

import type { ScalarGrid } from '../../src/shared/marchingSquares';

export type Preset = 'circle' | 'two circles' | 'ring' | 'integers';
export type Fn = (x: number, y: number) => number;

export const DOMAIN = { x: [-4, 4], y: [-3, 3] } as const;

const circle = (cx: number, cy: number, r: number): Fn => (x, y) => Math.hypot(x - cx, y - cy) - r;

/** The function of a preset; 'integers' has none, its grid values are drawn at random. */
export function presetFunction(preset: Preset): Fn | null {
  switch (preset) {
    case 'circle':
      return circle(0.3, -0.2, 2.1);
    case 'two circles': {
      const a = circle(-1.2, -1, 1.75);
      const b = circle(1.7, 1.6, 1.1);
      // The union of two shapes is the minimum of their functions.
      return (x, y) => Math.min(a(x, y), b(x, y));
    }
    case 'ring':
      return (x, y) => Math.abs(Math.hypot(x, y) - 2) - 0.7;
    case 'integers':
      return null;
  }
}

export interface SampledGrid extends ScalarGrid {
  values: Float64Array;
  x0: number;
  y0: number;
  h: number;
}

/** `cells` cells across x; as many square cells in y as fit into the domain, centered. */
export function gridGeometry(cells: number): { width: number; height: number; x0: number; y0: number; h: number } {
  const h = (DOMAIN.x[1] - DOMAIN.x[0]) / cells;
  const rows = Math.max(1, Math.round((DOMAIN.y[1] - DOMAIN.y[0]) / h));
  return { width: cells + 1, height: rows + 1, x0: DOMAIN.x[0], y0: -(rows * h) / 2, h };
}

export function sampleGrid(f: Fn, cells: number): SampledGrid {
  const g = gridGeometry(cells);
  const values = new Float64Array(g.width * g.height);
  for (let j = 0; j < g.height; j++) for (let i = 0; i < g.width; i++) values[j * g.width + i] = f(g.x0 + i * g.h, g.y0 + j * g.h);
  return { ...g, values };
}

/** Integers in [−5, 5], none of them 0, so that every node is clearly inside or outside. */
export function integerGrid(cells: number, rand: () => number): SampledGrid {
  const g = gridGeometry(cells);
  const values = Float64Array.from({ length: g.width * g.height }, () => {
    const v = Math.floor(rand() * 10) - 5;
    return v >= 0 ? v + 1 : v;
  });
  return { ...g, values };
}
