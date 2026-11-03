import { Controls } from '../../src/shared/controls';
import { type Plane, type RGB, type RGBImage, createImage, planeToImage } from '../../src/shared/image';
import { normalize, sub } from '../../src/shared/linalg';
import { gaussianNoise } from '../../src/shared/noise';
import { initPage } from '../../src/shared/page';
import { PixelView, type ViewTransform, perFrame } from '../../src/shared/pixelView';
import { Plot, ticks } from '../../src/shared/plot';
import { type Capture, type Rig, type Surface, TABLETOP, cameraToWorld, capture, render, rigDefaults } from '../../src/shared/structuredLight';
import { eq, fmt } from '../../src/shared/tex';
import { cssColor, onThemeChange } from '../../src/shared/theme';
import { type ShiftCosts, bestShift, costsAt, depthFromShift, dotPattern, shiftCosts, shiftFromDepth, shiftMap } from './speckle';
import '../../src/shared/styles/demo.css';

initPage({ title: 'Speckle pattern depth', chapterId: 'structured-light' });

const PROJECTOR = { width: 320, height: 240, f: 250 };
/** The search covers this depth range, in m. */
const SEARCH = { near: 0.6, far: 1.6 };
/** Depth range of the gray scale, in m. */
const Z_NEAR = 0.7, Z_FAR = 1.45;
/** A depth counts as wrong when it is off by more than this, in m. */
const TOLERANCE = 0.02;

const defaults = () => ({
  baseline: 0.1,
  density: 0.3,
  ambient: 0.3,
  noise: 0.02,
  z0: 1,
  r: 4,
  minNcc: 0.3,
  select: { x: 186, y: 112 },
});
const state = defaults();

const ui = new Controls();
const toolbar = ui.toolbar();
toolbar.addBinding(state, 'baseline', { label: 'baseline b (m)', min: 0.03, max: 0.25, step: 0.005 });
toolbar.addResetButton(() => {
  Object.assign(state, defaults());
  ui.refresh();
  schedule();
});
const cam = ui.panel('camera-view');
cam.addBinding(state, 'density', { label: 'dot density', min: 0.02, max: 0.6, step: 0.01 });
cam.addBinding(state, 'ambient', { label: 'ambient light', min: 0, max: 1.5, step: 0.05 });
cam.addBinding(state, 'noise', { label: 'noise σₙ', min: 0, max: 0.1, step: 0.005 });
ui.panel('reference-view').addBinding(state, 'z0', { label: 'reference depth z₀ (m)', min: 0.7, max: 1.5, step: 0.01 });
const depth = ui.panel('depth-view');
depth.addBinding(state, 'r', { label: 'window radius r', min: 1, max: 10, step: 1 });
depth.addBinding(state, 'minNcc', { label: 'minimum NCC', min: 0, max: 0.9, step: 0.05 });

/** Recomputes a value only when its key changes. */
function cached<T>(compute: () => T): (key: string) => T {
  let last: { key: string; value: T } | null = null;
  return (key) => {
    if (last?.key !== key) last = { key, value: compute() };
    return last.value;
  };
}

const rig = (): Rig => ({ ...rigDefaults(), projector: PROJECTOR, baseline: state.baseline, toe: 0 });

/** The reference scene: one plane at depth z₀ in front of the camera, parallel to the image plane. */
function referencePlane(r: Rig, z0: number): Surface[] {
  const C = r.pose.C;
  const n = normalize(sub(cameraToWorld(r, [0, 0, 1]), C));
  const P = cameraToWorld(r, [0, 0, z0]);
  return [{ name: 'reference', kind: 'plane', n, d: n[0] * P[0] + n[1] * P[1] + n[2] * P[2], albedo: 0.8 }];
}

const sceneKey = () => String(state.baseline);
const getScene = cached((): Capture => capture(rig(), TABLETOP));
const refKey = () => [state.baseline, state.z0].join();
const getRef = cached((): Capture => capture(rig(), referencePlane(rig(), state.z0)));
const imagesKey = () => [refKey(), state.density, state.ambient, state.noise].join();
const getImages = cached((): { I: Plane; R: Plane } => {
  const dots = dotPattern(PROJECTOR.width, PROJECTOR.height, state.density, 7);
  const I = render(getScene(sceneKey()), dots, state.ambient);
  const R = render(getRef(refKey()), dots, state.ambient);
  return state.noise > 0 ? { I: gaussianNoise(I, state.noise, 1), R: gaussianNoise(R, state.noise, 2) } : { I, R };
});
const searchRange = () => {
  const f = rigDefaults().camera.f;
  return { sMin: Math.floor(shiftFromDepth(SEARCH.far, f, state.baseline, state.z0)), sMax: Math.ceil(shiftFromDepth(SEARCH.near, f, state.baseline, state.z0)) };
};
const costsKey = () => [imagesKey(), state.r].join();
const getCosts = cached((): ShiftCosts => {
  const { I, R } = getImages(imagesKey());
  const { sMin, sMax } = searchRange();
  return shiftCosts(I, R, sMin, sMax, state.r);
});
const shiftsKey = () => [costsKey(), state.minNcc].join();
const getShifts = cached(() => shiftMap(getCosts(costsKey()), state.minNcc));

const tokenRgb = (name: string) => (cssColor(name).match(/[\d.]+/g) ?? ['0', '0', '0']).slice(0, 3).map((v) => Number(v) / 255) as RGB;
const grayOf = (z: number) => 0.15 + (0.85 * (Z_FAR - Math.min(Z_FAR, Math.max(Z_NEAR, z)))) / (Z_FAR - Z_NEAR);

const pick = (x: number, y: number) => {
  state.select = { x, y };
  schedule();
};
const views = {
  camera: new PixelView(document.getElementById('camera-view')!, pick),
  reference: new PixelView(document.getElementById('reference-view')!),
  depth: new PixelView(document.getElementById('depth-view')!, pick),
  truth: new PixelView(document.getElementById('truth-view')!, pick),
};
const plot = new Plot(document.getElementById('ncc-plot')!, 220);
const values = document.getElementById('values')!;

function depthImages(shifts: Float32Array, scene: Capture): { estimate: RGBImage; truth: RGBImage } {
  const { width: w, height: h } = scene;
  const f = rigDefaults().camera.f;
  const estimate = createImage(w, h), truth = createImage(w, h);
  const none = tokenRgb('--viz-object'), wrong = tokenRgb('--viz-highlight');
  for (let p = 0; p < w * h; p++) {
    const lit = !Number.isNaN(scene.column[p]);
    truth.data.set(lit ? Array(3).fill(grayOf(scene.depth[p])) : none, p * 3);
    const s = shifts[p];
    if (Number.isNaN(s)) {
      estimate.data.set(none, p * 3);
      continue;
    }
    const z = depthFromShift(s, f, state.baseline, state.z0);
    estimate.data.set(Math.abs(z - scene.depth[p]) > TOLERANCE ? wrong : Array(3).fill(grayOf(z)), p * 3);
  }
  return { estimate, truth };
}

/** The (2r + 1)² window around pixel (x, y), drawn in a view. */
function windowAt(ctx: CanvasRenderingContext2D, t: ViewTransform, x: number, y: number, color: string, dash: number[] = []): void {
  const [x0, y0] = t.toView(x - state.r, y - state.r);
  const size = (2 * state.r + 1) * t.scale;
  ctx.strokeStyle = cssColor(color);
  ctx.lineWidth = 2;
  ctx.setLineDash(dash);
  ctx.strokeRect(x0, y0, size, size);
  ctx.setLineDash([]);
}

function update(): void {
  const scene = getScene(sceneKey());
  const { I, R } = getImages(imagesKey());
  const costs = getCosts(costsKey());
  const shifts = getShifts(shiftsKey());
  const { x, y } = state.select;
  const p = y * scene.width + x;
  const f = rigDefaults().camera.f;
  const lit = !Number.isNaN(scene.column[p]);
  const trueShift = shiftFromDepth(scene.depth[p], f, state.baseline, state.z0);
  const curve = costsAt(costs, x, y);
  const best = bestShift(curve, costs.sMin, -Infinity);
  const accepted = shifts[p];

  views.camera.overlay = (ctx, t) => windowAt(ctx, t, x, y, '--accent');
  views.reference.overlay = (ctx, t) => {
    if (lit) windowAt(ctx, t, x - Math.round(trueShift), y, '--fg-muted', [4, 3]);
    if (Number.isFinite(best)) windowAt(ctx, t, x - Math.round(best), y, '--accent');
  };
  const marker = (ctx: CanvasRenderingContext2D, t: ViewTransform) => {
    const [cx, cy] = t.toView(x + 0.5, y + 0.5);
    ctx.strokeStyle = cssColor('--accent');
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 7, 0, 2 * Math.PI);
    ctx.stroke();
  };
  views.depth.overlay = views.truth.overlay = marker;
  views.camera.show(planeToImage(I));
  views.reference.show(planeToImage(R));
  const maps = depthImages(shifts, scene);
  views.depth.show(maps.estimate);
  views.truth.show(maps.truth);

  plot.render({ x: [costs.sMin, costs.sMax], y: [-1, 1] }, (fr) => {
    fr.grid(ticks(costs.sMin, costs.sMax, 10), ticks(-1, 1, 4), { y: (v) => fmt(v, 1) });
    fr.line([[costs.sMin, state.minNcc], [costs.sMax, state.minNcc]], '--fg-faint', { width: 1, dash: [2, 3] });
    fr.line(Array.from(curve, (c, k) => [costs.sMin + k, 1 - c] as [number, number]).filter(([, v]) => Number.isFinite(v)), '--fg-muted', { width: 1.5 });
    if (lit) fr.vline(trueShift, '--fg-muted', { dash: [5, 4] });
    if (Number.isFinite(best)) fr.stems([[best, 1 - Math.min(...curve)]], Number.isNaN(accepted) ? '--viz-object' : '--accent');
  });
  renderValues(scene, shifts, curve, best, accepted, trueShift, lit, p);
}
const schedule = perFrame(update);

function renderValues(scene: Capture, shifts: Float32Array, curve: Float32Array, best: number, accepted: number, trueShift: number, lit: boolean, p: number): void {
  const f = rigDefaults().camera.f;
  const fb = f * state.baseline;
  const ncc = 1 - Math.min(...curve);
  let selected: string;
  if (Number.isNaN(accepted)) {
    selected = eq(`\\text{best NCC } ${fmt(ncc, 2)} < ${fmt(state.minNcc, 2)}: \\text{ no depth}`);
  } else {
    const z = depthFromShift(accepted, f, state.baseline, state.z0);
    selected = `
      ${eq(`\\hat s = ${fmt(best, 2)}\\ \\text{px},\\quad \\text{NCC} = ${fmt(ncc, 3)}`)}
      ${eq(`\\hat z = \\frac{1}{1/z_0 + \\hat s/(f\\,b)} = \\frac{1}{1/${fmt(state.z0, 2)} + ${fmt(best, 2)}/${fmt(fb, 1)}} = \\htmlClass{result}{${fmt(z, 3)}}\\ \\text{m}`)}
      ${lit ? eq(`\\text{error } |\\hat z - z| = ${fmt(Math.abs(z - scene.depth[p]) * 1000, 1)}\\ \\text{mm}`) : ''}`;
  }
  const truth = lit
    ? eq(`z = ${fmt(scene.depth[p], 3)}\\ \\text{m} \\;\\Rightarrow\\; s = f\\,b \\left(\\tfrac{1}{z} - \\tfrac{1}{z_0}\\right) = ${fmt(fb, 1)} \\left(\\tfrac{1}{${fmt(scene.depth[p], 3)}} - \\tfrac{1}{${fmt(state.z0, 2)}}\\right) = ${fmt(trueShift, 2)}\\ \\text{px}`)
    : '<p class="small">The projector does not reach this pixel.</p>';

  let litCount = 0, valid = 0, wrong = 0;
  const errors: number[] = [];
  for (let q = 0; q < shifts.length; q++) {
    if (Number.isNaN(scene.column[q])) continue;
    litCount++;
    if (Number.isNaN(shifts[q])) continue;
    valid++;
    const e = Math.abs(depthFromShift(shifts[q], f, state.baseline, state.z0) - scene.depth[q]);
    errors.push(e);
    if (e > TOLERANCE) wrong++;
  }
  errors.sort((a, b) => a - b);
  const median = errors.length ? errors[errors.length >> 1] : NaN;
  values.innerHTML = `<div class="value-grid">
    <div class="value-block"><h3>Window at (${state.select.x}, ${state.select.y})</h3>${truth}${selected}</div>
    <div class="value-block">
      <h3>All pixels lit by the projector</h3>
      ${eq(`f\\,b = ${f} \\cdot ${fmt(state.baseline, 3)} = ${fmt(fb, 1)}\\ \\text{px·m},\\quad s \\in [${fmt(shiftFromDepth(SEARCH.far, f, state.baseline, state.z0), 1)},\\ ${fmt(shiftFromDepth(SEARCH.near, f, state.baseline, state.z0), 1)}] \\text{ for } z \\in [${SEARCH.near}, ${SEARCH.far}]\\ \\text{m}`)}
      ${eq(`\\text{with depth: } ${fmt((100 * valid) / litCount, 1)}\\,\\%,\\quad \\text{off by} > 2\\ \\text{cm: } \\htmlClass{result}{${fmt((100 * wrong) / Math.max(1, valid), 1)}\\,\\%}`)}
      ${eq(`\\text{median error } ${fmt(median * 1000, 1)}\\ \\text{mm}`)}
    </div>
  </div>`;
}

ui.on('change', schedule);
onThemeChange(schedule);
update();
