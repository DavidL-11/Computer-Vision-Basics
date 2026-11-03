// The patterns of both codes as a table: one row per pattern (bit), one column per projector stripe, bright where the
// pattern is on. The patterns projected so far are drawn fully, the current one is outlined, and the selected pixel's
// true stripe and the stripes decoded with each code are marked.

import { cssColor, onThemeChange } from '../../src/shared/theme';
import { type Code, bitOf, codeWord } from './codes';

export interface TableState {
  n: number;
  /** Patterns projected so far. */
  k: number;
  /** The code being projected. */
  code: Code;
  /** True stripe of the selected pixel, and what each code decoded there (−1: none). */
  truth: number;
  decoded: Record<Code, number>;
}

const ROW = 11;
const GAP = 34;
const LEFT = 64;
const TOP = 20;
const CODES: Code[] = ['binary', 'gray'];
const NAMES: Record<Code, string> = { binary: 'binary', gray: 'Gray' };

export class CodeTable {
  private canvas = document.createElement('canvas');
  private ctx = this.canvas.getContext('2d')!;
  private last: TableState | null = null;

  constructor(container: HTMLElement) {
    this.canvas.className = 'diagram-canvas';
    container.append(this.canvas);
    new ResizeObserver(() => this.draw()).observe(this.canvas);
    onThemeChange(() => this.draw());
  }

  render(s: TableState): void {
    this.last = s;
    this.canvas.style.height = `${TOP + 2 * s.n * ROW + GAP + 22}px`;
    this.draw();
  }

  private draw(): void {
    const s = this.last;
    const width = this.canvas.clientWidth;
    const height = this.canvas.clientHeight;
    if (!s || width === 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
    const { ctx } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = cssColor('--bg-elev');
    ctx.fillRect(0, 0, width, height);

    const stripes = 1 << s.n;
    const cell = (width - LEFT - 12) / stripes;
    const X = (stripe: number) => LEFT + stripe * cell;
    const on = cssColor('--pattern-on'), off = cssColor('--pattern-off');
    ctx.font = '12px system-ui, sans-serif';
    ctx.textBaseline = 'middle';

    CODES.forEach((code, c) => {
      const top = TOP + c * (s.n * ROW + GAP);
      ctx.fillStyle = cssColor(code === s.code ? '--fg' : '--fg-muted');
      ctx.textAlign = 'left';
      ctx.fillText(NAMES[code], 8, top + (s.n * ROW) / 2);
      for (let i = 0; i < s.n; i++) {
        // Patterns not projected yet are faint.
        ctx.globalAlpha = i < s.k ? 1 : 0.25;
        for (let st = 0; st < stripes; st++) {
          ctx.fillStyle = bitOf(codeWord(st, code), i, s.n) ? on : off;
          ctx.fillRect(X(st), top + i * ROW, Math.ceil(cell + 0.5), ROW - 1);
        }
      }
      ctx.globalAlpha = 1;
      if (code === s.code) {
        ctx.strokeStyle = cssColor('--accent');
        ctx.lineWidth = 2;
        ctx.strokeRect(X(0) - 1, top + (s.k - 1) * ROW - 1, stripes * cell + 2, ROW + 1);
      }
      // The selected pixel: its true stripe, and the stripe this code decoded.
      if (s.truth >= 0) {
        ctx.strokeStyle = cssColor('--fg');
        ctx.lineWidth = 1.5;
        ctx.strokeRect(X(s.truth) - 0.5, top - 4, cell + 1, s.n * ROW + 7);
      }
      const d = s.decoded[code];
      if (d >= 0) {
        const wrong = Math.abs(d - s.truth) > 1;
        ctx.fillStyle = cssColor(wrong ? '--viz-highlight' : '--accent');
        const x = X(d) + cell / 2, y = top + s.n * ROW + 5;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x - 5, y + 8);
        ctx.lineTo(x + 5, y + 8);
        ctx.closePath();
        ctx.fill();
      }
    });

    ctx.fillStyle = cssColor('--fg-muted');
    ctx.textAlign = 'center';
    ctx.fillText('stripe 0', X(0) + 18, 9);
    ctx.fillText(`stripe ${stripes - 1}`, X(stripes) - 24, 9);
  }
}
