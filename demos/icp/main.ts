import { Controls } from '../../src/shared/controls';
import { random } from '../../src/shared/noise';
import { initPage } from '../../src/shared/page';
import { perFrame } from '../../src/shared/pixelView';
import { Plot } from '../../src/shared/plot';
import { SceneCanvas, type XY } from '../../src/shared/sceneCanvas';
import { eq, fmt, texMatrix, texVector } from '../../src/shared/tex';
import { onThemeChange } from '../../src/shared/theme';
import {
  type IcpOptions,
  type Matching,
  type Outcome,
  type Pose,
  type Sampling,
  type Shape,
  type Step,
  type Vec2,
  applyPose,
  estimateNormals,
  icp,
  initialPose,
  makeScans,
} from './icp';
import '../../src/shared/styles/demo.css';
import './icp.css';

initPage({ title: 'Iterative closest points', chapterId: 'surface-reconstruction' });

const DEG = Math.PI / 180;
const COUNT = 60;
const BOUNDARY = 2;

const defaults = () => ({
  shape: 'wave' as Shape,
  noise: 0.03,
  outliers: 0,
  seed: 1,
  rotation: 15,
  shiftX: 0.8,
  shiftY: -0.5,
  k: 7,
  sampling: 'all' as Sampling,
  samples: 20,
  matching: 'point-to-point' as Matching,
  weightNormals: false,
  keep: 100,
  rejectBoundary: true,
  maxIterations: 40,
  step: 0,
});
const state = defaults();

const ui = new Controls();
const toolbar = ui.toolbar();
toolbar.addBinding(state, 'shape', { label: 'curve', options: { wave: 'wave', 'flat with bump': 'flat with bump' } });
toolbar.addBinding(state, 'step', { label: 'shown step k', min: 0, max: 100, step: 1 });
const playButton = toolbar.addButton({ title: 'Play', primary: true, icon: 'play' });
playButton.on('click', () => (timer ? stop() : play()));
toolbar.addButton({ title: 'Next step', icon: 'next' }).on('click', () => {
  stop();
  state.step++;
  ui.refresh();
});
toolbar.addResetButton(() => {
  stop();
  Object.assign(state, defaults());
  ui.refresh();
  schedule();
});

const input = ui.panel('input-view');
input.addBinding(state, 'noise', { label: 'noise σ', min: 0, max: 0.15, step: 0.01 });
input.addBinding(state, 'outliers', { label: 'outliers in Q', min: 0, max: 15, step: 1 });
input.addButton({ title: 'New noise' }).on('click', () => {
  state.seed++;
  schedule();
});
const start = input.addFolder({ title: 'Start of Q' });
start.addBinding(state, 'rotation', { label: 'rotation (°)', min: -120, max: 120, step: 1 });
start.addBinding(state, 'shiftX', { label: 'shift x', min: -3, max: 3, step: 0.05 });
start.addBinding(state, 'shiftY', { label: 'shift y', min: -2, max: 2, step: 0.05 });
input.addBinding(state, 'k', { label: 'neighbors k for normals', min: 3, max: 15, step: 1 });

const steps = ui.panel('icp-view');
const select = steps.addFolder({ title: '1 Select points of Q' });
select.addBinding(state, 'sampling', { label: 'sampling', options: { all: 'all', random: 'random', 'normal space': 'normal space' } });
const samplesBinding = select.addBinding(state, 'samples', { label: 'samples', min: 4, max: COUNT, step: 1 });
steps
  .addFolder({ title: '2 Pair with P' })
  .addBinding(state, 'matching', { label: 'distance', options: { 'point-to-point': 'point-to-point', 'point-to-plane': 'point-to-plane' } });
steps.addFolder({ title: '3 Weight' }).addBinding(state, 'weightNormals', { label: 'by normal agreement' });
const reject = steps.addFolder({ title: '4 Reject' });
reject.addBinding(state, 'keep', { label: 'keep closest (%)', min: 20, max: 100, step: 5 });
reject.addBinding(state, 'rejectBoundary', { label: 'pairs on the boundary of P' });
ui.panel('error-plot').addBinding(state, 'maxIterations', { label: 'max. iterations', min: 5, max: 100, step: 1 });

let timer = 0;
let lastStep = 0;
function play(): void {
  stop();
  ui.playing(true, 'icp-view');
  state.step = 0;
  ui.refresh();
  playButton.title = 'Stop';
  playButton.icon = 'stop';
  timer = window.setInterval(() => {
    if (state.step >= lastStep) return stop();
    state.step++;
    ui.refresh();
  }, 600);
}
function stop(): void {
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

const sceneKey = () => [state.shape, state.noise, state.outliers, state.seed, state.rotation, state.shiftX, state.shiftY, state.k].join();
const getScene = cached(() => {
  const scans = makeScans({ shape: state.shape, count: COUNT, noise: state.noise, outliers: state.outliers }, random(state.seed));
  const startPose = initialPose(scans.Qtrue, state.rotation * DEG, [state.shiftX, state.shiftY]);
  const Q = scans.Qtrue.map((q) => applyPose(startPose, q));
  return { ...scans, Q, normals: { P: estimateNormals(scans.P, state.k), Q: estimateNormals(Q, state.k) } };
});
const options = (matching: Matching): IcpOptions => ({
  sampling: state.sampling,
  samples: state.samples,
  matching,
  weightNormals: state.weightNormals,
  keep: state.keep / 100,
  rejectBoundary: state.rejectBoundary,
  boundary: BOUNDARY,
});
const runKey = (m: Matching) => [sceneKey(), m, state.sampling, state.samples, state.weightNormals, state.keep, state.rejectBoundary, state.maxIterations].join();
// The same random selections for every run, so that changing the step does not draw new samples.
const runFor = (m: Matching) => cached(() => icp(getScene(sceneKey()), getScene(sceneKey()).normals, options(m), state.maxIterations, random(17)));
const runs: Record<Matching, (key: string) => { steps: Step[]; outcome: Outcome }> = {
  'point-to-point': runFor('point-to-point'),
  'point-to-plane': runFor('point-to-plane'),
};

const icpView = new SceneCanvas(document.getElementById('icp-view')!, { width: 1000, height: 400, x: [-7.2, 7.2] });
const inputView = new SceneCanvas(document.getElementById('input-view')!, { width: 640, height: 400, x: [-6.4, 6.4] });
const errorPlot = new Plot(document.getElementById('error-plot')!, 340);
const values = document.getElementById('values')!;
const stepCaption = document.getElementById('step-caption')!;

function drawGrid(v: SceneCanvas): void {
  const xs = Array.from({ length: 15 }, (_, i) => i - 7);
  const ys = Array.from({ length: 7 }, (_, i) => i - 3);
  v.frame.grid(xs, ys);
}

function normalTicks(points: readonly Vec2[], normals: readonly Vec2[], length = 0.22): [XY, XY][] {
  return points.map((p, i) => [
    [p[0] - normals[i][0] * length, p[1] - normals[i][1] * length],
    [p[0] + normals[i][0] * length, p[1] + normals[i][1] * length],
  ]);
}

function drawInput(): void {
  const s = getScene(sceneKey());
  const v = inputView;
  v.clear();
  drawGrid(v);
  v.segments(normalTicks(s.P, s.normals.P), '--scan-p', 1);
  v.dots(s.Qtrue, '--fg-faint', 2);
  v.dots(s.P, '--scan-p', 2.5);
  v.dots(
    s.Q.filter((_, i) => !s.outlier[i]),
    '--scan-q',
    2.5,
  );
  v.dots(
    s.Q.filter((_, i) => s.outlier[i]),
    '--scan-q',
    3,
    true,
  );
}

function drawStep(step: Step, pose: Pose): void {
  const s = getScene(sceneKey());
  const v = icpView;
  v.clear();
  drawGrid(v);
  const Qk = s.Q.map((q) => applyPose(pose, q));
  if (state.rejectBoundary) {
    const ends = [...s.P.slice(0, BOUNDARY), ...s.P.slice(-BOUNDARY)];
    v.dots(ends, '--viz-highlight', 5, true);
  }
  if (state.matching === 'point-to-plane')
    v.segments(
      step.pairs.filter((pr) => !pr.rejected).map((pr): [XY, XY] => {
        const p = s.P[pr.p];
        const t = [-s.normals.P[pr.p][1], s.normals.P[pr.p][0]];
        return [
          [p[0] - 0.4 * t[0], p[1] - 0.4 * t[1]],
          [p[0] + 0.4 * t[0], p[1] + 0.4 * t[1]],
        ];
      }),
      '--scan-p',
      1,
    );
  v.dots(s.P, '--scan-p', 2.5);
  const selected = new Set(step.pairs.map((pr) => pr.q));
  v.dots(
    Qk.filter((_, i) => !selected.has(i)),
    '--scan-q',
    2,
    true,
  );
  v.segments(
    step.pairs.filter((pr) => pr.rejected).map((pr) => [pr.x, pr.target]),
    '--viz-highlight',
    1.2,
    [3, 3],
  );
  // Line width shows the weight.
  for (const pr of step.pairs.filter((p) => !p.rejected)) v.segments([[pr.x, pr.target]], '--accent', 0.6 + 1.6 * pr.weight);
  v.dots(
    Qk.filter((_, i) => selected.has(i)),
    '--scan-q',
    3,
  );
}

const log = (x: number) => Math.log10(Math.max(x, 1e-4));
function drawPlot(k: number): void {
  const series = (m: Matching) => runs[m](runKey(m)).steps.map((st, i) => [i, log(st.trueError)] as const);
  const a = series('point-to-point');
  const b = series('point-to-plane');
  const last = Math.max(a.length, b.length, 6) - 1;
  const top = Math.ceil(Math.max(...a.map((p) => p[1]), ...b.map((p) => p[1]), 0));
  const bottom = Math.min(-2, Math.floor(Math.min(...a.map((p) => p[1]), ...b.map((p) => p[1]))));
  errorPlot.render({ x: [0, last], y: [bottom, top] }, (f) => {
    const step = Math.ceil(last / 10);
    f.grid(
      Array.from({ length: last + 1 }, (_, i) => i).filter((i) => i % step === 0),
      Array.from({ length: top - bottom + 1 }, (_, i) => bottom + i),
      { y: (y) => (y >= 0 ? String(10 ** y) : (10 ** y).toFixed(-y)) },
    );
    f.vline(k, '--fg-faint', { dash: [4, 4] });
    const current = state.matching === 'point-to-point' ? a : b;
    const other = state.matching === 'point-to-point' ? b : a;
    f.line(other, state.matching === 'point-to-point' ? '--plane' : '--point', { width: 1.5, dash: [5, 4] });
    f.line(current, state.matching === 'point-to-point' ? '--point' : '--plane', { width: 2.5 });
    if (k < current.length) f.stems([[k, current[k][1]]], state.matching === 'point-to-point' ? '--point' : '--plane');
  });
}

const OUTCOMES: Record<Outcome, string> = {
  converged: 'converged: the pose no longer changes',
  'max-iterations': 'stopped after the maximum number of iterations',
  'too few pairs': 'stopped: too few pairs left to solve for the pose',
};

function renderValues(step: Step, k: number, total: number, outcome: Outcome): void {
  const { pairs, solution, pose } = step;
  const used = pairs.filter((p) => !p.rejected);
  const byDistance = pairs.filter((p) => p.rejected === 'distance').length;
  const byBoundary = pairs.filter((p) => p.rejected === 'boundary').length;
  const poseTex = (p: Pose) => `\\theta = ${fmt(p.theta / DEG, 2)}^\\circ,\\; \\mathbf{t} = ${texVector(p.t, 3)}`;
  let solve = '<p class="warn">Too few pairs to solve for the pose.</p>';
  if (solution?.kind === 'procrustes')
    solve = `${eq(`\\bar{\\mathbf{q}} = ${texVector(solution.qMean, 3)},\\; \\bar{\\mathbf{p}} = ${texVector(solution.pMean, 3)},\\; H = \\textstyle\\sum_i w_i (\\mathbf{q}_i - \\bar{\\mathbf{q}})(\\mathbf{p}_i - \\bar{\\mathbf{p}})^\\top = ${texMatrix(solution.H, 2)}`)}
      ${eq(`H = U \\Sigma V^\\top,\\quad R = V \\operatorname{diag}(1, \\det V U^\\top)\\, U^\\top = ${texMatrix(solution.R, 4)},\\quad \\mathbf{t} = \\bar{\\mathbf{p}} - R \\bar{\\mathbf{q}}`)}`;
  else if (solution)
    solve = `${eq(`A^\\top W A = ${texMatrix(solution.AtA, 2)},\\; A^\\top W \\mathbf{b} = ${texVector(solution.Atb, 3)}`)}
      ${eq(`\\begin{bmatrix} \\delta\\theta \\\\ \\delta t_x \\\\ \\delta t_y \\end{bmatrix} = ${texVector(solution.delta, 4)}`)}`;
  values.innerHTML = `
    <div class="value-grid">
      <div class="value-block">
        <h3>Step ${k} of ${total}</h3>
        ${eq(`\\text{pose}_{${k}}:\\; ${poseTex(pose)}`)}
        <p class="small">${pairs.length} points of Q selected, ${byDistance} pairs rejected by distance, ${byBoundary} on the boundary, ${used.length} used.</p>
        ${eq(`\\text{RMS of the used pair distances} = ${fmt(step.rmsPairs, 4)}`)}
        ${eq(`\\text{error to the true position} = \\htmlClass{result}{${fmt(step.trueError, 4)}}`)}
        <p class="small muted">${OUTCOMES[outcome]}.</p>
      </div>
      <div class="value-block">
        <h3>${state.matching === 'point-to-point' ? 'Procrustes' : 'Point-to-plane, one linearized step'}: the next pose</h3>
        ${solve}
        ${solution ? eq(`\\text{pose}_{${k + 1}}:\\; ${poseTex(solution.pose)}`) : ''}
      </div>
    </div>`;
}

function update(): void {
  samplesBinding.disabled = state.sampling === 'all';
  const run = runs[state.matching](runKey(state.matching));
  lastStep = run.steps.length - 1;
  if (state.step > lastStep) {
    state.step = lastStep;
    ui.refresh();
  }
  const k = state.step;
  const step = run.steps[k];
  stepCaption.textContent = String(k);
  drawInput();
  drawStep(step, step.pose);
  drawPlot(k);
  renderValues(step, k, lastStep, run.outcome);
}
const schedule = perFrame(update);

ui.on('change', () => schedule());
onThemeChange(() => schedule());
update();
