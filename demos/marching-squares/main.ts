import { Controls } from '../../src/shared/controls';
import {
  CORNERS,
  type Placement,
  type SaddleRule,
  caseIndex,
  cellEdges,
  cellValues,
  edgeFraction,
  edgePoint,
  isSaddle,
  isoContour,
} from '../../src/shared/marchingSquares';
import { random } from '../../src/shared/noise';
import { initPage } from '../../src/shared/page';
import { perFrame } from '../../src/shared/pixelView';
import { SceneCanvas, type XY } from '../../src/shared/sceneCanvas';
import { eq, fmt, renderTex } from '../../src/shared/tex';
import { onThemeChange } from '../../src/shared/theme';
import { DOMAIN, type Preset, type SampledGrid, integerGrid, presetFunction, sampleGrid } from './field';
import '../../src/shared/styles/demo.css';
import './marching-squares.css';

initPage({ title: 'Marching squares', chapterId: 'surface-reconstruction' });

const defaults = () => ({
  preset: 'circle' as Preset,
  cells: 8,
  iso: 0,
  saddle: 'center' as SaddleRule,
  placement: 'linear' as Placement,
  showTrue: true,
  showValues: true,
  seed: 1,
});
const state = defaults();
let grid: SampledGrid;
let edited = false;
let cell: [number, number] = [0, 0];

function generate(): void {
  const f = presetFunction(state.preset);
  grid = f ? sampleGrid(f, state.cells) : integerGrid(state.cells, random(state.seed));
  edited = false;
  pickCell();
}

/** Keeps the selected cell if the line crosses it; otherwise picks a saddle cell or the first crossed cell. */
function pickCell(): void {
  const crossed = (i: number, j: number) => {
    const f = i + 1 < grid.width && j + 1 < grid.height ? cellValues(grid, i, j) : null;
    const code = f ? caseIndex(f, state.iso) : 0;
    return code !== 0 && code !== 15 ? code : 0;
  };
  if (crossed(...cell)) return;
  let first: [number, number] | null = null;
  for (let j = 0; j + 1 < grid.height; j++)
    for (let i = 0; i + 1 < grid.width; i++) {
      const code = crossed(i, j);
      if (isSaddle(code)) return void (cell = [i, j]);
      if (code && !first) first = [i, j];
    }
  cell = first ?? [0, 0];
}
generate();

const ui = new Controls();
const toolbar = ui.toolbar();
toolbar
  .addBinding(state, 'preset', {
    label: 'function',
    options: { circle: 'circle', 'two circles': 'two circles', ring: 'ring', 'random integers': 'integers' },
    view: 'select',
  })
  .on('change', () => {
    generate();
    schedule();
  });
const newValues = toolbar.addButton({ title: 'New random values' });
newValues.on('click', () => {
  state.seed++;
  generate();
  schedule();
});
toolbar.addResetButton(() => {
  Object.assign(state, defaults());
  ui.refresh();
  cell = [0, 0];
  generate();
  schedule();
});

const gridControls = ui.panel('grid-view');
gridControls.addBinding(state, 'cells', { label: 'cells across', min: 4, max: 32, step: 1 }).on('change', () => {
  generate();
  schedule();
});
gridControls.addBinding(state, 'iso', { label: 'iso-value c', min: -2, max: 2, step: 0.05 }).on('change', () => {
  pickCell();
  schedule();
});
gridControls.addBinding(state, 'showTrue', { label: 'true curve' }).on('change', () => schedule());
gridControls.addBinding(state, 'showValues', { label: 'values at nodes' }).on('change', () => schedule());

const cellControls = ui.panel('cell-view');
cellControls
  .addBinding(state, 'saddle', { label: 'saddle rule', options: { 'center value': 'center', separate: 'separate', join: 'join' } })
  .on('change', () => schedule());
cellControls
  .addBinding(state, 'placement', { label: 'vertex placement', options: { 'linear interp.': 'linear', 'edge midpoint': 'midpoint' } })
  .on('change', () => schedule());

const gridView = new SceneCanvas(document.getElementById('grid-view')!, { width: 640, height: 480, x: [-4.4, 4.4] });
const cellView = new SceneCanvas(document.getElementById('cell-view')!, { width: 400, height: 360, x: [-0.42, 1.42], yCenter: 0.5 });
const caseViews = Array.from({ length: 16 }, (_, code) => {
  const fig = document.createElement('figure');
  fig.className = 'ms-case';
  const box = document.createElement('div');
  const caption = document.createElement('figcaption');
  caption.innerHTML = `${code} <span class="muted">= ${code.toString(2).padStart(4, '0')}₂</span>`;
  fig.append(box, caption);
  document.getElementById('cases')!.append(fig);
  return { fig, view: new SceneCanvas(box, { width: 96, height: 96, x: [-0.3, 1.3], yCenter: 0.5 }) };
});
const values = document.getElementById('values')!;
const cellCaption = document.getElementById('cell-caption')!;

const node = (i: number, j: number): XY => [grid.x0 + i * grid.h, grid.y0 + j * grid.h];
const valueAt = (i: number, j: number) => grid.values[j * grid.width + i];
const toWorld = ([i, j]: XY): XY => [grid.x0 + i * grid.h, grid.y0 + j * grid.h];
const label = (v: number) => (state.preset === 'integers' && Number.isInteger(v) ? String(v) : fmt(v, 1)).replace('-', '−');

/* Editing: drag a node vertically, or click a cell. */
let drag: { i: number; j: number; y: number; v: number } | null = null;
function nodeAt(p: XY): [number, number] | null {
  const i = Math.round((p[0] - grid.x0) / grid.h);
  const j = Math.round((p[1] - grid.y0) / grid.h);
  if (i < 0 || j < 0 || i >= grid.width || j >= grid.height) return null;
  return gridView.pixelDistance(p, node(i, j)) < 10 ? [i, j] : null;
}
gridView.listen({
  down(p, e) {
    const n = nodeAt(p);
    if (n) {
      drag = { i: n[0], j: n[1], y: e.clientY, v: valueAt(...n) };
      return;
    }
    const i = Math.floor((p[0] - grid.x0) / grid.h);
    const j = Math.floor((p[1] - grid.y0) / grid.h);
    if (i >= 0 && j >= 0 && i + 1 < grid.width && j + 1 < grid.height) {
      cell = [i, j];
      schedule();
    }
  },
  move(p, e, dragging) {
    if (dragging && drag) {
      const rect = gridView.canvas.getBoundingClientRect();
      // Moving the pointer by the height of the view changes the value by 8.
      const dv = ((drag.y - e.clientY) / rect.height) * 8;
      const step = state.preset === 'integers' ? 1 : 0.1;
      grid.values[drag.j * grid.width + drag.i] = Math.round((drag.v + dv) / step) * step;
      edited = true;
      schedule();
    } else gridView.canvas.style.cursor = nodeAt(p) ? 'ns-resize' : 'pointer';
  },
  up() {
    drag = null;
  },
});

function drawGrid(): void {
  const v = gridView;
  const f = presetFunction(state.preset);
  const contour = isoContour(grid, { iso: state.iso, saddle: state.saddle, placement: state.placement });
  v.clear();
  const shifted = { ...grid, values: grid.values.map((x) => x - state.iso) };
  v.signedField(shifted, [grid.x0, grid.y0], grid.h, 3, '--inside', '--outside', true, 0.35);

  const lines: [XY, XY][] = [];
  for (let i = 0; i < grid.width; i++) lines.push([node(i, 0), node(i, grid.height - 1)]);
  for (let j = 0; j < grid.height; j++) lines.push([node(0, j), node(grid.width - 1, j)]);
  v.segments(lines, '--viz-grid', 1);

  if (f && state.showTrue && !edited) drawTrueCurve(v, f);
  v.segments(
    contour.map(([a, b]) => [toWorld(a), toWorld(b)]),
    '--contour',
    2.5,
  );
  v.dots(
    contour.flatMap(([a, b]) => [toWorld(a), toWorld(b)]),
    '--contour',
    2.5,
  );

  const [ci, cj] = cell;
  v.polyline([node(ci, cj), node(ci + 1, cj), node(ci + 1, cj + 1), node(ci, cj + 1)], '--accent', 2.5, [], true);

  const r = grid.h * v.scale > 30 ? 4.5 : 3;
  const inside: XY[] = [];
  const outside: XY[] = [];
  for (let j = 0; j < grid.height; j++) for (let i = 0; i < grid.width; i++) (valueAt(i, j) < state.iso ? inside : outside).push(node(i, j));
  v.dots(inside, '--inside', r);
  v.dots(outside, '--bg-elev', r);
  v.dots(outside, '--outside', r, true);
  if (state.showValues && grid.h * v.scale >= 40)
    for (let j = 0; j < grid.height; j++)
      for (let i = 0; i < grid.width; i++)
        v.text(label(valueAt(i, j)), node(i, j), '--fg-muted', { font: '500 10px system-ui, sans-serif', align: 'left', baseline: 'bottom', dx: 4, dy: -3, halo: true });
}

/** The zero set of f − c, traced on a fine grid. */
function drawTrueCurve(v: SceneCanvas, f: (x: number, y: number) => number): void {
  const cells = 160;
  const fine = sampleGrid((x, y) => f(x, y) - state.iso, cells);
  const segs = isoContour(fine).map(([a, b]): [XY, XY] => [
    [fine.x0 + a[0] * fine.h, fine.y0 + a[1] * fine.h],
    [fine.x0 + b[0] * fine.h, fine.y0 + b[1] * fine.h],
  ]);
  v.segments(segs, '--fg-muted', 1.5, [5, 4]);
}

/** One cell in unit coordinates: corners, crossings and segments. `values` labels the corners and the edges. */
function drawCell(v: SceneCanvas, f: number[], opts: { values: boolean; alternative?: boolean }): void {
  const iso = opts.values ? state.iso : 0;
  const code = caseIndex(f, iso);
  v.clear();
  v.polyline([...CORNERS], '--viz-grid', opts.values ? 2 : 1.5, [], true);
  const placement = opts.values ? state.placement : 'midpoint';
  if (opts.alternative && isSaddle(code)) {
    const other = cellEdges(f, iso, state.saddle === 'join' ? 'separate' : 'join');
    v.segments(
      other.map(([a, b]) => [edgePoint(f, a, iso, placement), edgePoint(f, b, iso, placement)]),
      '--fg-faint',
      1.5,
      [3, 3],
    );
  }
  const edges = cellEdges(f, iso, state.saddle);
  v.segments(
    edges.map(([a, b]) => [edgePoint(f, a, iso, placement), edgePoint(f, b, iso, placement)]),
    '--contour',
    opts.values ? 3 : 2,
  );
  const crossings = [0, 1, 2, 3].filter((k) => (f[k] < iso) !== (f[(k + 1) % 4] < iso));
  v.dots(
    crossings.map((k) => edgePoint(f, k, iso, placement)),
    '--contour',
    opts.values ? 4 : 2.5,
  );
  const r = opts.values ? 7 : 5;
  CORNERS.forEach((p, k) => {
    if (f[k] < iso) v.dots([p], '--inside', r);
    else {
      v.dots([p], '--bg-elev', r);
      v.dots([p], '--outside', r, true);
    }
  });
  if (!opts.values) return;

  const font = '600 13px system-ui, sans-serif';
  const away: XY[] = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  CORNERS.forEach((p, k) =>
    v.text(`f${'₀₁₂₃'[k]} = ${state.preset === 'integers' ? label(f[k]) : fmt(f[k], 2).replace('-', '−')}`, p, '--fg', { font, dx: away[k][0] * 2, dy: -away[k][1] * 20, align: away[k][0] < 0 ? 'left' : 'right' }),
  );
  for (const k of crossings) {
    const t = placement === 'midpoint' ? 0.5 : edgeFraction(f[k], f[(k + 1) % 4], iso);
    const p = edgePoint(f, k, iso, placement);
    const normal: XY = [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ][k] as XY;
    v.text(`t = ${fmt(t, 2)}`, p, '--contour', { font: '600 12px system-ui, sans-serif', dx: normal[0] * 32, dy: normal[1] * 16, halo: true });
  }
  if (isSaddle(code)) {
    const center = (f[0] + f[1] + f[2] + f[3]) / 4;
    v.dots([[0.5, 0.5]], center < iso ? '--inside' : '--outside', 4);
    v.text(`f̄ = ${label(center)}`, [0.5, 0.5], '--fg', { font, dy: 16, halo: true });
  }
  // Corner numbers inside the square.
  CORNERS.forEach((p, k) =>
    v.text(String(k), p, '--fg-faint', { font: '600 11px system-ui, sans-serif', dx: -away[k][0] * 14, dy: away[k][1] * 14 }),
  );
}

function drawCases(code: number | null): void {
  caseViews.forEach(({ fig, view }, k) => {
    const f = [0, 1, 2, 3].map((b) => ((k >> b) & 1 ? -1 : 1));
    // With corner values ±1 a saddle's center value is 0, which counts as outside; the other choice is dashed.
    drawCell(view, f, { values: false, alternative: true });
    fig.classList.toggle('is-current', k === code);
  });
}

function renderValues(f: number[]): void {
  const iso = state.iso;
  const code = caseIndex(f, iso);
  const bits = code.toString(2).padStart(4, '0');
  const crossings = [0, 1, 2, 3].filter((k) => (f[k] < iso) !== (f[(k + 1) % 4] < iso));
  const [ci, cj] = cell;
  const corner = (k: number) => node(ci + CORNERS[k][0], cj + CORNERS[k][1]);
  const rows = crossings.map((k) => {
    const [a, b] = [k, (k + 1) % 4];
    const t = state.placement === 'midpoint' ? 0.5 : edgeFraction(f[a], f[b], iso);
    const [xa, xb] = [corner(a), corner(b)];
    const x: XY = [xa[0] + t * (xb[0] - xa[0]), xa[1] + t * (xb[1] - xa[1])];
    const tTex =
      state.placement === 'midpoint'
        ? `t = 0.5`
        : `t = \\frac{c - f_${a}}{f_${b} - f_${a}} = \\frac{${fmt(iso, 2)} - (${fmt(f[a], 2)})}{${fmt(f[b], 2)} - (${fmt(f[a], 2)})} = ${fmt(t, 3)}`;
    return eq(`\\text{edge } ${a}{\\to}${b}:\\; ${tTex},\\quad \\mathbf{x} = (${fmt(x[0], 3)},\\ ${fmt(x[1], 3)})`);
  });
  let saddle = '';
  if (isSaddle(code)) {
    const center = (f[0] + f[1] + f[2] + f[3]) / 4;
    const join = state.saddle === 'join' || (state.saddle === 'center' && center < iso);
    saddle = `${eq(`\\bar f = \\tfrac{1}{4}(f_0 + f_1 + f_2 + f_3) = ${fmt(center, 3)} ${center < iso ? '<' : '\\ge'} c`)}
      <p class="small">Saddle: the inside corners are ${join ? 'joined through the cell' : 'cut off separately'}${state.saddle === 'center' ? ', decided by the center value' : `, by the fixed rule “${state.saddle}”`}.</p>`;
  }
  const contour = isoContour(grid, { iso, saddle: state.saddle, placement: state.placement });
  let crossedCells = 0;
  let saddles = 0;
  for (let j = 0; j + 1 < grid.height; j++)
    for (let i = 0; i + 1 < grid.width; i++) {
      const c = caseIndex(cellValues(grid, i, j)!, iso);
      if (c !== 0 && c !== 15) crossedCells++;
      if (isSaddle(c)) saddles++;
    }
  values.innerHTML = `
    <div class="value-grid">
      <div class="value-block">
        <h3>Cell (${ci}, ${cj}), c = ${fmt(iso, 2)}</h3>
        ${eq(`(f_0, f_1, f_2, f_3) = (${f.map((x) => fmt(x, 2)).join(',\\ ')})`)}
        ${eq(`\\text{case} = \\textstyle\\sum_k 2^k\\,[f_k < c] = ${bits}_2 = \\htmlClass{result}{${code}}`)}
        ${crossings.length ? rows.join('') : `<p class="small muted">No edge is crossed: the cell is entirely ${code === 15 ? 'inside' : 'outside'}.</p>`}
        ${saddle}
      </div>
      <div class="value-block">
        <h3>Whole grid</h3>
        ${eq(`${grid.width} \\times ${grid.height} \\text{ nodes},\\; h = ${fmt(grid.h, 3)}`)}
        <p class="small">${crossedCells} cells crossed, ${saddles} saddle cell${saddles === 1 ? '' : 's'}, ${contour.length} segments.</p>
        <p class="small muted">${edited ? 'Values edited by hand, so the true curve is not shown.' : presetFunction(state.preset) ? `Domain ${renderTex(`[${DOMAIN.x[0]}, ${DOMAIN.x[1]}] \\times [${grid.y0.toFixed(2)}, ${(-grid.y0).toFixed(2)}]`)}.` : 'Random integer values, no underlying function.'}</p>
      </div>
    </div>`;
}

function update(): void {
  newValues.hidden = state.preset !== 'integers';
  const f = cellValues(grid, ...cell)!;
  cellCaption.textContent = `(${cell[0]}, ${cell[1]}), case ${caseIndex(f, state.iso)}`;
  drawGrid();
  drawCell(cellView, f, { values: true });
  drawCases(caseIndex(f, state.iso));
  renderValues(f);
}
const schedule = perFrame(update);

onThemeChange(schedule);
update();
