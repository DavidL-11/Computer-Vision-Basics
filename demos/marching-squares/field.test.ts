import { describe, expect, it } from 'vitest';
import { caseIndex, cellValues, isSaddle, isoContour } from '../../src/shared/marchingSquares';
import { random } from '../../src/shared/noise';
import { gridGeometry, integerGrid, presetFunction, sampleGrid } from './field';

describe('presetFunction', () => {
  it('is negative inside and positive outside', () => {
    const circle = presetFunction('circle')!;
    expect(circle(0.3, -0.2)).toBeLessThan(0);
    expect(circle(3.9, 2.9)).toBeGreaterThan(0);
    const ring = presetFunction('ring')!;
    expect(ring(0, 0)).toBeGreaterThan(0);
    expect(ring(2, 0)).toBeCloseTo(-0.7, 12);
  });
});

describe('gridGeometry', () => {
  it('spans the domain in x with square cells', () => {
    const g = gridGeometry(8);
    expect(g.h).toBe(1);
    expect(g.width).toBe(9);
    expect(g.height).toBe(7);
    expect(g.x0 + (g.width - 1) * g.h).toBe(4);
    expect(g.y0).toBe(-3);
  });
});

describe('sampleGrid', () => {
  it('stores node (i, j) at values[j·width + i]', () => {
    const g = sampleGrid((x, y) => x + 10 * y, 8);
    expect(g.values[2 * g.width + 3]).toBeCloseTo(g.x0 + 3 + 10 * (g.y0 + 2), 12);
  });

  it('gives a contour close to the true circle that gets closer on a finer grid', () => {
    const f = presetFunction('circle')!;
    const maxError = (cells: number) => {
      const g = sampleGrid(f, cells);
      let max = 0;
      for (const s of isoContour(g)) for (const [i, j] of s) max = Math.max(max, Math.abs(f(g.x0 + i * g.h, g.y0 + j * g.h)));
      return max;
    };
    expect(maxError(32)).toBeLessThan(maxError(8));
    expect(maxError(32)).toBeLessThan(0.01);
  });

  it('has saddle cells between the two circles on a coarse grid', () => {
    const g = sampleGrid(presetFunction('two circles')!, 8);
    let saddles = 0;
    for (let j = 0; j + 1 < g.height; j++)
      for (let i = 0; i + 1 < g.width; i++) if (isSaddle(caseIndex(cellValues(g, i, j)!))) saddles++;
    expect(saddles).toBeGreaterThan(0);
  });
});

describe('integerGrid', () => {
  it('draws nonzero integers in [−5, 5]', () => {
    const g = integerGrid(6, random(3));
    for (const v of g.values) {
      expect(Number.isInteger(v)).toBe(true);
      expect(v).not.toBe(0);
      expect(Math.abs(v)).toBeLessThanOrEqual(5);
    }
  });
});
