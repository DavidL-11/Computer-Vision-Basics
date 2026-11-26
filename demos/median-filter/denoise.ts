/**
 * Noise models and two denoising filters: the (linear) mean and the (non-linear) median of a size × size window.
 * Both copy the edge pixels outward at the border.
 */

import { boxKernel1D, correlateSeparable, pixelAt } from '../../src/shared/filter';
import { type Plane, createPlane } from '../../src/shared/image';
import { gaussianNoise, random } from '../../src/shared/noise';

export type Noise = 'salt-pepper' | 'gaussian';

export { gaussianNoise };

/** Each pixel is replaced with probability `density` by black or white (half each). */
export function saltAndPepper(p: Plane, density: number, seed: number): Plane {
  const rand = random(seed);
  return { ...p, data: p.data.map((v) => (rand() < density ? (rand() < 0.5 ? 0 : 1) : v)) };
}

export function meanFilter(p: Plane, size: number): Plane {
  const box = boxKernel1D(size);
  return correlateSeparable(p, box, box, 'clamp');
}

/** The size × size window around (x, y), row by row. */
export function neighborhood(p: Plane, x: number, y: number, size: number): number[] {
  const r = (size - 1) / 2;
  const values: number[] = [];
  for (let v = -r; v <= r; v++) for (let u = -r; u <= r; u++) values.push(pixelAt(p, x + u, y + v, 'clamp'));
  return values;
}

/** Middle value after sorting; the window has an odd number of pixels. */
export const median = (values: number[]) => [...values].sort((a, b) => a - b)[(values.length - 1) / 2];

export function medianFilter(p: Plane, size: number): Plane {
  const r = (size - 1) / 2;
  const out = createPlane(p.width, p.height);
  const values = new Float32Array(size * size);
  for (let y = 0; y < p.height; y++)
    for (let x = 0; x < p.width; x++) {
      let n = 0;
      for (let v = -r; v <= r; v++) for (let u = -r; u <= r; u++) values[n++] = pixelAt(p, x + u, y + v, 'clamp');
      // Typed arrays sort numerically.
      out.data[y * p.width + x] = values.sort()[(values.length - 1) / 2];
    }
  return out;
}
