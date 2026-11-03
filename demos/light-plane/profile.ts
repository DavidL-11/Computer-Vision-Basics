/**
 * Light-plane triangulation: find the laser stripes in every camera row, decide which light plane each one belongs
 * to, and intersect its camera ray with that plane.
 *
 * Conventions:
 *  - Images are Planes with x right, y down; pixel (x, y) covers [x, x + 1) × [y, y + 1), so a peak found at
 *    subpixel position u lies at x′ = u − u₀, as in structuredLight.ts.
 *  - A sweep has N profiles at evenly spaced projector columns. With K stripes per frame, frame j lights profiles
 *    j, j + N/K, j + 2N/K, …, so N/K frames cover all of them. K must divide N.
 *  - Stripes are identified by their order in the row: the projector is to the right of the camera, and on a
 *    surface without occlusions the stripes appear in the image in the same left-to-right order as in the projector.
 */

import type { Plane } from '../../src/shared/image';
import { type Rig, lightPlane, planeDepth } from '../../src/shared/structuredLight';

export const profileColumns = (N: number, uMin: number, uMax: number): number[] =>
  Array.from({ length: N }, (_, i) => (N === 1 ? (uMin + uMax) / 2 : uMin + ((uMax - uMin) * i) / (N - 1)));

export const framesNeeded = (N: number, K: number) => N / K;

/** The profiles lit in frame j, left to right. */
export const profilesInFrame = (N: number, K: number, j: number): number[] =>
  Array.from({ length: K }, (_, m) => j + (m * N) / K);

/** Brightness of a laser projecting Gaussian stripes of standard deviation σ (in projector pixels) at `columns`. */
export function laser(columns: readonly number[], sigma: number): (up: number) => number {
  return (up) => {
    let s = 0;
    for (const c of columns) {
      const t = (up - c) / sigma;
      if (Math.abs(t) < 4) s += Math.exp(-0.5 * t * t);
    }
    return Math.min(1, s);
  };
}

export interface Peak {
  /** Subpixel position in image coordinates. */
  u: number;
  value: number;
}

/**
 * Local maxima of a row at or above the threshold, refined to subpixel position with a parabola through the
 * maximum and its two neighbors: δ = (a − b) / (2 (a − 2c + b)) for values a, c, b.
 */
export function findPeaks(row: ArrayLike<number>, threshold: number): Peak[] {
  const out: Peak[] = [];
  for (let x = 1; x < row.length - 1; x++) {
    const a = row[x - 1], c = row[x], b = row[x + 1];
    if (c < threshold || c <= a || c < b) continue;
    const den = a - 2 * c + b;
    const delta = den < 0 ? (a - b) / (2 * den) : 0;
    out.push({ u: x + 0.5 + delta, value: c });
  }
  return out;
}

/**
 * Pairs the peaks of a row with the lit profiles in left-to-right order. With more peaks than profiles (noise),
 * the strongest ones are kept. A missing stripe shifts every pair to its right by one profile.
 */
export function assignInOrder(peaks: readonly Peak[], profiles: readonly number[]): { peak: Peak; profile: number }[] {
  const kept = peaks.length > profiles.length ? [...peaks].sort((p, q) => q.value - p.value).slice(0, profiles.length) : [...peaks];
  kept.sort((p, q) => p.u - q.u);
  return kept.map((peak, k) => ({ peak, profile: profiles[k] }));
}

export interface ProfilePoint {
  /** Image position: subpixel u, row v (the pixel center v + 0.5 is used for y′). */
  u: number;
  v: number;
  profile: number;
  /** Depth from the light plane of the assigned profile; NaN if the ray does not meet it in front of the camera. */
  z: number;
}

/**
 * All points of one frame: `signal` is the laser's contribution to the image (lit minus unlit), `columns` the
 * projector column of every profile and `profiles` the ones lit in this frame, left to right.
 */
export function reconstructFrame(signal: Plane, rig: Rig, columns: readonly number[], profiles: readonly number[], threshold: number): ProfilePoint[] {
  const { width: w, height: h, f } = rig.camera;
  const planes = new Map(profiles.map((p) => [p, lightPlane(rig, columns[p])]));
  const out: ProfilePoint[] = [];
  for (let v = 0; v < h; v++) {
    const row = signal.data.subarray(v * w, (v + 1) * w);
    for (const { peak, profile } of assignInOrder(findPeaks(row, threshold), profiles)) {
      const z = planeDepth(planes.get(profile)!, f, peak.u - w / 2, v + 0.5 - h / 2);
      out.push({ u: peak.u, v, profile, z: z > 0 ? z : NaN });
    }
  }
  return out;
}
