import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { archiveForm, styleFromTokens } from '../src/lib/archive-form';
import { toRows, type ArchiveDataset } from '../src/lib/archive';
import { readTokens } from '../src/lib/color';
import { polarForm } from '../src/lib/hero-motion';

// Reads where the vertex shader really puts every particle. The page runs as it ships: before it
// loads, each WebGL program is told to also write its positions to a buffer (transform feedback),
// and the buffer is read back for the frames a test asks about. So these tests hold for the
// shader itself, and not for a copy of its arithmetic.

const rows = toRows(
  JSON.parse(readFileSync('src/data/commits.json', 'utf8')) as ArchiveDataset,
);
const form = archiveForm(
  rows,
  styleFromTokens(readTokens(readFileSync('src/styles/tokens.css', 'utf8'))),
);
/** The rest pose, index-aligned with what `readParticles` returns. */
export const polar = polarForm(form, rows);
export const rings = form.rings;
/** Each line's ring, as an index into `rings`. */
export const ringOfLine = Uint8Array.from(
  polar.lines.commit,
  (commit) => polar.ring[commit],
);

/** One frame, in polar coordinates around the disc's center. NaN where a particle isn't out yet. */
export interface Snapshot {
  /** Radius (CSS pixels) and angle (radians clockwise from 12 o'clock) per line, then per star. */
  lines: Float32Array;
  stars: Float32Array;
  /** The disc's radius in CSS pixels. */
  radius: number;
}

/** What a stretch of frames looked like, over every line and star. */
export interface Watched {
  frames: number;
  /** Steps from one frame to the next that turned a particle back by more than a hair. */
  backward: number;
  /** The largest such step, in CSS pixels along the ring. */
  worst: number;
}

interface Probe {
  read(): Promise<{ lines: string; stars: string; radius: number }>;
  watch(): void;
  watched(): Watched;
}
type Probed = Window & { particles: Probe };

/** Call before the page loads. */
export async function probeParticles(page: Page) {
  await page.addInitScript(() => {
    const gl2 = WebGL2RenderingContext.prototype;
    const { linkProgram, drawArrays, clear } = gl2;
    type Set = 'lines' | 'stars';
    type Listener = (set: Set, polar: Float32Array, radius: number) => void;
    const listeners = new Set<Listener>();
    let draws = 0;
    let feedback: [WebGLTransformFeedback, WebGLBuffer] | undefined;

    gl2.linkProgram = function (program) {
      this.transformFeedbackVaryings(
        program,
        ['gl_Position'],
        this.INTERLEAVED_ATTRIBS,
      );
      linkProgram.call(this, program);
    };
    gl2.clear = function (mask) {
      draws = 0;
      clear.call(this, mask);
    };
    /** The disc on the canvas, in CSS pixels: the poster under it was placed by the same numbers. */
    const disc = (canvas: HTMLCanvasElement) => {
      const comp = document.querySelector<HTMLElement>('.comp')!;
      const image = comp.querySelector('img')!.getBoundingClientRect();
      const box = canvas.getBoundingClientRect();
      const style = getComputedStyle(comp);
      const crop = (name: string) => Number(style.getPropertyValue(name));
      const radius = image.width / crop('--width');
      return {
        radius,
        x: image.left - box.left - crop('--left') * radius,
        y: image.top - box.top - crop('--top') * radius,
        width: box.width,
        height: box.height,
      };
    };
    gl2.drawArrays = function (mode, first, count) {
      const set = (['lines', 'stars'] as const)[draws++];
      if (!set || !listeners.size)
        return drawArrays.call(this, mode, first, count);
      feedback ??= [this.createTransformFeedback(), this.createBuffer()];
      const [transform, buffer] = feedback;
      const target = this.TRANSFORM_FEEDBACK_BUFFER;
      this.bindTransformFeedback(this.TRANSFORM_FEEDBACK, transform);
      this.bindBufferBase(target, 0, buffer);
      this.bufferData(target, count * 16, this.STREAM_READ);
      this.beginTransformFeedback(mode);
      drawArrays.call(this, mode, first, count);
      this.endTransformFeedback();
      const at = new Float32Array(count * 4);
      this.getBufferSubData(target, 0, at);
      this.bindBufferBase(target, 0, null);
      this.bindTransformFeedback(this.TRANSFORM_FEEDBACK, null);

      const { x, y, width, height, radius } = disc(
        this.canvas as HTMLCanvasElement,
      );
      const polar = new Float32Array(count * 2);
      for (let i = 0; i < count; i++) {
        const [px, py] = [at[i * 4], at[i * 4 + 1]];
        const right = ((px + 1) / 2) * width - x;
        const up = y - ((1 - py) / 2) * height;
        // The shader parks what isn't out yet at exactly (2, 2).
        const out = px !== 2 || py !== 2;
        polar[i * 2] = out ? Math.hypot(right, up) : NaN;
        polar[i * 2 + 1] = out ? Math.atan2(right, up) : NaN;
      }
      for (const listener of listeners) listener(set, polar, radius);
    };

    const encode = (values: Float32Array) => {
      const bytes = new Uint8Array(values.buffer);
      let text = '';
      for (let i = 0; i < bytes.length; i += 0x8000)
        text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(text);
    };
    let state = { frames: 0, backward: 0, worst: 0 };
    let before: Partial<Record<Set, Float32Array>> = {};
    const compare: Listener = (set, polar) => {
      const last = before[set];
      before[set] = polar;
      if (set === 'lines') state.frames++;
      if (!last) return;
      for (let i = 0; i < polar.length; i += 2) {
        let step = polar[i + 1] - last[i + 1];
        if (step > Math.PI) step -= 2 * Math.PI;
        if (step < -Math.PI) step += 2 * Math.PI;
        // Rounding in 32-bit floats moves a particle by up to a hundredth of a pixel.
        const back = -step * polar[i];
        if (back > 0.05) state.backward++;
        if (back > state.worst) state.worst = back;
      }
    };
    const particles: Probe = {
      read: () =>
        new Promise((resolve) => {
          let lines: string | undefined;
          const listener: Listener = (set, polar, radius) => {
            if (set === 'lines') lines = encode(polar);
            else if (lines) {
              listeners.delete(listener);
              resolve({ lines, stars: encode(polar), radius });
            }
          };
          listeners.add(listener);
          // A paused scene draws again only when something asks for it.
          document.dispatchEvent(new Event('scroll'));
        }),
      watch() {
        state = { frames: 0, backward: 0, worst: 0 };
        before = {};
        listeners.add(compare);
      },
      watched() {
        listeners.delete(compare);
        return state;
      },
    };
    Object.assign(window, { particles });
  });
}

/** Compares every frame from here on with the one before it, until `watched` is asked. */
export const watchParticles = (page: Page) =>
  page.evaluate(() => (window as unknown as Probed).particles.watch());
export const watchedParticles = (page: Page) =>
  page.evaluate(() => (window as unknown as Probed).particles.watched());

/** Every particle's place in the next frame drawn. */
export async function readParticles(page: Page): Promise<Snapshot> {
  const { lines, stars, radius } = await page.evaluate(() =>
    (window as unknown as Probed).particles.read(),
  );
  const decode = (text: string) => {
    const bytes = Buffer.from(text, 'base64');
    return new Float32Array(new Uint8Array(bytes).buffer);
  };
  return { lines: decode(lines), stars: decode(stars), radius };
}
