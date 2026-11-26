import { describe, expect, it } from 'vitest';
import { random } from '../../src/shared/noise';
import {
  type IcpOptions,
  type Vec2,
  applyPose,
  centroid,
  estimateNormals,
  icp,
  initialPose,
  makeScans,
  normalBin,
  procrustes,
  selectPoints,
} from './icp';

const DEFAULTS: IcpOptions = { sampling: 'all', samples: 40, matching: 'point-to-point', weightNormals: false, keep: 1, rejectBoundary: true, boundary: 2 };

function setup(shape: 'wave' | 'flat with bump', theta: number, t: Vec2, noise = 0, outliers = 0) {
  const scans = makeScans({ shape, count: 60, noise, outliers }, random(5));
  const start = initialPose(scans.Qtrue, theta, t);
  const Q = scans.Qtrue.map((q) => applyPose(start, q));
  return { ...scans, Q, normals: { P: estimateNormals(scans.P, 7), Q: estimateNormals(Q, 7) } };
}

describe('initialPose', () => {
  it('turns Q about its centroid and then shifts it', () => {
    const Q: Vec2[] = [
      [1, 1],
      [3, 1],
      [2, 4],
    ];
    const pose = initialPose(Q, 0.7, [0.5, -1]);
    const c = centroid(Q);
    const moved = applyPose(pose, c);
    expect(moved[0]).toBeCloseTo(c[0] + 0.5, 12);
    expect(moved[1]).toBeCloseTo(c[1] - 1, 12);
  });
});

describe('estimateNormals', () => {
  it('is perpendicular to the line the points lie on', () => {
    const pts = Array.from({ length: 10 }, (_, i): Vec2 => [i, 0.5 * i + 1]);
    for (const [nx, ny] of estimateNormals(pts, 5)) {
      expect(Math.hypot(nx, ny)).toBeCloseTo(1, 12);
      expect(nx * 1 + ny * 0.5).toBeCloseTo(0, 10);
    }
  });
});

describe('normalBin', () => {
  it('treats n and −n as the same direction', () => {
    expect(normalBin([0, 1])).toBe(normalBin([0, -1]));
    expect(normalBin([1, 1])).toBe(normalBin([-1, -1]));
    expect(normalBin([1, 0])).toBe(0);
  });
});

describe('procrustes', () => {
  it('recovers a known rotation and translation exactly', () => {
    const rand = random(2);
    const q = Array.from({ length: 12 }, (): Vec2 => [rand() * 4 - 2, rand() * 4 - 2]);
    const pose = { theta: 0.4, t: [1.5, -0.7] as Vec2 };
    const p = q.map((x) => applyPose(pose, x));
    const sol = procrustes(q, p, q.map(() => 1))!;
    expect(sol.pose.theta).toBeCloseTo(0.4, 10);
    expect(sol.pose.t[0]).toBeCloseTo(1.5, 10);
    expect(sol.pose.t[1]).toBeCloseTo(-0.7, 10);
  });

  it('never returns a reflection', () => {
    const q: Vec2[] = [
      [0, 0],
      [1, 0],
      [0, 1],
    ];
    const mirrored = q.map(([x, y]): Vec2 => [-x, y]);
    const { R } = procrustes(q, mirrored, [1, 1, 1])!;
    expect(R[0][0] * R[1][1] - R[0][1] * R[1][0]).toBeCloseTo(1, 12);
  });

  it('ignores pairs with zero weight', () => {
    const q: Vec2[] = [
      [0, 0],
      [1, 0],
      [0, 1],
    ];
    const p: Vec2[] = [
      [1, 1],
      [2, 1],
      [10, 10],
    ];
    const sol = procrustes(q, p, [1, 1, 0])!;
    expect(sol.pose.theta).toBeCloseTo(0, 12);
    expect(sol.pose.t[0]).toBeCloseTo(1, 12);
  });
});

describe('selectPoints', () => {
  it('picks more points on the bump with normal-space sampling than at random', () => {
    const s = setup('flat with bump', 0, [0, 0]);
    // Points whose normal is not vertical lie on the sides of the bump.
    const onBump = (idx: number[]) => idx.filter((i) => Math.abs(s.normals.Q[i][0]) > 0.3).length;
    let random10 = 0;
    let normal10 = 0;
    for (let seed = 1; seed <= 10; seed++) {
      random10 += onBump(selectPoints(s.normals.Q, 'random', 12, random(seed)));
      normal10 += onBump(selectPoints(s.normals.Q, 'normal space', 12, random(seed)));
    }
    expect(normal10).toBeGreaterThan(2 * random10);
  });
});

describe('icp', () => {
  it('aligns the overlapping scans from a rough start', () => {
    const s = setup('wave', 0.25, [0.6, -0.4]);
    const { steps } = icp(s, s.normals, DEFAULTS, 60, random(1));
    expect(steps[0].trueError).toBeGreaterThan(0.5);
    expect(steps[steps.length - 1].trueError).toBeLessThan(0.05);
  });

  it('decreases the paired distances in every step', () => {
    const s = setup('wave', 0.2, [0.5, 0.3], 0.03);
    const { steps } = icp(s, s.normals, DEFAULTS, 20, random(1));
    for (let k = 1; k < steps.length; k++) expect(steps[k].rmsPairs).toBeLessThanOrEqual(steps[k - 1].rmsPairs + 1e-9);
  });

  it('converges faster with point-to-plane distances', () => {
    const s = setup('wave', 0.2, [0.6, -0.3]);
    const firstBelow = (matching: 'point-to-point' | 'point-to-plane') =>
      icp(s, s.normals, { ...DEFAULTS, matching }, 80, random(1)).steps.findIndex((st) => st.trueError < 0.02);
    const tangent = firstBelow('point-to-plane');
    const point = firstBelow('point-to-point');
    expect(tangent).toBeGreaterThan(0);
    expect(point === -1 || tangent < point).toBe(true);
  });

  it('gets stuck in a wrong alignment from a bad start', () => {
    const s = setup('wave', 0.8 * Math.PI, [0, 0]);
    const { steps } = icp(s, s.normals, DEFAULTS, 80, random(1));
    expect(steps[steps.length - 1].trueError).toBeGreaterThan(0.3);
  });
});
