import { describe, expect, it } from 'vitest';
import { createPlane } from '../../src/shared/image';
import { TABLETOP, capture, render, rigDefaults } from '../../src/shared/structuredLight';
import { assignInOrder, findPeaks, framesNeeded, laser, profileColumns, profilesInFrame, reconstructFrame } from './profile';

describe('sweep plan', () => {
  it('spreads the profiles evenly over the columns', () => {
    expect(profileColumns(5, 100, 200)).toEqual([100, 125, 150, 175, 200]);
  });

  it('lights every profile exactly once over N/K frames', () => {
    for (const K of [1, 4, 12, 48]) {
      const seen = Array.from({ length: framesNeeded(48, K) }, (_, j) => profilesInFrame(48, K, j)).flat();
      expect(seen.sort((a, b) => a - b)).toEqual(Array.from({ length: 48 }, (_, i) => i));
    }
  });
});

describe('peaks', () => {
  it('finds the exact center of a sampled parabola', () => {
    // Pixel x holds the value at its center x + 0.5.
    const row = Array.from({ length: 12 }, (_, x) => 1 - (x + 0.5 - 6.3) ** 2 / 10);
    const [p] = findPeaks(row, 0.5);
    expect(p.u).toBeCloseTo(6.3, 12);
  });

  it('finds the center of a sampled Gaussian to a small fraction of a pixel', () => {
    const row = Array.from({ length: 20 }, (_, x) => Math.exp(-0.5 * ((x + 0.5 - 9.8) / 1.2) ** 2));
    expect(findPeaks(row, 0.1)[0].u).toBeCloseTo(9.8, 1);
  });

  it('ignores maxima below the threshold', () => {
    expect(findPeaks([0, 0.05, 0, 0.6, 0], 0.1).map((p) => p.u)).toEqual([3.5]);
  });

  it('pairs peaks and profiles left to right, keeping the strongest peaks', () => {
    const peaks = [
      { u: 30, value: 0.9 },
      { u: 10, value: 0.8 },
      { u: 20, value: 0.1 },
    ];
    expect(assignInOrder(peaks, [3, 7]).map((a) => [a.peak.u, a.profile])).toEqual([
      [10, 3],
      [30, 7],
    ]);
    // One stripe missing: the right one is taken for the left profile.
    expect(assignInOrder([{ u: 30, value: 0.9 }], [3, 7]).map((a) => a.profile)).toEqual([3]);
  });

  it('adds up overlapping laser stripes and clips at 1', () => {
    const l = laser([100, 110], 2);
    expect(l(100)).toBeCloseTo(1, 6);
    expect(l(105)).toBeCloseTo(2 * Math.exp(-0.5 * 2.5 ** 2), 9);
    expect(l(200)).toBe(0);
  });
});

describe('reconstruction', () => {
  const rig = rigDefaults();
  const cap = capture(rig, TABLETOP, 2);
  const columns = profileColumns(48, 60, 440);
  const off = render(cap, () => 0, 0.3);

  function frame(profiles: number[]) {
    const on = render(cap, laser(profiles.map((p) => columns[p]), 1), 0.3);
    const signal = { ...on, data: on.data.map((v, i) => v - off.data[i]) };
    return reconstructFrame(signal, rig, columns, profiles, 0.08);
  }
  const wrong = (points: ReturnType<typeof frame>) =>
    points.filter((p) => !(Math.abs(p.z - cap.depth[p.v * rig.camera.width + Math.floor(p.u)]) < 0.02)).length;

  it('measures the depth of a single stripe to within a few millimeters', () => {
    const points = frame([20]);
    expect(points.length).toBeGreaterThan(150);
    const errors = points.map((p) => Math.abs(p.z - cap.depth[p.v * rig.camera.width + Math.floor(p.u)])).sort((a, b) => a - b);
    expect(errors[Math.floor(errors.length / 2)]).toBeLessThan(0.003);
  });

  it('mixes up stripes when all of them are projected at once', () => {
    const single = Array.from({ length: 48 }, (_, j) => frame([j])).flat();
    const all = frame(Array.from({ length: 48 }, (_, j) => j));
    expect(wrong(single) / single.length).toBeLessThan(0.01);
    expect(wrong(all) / all.length).toBeGreaterThan(0.1);
  });

  it('returns no points for an image without a stripe', () => {
    expect(reconstructFrame(createPlane(rig.camera.width, rig.camera.height), rig, columns, [0], 0.08)).toEqual([]);
  });
});
