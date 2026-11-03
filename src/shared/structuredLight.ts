/**
 * A camera and a projector looking at a small scene, for the structured-light demos: the camera image of any
 * projected pattern, the light planes of the projector columns, and triangulation of a camera ray with a light plane.
 *
 * Conventions:
 *  - World frame: right-handed, Z up, in meters. Camera frame (OpenCV): x right, y down, z forward.
 *  - Pixel (u, v) covers [u, u + 1) × [v, v + 1). x′ = u − u₀ and y′ = v − v₀ are measured from the principal point
 *    (the image center), in pixels, so a point (x, y, z) in camera coordinates is seen at x′ = f x / z, y′ = f y / z.
 *  - The projector is an inverse pinhole camera at (b, 0, 0) in camera coordinates, a baseline b to the right of the
 *    camera, turned by the toe-in angle τ about the camera's y axis towards the camera's view:
 *    X_p = R_p (X_c − (b, 0, 0)ᵀ). Its pixels use the same conventions as the camera's.
 *  - Everything lit by one projector column u_p lies on a plane through the projector center, the light plane
 *    A x + B y + C z + D = 0 in camera coordinates, with (A, B, C) a unit normal.
 *  - Brightness: albedo · (ambient + pattern · cos θ), with θ between the surface normal and the direction to the
 *    projector, and no falloff with distance. Points the projector cannot reach (shadows, outside its image) only get
 *    the ambient light.
 */

import { type Pose, buildR } from './camera';
import { type Plane, createPlane } from './image';
import { type Mat3, type Vec3, DEG, add, dot, mulMat3Vec, normalize, scale, sub, transpose3 } from './linalg';

export type Surface = { name: string; albedo: number } & (
  | { kind: 'plane'; /** n · X = d */ n: Vec3; d: number }
  | { kind: 'sphere'; c: Vec3; r: number }
  | { kind: 'box'; min: Vec3; max: Vec3 }
);

/** Image size in pixels and focal length f in pixels; the principal point is the image center. */
export interface Device {
  width: number;
  height: number;
  f: number;
}

export interface Rig {
  camera: Device;
  /** Camera pose in the world, as in camera.ts. */
  pose: Pose;
  projector: Device;
  /** Baseline b in m. */
  baseline: number;
  /** Toe-in τ of the projector in degrees. */
  toe: number;
}

export interface LightPlane {
  A: number;
  B: number;
  C: number;
  D: number;
}

/** A table with a sphere and a box in front of a wall. */
export const TABLETOP: Surface[] = [
  { name: 'table', kind: 'plane', n: [0, 0, 1], d: 0, albedo: 0.8 },
  { name: 'wall', kind: 'plane', n: [0, -1, 0], d: -1.45, albedo: 0.7 },
  { name: 'sphere', kind: 'sphere', c: [-0.14, 1.08, 0.13], r: 0.13, albedo: 0.85 },
  { name: 'box', kind: 'box', min: [0.06, 0.92, 0], max: [0.3, 1.16, 0.2], albedo: 0.55 },
];

export const CAMERA_POSE: Pose = { C: [0, 0.15, 0.55], yaw: 0, pitch: -24, roll: 0 };

export function rigDefaults(): Rig {
  return {
    camera: { width: 256, height: 192, f: 250 },
    pose: { ...CAMERA_POSE, C: [...CAMERA_POSE.C] },
    projector: { width: 512, height: 384, f: 400 },
    baseline: 0.25,
    toe: 8,
  };
}

/** World → camera rotation R, and R_p (camera → projector). */
function rotations(rig: Rig): { R: Mat3; Rp: Mat3 } {
  const c = Math.cos(rig.toe * DEG), s = Math.sin(rig.toe * DEG);
  // Rows are the projector axes in camera coordinates: its optical axis (−sin τ, 0, cos τ) turns towards −x.
  return { R: buildR(rig.pose.yaw, rig.pose.pitch, rig.pose.roll), Rp: [c, 0, s, 0, 1, 0, -s, 0, c] };
}

export const cameraToWorld = (rig: Rig, Xc: Vec3): Vec3 => add(mulMat3Vec(transpose3(rotations(rig).R), Xc), rig.pose.C);
export const worldToCamera = (rig: Rig, Xw: Vec3): Vec3 => mulMat3Vec(rotations(rig).R, sub(Xw, rig.pose.C));
export const projectorCenter = (rig: Rig): Vec3 => cameraToWorld(rig, [rig.baseline, 0, 0]);

/** Projector pixel coordinates (u_p, v_p) and depth z_p of a point in camera coordinates. */
export function toProjector(rig: Rig, Xc: Vec3): [number, number, number] {
  const Xp = mulMat3Vec(rotations(rig).Rp, [Xc[0] - rig.baseline, Xc[1], Xc[2]]);
  const { width, height, f } = rig.projector;
  return [width / 2 + (f * Xp[0]) / Xp[2], height / 2 + (f * Xp[1]) / Xp[2], Xp[2]];
}

/** The point at depth z_p on the ray through projector pixel (u_p, v_p), in world coordinates. */
export function projectorPoint(rig: Rig, up: number, vp: number, zp: number): Vec3 {
  const { width, height, f } = rig.projector;
  const Xp: Vec3 = [((up - width / 2) / f) * zp, ((vp - height / 2) / f) * zp, zp];
  const Xc = mulMat3Vec(transpose3(rotations(rig).Rp), Xp);
  return cameraToWorld(rig, [Xc[0] + rig.baseline, Xc[1], Xc[2]]);
}

/**
 * The plane lit by projector column u_p, in camera coordinates. In projector coordinates it is
 * f_p x_p − (u_p − u₀ₚ) z_p = 0; its normal is turned into the camera frame with R_pᵀ, and D follows from the
 * projector center (b, 0, 0) lying on it.
 */
export function lightPlane(rig: Rig, up: number): LightPlane {
  const np = normalize([rig.projector.f, 0, -(up - rig.projector.width / 2)]);
  const [A, B, C] = mulMat3Vec(transpose3(rotations(rig).Rp), np);
  return { A, B, C, D: -A * rig.baseline };
}

/**
 * Intersects the camera ray through (x′, y′) with a light plane. On the ray, x = x′z/f and y = y′z/f, so
 * A x′z/f + B y′z/f + C z + D = 0 gives z = −D f / (A x′ + B y′ + C f). NaN if the ray is parallel to the plane.
 */
export function planeDepth(p: LightPlane, f: number, x: number, y: number): number {
  const den = p.A * x + p.B * y + p.C * f;
  return Math.abs(den) < 1e-9 ? NaN : (-p.D * f) / den;
}

/** The point on the camera ray through (x′, y′) at depth z, in camera coordinates. */
export const rayPoint = (f: number, x: number, y: number, z: number): Vec3 => [(x * z) / f, (y * z) / f, z];

interface Hit {
  t: number;
  n: Vec3;
  surface: number;
}

function intersect(s: Surface, o: Vec3, d: Vec3): { t: number; n: Vec3 } | null {
  if (s.kind === 'plane') {
    const den = dot(s.n, d);
    if (Math.abs(den) < 1e-12) return null;
    return { t: (s.d - dot(s.n, o)) / den, n: s.n };
  }
  if (s.kind === 'sphere') {
    const oc = sub(o, s.c);
    const a = dot(d, d), b = dot(oc, d), c = dot(oc, oc) - s.r * s.r;
    const disc = b * b - a * c;
    if (disc < 0) return null;
    const sq = Math.sqrt(disc);
    const t = (-b - sq) / a > 1e-9 ? (-b - sq) / a : (-b + sq) / a;
    return { t, n: scale(sub(add(o, scale(d, t)), s.c), 1 / s.r) };
  }
  // Box: the slab method, keeping the axis of the entry face for the normal.
  let t0 = -Infinity, t1 = Infinity, axis = 0, axisOut = 0;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-12) {
      if (o[i] < s.min[i] || o[i] > s.max[i]) return null;
      continue;
    }
    let a = (s.min[i] - o[i]) / d[i], b = (s.max[i] - o[i]) / d[i];
    if (a > b) [a, b] = [b, a];
    if (a > t0) (t0 = a), (axis = i);
    if (b < t1) (t1 = b), (axisOut = i);
  }
  if (t0 > t1) return null;
  const inside = t0 <= 1e-9;
  const t = inside ? t1 : t0;
  const i = inside ? axisOut : axis;
  const n: Vec3 = [0, 0, 0];
  n[i] = d[i] > 0 ? -1 : 1;
  return { t, n };
}

/** The nearest surface along o + t d with t in (tMin, tMax). */
function trace(scene: readonly Surface[], o: Vec3, d: Vec3, tMin = 1e-6, tMax = Infinity): Hit | null {
  let best: Hit | null = null;
  for (let surface = 0; surface < scene.length; surface++) {
    const h = intersect(scene[surface], o, d);
    if (h && h.t > tMin && h.t < tMax && (!best || h.t < best.t)) best = { t: h.t, n: h.n, surface };
  }
  return best;
}

/** Where the ray through projector pixel (u_p, v_p) first hits the scene, in world coordinates. */
export function projectorHit(rig: Rig, scene: readonly Surface[], up: number, vp: number): Vec3 | null {
  const P = projectorCenter(rig);
  const d = sub(projectorPoint(rig, up, vp, 1), P);
  const hit = trace(scene, P, d);
  return hit ? add(P, scale(d, hit.t)) : null;
}

/** Direction of the camera ray through image point (u, v) in world coordinates, scaled so that t equals z_c. */
export function cameraRay(rig: Rig, u: number, v: number): Vec3 {
  const { width, height, f } = rig.camera;
  return mulMat3Vec(transpose3(rotations(rig).R), [(u - width / 2) / f, (v - height / 2) / f, 1]);
}

export interface Sample {
  /** Depth z_c; Infinity where the ray hits nothing. */
  z: number;
  /** Index into the scene, −1 for none. */
  surface: number;
  /** Projector coordinates; NaN where the projector does not light the point. */
  up: number;
  vp: number;
  albedo: number;
  /** Albedo · cos θ towards the projector; 0 where it is not lit. */
  shade: number;
}

/** Returns sample(u, v) for one rig, with its rotations and the projector center computed once. */
function sampler(rig: Rig, scene: readonly Surface[]): (u: number, v: number) => Sample {
  const { R, Rp } = rotations(rig);
  const Rt = transpose3(R);
  const C = rig.pose.C;
  const P = projectorCenter(rig);
  const { width, height, f } = rig.camera;
  const pr = rig.projector;
  return (u, v) => {
    const d = mulMat3Vec(Rt, [(u - width / 2) / f, (v - height / 2) / f, 1]);
    const hit = trace(scene, C, d);
    if (!hit) return { z: Infinity, surface: -1, up: NaN, vp: NaN, albedo: 0, shade: 0 };
    const X = add(C, scale(d, hit.t));
    const albedo = scene[hit.surface].albedo;
    const dark = { z: hit.t, surface: hit.surface, up: NaN, vp: NaN, albedo, shade: 0 };
    const n = dot(hit.n, d) > 0 ? scale(hit.n, -1) : hit.n;
    const toP = sub(P, X);
    const cos = dot(n, normalize(toP));
    if (cos <= 0) return dark;
    const Xc = mulMat3Vec(R, sub(X, C));
    const Xp = mulMat3Vec(Rp, [Xc[0] - rig.baseline, Xc[1], Xc[2]]);
    const up = pr.width / 2 + (pr.f * Xp[0]) / Xp[2];
    const vp = pr.height / 2 + (pr.f * Xp[1]) / Xp[2];
    if (Xp[2] <= 0 || up < 0 || up >= pr.width || vp < 0 || vp >= pr.height) return dark;
    if (trace(scene, X, toP, 1e-6, 1 - 1e-6)) return dark;
    return { z: hit.t, surface: hit.surface, up, vp, albedo, shade: albedo * cos };
  };
}

/** What the camera sees through image point (u, v): the surface, its depth, and how the projector lights it. */
export const sample = (rig: Rig, scene: readonly Surface[], u: number, v: number): Sample => sampler(rig, scene)(u, v);

/** The camera's view of the scene, with ss × ss samples per pixel, from which images of any pattern follow. */
export interface Capture {
  width: number;
  height: number;
  ss: number;
  /** Per sample, row by row of samples. */
  up: Float32Array;
  vp: Float32Array;
  albedo: Float32Array;
  shade: Float32Array;
  /** Per pixel, at its center. */
  depth: Float32Array;
  column: Float32Array;
  surface: Int8Array;
}

export function capture(rig: Rig, scene: readonly Surface[], ss = 2): Capture {
  const { width: w, height: h } = rig.camera;
  const n = w * h * ss * ss;
  const out: Capture = {
    width: w,
    height: h,
    ss,
    up: new Float32Array(n),
    vp: new Float32Array(n),
    albedo: new Float32Array(n),
    shade: new Float32Array(n),
    depth: new Float32Array(w * h),
    column: new Float32Array(w * h),
    surface: new Int8Array(w * h),
  };
  const sample = sampler(rig, scene);
  const W = w * ss;
  for (let j = 0; j < h * ss; j++)
    for (let i = 0; i < W; i++) {
      const s = sample((i + 0.5) / ss, (j + 0.5) / ss);
      const k = j * W + i;
      out.up[k] = s.up;
      out.vp[k] = s.vp;
      out.albedo[k] = s.albedo;
      out.shade[k] = s.shade;
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const s = sample(x + 0.5, y + 0.5);
      out.depth[y * w + x] = s.z;
      out.column[y * w + x] = s.up;
      out.surface[y * w + x] = s.surface;
    }
  return out;
}

/**
 * The camera image while the projector shows `pattern(u_p, v_p)` (brightness in [0, 1]), averaged over the samples
 * of each pixel and clipped to [0, 1].
 */
export function render(cap: Capture, pattern: (up: number, vp: number) => number, ambient: number): Plane {
  const { width: w, height: h, ss } = cap;
  const out = createPlane(w, h);
  const W = w * ss;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let j = 0; j < ss; j++)
        for (let i = 0; i < ss; i++) {
          const k = (y * ss + j) * W + x * ss + i;
          sum += cap.albedo[k] * ambient;
          if (cap.shade[k] > 0) sum += cap.shade[k] * pattern(cap.up[k], cap.vp[k]);
        }
      out.data[y * w + x] = Math.min(1, sum / (ss * ss));
    }
  return out;
}
