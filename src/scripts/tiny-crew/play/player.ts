/**
 * Plays a scene in its part of the page: fits it to the window, runs it only while somebody can see it, and
 * keeps it fast by drawing fewer pixels when frames come late.
 */
import type { Layout } from '../layouts';
import type { Window } from './view';

export interface Scene {
  frame(window: Window, ratio: number): void;
  tick(dt: number): void;
  draw(): void;
  dispose(): void;
}

/** Canvas pixels to a CSS pixel, from fine to coarse. */
const RATIOS = [1.5, 1.25, 1, 0.8];
/** Never more pixels than this, however large the window is. */
const MOST = 5e6;
/** Frames in one measurement, and the rates below which it draws fewer pixels, or gives up. */
const SPAN = 50;
const GOOD = 53;
const POOR = 20;
/** Measurements in a row without a late frame before it tries more pixels again, and how often it does. */
const CALM = 8;
const TRIES = 2;

export class Player {
  /** Frames a second: over the last second, and the slowest second so far. */
  fps = 0;
  lowest = Infinity;
  ratio = 1;
  /** CSS pixels to one of the design's, and where the design's left edge is. */
  scale = 1;
  left = 0;
  /** After every frame: labels follow what they belong to. */
  onFrame: () => void = () => undefined;
  /** Not even few pixels are fast enough here. */
  onSlow: () => void = () => undefined;
  private held = false;
  private seen = false;
  private step = 0;
  private request = 0;
  private last = 0;
  private spans: number[] = [];
  private skip = 0;
  private second = { frames: 0, from: 0, warm: 0 };
  private before = 0;
  private fixed = false;
  private poor = 0;
  private steady = 0;
  private tries = TRIES;
  private watch: IntersectionObserver;
  private size: ResizeObserver;

  constructor(
    readonly box: HTMLElement,
    readonly layout: Layout,
    readonly scene: Scene,
  ) {
    this.size = new ResizeObserver(() => this.fit());
    this.size.observe(box);
    this.watch = new IntersectionObserver((entries) => {
      this.seen = !!entries.at(-1)?.isIntersecting;
      this.wake();
    });
    this.watch.observe(box);
    document.addEventListener('visibilitychange', this.wake);
    this.fit();
  }

  /** Stopped by the visitor: the picture stays, and moves again when they say so. */
  get paused(): boolean {
    return this.held;
  }
  set paused(held: boolean) {
    this.held = held;
    this.wake();
  }

  /** A place in the window, in the design's pixels. */
  at({
    clientX,
    clientY,
  }: {
    clientX: number;
    clientY: number;
  }): [number, number] {
    const { left, top } = this.box.getBoundingClientRect();
    return [(clientX - left - this.left) / this.scale, (clientY - top) / this.scale]; // prettier-ignore
  }

  /** The same rule as --u in tiny-crew.css, so the picture lies exactly under the page's own text. */
  private fit(): void {
    const { width, height } = this.box.getBoundingClientRect();
    if (!width || !height) return;
    const { layout } = this;
    const { plate } = layout;
    this.scale = Math.max(Math.min(width / layout.width, height / layout.height), width / plate.width); // prettier-ignore
    this.left = (width - layout.width * this.scale) / 2;
    const most = Math.min(devicePixelRatio, Math.sqrt(MOST / (width * height)));
    this.ratio = Math.min(RATIOS[this.step]!, most);
    this.scene.frame({ x: -this.left / this.scale, y: 0, width: width / this.scale, height: height / this.scale, scale: this.scale }, this.ratio); // prettier-ignore
    this.scene.draw(); // A canvas that changes its size is empty
    this.onFrame();
  }

  private wake = (): void => {
    const run = this.seen && !this.held && !document.hidden;
    if (run === !!this.request) return;
    cancelAnimationFrame(this.request);
    this.request = 0;
    this.last = 0;
    this.spans = [];
    this.skip = 24; // The first frames wait for shaders and pictures
    this.before = 0;
    this.second = { frames: 0, from: 0, warm: 0 };
    if (run) this.request = requestAnimationFrame(this.turn);
  };

  private turn = (now: number): void => {
    this.request = requestAnimationFrame(this.turn);
    const span = now - this.last;
    // A display that refreshes 120 times a second gets every other frame.
    if (this.last && span < 9.5) return;
    if (this.last) {
      this.scene.tick(Math.min(span / 1000, 0.05));
      this.measure(now, span);
    }
    this.last = now;
    this.scene.draw();
    this.onFrame();
  };

  private measure(now: number, span: number): void {
    const { second, spans } = this;
    second.from ||= now;
    second.frames++;
    if (now - second.from >= 1000) {
      this.fps = (second.frames * 1000) / (now - second.from);
      // The first seconds are loading, not playing.
      if (second.warm++ > 1) this.lowest = Math.min(this.lowest, this.fps);
      second.from = now;
      second.frames = 0;
    }
    if (this.skip-- > 0) return;
    spans.push(span);
    if (spans.length < SPAN) return;
    const rate = (1000 * SPAN) / spans.reduce((sum, x) => sum + x, 0);
    this.spans = [];
    this.judge(rate);
  }

  private judge(rate: number): void {
    if (this.before) {
      // Fewer pixels, hardly faster: they are not what takes the time (a phone that saves power, say).
      if (rate < this.before * 1.08) {
        this.step--;
        this.fixed = true;
        this.fit();
      }
      this.before = 0;
      return;
    }
    if (rate < GOOD && !this.fixed && this.step < RATIOS.length - 1) {
      this.before = rate;
      this.steady = 0;
      this.step++;
      this.fit();
      return;
    }
    // It may have been something else for a moment, such as another program.
    this.steady = rate < GOOD ? 0 : this.steady + 1;
    if (this.steady >= CALM && this.step > 0 && this.tries > 0) {
      this.tries--;
      this.steady = 0;
      this.step--;
      this.fit();
    }
    this.poor = rate < POOR ? this.poor + 1 : 0;
    if (this.poor > 1) this.onSlow();
  }

  /** Measure afresh, for a new try. */
  clear(): void {
    this.lowest = Infinity;
    this.second.warm = 0;
  }

  dispose(): void {
    cancelAnimationFrame(this.request);
    this.size.disconnect();
    this.watch.disconnect();
    document.removeEventListener('visibilitychange', this.wake);
    this.scene.dispose();
  }
}
