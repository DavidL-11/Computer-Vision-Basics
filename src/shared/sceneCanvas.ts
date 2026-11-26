// A fixed-size 2D canvas in data coordinates with y up and equal scale on both axes, for scenes of points and curves
// that are drawn and picked with the mouse.

import { PlotFrame } from './plot';
import { cssColor } from './theme';

export type XY = [number, number];

export interface SceneCanvasOptions {
  /** Size in CSS pixels; the canvas scales with its container and keeps this aspect ratio. */
  width: number;
  height: number;
  /** Data range of x; the range of y follows from the aspect ratio, centered on `yCenter`. */
  x: [number, number];
  yCenter?: number;
  pad?: number;
}

export interface PointerHandlers {
  down?(p: XY, e: PointerEvent): void;
  move?(p: XY, e: PointerEvent, dragging: boolean): void;
  up?(p: XY, e: PointerEvent): void;
  leave?(): void;
}

export class SceneCanvas {
  readonly canvas = document.createElement('canvas');
  readonly ctx: CanvasRenderingContext2D;
  readonly frame: PlotFrame;
  readonly width: number;
  readonly height: number;

  constructor(container: HTMLElement, opts: SceneCanvasOptions) {
    const pad = opts.pad ?? 0;
    this.width = opts.width;
    this.height = opts.height;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(opts.width * dpr);
    this.canvas.height = Math.round(opts.height * dpr);
    this.canvas.className = 'scene-canvas';
    this.canvas.style.aspectRatio = `${opts.width} / ${opts.height}`;
    this.canvas.style.display = 'block';
    this.canvas.style.width = '100%';
    this.canvas.style.height = 'auto';
    this.ctx = this.canvas.getContext('2d')!;
    this.ctx.scale(dpr, dpr);
    const areaW = opts.width - 2 * pad;
    const areaH = opts.height - 2 * pad;
    const halfY = ((opts.x[1] - opts.x[0]) * areaH) / areaW / 2;
    const yc = opts.yCenter ?? 0;
    this.frame = new PlotFrame(this.ctx, { x: opts.x, y: [yc - halfY, yc + halfY] }, pad, pad, areaW, areaH);
    container.append(this.canvas);
  }

  /** Pixels per data unit. */
  get scale(): number {
    return this.frame.width / (this.frame.range.x[1] - this.frame.range.x[0]);
  }

  toData(e: { clientX: number; clientY: number }): XY {
    const rect = this.canvas.getBoundingClientRect();
    const u = ((e.clientX - rect.left) / rect.width) * this.width;
    const v = ((e.clientY - rect.top) / rect.height) * this.height;
    const { range, left, top, width, height } = this.frame;
    return [range.x[0] + ((u - left) / width) * (range.x[1] - range.x[0]), range.y[1] - ((v - top) / height) * (range.y[1] - range.y[0])];
  }

  /** Distance in CSS pixels between two data points. */
  pixelDistance(a: XY, b: XY): number {
    return Math.hypot(this.frame.X(a[0]) - this.frame.X(b[0]), this.frame.Y(a[1]) - this.frame.Y(b[1]));
  }

  listen(h: PointerHandlers): void {
    const c = this.canvas;
    c.style.touchAction = 'none';
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      h.down?.(this.toData(e), e);
    });
    c.addEventListener('pointermove', (e) => h.move?.(this.toData(e), e, c.hasPointerCapture(e.pointerId)));
    c.addEventListener('pointerup', (e) => h.up?.(this.toData(e), e));
    c.addEventListener('pointerleave', () => h.leave?.());
  }

  clear(color = '--bg-elev'): void {
    this.ctx.fillStyle = cssColor(color);
    this.ctx.fillRect(0, 0, this.width, this.height);
  }

  /** Line segments in data coordinates. */
  segments(segs: readonly (readonly [XY, XY])[], color: string, width = 2, dash: number[] = []): void {
    const { ctx, frame: f } = this;
    ctx.save();
    ctx.strokeStyle = cssColor(color);
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.setLineDash(dash);
    ctx.beginPath();
    for (const [a, b] of segs) {
      ctx.moveTo(f.X(a[0]), f.Y(a[1]));
      ctx.lineTo(f.X(b[0]), f.Y(b[1]));
    }
    ctx.stroke();
    ctx.restore();
  }

  /** Filled dots of a radius in CSS pixels; `stroke` draws rings instead. */
  dots(points: readonly XY[], color: string, radius = 3, stroke = false): void {
    const { ctx, frame: f } = this;
    ctx.save();
    ctx.fillStyle = ctx.strokeStyle = cssColor(color);
    ctx.lineWidth = 1.5;
    for (const [x, y] of points) {
      ctx.beginPath();
      ctx.arc(f.X(x), f.Y(y), radius, 0, 2 * Math.PI);
      if (stroke) ctx.stroke();
      else ctx.fill();
    }
    ctx.restore();
  }

  polyline(points: readonly XY[], color: string, width = 2, dash: number[] = [], closed = false): void {
    const { ctx, frame: f } = this;
    ctx.save();
    ctx.strokeStyle = cssColor(color);
    ctx.lineWidth = width;
    ctx.lineJoin = 'round';
    ctx.setLineDash(dash);
    ctx.beginPath();
    for (const [x, y] of points) ctx.lineTo(f.X(x), f.Y(y));
    if (closed) ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }

  /**
   * Values on a grid of nodes (node (i, j) at origin + h·(i, j), row-major as in marchingSquares.ts), colored from
   * `negative` through the background at 0 to `positive`, saturating at ±range. NaN nodes stay transparent. With
   * `smooth`, the colors are interpolated between nodes; otherwise each node fills a square of side h.
   */
  signedField(
    grid: { width: number; height: number; values: ArrayLike<number> },
    origin: XY,
    h: number,
    range: number,
    negative: string,
    positive: string,
    smooth = true,
    alpha = 1,
  ): void {
    const { width, height, values } = grid;
    const rgb = (token: string) => (cssColor(token).match(/[\d.]+/g) ?? ['0', '0', '0']).slice(0, 3).map(Number);
    const [neg, pos, bg] = [rgb(negative), rgb(positive), rgb('--bg-elev')];
    const img = new ImageData(width, height);
    for (let j = 0; j < height; j++) {
      for (let i = 0; i < width; i++) {
        const v = values[j * width + i];
        const o = ((height - 1 - j) * width + i) * 4;
        if (Number.isNaN(v)) continue;
        const t = Math.min(1, Math.abs(v) / range);
        const c = v < 0 ? neg : pos;
        for (let k = 0; k < 3; k++) img.data[o + k] = Math.round(bg[k] + (c[k] - bg[k]) * t);
        img.data[o + 3] = Math.round(255 * alpha);
      }
    }
    const tmp = document.createElement('canvas');
    tmp.width = width;
    tmp.height = height;
    tmp.getContext('2d')!.putImageData(img, 0, 0);
    const { ctx, frame: f } = this;
    ctx.save();
    ctx.imageSmoothingEnabled = smooth;
    const [x0, y0] = [origin[0] - h / 2, origin[1] - h / 2];
    const [x1, y1] = [origin[0] + (width - 0.5) * h, origin[1] + (height - 0.5) * h];
    ctx.beginPath();
    // With smoothing, only the area between the outer nodes holds interpolated colors.
    const inset = smooth ? h / 2 : 0;
    ctx.rect(f.X(x0 + inset), f.Y(y1 - inset), f.X(x1 - inset) - f.X(x0 + inset), f.Y(y0 + inset) - f.Y(y1 - inset));
    ctx.clip();
    ctx.drawImage(tmp, f.X(x0), f.Y(y1), f.X(x1) - f.X(x0), f.Y(y0) - f.Y(y1));
    ctx.restore();
  }

  text(s: string, at: XY, color: string, opts: { font?: string; align?: CanvasTextAlign; baseline?: CanvasTextBaseline; dx?: number; dy?: number; halo?: boolean } = {}): void {
    const { ctx, frame: f } = this;
    ctx.save();
    ctx.font = opts.font ?? '600 11px system-ui, sans-serif';
    ctx.textAlign = opts.align ?? 'center';
    ctx.textBaseline = opts.baseline ?? 'middle';
    const [x, y] = [f.X(at[0]) + (opts.dx ?? 0), f.Y(at[1]) + (opts.dy ?? 0)];
    if (opts.halo) {
      ctx.strokeStyle = cssColor('--bg-elev');
      ctx.lineWidth = 3;
      ctx.lineJoin = 'round';
      ctx.strokeText(s, x, y);
    }
    ctx.fillStyle = cssColor(color);
    ctx.fillText(s, x, y);
    ctx.restore();
  }
}
