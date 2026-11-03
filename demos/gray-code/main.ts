import { Controls } from '../../src/shared/controls';
import { correlateSeparable, gaussianKernel } from '../../src/shared/filter';
import { type Plane, type RGB, type RGBImage, createImage, planeToImage } from '../../src/shared/image';
import { gaussianNoise } from '../../src/shared/noise';
import { initPage } from '../../src/shared/page';
import { PixelView, type ViewTransform, perFrame } from '../../src/shared/pixelView';
import { Plot, ticks } from '../../src/shared/plot';
import { type Capture, TABLETOP, capture, render, rigDefaults } from '../../src/shared/structuredLight';
import { eq, fmt } from '../../src/shared/tex';
import { cssColor, onThemeChange } from '../../src/shared/theme';
import { CodeTable } from './codeTable';
import { type Code, type Threshold, bitOf, codeWord, decode, decodeWord, pattern, readBits, stripeOf } from './codes';
import '../../src/shared/styles/demo.css';
import './gray-code.css';

initPage({ title: 'Binary & Gray code patterns', chapterId: 'structured-light' });

const RIG = rigDefaults();
const W = RIG.camera.width, H = RIG.camera.height, WP = RIG.projector.width;
const MIN_CONTRAST = 0.05;
const CODES: Code[] = ['binary', 'gray'];
const NAMES: Record<Code, string> = { binary: 'binary', gray: 'Gray' };

const defaults = () => ({
  code: 'gray' as Code,
  n: 6,
  blur: 0.8,
  noise: 0.02,
  ambient: 0.3,
  mode: 'adaptive' as Threshold['mode'],
  fixed: 0.4,
  select: { x: 132, y: 150 },
});
const state = defaults();
/** Patterns projected so far, 1 … n. */
let k = state.n;

const ui = new Controls();
const toolbar = ui.toolbar();
toolbar.addBinding(state, 'code', { label: 'projected code', options: { binary: 'binary', Gray: 'gray' } });
toolbar.addBinding(state, 'n', { label: 'patterns n', min: 3, max: 9, step: 1 }).on('change', () => {
  stop();
  k = state.n;
});
const playButton = toolbar.addButton({ title: 'Play', primary: true, icon: 'play' });
playButton.on('click', () => (timer ? stop() : play()));
toolbar.addButton({ title: 'Next pattern', icon: 'next' }).on('click', () => {
  stop();
  k = (k % state.n) + 1;
  schedule();
});
toolbar.addResetButton(() => {
  stop();
  Object.assign(state, defaults());
  ui.refresh();
  k = state.n;
  schedule();
});

const cam = ui.panel('camera-view');
cam.addBinding(state, 'blur', { label: 'blur σ (px)', min: 0, max: 2.5, step: 0.1 });
cam.addBinding(state, 'noise', { label: 'noise σₙ', min: 0, max: 0.1, step: 0.005 });
cam.addBinding(state, 'ambient', { label: 'ambient light', min: 0, max: 1, step: 0.05 });
const bitsPanel = ui.panel('bits-view');
bitsPanel.addBinding(state, 'mode', { label: 'threshold', options: { fixed: 'fixed', 'white/black': 'adaptive' } });
bitsPanel.addBinding(state, 'fixed', { label: 'fixed threshold', min: 0.05, max: 0.95, step: 0.01 });

let timer = 0;
function play(): void {
  stop();
  k = 0;
  ui.playing(true, 'binary-view');
  playButton.title = 'Stop';
  playButton.icon = 'stop';
  const tick = () => {
    k++;
    schedule();
    if (k >= state.n) stop();
  };
  tick();
  timer = window.setInterval(tick, 700);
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

const getCapture = cached((): Capture => capture(RIG, TABLETOP));
/** True stripe at every pixel center, −1 where the projector does not reach. */
const getTruth = cached(() => Int32Array.from(getCapture('').column, (c) => (Number.isNaN(c) ? -1 : stripeOf(c, WP, state.n))));

interface Images {
  white: Plane;
  black: Plane;
  patterns: Record<Code, Plane[]>;
}

/** Camera images: projector fully on and off, then every pattern of both codes. Each frame gets its own noise. */
const imagesKey = () => [state.n, state.blur, state.noise, state.ambient].join();
const getImages = cached((): Images => {
  const cap = getCapture('');
  const kernel = state.blur > 0 ? gaussianKernel(state.blur) : null;
  let seed = 1;
  const shoot = (p: (up: number) => number) => {
    let I = render(cap, p, state.ambient);
    if (kernel) I = correlateSeparable(I, kernel, kernel, 'clamp');
    return state.noise > 0 ? gaussianNoise(I, state.noise, seed++) : I;
  };
  const white = shoot(() => 1);
  const black = shoot(() => 0);
  const patterns = Object.fromEntries(CODES.map((code) => [code, Array.from({ length: state.n }, (_, i) => shoot(pattern(i, state.n, code, WP)))])) as Images['patterns'];
  return { white, black, patterns };
});

const bitsKey = () => [imagesKey(), state.mode, state.fixed].join();
const getBits = cached((): Record<Code, Int8Array[]> => {
  const { white, black, patterns } = getImages(imagesKey());
  const t: Threshold = { mode: state.mode, value: state.fixed, minContrast: MIN_CONTRAST };
  return Object.fromEntries(CODES.map((code) => [code, patterns[code].map((I) => readBits(I, white, black, t))])) as Record<Code, Int8Array[]>;
});

const tokenRgb = (name: string) => (cssColor(name).match(/[\d.]+/g) ?? ['0', '0', '0']).slice(0, 3).map((v) => Number(v) / 255) as RGB;

const pick = (x: number, y: number) => {
  state.select = { x, y };
  schedule();
};
const views = {
  camera: new PixelView(document.getElementById('camera-view')!, pick),
  bits: new PixelView(document.getElementById('bits-view')!, pick),
  binary: new PixelView(document.getElementById('binary-view')!, pick),
  gray: new PixelView(document.getElementById('gray-view')!, pick),
};
const table = new CodeTable(document.getElementById('code-table')!);
const plot = new Plot(document.getElementById('error-plot')!, 200);
const patternCaption = document.getElementById('pattern-caption')!;
const rowCaption = document.getElementById('row-caption')!;
const values = document.getElementById('values')!;

/** Stripe regions after k patterns as gray levels; shadows and errors of more than one region in color. */
function decodedImage(regions: Int32Array, truth: Int32Array): RGBImage {
  const img = createImage(W, H);
  const shadow = tokenRgb('--viz-object'), wrong = tokenRgb('--viz-highlight');
  const count = 1 << k;
  for (let p = 0; p < W * H; p++) {
    const r = regions[p];
    const rgb: RGB = r < 0 ? shadow : truth[p] >= 0 && Math.abs(r - (truth[p] >> (state.n - k))) > 1 ? wrong : (Array(3).fill(0.12 + (0.88 * (r + 0.5)) / count) as RGB);
    img.data.set(rgb, p * 3);
  }
  return img;
}

function bitsImage(bits: Int8Array): RGBImage {
  const img = createImage(W, H);
  const shadow = tokenRgb('--viz-object');
  bits.forEach((b, p) => img.data.set(b < 0 ? shadow : [b, b, b], p * 3));
  return img;
}

function marker(ctx: CanvasRenderingContext2D, t: ViewTransform): void {
  const [x, y] = t.toView(state.select.x + 0.5, state.select.y + 0.5);
  ctx.strokeStyle = cssColor('--accent');
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, y, 7, 0, 2 * Math.PI);
  ctx.stroke();
}

function update(): void {
  const truth = getTruth(String(state.n));
  const images = getImages(imagesKey());
  const bits = getBits(bitsKey());
  const decoded = Object.fromEntries(CODES.map((code) => [code, decode(bits[code], k, code)])) as Record<Code, Int32Array>;
  const full = Object.fromEntries(CODES.map((code) => [code, k === state.n ? decoded[code] : decode(bits[code], state.n, code)])) as Record<Code, Int32Array>;
  const p = state.select.y * W + state.select.x;

  patternCaption.textContent = `${k} of ${state.n} (${NAMES[state.code]})`;
  rowCaption.textContent = String(state.select.y);
  for (const v of Object.values(views)) v.overlay = marker;
  views.camera.show(planeToImage(images.patterns[state.code][k - 1]));
  views.bits.show(bitsImage(bits[state.code][k - 1]));
  views.binary.show(decodedImage(decoded.binary, truth));
  views.gray.show(decodedImage(decoded.gray, truth));
  table.render({ n: state.n, k, code: state.code, truth: truth[p], decoded: { binary: full.binary[p], gray: full.gray[p] } });
  drawPlot(full, truth);
  renderValues(images, bits, full, truth, p);
}
const schedule = perFrame(update);

function drawPlot(full: Record<Code, Int32Array>, truth: Int32Array): void {
  const y = state.select.y;
  const errors = (code: Code) => {
    const out: [number, number][] = [];
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      if (truth[p] >= 0 && full[code][p] >= 0 && full[code][p] !== truth[p]) out.push([x + 0.5, full[code][p] - truth[p]]);
    }
    return out;
  };
  const e = { binary: errors('binary'), gray: errors('gray') };
  const yMax = Math.max(2, ...[...e.binary, ...e.gray].map(([, v]) => Math.abs(v))) * 1.1;
  plot.render({ x: [0, W], y: [-yMax, yMax] }, (fr) => {
    fr.grid(ticks(0, W, 8), ticks(-yMax, yMax, 6), { y: (v) => fmt(v, 0) });
    fr.vline(state.select.x + 0.5, '--fg-faint', { dash: [4, 4] });
    fr.stems(e.binary, '--viz-points', 3);
    fr.stems(e.gray, '--accent', 3);
  });
}

function renderValues(images: Images, bits: Record<Code, Int8Array[]>, full: Record<Code, Int32Array>, truth: Int32Array, p: number): void {
  const n = state.n;
  const t = state.mode === 'fixed' ? state.fixed : (images.white.data[p] + images.black.data[p]) / 2;
  const read = (code: Code) => bits[code].map((b) => b[p]);
  const word = (bs: number[]) => (bs.some((b) => b < 0) ? '—' : bs.join(''));
  const pixel = `
    ${eq(`I_{\\text{white}} = ${fmt(images.white.data[p], 3)},\\quad I_{\\text{black}} = ${fmt(images.black.data[p], 3)},\\quad \\text{threshold } ${fmt(t, 3)}`)}
    ${CODES.map((code) => {
      const bs = Array.from(read(code));
      const shown = images.patterns[code].map((I, i) => `${fmt(I.data[p], 2)}${i < n - 1 ? ',' : ''}`).join('\\ ');
      const s = full[code][p];
      const expected = truth[p] >= 0 ? Array.from({ length: n }, (_, i) => bitOf(codeWord(truth[p], code), i, n)).join('') : '—';
      const result = s < 0 ? '\\text{no stripe}' : `\\htmlClass{result}{${s}}`;
      const conversion = code === 'gray' && s >= 0 ? `\\;\\xrightarrow{b_i = b_{i-1} \\oplus g_i}\\; ${decodeWord(parseInt(word(bs), 2), 'gray').toString(2).padStart(n, '0')}` : '';
      return `${eq(`\\text{${NAMES[code]}: } I_i = ${shown}`)}
        ${eq(`\\text{read } ${word(bs)}${conversion} = ${result},\\quad \\text{true stripe } ${truth[p] >= 0 ? truth[p] : '—'} = ${expected}`)}`;
    }).join('')}`;

  const rows = CODES.map((code) => {
    let valid = 0, exact = 0, one = 0, gross = 0;
    for (let q = 0; q < W * H; q++) {
      if (truth[q] < 0 || full[code][q] < 0) continue;
      valid++;
      const e = Math.abs(full[code][q] - truth[q]);
      if (e === 0) exact++;
      else if (e === 1) one++;
      else gross++;
    }
    const pct = (v: number) => `${v} <span class="faint">(${fmt((100 * v) / Math.max(1, valid), 1)} %)</span>`;
    return `<tr><th>${NAMES[code]}</th><td>${valid}</td><td>${pct(exact)}</td><td>${pct(one)}</td><td class="${gross ? 'bad' : ''}">${pct(gross)}</td></tr>`;
  });
  values.innerHTML = `<div class="value-grid">
    <div class="value-block"><h3>Pixel (${state.select.x}, ${state.select.y}) after all ${n} patterns</h3>${pixel}</div>
    <div class="value-block">
      <h3>All pixels after ${n} patterns</h3>
      <table class="stats-table">
        <tr><th></th><th>decoded</th><th>exact</th><th>off by 1</th><th>off by more</th></tr>
        ${rows.join('')}
      </table>
      ${eq(`${n} \\text{ patterns} \\Rightarrow 2^{${n}} = ${1 << n} \\text{ stripes of } ${fmt(WP / (1 << n), 1)} \\text{ projector px}`)}
    </div>
  </div>`;
}

ui.on('change', schedule);
onThemeChange(schedule);
update();
