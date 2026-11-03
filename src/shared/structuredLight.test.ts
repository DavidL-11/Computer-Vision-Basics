import { describe, expect, it } from 'vitest';
import { add, scale } from './linalg';
import {
  TABLETOP,
  cameraRay,
  cameraToWorld,
  capture,
  lightPlane,
  projectorHit,
  projectorPoint,
  planeDepth,
  rayPoint,
  render,
  rigDefaults,
  sample,
  toProjector,
  worldToCamera,
} from './structuredLight';

describe('rig geometry', () => {
  const rig = rigDefaults();

  it('converts between world and camera coordinates', () => {
    const X: [number, number, number] = [0.2, 1.1, 0.3];
    const back = cameraToWorld(rig, worldToCamera(rig, X));
    back.forEach((v, i) => expect(v).toBeCloseTo(X[i], 12));
  });

  it('scales camera rays so that t is the depth z_c', () => {
    const d = cameraRay(rig, 40.5, 150.5);
    const Xc = worldToCamera(rig, add(rig.pose.C, scale(d, 0.8)));
    expect(Xc[2]).toBeCloseTo(0.8, 12);
    expect((rig.camera.f * Xc[0]) / Xc[2] + rig.camera.width / 2).toBeCloseTo(40.5, 9);
  });

  it('puts the projector center and every point of column u_p on its light plane', () => {
    const up = 137.25;
    const p = lightPlane(rig, up);
    expect(Math.hypot(p.A, p.B, p.C)).toBeCloseTo(1, 12);
    expect(p.A * rig.baseline + p.D).toBeCloseTo(0, 12);
    for (const Xc of [
      [0.1, -0.2, 0.9],
      [-0.3, 0.25, 1.4],
    ] as const) {
      // Move the point along x until it lies in column u_p, then check the plane equation.
      let x = Xc[0];
      for (let k = 0; k < 60; k++) {
        const [u] = toProjector(rig, [x, Xc[1], Xc[2]]);
        x -= (u - up) / 1000;
      }
      expect(toProjector(rig, [x, Xc[1], Xc[2]])[0]).toBeCloseTo(up, 6);
      expect(p.A * x + p.B * Xc[1] + p.C * Xc[2] + p.D).toBeCloseTo(0, 6);
    }
  });

  it('recovers depth by intersecting the camera ray with the light plane', () => {
    const { f, width, height } = rig.camera;
    for (const [u, v] of [
      [100.5, 120.5],
      [180.5, 60.5],
      [60.5, 170.5],
    ]) {
      const s = sample(rig, TABLETOP, u, v);
      expect(Number.isNaN(s.up)).toBe(false);
      const x = u - width / 2, y = v - height / 2;
      const z = planeDepth(lightPlane(rig, s.up), f, x, y);
      expect(z).toBeCloseTo(s.z, 9);
      const Xc = rayPoint(f, x, y, z);
      expect(toProjector(rig, Xc)[0]).toBeCloseTo(s.up, 6);
    }
  });

  it('maps projector rays back to the same projector pixel', () => {
    const X = projectorPoint(rig, 300.5, 100.25, 1.2);
    const [up, vp, zp] = toProjector(rig, worldToCamera(rig, X));
    expect(up).toBeCloseTo(300.5, 9);
    expect(vp).toBeCloseTo(100.25, 9);
    expect(zp).toBeCloseTo(1.2, 9);
  });

  it('finds where a projector ray hits the scene, lying on the light plane of its column', () => {
    const X = projectorHit(rig, TABLETOP, 250, 300)!;
    const Xc = worldToCamera(rig, X);
    const p = lightPlane(rig, 250);
    expect(p.A * Xc[0] + p.B * Xc[1] + p.C * Xc[2] + p.D).toBeCloseTo(0, 9);
    // Projector pixel (250, 300) looks down onto the table.
    expect(X[2]).toBeCloseTo(0, 9);
  });

  it('is NaN for a ray parallel to the plane', () => {
    expect(planeDepth({ A: 1, B: 0, C: 0, D: -1 }, 100, 0, 0)).toBeNaN();
  });
});

describe('scene', () => {
  const rig = rigDefaults();

  it('sees the box in front of the wall', () => {
    const toBox = worldToCamera(rig, [0.18, 0.92, 0.1]);
    const u = rig.camera.width / 2 + (rig.camera.f * toBox[0]) / toBox[2];
    const v = rig.camera.height / 2 + (rig.camera.f * toBox[1]) / toBox[2];
    const s = sample(rig, TABLETOP, u, v);
    expect(TABLETOP[s.surface].name).toBe('box');
    expect(s.z).toBeCloseTo(toBox[2], 6);
  });

  it('leaves points in the shadow of the sphere unlit', () => {
    // The projector is to the right, so the sphere casts its shadow to the left on the table.
    const s = sample(rig, TABLETOP, 0, 0);
    const shadowed = Array.from({ length: 40 }, (_, i) => sample(rig, TABLETOP, 20 + i * 2.5, 128)).filter(
      (s) => TABLETOP[s.surface]?.name === 'table' && Number.isNaN(s.up),
    );
    expect(s.surface).toBeGreaterThanOrEqual(0);
    expect(shadowed.length).toBeGreaterThan(0);
    shadowed.forEach((s) => expect(s.shade).toBe(0));
  });

  it('renders albedo · (ambient + pattern · cos θ)', () => {
    const small = { ...rig, camera: { width: 32, height: 24, f: 31.25 } };
    const cap = capture(small, TABLETOP, 2);
    const dark = render(cap, () => 0, 0.2);
    const lit = render(cap, () => 1, 0.2);
    for (let i = 0; i < dark.data.length; i++) {
      expect(lit.data[i]).toBeGreaterThanOrEqual(dark.data[i] - 1e-7);
      expect(dark.data[i]).toBeLessThanOrEqual(0.2);
    }
    const i = 12 * 32 + 16;
    let albedo = 0, shade = 0;
    for (let j = 0; j < 2; j++)
      for (let k = 0; k < 2; k++) {
        albedo += cap.albedo[(24 + j) * 64 + 32 + k] / 4;
        shade += cap.shade[(24 + j) * 64 + 32 + k] / 4;
      }
    expect(dark.data[i]).toBeCloseTo(0.2 * albedo, 6);
    expect(lit.data[i]).toBeCloseTo(0.2 * albedo + shade, 6);
  });
});
