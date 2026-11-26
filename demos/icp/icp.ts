/**
 * Iterative closest points (ICP) for two 2D scans of the same curve that overlap only partly.
 *
 * Conventions:
 *  - P is the fixed scan (target), Q the scan that moves (source). A pose (θ, t) maps a point q to R(θ) q + t, and ICP
 *    looks for the pose that minimizes Σᵢ wᵢ ‖pᵢ − (R qᵢ + t)‖² over the current pairs (pᵢ, qᵢ).
 *  - Normals are unit vectors without a meaningful sign (a line fitted to neighbors has two normals); every use
 *    below is independent of the sign.
 *  - P is ordered along the curve, so its boundary is its first and last few points.
 *  - In 2D the tangent "plane" of a point is its tangent line.
 */

import { type Matrix, solve } from '../../src/shared/matrix';
import { svd } from '../../src/shared/svd';

export type Vec2 = [number, number];
export type Shape = 'wave' | 'flat with bump';
export type Sampling = 'all' | 'random' | 'normal space';
export type Matching = 'point-to-point' | 'point-to-plane';

export interface Pose {
  theta: number;
  t: Vec2;
}

export const IDENTITY: Pose = { theta: 0, t: [0, 0] };

export function applyPose({ theta, t }: Pose, [x, y]: Vec2): Vec2 {
  const [c, s] = [Math.cos(theta), Math.sin(theta)];
  return [c * x - s * y + t[0], s * x + c * y + t[1]];
}

export function rotate(theta: number, [x, y]: Vec2): Vec2 {
  const [c, s] = [Math.cos(theta), Math.sin(theta)];
  return [c * x - s * y, s * x + c * y];
}

const sub = (a: Vec2, b: Vec2): Vec2 => [a[0] - b[0], a[1] - b[1]];
const dot = (a: Vec2, b: Vec2) => a[0] * b[0] + a[1] * b[1];
const dist2 = (a: Vec2, b: Vec2) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;

/* Scans */

/** The curve both scans see, for s ∈ [0, 1], spanning x ∈ [−5, 5]. */
export function curve(shape: Shape, s: number): Vec2 {
  const x = -5 + 10 * s;
  if (shape === 'wave') return [x, 0.9 * Math.sin(0.9 * x) + 0.35 * Math.sin(2.1 * x + 1)];
  // A flat profile with one small bump: only the bump pins down the shift along the line.
  return [x, 0.45 * Math.exp(-(((x - 0.6) / 0.35) ** 2))];
}

/** A standard normal sample (Box–Muller). */
function gauss(rand: () => number): number {
  return Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
}

export interface ScanOptions {
  shape: Shape;
  /** Points per scan. */
  count: number;
  /** Standard deviation of the measurement noise. */
  noise: number;
  /** Extra points in Q that are not on the curve. */
  outliers: number;
}

export interface Scans {
  P: Vec2[];
  /** Q in its true position, aligned with P. */
  Qtrue: Vec2[];
  /** Which points of Q are outliers. */
  outlier: boolean[];
}

/** P covers s ∈ [0, 0.7] and Q covers s ∈ [0.3, 1] of the curve, so the two overlap on 40% of it. */
export function makeScans(opts: ScanOptions, rand: () => number): Scans {
  const scan = (s0: number, s1: number) =>
    Array.from({ length: opts.count }, (_, i): Vec2 => {
      const [x, y] = curve(opts.shape, s0 + ((s1 - s0) * (i + 0.5 * rand())) / opts.count);
      return [x + opts.noise * gauss(rand), y + opts.noise * gauss(rand)];
    });
  const P = scan(0, 0.7);
  const Qtrue = scan(0.3, 1);
  const outlier = Qtrue.map(() => false);
  for (let i = 0; i < opts.outliers; i++) {
    const [x, y] = curve(opts.shape, 0.3 + 0.7 * rand());
    Qtrue.push([x + 0.6 * gauss(rand), y + (rand() < 0.5 ? -1 : 1) * (0.8 + 1.2 * rand())]);
    outlier.push(true);
  }
  return { P, Qtrue, outlier };
}

export function centroid(points: readonly Vec2[]): Vec2 {
  const n = points.length;
  return [points.reduce((s, p) => s + p[0], 0) / n, points.reduce((s, p) => s + p[1], 0) / n];
}

/** The starting position of Q: rotated by θ about its centroid and shifted by t. */
export function initialPose(Qtrue: readonly Vec2[], theta: number, t: Vec2): Pose {
  const c = centroid(Qtrue);
  const rc = rotate(theta, c);
  return { theta, t: [c[0] - rc[0] + t[0], c[1] - rc[1] + t[1]] };
}

/* Normals */

/** Indices of the k nearest points to x, nearest first (brute force; a kD-tree does this faster). */
export function kNearest(points: readonly Vec2[], x: Vec2, k: number): number[] {
  return points
    .map((p, i) => [dist2(p, x), i] as const)
    .sort((a, b) => a[0] - b[0])
    .slice(0, k)
    .map(([, i]) => i);
}

/**
 * The normal at each point from a line fitted to its k nearest neighbors (total least squares): the right singular
 * vector of the smallest singular value of the centered neighbor coordinates.
 */
export function estimateNormals(points: readonly Vec2[], k: number): Vec2[] {
  return points.map((x) => {
    const nb = kNearest(points, x, k).map((i) => points[i]);
    const c = centroid(nb);
    const A: Matrix = nb.map((p) => sub(p, c));
    const { V } = svd(A);
    const n: Vec2 = [V[0][1], V[1][1]];
    const len = Math.hypot(n[0], n[1]) || 1;
    return [n[0] / len, n[1] / len];
  });
}

/* One ICP iteration */

/** A shuffled copy (Fisher–Yates). */
function shuffle<T>(items: T[], rand: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const NORMAL_BINS = 8;

/** The bin of a normal direction in [0°, 180°), since n and −n are the same normal. */
export function normalBin([x, y]: Vec2, bins = NORMAL_BINS): number {
  const angle = ((Math.atan2(y, x) % Math.PI) + Math.PI) % Math.PI;
  return Math.min(bins - 1, Math.floor((angle / Math.PI) * bins));
}

/**
 * Indices of the points of Q used in this iteration. 'random' draws them uniformly; 'normal space' sorts the points
 * into bins by normal direction and takes one from each non-empty bin in turn, so that rare directions (the sides of
 * a small bump) are as well represented as common ones.
 */
export function selectPoints(normals: readonly Vec2[], sampling: Sampling, count: number, rand: () => number): number[] {
  const all = normals.map((_, i) => i);
  if (sampling === 'all' || count >= all.length) return all;
  if (sampling === 'random') return shuffle(all, rand).slice(0, count).sort((a, b) => a - b);
  const bins: number[][] = Array.from({ length: NORMAL_BINS }, () => []);
  for (const i of shuffle(all, rand)) bins[normalBin(normals[i])].push(i);
  const out: number[] = [];
  for (let round = 0; out.length < count; round++)
    for (const bin of bins) if (round < bin.length && out.length < count) out.push(bin[round]);
  return out.sort((a, b) => a - b);
}

export interface Pair {
  /** Index into Q. */
  q: number;
  /** Index of the closest point in P. */
  p: number;
  /** Q's point at the current pose. */
  x: Vec2;
  /** The closest point, or for point-to-plane the closest point on that point's tangent line. */
  target: Vec2;
  /** Distance from x to the closest point of P. */
  distance: number;
  weight: number;
  rejected: '' | 'distance' | 'boundary';
}

export interface IcpOptions {
  sampling: Sampling;
  samples: number;
  matching: Matching;
  /** Weight pairs by how well their normals agree, |n_p · R n_q|. */
  weightNormals: boolean;
  /** Fraction of the pairs kept, the closest ones. */
  keep: number;
  rejectBoundary: boolean;
  /** Points at each end of P that count as its boundary. */
  boundary: number;
}

export function findPairs(
  P: readonly Vec2[],
  Pn: readonly Vec2[],
  Q: readonly Vec2[],
  Qn: readonly Vec2[],
  pose: Pose,
  selected: readonly number[],
  opts: IcpOptions,
): Pair[] {
  const pairs = selected.map((qi): Pair => {
    const x = applyPose(pose, Q[qi]);
    let best = 0;
    let bestD = Infinity;
    P.forEach((p, j) => {
      const d = dist2(p, x);
      if (d < bestD) [best, bestD] = [j, d];
    });
    const p = P[best];
    const n = Pn[best];
    // The foot of x on the tangent line through p: x − ((x − p)·n) n.
    const along = dot(sub(x, p), n);
    const target: Vec2 = opts.matching === 'point-to-point' ? p : [x[0] - along * n[0], x[1] - along * n[1]];
    const weight = opts.weightNormals ? Math.abs(dot(n, rotate(pose.theta, Qn[qi]))) : 1;
    const onBoundary = best < opts.boundary || best >= P.length - opts.boundary;
    return { q: qi, p: best, x, target, distance: Math.sqrt(bestD), weight, rejected: opts.rejectBoundary && onBoundary ? 'boundary' : '' };
  });
  // Keep the closest fraction of the remaining pairs.
  const remaining = pairs.filter((pr) => !pr.rejected).sort((a, b) => a.distance - b.distance);
  const kept = Math.max(2, Math.round(opts.keep * remaining.length));
  remaining.slice(kept).forEach((pr) => (pr.rejected = 'distance'));
  return pairs;
}

export interface Procrustes {
  kind: 'procrustes';
  /** Weighted centroids of the Q points and of their targets. */
  qMean: Vec2;
  pMean: Vec2;
  /** H = Σ wᵢ (qᵢ − q̄)(pᵢ − p̄)ᵀ. */
  H: Matrix;
  R: Matrix;
  pose: Pose;
}

/**
 * The rigid motion minimizing Σ wᵢ ‖pᵢ − (R qᵢ + t)‖² (orthogonal Procrustes): with H = U Σ Vᵀ,
 * R = V diag(1, det(V Uᵀ)) Uᵀ, which excludes reflections, and t = p̄ − R q̄. Null for fewer than two pairs.
 */
export function procrustes(q: readonly Vec2[], p: readonly Vec2[], w: readonly number[]): Procrustes | null {
  const W = w.reduce((s, v) => s + v, 0);
  if (q.length < 2 || W <= 0) return null;
  const mean = (pts: readonly Vec2[]): Vec2 => [pts.reduce((s, v, i) => s + w[i] * v[0], 0) / W, pts.reduce((s, v, i) => s + w[i] * v[1], 0) / W];
  const [qMean, pMean] = [mean(q), mean(p)];
  const H: Matrix = [
    [0, 0],
    [0, 0],
  ];
  q.forEach((qi, i) => {
    const a = sub(qi, qMean);
    const b = sub(p[i], pMean);
    for (let r = 0; r < 2; r++) for (let c = 0; c < 2; c++) H[r][c] += w[i] * a[r] * b[c];
  });
  const { U, V } = svd(H);
  const det2 = (M: Matrix) => M[0][0] * M[1][1] - M[0][1] * M[1][0];
  const d = det2(V) * det2(U) < 0 ? -1 : 1;
  // R = V diag(1, d) Uᵀ.
  const R: Matrix = [0, 1].map((r) => [0, 1].map((c) => V[r][0] * U[c][0] + d * V[r][1] * U[c][1]));
  const theta = Math.atan2(R[1][0], R[0][0]);
  const rq = rotate(theta, qMean);
  return { kind: 'procrustes', qMean, pMean, H, R, pose: { theta, t: [pMean[0] - rq[0], pMean[1] - rq[1]] } };
}

export interface PointToPlane {
  kind: 'plane';
  /** Normal equations of the linearized problem in (δθ, δtx, δty). */
  AtA: Matrix;
  Atb: number[];
  delta: [number, number, number];
  pose: Pose;
}

/**
 * Point-to-plane: minimizes Σ wᵢ ((x′ᵢ − pᵢ)·nᵢ)², the distances to the tangent lines, so that sliding along the curve
 * costs nothing. There is no closed form; for a small extra motion x′ = R(δθ) x + δt ≈ x + δθ (−y, x) + δt the
 * residual is linear, (x − p)·n + δθ (x n_y − y n_x) + δt·n, and the 3 × 3 normal equations give the update. It is
 * applied to the current pose: θ′ = θ + δθ, t′ = R(δθ) t + δt.
 */
export function pointToPlane(x: readonly Vec2[], p: readonly Vec2[], n: readonly Vec2[], w: readonly number[], pose: Pose): PointToPlane | null {
  const AtA: Matrix = [0, 1, 2].map(() => [0, 0, 0]);
  const Atb = [0, 0, 0];
  x.forEach((xi, i) => {
    const a = [xi[0] * n[i][1] - xi[1] * n[i][0], n[i][0], n[i][1]];
    const b = dot(sub(p[i], xi), n[i]);
    for (let r = 0; r < 3; r++) {
      Atb[r] += w[i] * a[r] * b;
      for (let c = 0; c < 3; c++) AtA[r][c] += w[i] * a[r] * a[c];
    }
  });
  const d = x.length >= 3 ? solve(AtA, Atb) : null;
  if (!d) return null;
  const delta: [number, number, number] = [d[0], d[1], d[2]];
  const rt = rotate(d[0], pose.t);
  return { kind: 'plane', AtA, Atb, delta, pose: { theta: pose.theta + d[0], t: [rt[0] + d[1], rt[1] + d[2]] } };
}

/* The whole iteration */

export interface Step {
  pose: Pose;
  pairs: Pair[];
  /** The solution from this step's pairs, i.e. the next pose; null when there were too few pairs. */
  solution: Procrustes | PointToPlane | null;
  /** RMS distance of the accepted pairs to their targets at this pose. */
  rmsPairs: number;
  /** RMS distance of Q's curve points from their true positions. */
  trueError: number;
}

export type Outcome = 'converged' | 'max-iterations' | 'too few pairs';

export function trueError(pose: Pose, Q: readonly Vec2[], Qtrue: readonly Vec2[], outlier: readonly boolean[]): number {
  let s = 0;
  let n = 0;
  Q.forEach((q, i) => {
    if (outlier[i]) return;
    s += dist2(applyPose(pose, q), Qtrue[i]);
    n++;
  });
  return Math.sqrt(s / n);
}

/**
 * Runs ICP from the identity pose on Q (the scan in its starting position). Each step selects points, pairs them,
 * weights and rejects pairs, and solves for the next pose of Q: point-to-point with Procrustes on the original points
 * of Q and their partners, point-to-plane with one linearized step. Stops when the pose changes by less than `epsilon`.
 */
export function icp(
  scans: { P: Vec2[]; Q: Vec2[]; Qtrue: Vec2[]; outlier: boolean[] },
  normals: { P: Vec2[]; Q: Vec2[] },
  opts: IcpOptions,
  maxIterations: number,
  seed: () => number,
  epsilon = 1e-9,
): { steps: Step[]; outcome: Outcome } {
  const { P, Q, Qtrue, outlier } = scans;
  const steps: Step[] = [];
  let pose = IDENTITY;
  for (let k = 0; ; k++) {
    const selected = selectPoints(normals.Q, opts.sampling, opts.samples, seed);
    const pairs = findPairs(P, normals.P, Q, normals.Q, pose, selected, opts);
    const used = pairs.filter((pr) => !pr.rejected);
    const weights = used.map((pr) => pr.weight);
    const solution =
      opts.matching === 'point-to-point'
        ? procrustes(
            used.map((pr) => Q[pr.q]),
            used.map((pr) => pr.target),
            weights,
          )
        : pointToPlane(
            used.map((pr) => pr.x),
            used.map((pr) => P[pr.p]),
            used.map((pr) => normals.P[pr.p]),
            weights,
            pose,
          );
    const rmsPairs = Math.sqrt(used.reduce((s, pr) => s + dist2(pr.x, pr.target), 0) / Math.max(1, used.length));
    steps.push({ pose, pairs, solution, rmsPairs, trueError: trueError(pose, Q, Qtrue, outlier) });
    if (!solution) return { steps, outcome: 'too few pairs' };
    const next = solution.pose;
    const change = Math.abs(next.theta - pose.theta) + Math.hypot(next.t[0] - pose.t[0], next.t[1] - pose.t[1]);
    if (change < epsilon) return { steps, outcome: 'converged' };
    if (k >= maxIterations) return { steps, outcome: 'max-iterations' };
    pose = next;
  }
}
