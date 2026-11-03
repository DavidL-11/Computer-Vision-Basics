/**
 * Depth from a projected random dot pattern: compare the camera image of the scene with a reference image of the
 * same pattern on a plane at a known depth z₀, and turn the horizontal shift of each window into depth.
 *
 * Conventions:
 *  - The projector is a baseline b to the right of the camera with a parallel optical axis (no toe-in), so the dots
 *    only move along image rows, as in a rectified stereo pair.
 *  - Shift s: scene pixel x shows the dots that the reference image shows at x − s. A point at depth z gives
 *    s = f b (1/z − 1/z₀): positive in front of the reference plane, negative behind it.
 *  - Costs are 1 − NCC over a (2r + 1)² window, clipped to the image, between 0 (identical up to gain and bias)
 *    and 2; Infinity where x − s falls outside the reference image.
 */

import type { Plane } from '../../src/shared/image';
import { random } from '../../src/shared/noise';
import { boxMean } from '../../src/shared/stereo';

/** NCC of windows with (almost) no contrast is undefined; this keeps it finite. */
const VAR_EPS = 1e-6;

/** Random dots on the projector pixel grid: each pixel is on with probability `density`. */
export function dotPattern(width: number, height: number, density: number, seed: number): (up: number, vp: number) => number {
  const rand = random(seed);
  const dots = Uint8Array.from({ length: width * height }, () => (rand() < density ? 1 : 0));
  return (up, vp) => dots[Math.floor(vp) * width + Math.floor(up)];
}

export const shiftFromDepth = (z: number, f: number, b: number, z0: number) => f * b * (1 / z - 1 / z0);
export const depthFromShift = (s: number, f: number, b: number, z0: number) => 1 / (1 / z0 + s / (f * b));

/** cost[(s − sMin) · n + y · width + x] for the integer shifts s = sMin … sMax. */
export interface ShiftCosts {
  width: number;
  height: number;
  sMin: number;
  sMax: number;
  cost: Float32Array;
}

export function shiftCosts(I: Plane, ref: Plane, sMin: number, sMax: number, r: number): ShiftCosts {
  const { width: w, height: h } = I;
  const n = w * h;
  const cost = new Float32Array((sMax - sMin + 1) * n);
  const meanI = boxMean(I.data, w, h, r);
  const varI = boxMean(I.data.map((v) => v * v), w, h, r).map((v, i) => v - meanI[i] ** 2);
  const R = new Float64Array(n), tmp = new Float64Array(n);
  for (let s = sMin; s <= sMax; s++) {
    // The reference moved by s: R(x, y) = ref(x − s, y), clamped at the image border.
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) R[y * w + x] = ref.data[y * w + Math.min(w - 1, Math.max(0, x - s))];
    const meanR = boxMean(R, w, h, r);
    for (let i = 0; i < n; i++) tmp[i] = R[i] * R[i];
    const sqR = boxMean(tmp, w, h, r);
    for (let i = 0; i < n; i++) tmp[i] = I.data[i] * R[i];
    const IR = boxMean(tmp, w, h, r);
    const slice = cost.subarray((s - sMin) * n, (s - sMin + 1) * n);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (x - s < 0 || x - s >= w) {
          slice[i] = Infinity;
          continue;
        }
        const cov = IR[i] - meanI[i] * meanR[i];
        slice[i] = 1 - cov / Math.sqrt((varI[i] + VAR_EPS) * (sqR[i] - meanR[i] ** 2 + VAR_EPS));
      }
  }
  return { width: w, height: h, sMin, sMax, cost };
}

/** The costs of pixel (x, y) for s = sMin … sMax. */
export function costsAt(c: ShiftCosts, x: number, y: number): Float32Array {
  const n = c.width * c.height;
  return Float32Array.from({ length: c.sMax - c.sMin + 1 }, (_, k) => c.cost[k * n + y * c.width + x]);
}

/**
 * The shift with the lowest cost, refined with a parabola through it and its neighbors:
 * δ = (c₋ − c₊) / (2 (c₋ − 2c₀ + c₊)). NaN where even the best window has an NCC below `minNcc`.
 */
export function bestShift(costs: ArrayLike<number>, sMin: number, minNcc: number): number {
  let k = -1;
  for (let i = 0; i < costs.length; i++) if (costs[i] < (k < 0 ? Infinity : costs[k])) k = i;
  if (k < 0 || 1 - costs[k] < minNcc) return NaN;
  let delta = 0;
  if (k > 0 && k < costs.length - 1 && Number.isFinite(costs[k - 1]) && Number.isFinite(costs[k + 1])) {
    const a = costs[k - 1], c = costs[k], b = costs[k + 1];
    const den = a - 2 * c + b;
    if (den > 0) delta = (a - b) / (2 * den);
  }
  return sMin + k + delta;
}

export function shiftMap(c: ShiftCosts, minNcc: number): Float32Array {
  const out = new Float32Array(c.width * c.height);
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) out[y * c.width + x] = bestShift(costsAt(c, x, y), c.sMin, minNcc);
  return out;
}
