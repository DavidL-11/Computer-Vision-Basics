import { Controls } from '../../src/shared/controls';
import { type Plane, type RGB, type RGBImage, createImage, planeToImage } from '../../src/shared/image';
import { gaussianNoise } from '../../src/shared/noise';
import { initPage } from '../../src/shared/page';
import { PixelView, perFrame } from '../../src/shared/pixelView';
import { type Capture, type Rig, TABLETOP, cameraToWorld, capture, lightPlane, rayPoint, render, rigDefaults } from '../../src/shared/structuredLight';
import { eq, fmt } from '../../src/shared/tex';
import { cssColor, onThemeChange } from '../../src/shared/theme';
import { type ProfilePoint, framesNeeded, laser, profileColumns, profilesInFrame, reconstructFrame } from './profile';
import { type WorldPoint, WorldView } from './worldView';
import '../../src/shared/styles/demo.css';
import './light-plane.css';

initPage({ title: 'Light-plane triangulation', chapterId: 'structured-light' });

/** Profiles in a full sweep, at evenly spaced projector columns. */
const N = 48;
const COLUMNS = profileColumns(N, 60, 440);
const AMBIENT = 0.4;
/** Laser brightness, low enough that lit pixels stay below 1 and the peaks are not clipped. */
const GAIN = 0.7;
/** The page opens in the middle of the sweep, with the plane on the sphere. */
const START_FRAME = 21;
/** A point counts as wrong when its depth is off by more than this, in m. */
const TOLERANCE = 0.02;
/** Depth range of the scene for the gray scale, in m. */
const Z_NEAR = 0.7, Z_FAR = 1.45;

const defaults = () => ({
  K: 1,
  baseline: 0.25,
  toe: 8,
  sigma: 1,
  noise: 0.01,
  threshold: 0.08,
  select: { u: 150, v: 118 },
});
const state = defaults();
let frame = START_FRAME;

const ui = new Controls();
const toolbar = ui.toolbar();
toolbar.addBinding(state, 'K', { label: 'stripes per frame', options: { 1: 1, 4: 4, 12: 12, 48: 48 } }).on('change', () => {
  // Show the complete sweep, so that the number of wrong points can be compared directly.
  stop();
  frame = framesNeeded(N, state.K) - 1;
});
const playButton = toolbar.addButton({ title: 'Play', primary: true, icon: 'play' });
playButton.on('click', () => (timer ? stop() : play()));
toolbar.addButton({ title: 'Next frame', icon: 'next' }).on('click', () => {
  stop();
  frame = (frame + 1) % framesNeeded(N, state.K);
  schedule();
});
toolbar.addButton({ title: 'All frames' }).on('click', () => {
  stop();
  frame = framesNeeded(N, state.K) - 1;
  schedule();
});
toolbar.addResetButton(() => {
  stop();
  Object.assign(state, defaults());
  ui.refresh();
  frame = START_FRAME;
  schedule();
});

const world = ui.panel('world-view');
world.addBinding(state, 'baseline', { label: 'baseline b (m)', min: 0.05, max: 0.5, step: 0.01 });
world.addBinding(state, 'toe', { label: 'projector toe-in τ (°)', min: 0, max: 20, step: 0.5 });
const cam = ui.panel('camera-view');
cam.addBinding(state, 'sigma', { label: 'stripe width σ (projector px)', min: 0.5, max: 4, step: 0.1 });
cam.addBinding(state, 'noise', { label: 'noise σₙ', min: 0, max: 0.1, step: 0.005 });
cam.addBinding(state, 'threshold', { label: 'peak threshold', min: 0.02, max: 0.3, step: 0.01 });

let timer = 0;
function play(): void {
  stop();
  if (frame === framesNeeded(N, state.K) - 1) frame = 0;
  ui.playing(true, 'world-view');
  playButton.title = 'Stop';
  playButton.icon = 'stop';
  timer = window.setInterval(() => {
    if (frame + 1 >= framesNeeded(N, state.K)) return stop();
    frame++;
    schedule();
  }, Math.max(120, 600 / framesNeeded(N, state.K)));
}
function stop(): void {
  if (!timer) return;
  window.clearInterval(timer);
  timer = 0;
  ui.playing(false);
  playButton.title = 'Play';
  playButton.icon = 'play';
}

/** Recomputes a value only when its key changes. */
function cached<T>(compute: () => T): (key: string) => T {
  let last: { key: string; value: T } | null = null;
  return (key) => {
    if (last?.key !== key) last = { key, value: compute() };
    return last.value;
  };
}

const rigKey = () => [state.baseline, state.toe].join();
const getRig = cached((): { rig: Rig; cap: Capture; off: Plane } => {
  const rig = { ...rigDefaults(), baseline: state.baseline, toe: state.toe };
  const cap = capture(rig, TABLETOP);
  return { rig, cap, off: render(cap, () => 0, AMBIENT) };
});

interface Frame {
  image: Plane;
  points: (ProfilePoint & { wrong: boolean })[];
}

/** Frames computed so far for the current settings; the camera image is kept for the frame on screen only. */
let frames: { key: string; points: Frame['points'][] } = { key: '', points: [] };
const framesKey = () => [rigKey(), state.K, state.sigma, state.noise, state.threshold].join();

function computeFrame(j: number): Frame {
  const { rig, cap, off } = getRig(rigKey());
  const profiles = profilesInFrame(N, state.K, j);
  const beam = laser(profiles.map((p) => COLUMNS[p]), state.sigma);
  let on = render(cap, (up) => GAIN * beam(up), AMBIENT);
  let dark = off;
  if (state.noise > 0) {
    on = gaussianNoise(on, state.noise, 2 * j + 1);
    dark = gaussianNoise(off, state.noise, 2 * j + 2);
  }
  const signal = { ...on, data: on.data.map((v, i) => v - dark.data[i]) };
  const W = rig.camera.width;
  const points = reconstructFrame(signal, rig, COLUMNS, profiles, state.threshold).map((p) => {
    const truth = cap.depth[p.v * W + Math.floor(p.u)];
    return { ...p, wrong: !(Math.abs(p.z - truth) <= TOLERANCE) };
  });
  return { image: on, points };
}

function pointsUpTo(j: number): Frame['points'][] {
  const key = framesKey();
  if (frames.key !== key) frames = { key, points: [] };
  for (let i = frames.points.length; i <= j; i++) frames.points.push(computeFrame(i).points);
  return frames.points.slice(0, j + 1);
}

const tokenRgb = (name: string) => (cssColor(name).match(/[\d.]+/g) ?? ['0', '0', '0']).slice(0, 3).map((v) => Number(v) / 255) as RGB;

const cameraView = new PixelView(document.getElementById('camera-view')!, (x, y) => {
  state.select = { u: x + 0.5, v: y };
  schedule();
});
const depthView = new PixelView(document.getElementById('depth-view')!, (x, y) => {
  state.select = { u: x + 0.5, v: y };
  schedule();
});
const worldView = new WorldView(document.getElementById('world-view')!, TABLETOP);
const frameCaption = document.getElementById('frame-caption')!;
const values = document.getElementById('values')!;

/** The point of the current frame in the selected row that is nearest to the click. */
function selectedPoint(points: Frame['points']): Frame['points'][number] | null {
  let best: Frame['points'][number] | null = null;
  for (const p of points)
    if (p.v === state.select.v && (!best || Math.abs(p.u - state.select.u) < Math.abs(best.u - state.select.u))) best = p;
  return best;
}

function depthImage(all: Frame['points'], W: number, H: number): RGBImage {
  const img = createImage(W, H);
  const wrong = tokenRgb('--viz-highlight');
  for (const p of all) {
    const i = (p.v * W + Math.floor(p.u)) * 3;
    const rgb: RGB = p.wrong ? wrong : (Array(3).fill(0.25 + (0.75 * (Z_FAR - Math.min(Z_FAR, Math.max(Z_NEAR, p.z)))) / (Z_FAR - Z_NEAR)) as RGB);
    img.data.set(rgb, i);
  }
  return img;
}

function update(): void {
  const { rig, cap } = getRig(rigKey());
  const { width: W, height: H, f } = rig.camera;
  const done = pointsUpTo(frame);
  const image = computeFrame(frame).image;
  const shown = done[frame];
  const all = done.flat();
  const sel = selectedPoint(shown);
  const toWorld = (p: ProfilePoint) => cameraToWorld(rig, rayPoint(f, p.u - W / 2, p.v + 0.5 - H / 2, p.z));

  frameCaption.textContent = `${frame + 1} of ${framesNeeded(N, state.K)}`;
  cameraView.overlay = (ctx, t) => {
    ctx.globalAlpha = 0.7;
    for (const wrong of [false, true]) {
      ctx.fillStyle = cssColor(wrong ? '--viz-highlight' : '--accent');
      ctx.beginPath();
      for (const p of shown) {
        if (p.wrong !== wrong) continue;
        const [x, y] = t.toView(p.u, p.v + 0.5);
        ctx.moveTo(x + 1.2, y);
        ctx.arc(x, y, 1.2, 0, 2 * Math.PI);
      }
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    if (sel) ring(ctx, ...t.toView(sel.u, sel.v + 0.5));
  };
  cameraView.show(planeToImage(image));
  depthView.overlay = (ctx, t) => {
    if (sel) ring(ctx, ...t.toView(sel.u, sel.v + 0.5));
  };
  depthView.show(depthImage(all, W, H));

  const lit = profilesInFrame(N, state.K, frame).map((p) => COLUMNS[p]);
  const points: WorldPoint[] = all.filter((p) => Number.isFinite(p.z)).map((p) => ({ X: toWorld(p), wrong: p.wrong }));
  worldView.render({ rig, scene: TABLETOP, lit: litColumns(lit), points, selected: sel && Number.isFinite(sel.z) ? toWorld(sel) : null });
  renderValues(rig, cap, all, sel);
}
const schedule = perFrame(update);

/** The same array while the lit columns stay the same, so the 3D view only rebuilds the light planes when needed. */
let lastLit: number[] = [];
function litColumns(lit: number[]): number[] {
  if (lit.length !== lastLit.length || lit.some((c, i) => c !== lastLit[i])) lastLit = lit;
  return lastLit;
}

function ring(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.strokeStyle = cssColor('--fg');
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, y, 7, 0, 2 * Math.PI);
  ctx.stroke();
}

function renderValues(rig: Rig, cap: Capture, all: Frame['points'], sel: Frame['points'][number] | null): void {
  const { width: W, height: H, f } = rig.camera;
  const total = framesNeeded(N, state.K);
  const wrong = all.filter((p) => p.wrong).length;
  let selected = '<p class="small">No stripe in the selected row of this frame. Click on a stripe in the camera image.</p>';
  if (sel) {
    const p = lightPlane(rig, COLUMNS[sel.profile]);
    const x = sel.u - W / 2, y = sel.v + 0.5 - H / 2;
    const truth = cap.depth[sel.v * W + Math.floor(sel.u)];
    const den = p.A * x + p.B * y + p.C * f;
    selected = `
      ${eq(`\\text{profile } ${sel.profile + 1} \\text{ of } ${N}:\\ u_p = ${fmt(COLUMNS[sel.profile], 1)},\\quad ${fmt(p.A, 4)}\\,x ${sign(p.B)}\\,y ${sign(p.C)}\\,z ${sign(p.D)} = 0`)}
      ${eq(`x' = u - u_0 = ${fmt(x, 2)},\\quad y' = v - v_0 = ${fmt(y, 1)}\\ \\text{px},\\quad f = ${f}\\ \\text{px}`)}
      ${eq(`z = \\frac{-D f}{A x' + B y' + C f} = \\frac{${fmt(-p.D * f, 3)}}{${fmt(den, 3)}} = \\htmlClass{result}{${Number.isFinite(sel.z) ? fmt(sel.z, 3) : '—'}}\\ \\text{m}`)}
      ${eq(`\\text{true depth } ${fmt(truth, 3)}\\ \\text{m},\\quad \\text{error } ${Number.isFinite(sel.z) ? fmt(Math.abs(sel.z - truth) * 1000, 1) : '—'}\\ \\text{mm}`)}
      ${sel.wrong ? '<p class="warn">This peak was assigned to the wrong light plane.</p>' : ''}`;
  }
  values.innerHTML = `<div class="value-grid">
    <div class="value-block"><h3>Selected point</h3>${selected}</div>
    <div class="value-block">
      <h3>Sweep</h3>
      ${eq(`N = ${N} \\text{ profiles},\\ K = ${state.K} \\text{ per frame} \\;\\Rightarrow\\; N / K = ${total} \\text{ frames}`)}
      ${eq(`\\text{frame } ${frame + 1}:\\ ${all.length} \\text{ points},\\ \\htmlClass{result}{${wrong}}\\ \\text{wrong } (${fmt(all.length ? (100 * wrong) / all.length : 0, 1)}\\,\\%)`)}
    </div>
  </div>`;
}

const sign = (v: number) => (v < 0 ? `- ${fmt(-v, 4)}` : `+ ${fmt(v, 4)}`);

ui.on('change', schedule);
onThemeChange(schedule);
update();
