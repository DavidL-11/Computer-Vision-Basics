import { Controls } from '../../src/shared/controls';
import { random } from '../../src/shared/noise';
import { initPage } from '../../src/shared/page';
import { perFrame } from '../../src/shared/pixelView';
import { SceneCanvas, type XY } from '../../src/shared/sceneCanvas';
import { eq, fmt } from '../../src/shared/tex';
import { cssColor, onThemeChange } from '../../src/shared/theme';
import { CLASSES, CORNERS, EDGES, TABLE, type V3, caseIndex, classify, edgeVertex, popcount } from './cubes';
import { CubeView } from './cubeView';
import '../../src/shared/styles/demo.css';
import './marching-cubes.css';

initPage({ title: 'Marching cubes', chapterId: 'surface-reconstruction' });

const DEFAULT_F = [-1, 5, 2, 3, 4, 2, 3, 1];
const defaults = () => ({ value: DEFAULT_F[0], selected: 0, interpolate: true });
const state = defaults();
let f = [...DEFAULT_F];
let seed = 1;

const ui = new Controls();
ui.toolbar().addResetButton(() => {
  Object.assign(state, defaults());
  f = [...DEFAULT_F];
  ui.refresh();
  schedule();
});

const cubeControls = ui.panel('cube-view');
const corner = cubeControls.addFolder({ title: 'Selected corner' });
const valueBinding = corner.addBinding(state, 'value', { label: 'f at corner 0', min: -5, max: 5, step: 0.1 });
valueBinding.on('change', () => {
  f[state.selected] = state.value;
  schedule();
});
corner.addButton({ title: 'Flip sign' }).on('click', () => flip(state.selected));
const all = cubeControls.addFolder({ title: 'All corners' });
all.addButton({ title: 'All outside' }).on('click', () => setCode(0));
all.addButton({ title: 'Swap inside / outside' }).on('click', () => {
  f = f.map((v) => (v === 0 ? -1 : -v));
  select(state.selected);
});
all.addButton({ title: 'Random values' }).on('click', () => {
  const rand = random(seed++);
  f = f.map(() => Math.round((rand() * 8 - 4) * 10) / 10 || 0.5);
  select(state.selected);
});
cubeControls
  .addBinding(state, 'interpolate', { label: 'vertex placement', options: { 'edge midpoint': false, interpolated: true } })
  .on('change', () => schedule());

function select(k: number): void {
  state.selected = k;
  state.value = f[k];
  valueLabel();
  ui.refresh();
  schedule();
}
function flip(k: number): void {
  f[k] = f[k] === 0 ? -1 : -f[k];
  select(k);
}
/** Corner values ±1 for a code, e.g. after picking a class. */
function setCode(code: number): void {
  f = CORNERS.map((_, k) => ((code >> k) & 1 ? -1 : 1));
  select(state.selected);
}
function valueLabel(): void {
  const el = valueBinding.element.querySelector('.ctl-label');
  if (el) el.textContent = `f at corner ${state.selected}`;
}

const cubeView = new CubeView(document.getElementById('cube-view')!, (k) => {
  if (k === state.selected) flip(k);
  else select(k);
});

/* The 15 classes, drawn with a fixed oblique projection. */
const project = ([x, y, z]: readonly number[]): XY => [x + 0.42 * y, z + 0.3 * y];
const classViews = CLASSES.map((c, i) => {
  const fig = document.createElement('figure');
  fig.className = 'mc-class';
  fig.title = `Load case ${c.representative}`;
  const box = document.createElement('div');
  const caption = document.createElement('figcaption');
  caption.textContent = `${i}: ${popcount(c.representative)} inside`;
  fig.append(box, caption);
  fig.addEventListener('click', () => setCode(c.representative));
  document.getElementById('classes')!.append(fig);
  return { fig, view: new SceneCanvas(box, { width: 120, height: 110, x: [-0.3, 1.72], yCenter: 0.6 }) };
});

function drawClass(view: SceneCanvas, code: number): void {
  view.clear();
  const ctx = view.ctx;
  const fr = view.frame;
  const edge = (e: number) => EDGES[e].map((k) => project(CORNERS[k])) as [XY, XY];
  // Edges touching the back bottom-left corner 3 are hidden behind the cube.
  const hidden = EDGES.map(([a, b]) => a === 3 || b === 3);
  view.segments(
    EDGES.map((_, e) => edge(e)).filter((_, e) => hidden[e]),
    '--viz-grid',
    1,
    [3, 2],
  );
  const tris = TABLE[code]
    .map((t) => t.map((e) => edgeVertex([], e, false).p))
    .sort((a, b) => b.reduce((s, p) => s + p[1], 0) - a.reduce((s, p) => s + p[1], 0));
  for (const tri of tris) {
    ctx.beginPath();
    for (const p of tri) {
      const [u, v] = project(p);
      ctx.lineTo(fr.X(u), fr.Y(v));
    }
    ctx.closePath();
    ctx.fillStyle = cssColor('--surface');
    ctx.globalAlpha = 0.75;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = cssColor('--surface-edge');
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  view.segments(
    EDGES.map((_, e) => edge(e)).filter((_, e) => !hidden[e]),
    '--fg-faint',
    1,
  );
  CORNERS.forEach((c, k) => {
    const p = project(c);
    if ((code >> k) & 1) view.dots([p], '--inside', 3.5);
    else {
      view.dots([p], '--bg-elev', 2.5);
      view.dots([p], '--outside', 2.5, true);
    }
  });
}

const values = document.getElementById('values')!;
const caseCaption = document.getElementById('case-caption')!;

function renderValues(code: number): void {
  const { index, representative, complemented } = classify(code);
  const crossed = EDGES.map((_, e) => e).filter((e) => f[EDGES[e][0]] < 0 !== f[EDGES[e][1]] < 0);
  const tris = TABLE[code];
  const fmtV = (p: V3) => `(${p.map((v) => fmt(v, 2)).join(',\\ ')})`;
  const rows = crossed.map((e) => {
    const [a, b] = EDGES[e];
    const { t, p } = edgeVertex(f, e, state.interpolate);
    const tTex = state.interpolate ? `t = \\frac{f_${a}}{f_${a} - f_${b}} = \\frac{${fmt(f[a], 1)}}{${fmt(f[a], 1)} - (${fmt(f[b], 1)})} = ${fmt(t, 3)}` : 't = 0.5';
    return eq(`e_{${e}} = (${a}, ${b}):\\; ${tTex},\\; ${fmtV(p)}`);
  });
  const relation =
    code === representative
      ? 'It is the representative of its class.'
      : `It is ${complemented ? 'the complement (inside and outside swapped) of a rotation' : 'a rotation'} of case ${representative}.`;
  values.innerHTML = `
    <div class="value-grid">
      <div class="value-block">
        <h3>Case index</h3>
        ${eq(`(f_0, \\dots, f_7) = (${f.map((v) => fmt(v, 1)).join(',\\ ')})`)}
        ${eq(`\\text{case} = \\textstyle\\sum_k 2^k\\,[f_k < 0] = ${code.toString(2).padStart(8, '0')}_2 = \\htmlClass{result}{${code}}`)}
        <p class="small">${popcount(code)} of 8 corners inside. Class ${index} of the 15 (numbered 0 to 14). ${relation}</p>
        <p class="small">${tris.length} triangle${tris.length === 1 ? '' : 's'} from the table: ${tris.length ? tris.map((t) => `(${t.join(', ')})`).join(' ') : 'none'} <span class="muted">(edge numbers)</span></p>
      </div>
      <div class="value-block">
        <h3>Vertices on the ${crossed.length} crossed edges, ${state.interpolate ? 'interpolated' : 'at the edge midpoints'}</h3>
        ${rows.length ? rows.join('') : '<p class="small muted">No edge has corners of different signs.</p>'}
      </div>
    </div>`;
}

function update(): void {
  const code = caseIndex(f);
  caseCaption.textContent = String(code);
  cubeView.render({ f, interpolate: state.interpolate, selected: state.selected });
  const current = classify(code).index;
  classViews.forEach(({ fig, view }, i) => {
    drawClass(view, CLASSES[i].representative);
    fig.classList.toggle('is-current', i === current);
  });
  renderValues(code);
}
const schedule = perFrame(update);

onThemeChange(() => schedule());
update();
