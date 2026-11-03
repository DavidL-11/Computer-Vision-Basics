import { Controls } from '../../src/shared/controls';
import { random } from '../../src/shared/noise';
import { initPage } from '../../src/shared/page';
import { perFrame } from '../../src/shared/pixelView';
import { Plot, ticks } from '../../src/shared/plot';
import { eq, fmt } from '../../src/shared/tex';
import { onThemeChange } from '../../src/shared/theme';
import {
  ambiguityRange,
  amplitudeFromSamples,
  distanceFromPhase,
  distanceFromTime,
  fourSamples,
  phaseFromSamples,
  phaseShift,
  quantize,
  roundTrip,
  wrapPhase,
} from './tof';
import '../../src/shared/styles/demo.css';

initPage({ title: 'Time of flight', chapterId: 'structured-light' });

/** Pulse width (standard deviation) in ns. */
const PULSE_SIGMA = 0.4;
/** Received signal r(t) = B + a cos(2π f t − φ). */
const B = 0.4, A = 0.25;
const D_MAX = 30;

const pulseDefaults = () => ({ d: 4.2, resolution: 100, jitter: 0, seed: 1 });
const waveDefaults = () => ({ f: 20, dw: 4.2, noise: 0, waveSeed: 1 });
const state = { ...pulseDefaults(), ...waveDefaults() };

const ui = new Controls();
const pulse = ui.panel('pulse-plot');
pulse.addBinding(state, 'd', { label: 'distance d (m)', min: 0.2, max: D_MAX, step: 0.01 });
pulse.addBinding(state, 'resolution', { label: 'timer resolution (ps)', min: 10, max: 2000, step: 10 });
pulse.addBinding(state, 'jitter', { label: 'timing jitter σ (ps)', min: 0, max: 500, step: 5 });
pulse.addButton({ title: 'New measurement' }).on('click', () => {
  state.seed++;
  schedule();
});
pulse.addResetButton(() => {
  Object.assign(state, pulseDefaults());
  ui.refresh();
  schedule();
});

const wave = ui.panel('wave-plot');
wave.addBinding(state, 'f', { label: 'modulation f (MHz)', min: 5, max: 150, step: 1 });
wave.addBinding(state, 'dw', { label: 'distance d (m)', min: 0, max: D_MAX, step: 0.01 });
wave.addBinding(state, 'noise', { label: 'noise on samples σₙ', min: 0, max: 0.1, step: 0.005 });
wave.addButton({ title: 'New noise' }).on('click', () => {
  state.waveSeed++;
  schedule();
});
wave.addResetButton(() => {
  Object.assign(state, waveDefaults());
  ui.refresh();
  schedule();
});

const pulsePlot = new Plot(document.getElementById('pulse-plot')!, 230);
const wavePlot = new Plot(document.getElementById('wave-plot')!, 230);
const rangePlot = new Plot(document.getElementById('range-plot')!, 230);
const pulseValues = document.getElementById('pulse-values')!;
const waveValues = document.getElementById('wave-values')!;

function gauss(seed: number): () => number {
  const rand = random(seed * 7919);
  return () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
}

function updatePulse(): void {
  const dt = roundTrip(state.d);
  const res = state.resolution * 1e-12;
  const measured = quantize(dt + state.jitter * 1e-12 * gauss(state.seed)(), res);
  const dHat = distanceFromTime(measured);
  const ns = dt * 1e9;
  const x1 = Math.max(12, ns * 1.2 + 3);
  // Received pulses get weaker with the distance; the scale is only for display.
  const strength = 0.25 + 0.6 / (1 + state.d / 5);
  const shape = (t: number, t0: number, h: number) => h * Math.exp(-0.5 * ((t - t0) / PULSE_SIGMA) ** 2);
  pulsePlot.render({ x: [-2, x1], y: [0, 1.1] }, (fr) => {
    fr.grid(ticks(0, x1, 10), [0, 0.5, 1], { y: (v) => fmt(v, 1) });
    const steps = (x1 + 2) / (res * 1e9);
    if (steps < 300)
      for (let k = Math.ceil(-2 / (res * 1e9)); k * res * 1e9 <= x1; k++)
        fr.line([[k * res * 1e9, 0], [k * res * 1e9, 0.06]], '--fg-faint', { width: 1 });
    fr.line((t) => shape(t, 0, 1), '--fg-muted');
    fr.line((t) => shape(t, ns, strength), '--accent');
    fr.vline(measured * 1e9, '--viz-highlight', { dash: [5, 4], width: 1.5 });
  });
  pulseValues.innerHTML = `<div class="value-grid">
    <div class="value-block">
      <h3>Round trip</h3>
      ${eq(`\\Delta t = \\frac{2d}{c} = \\frac{2 \\cdot ${fmt(state.d, 2)}\\ \\text{m}}{3.00 \\cdot 10^8\\ \\text{m/s}} = ${fmt(ns, 3)}\\ \\text{ns}`)}
      ${eq(`\\text{measured } \\widehat{\\Delta t} = ${fmt(measured * 1e9, 3)}\\ \\text{ns} \\;\\Rightarrow\\; \\hat d = \\frac{c\\,\\widehat{\\Delta t}}{2} = \\htmlClass{result}{${fmt(dHat, 3)}}\\ \\text{m}`)}
      ${eq(`\\text{error } |\\hat d - d| = ${fmt(Math.abs(dHat - state.d) * 100, 1)}\\ \\text{cm}`)}
    </div>
    <div class="value-block">
      <h3>Precision</h3>
      ${eq(`\\text{one timer step of } ${state.resolution}\\ \\text{ps} = ${fmt(distanceFromTime(res) * 100, 2)}\\ \\text{cm of depth}`)}
      ${eq(`\\text{jitter } ${state.jitter}\\ \\text{ps} \\;\\Rightarrow\\; \\sigma_d = ${fmt(distanceFromTime(state.jitter * 1e-12) * 100, 2)}\\ \\text{cm}`)}
    </div>
  </div>`;
}

function updateWave(): void {
  const f = state.f * 1e6;
  /** Period in ns. */
  const T = 1000 / state.f;
  const phi = phaseShift(state.dw, f);
  const g = gauss(state.waveSeed);
  const r = fourSamples(phi, A, B).map((v) => v + state.noise * g());
  const phiHat = phaseFromSamples(r);
  const dHat = distanceFromPhase(phiHat, f);
  const R = ambiguityRange(f);

  wavePlot.render({ x: [0, 2 * T], y: [0, 1.15] }, (fr) => {
    fr.grid(ticks(0, 2 * T, 8), [0, 0.5, 1], { x: (v) => fmt(v, T < 20 ? 1 : 0), y: (v) => fmt(v, 1) });
    fr.line((t) => 0.6 + 0.45 * Math.cos((2 * Math.PI * t) / T), '--fg-muted');
    fr.line((t) => B + A * Math.cos((2 * Math.PI * t) / T - phi), '--accent');
    for (let k = 0; k < 4; k++) fr.vline((k * T) / 4, '--fg-faint', { dash: [2, 3] });
    fr.stems(r.map((v, k) => [(k * T) / 4, v] as [number, number]), '--viz-points', 4);
    r.forEach((v, k) => fr.label(`r${'₀₁₂₃'[k]}`, (k * T) / 4 + T / 60, v + 0.04, '--viz-points'));
  });

  const yMax = Math.min(D_MAX, R) * 1.08;
  rangePlot.render({ x: [0, D_MAX], y: [0, yMax] }, (fr) => {
    fr.grid(ticks(0, D_MAX, 10), ticks(0, yMax, 4), { y: (v) => fmt(v, yMax < 4 ? 1 : 0) });
    fr.band(0, Math.min(R, D_MAX), '--accent', 0.08);
    fr.line([[0, 0], [yMax, yMax]], '--fg-faint', { width: 1, dash: [5, 4] });
    // The sawtooth d mod R, drawn period by period so that the jumps stay vertical gaps.
    for (let k = 0; k * R < D_MAX; k++) fr.line([[k * R, 0], [Math.min(D_MAX, (k + 1) * R), Math.min(D_MAX, (k + 1) * R) - k * R]], '--accent');
    fr.vline(state.dw, '--fg-muted', { dash: [3, 3] });
    fr.stems([[state.dw, dHat]], '--viz-highlight', 4);
  });

  const candidates = Array.from({ length: Math.ceil(D_MAX / R) }, (_, k) => dHat + k * R).filter((d) => d <= D_MAX);
  waveValues.innerHTML = `<div class="value-grid">
    <div class="value-block">
      <h3>Phase shift</h3>
      ${eq(`\\varphi = \\frac{4\\pi f\\,d}{c} = ${fmt(phi, 3)}\\ \\text{rad} = ${fmt(phi / (2 * Math.PI), 3)} \\text{ periods} \\;\\to\\; ${fmt(wrapPhase(phi), 3)}\\ \\text{rad}`)}
      ${eq(`(r_0, r_1, r_2, r_3) = (${r.map((v) => fmt(v, 3)).join(',\\ ')})`)}
      ${eq(`\\hat\\varphi = \\operatorname{atan2}(r_1 - r_3,\\ r_0 - r_2) = ${fmt(phiHat, 3)}\\ \\text{rad},\\quad \\hat a = ${fmt(amplitudeFromSamples(r), 3)}`)}
      ${eq(`\\hat d = \\frac{c\\,\\hat\\varphi}{4\\pi f} = \\htmlClass{result}{${fmt(dHat, 3)}}\\ \\text{m}`)}
    </div>
    <div class="value-block">
      <h3>Ambiguity</h3>
      ${eq(`R = \\frac{c}{2f} = \\frac{3.00 \\cdot 10^8}{2 \\cdot ${state.f} \\cdot 10^6} = ${fmt(R, 2)}\\ \\text{m}`)}
      ${eq(`\\text{same phase: } d \\in \\{${candidates.slice(0, 6).map((d) => fmt(d, 2)).join(',\\ ')}${candidates.length > 6 ? ',\\ \\dots' : ''}\\}\\ \\text{m}`)}
      ${state.dw >= R ? `<p class="warn">The surface is beyond the ambiguity range: the sensor reports ${fmt(dHat, 2)} m instead of ${fmt(state.dw, 2)} m.</p>` : ''}
    </div>
  </div>`;
}

function update(): void {
  updatePulse();
  updateWave();
}
const schedule = perFrame(update);

ui.on('change', schedule);
onThemeChange(schedule);
update();
