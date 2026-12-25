// Draws points of light the way the canvas at /lab/direction does (src/scripts/direction/shaders.ts),
// but on the CPU, for pictures that never move. Light adds up as an amount and a place on the
// copper-to-ice ramp, never as red, green and blue: copper over ice turns cream, not purple, and
// whatever is dense glows.
import type { Rgb } from '../../src/lib/color.ts';

export interface Finish {
  /** What the light is multiplied by before it is shown. */
  exposure: number;
  /** How much of the glow around the light is added. */
  glow: number;
  /** The two ends and the middle of the ramp, as sRGB bytes. */
  ramp: [copper: Rgb, cream: Rgb, ice: Rgb];
  /** How far in from each side the picture has faded in, as shares of it: top, right, bottom, left. */
  edges: [number, number, number, number];
}

const toLinear = (byte: number) => {
  const v = byte / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const smoothstep = (from: number, to: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

interface Grid {
  width: number;
  height: number;
  data: Float32Array;
}
const TENT = [1, 3, 3, 1];
/** Half the size, each value a soft mean of 16. */
function halved({ width, height, data }: Grid): Grid {
  const [w, h] = [Math.max(1, width >> 1), Math.max(1, height >> 1)];
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let j = 0; j < 4; j++) {
        const row = Math.min(height - 1, Math.max(0, y * 2 + j - 1)) * width;
        for (let i = 0; i < 4; i++)
          sum +=
            data[row + Math.min(width - 1, Math.max(0, x * 2 + i - 1))] *
            TENT[i] *
            TENT[j];
      }
      out[y * w + x] = sum / 64;
    }
  return { width: w, height: h, data: out };
}
/** As large as another grid: read between four values, and softened by one value to every side. */
function doubled(from: Grid, { width, height }: Omit<Grid, 'data'>): Grid {
  const soft = new Float32Array(from.data.length);
  const at = (x: number, y: number) =>
    from.data[
      Math.min(from.height - 1, Math.max(0, y)) * from.width +
        Math.min(from.width - 1, Math.max(0, x))
    ];
  for (let y = 0; y < from.height; y++)
    for (let x = 0; x < from.width; x++)
      soft[y * from.width + x] =
        (4 * at(x, y) +
          2 * (at(x - 1, y) + at(x + 1, y) + at(x, y - 1) + at(x, y + 1)) +
          at(x - 1, y - 1) +
          at(x + 1, y - 1) +
          at(x - 1, y + 1) +
          at(x + 1, y + 1)) /
        16;
  const out = new Float32Array(width * height);
  const [sx, sy] = [from.width / width, from.height / height];
  for (let y = 0; y < height; y++) {
    const v = Math.min(from.height - 1, Math.max(0, (y + 0.5) * sy - 0.5));
    const [j, b] = [Math.floor(v), v % 1];
    const [top, bottom] = [j, Math.min(from.height - 1, j + 1)].map(
      (row) => row * from.width,
    );
    for (let x = 0; x < width; x++) {
      const u = Math.min(from.width - 1, Math.max(0, (x + 0.5) * sx - 0.5));
      const [i, a] = [Math.floor(u), u % 1];
      const k = Math.min(from.width - 1, i + 1);
      out[y * width + x] =
        (soft[top + i] * (1 - a) + soft[top + k] * a) * (1 - b) +
        (soft[bottom + i] * (1 - a) + soft[bottom + k] * a) * b;
    }
  }
  return { width, height, data: out };
}

export class Light {
  readonly width: number;
  readonly height: number;
  /** Per pixel: how much light, and that times its coolness. */
  private readonly layers: [Float32Array, Float32Array];

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.layers = [
      new Float32Array(width * height),
      new Float32Array(width * height),
    ];
  }

  /** A soft point: `size` is how far its light reaches, `flux` how much of it there is in all. */
  dot(x: number, y: number, size: number, flux: number, cool: number) {
    const { width, height } = this;
    const reach = Math.ceil(size * 2.6);
    const peak = flux / (Math.PI * size * size);
    const [x0, x1] = [Math.floor(x) - reach, Math.floor(x) + reach];
    const [y0, y1] = [Math.floor(y) - reach, Math.floor(y) + reach];
    for (let j = Math.max(0, y0); j <= Math.min(height - 1, y1); j++)
      for (let i = Math.max(0, x0); i <= Math.min(width - 1, x1); i++) {
        const d = ((i + 0.5 - x) ** 2 + (j + 0.5 - y) ** 2) / (size * size);
        const light = peak * Math.exp(-d);
        this.layers[0][j * width + i] += light;
        this.layers[1][j * width + i] += light * cool;
      }
  }

  /** A stroke from one place to another, its light spread along it. */
  stroke(
    [x0, y0]: [number, number],
    [x1, y1]: [number, number],
    size: number,
    flux: number,
    cool: number,
  ) {
    const length = Math.hypot(x1 - x0, y1 - y0);
    const dots = Math.max(1, Math.ceil(length / (size * 0.7)));
    for (let i = 0; i < dots; i++) {
      const t = (i + 0.5) / dots;
      this.dot(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, size, flux / dots, cool);
    }
  }

  /**
   * The glow: the picture again and again at half the size, then back up from the smallest, each level
   * softened and laid on the next. As the canvas does it, so nothing shows how coarse the levels are.
   */
  private glow() {
    const weights = [0.2, 0.26, 0.24, 0.18, 0.12];
    return this.layers.map((layer) => {
      const levels: Grid[] = [
        { width: this.width, height: this.height, data: layer },
      ];
      for (let i = 0; i < weights.length; i++) levels.push(halved(levels[i]));
      let sum = levels[weights.length];
      sum.data.forEach((v, i) => (sum.data[i] = v * weights.at(-1)!));
      for (let i = weights.length - 1; i > 0; i--) {
        const up = doubled(sum, levels[i]);
        const { data } = levels[i];
        up.data.forEach((v, k) => (up.data[k] = v + data[k] * weights[i - 1]));
        sum = up;
      }
      return doubled(sum, levels[0]).data;
    });
  }

  /** The finished picture as r g b bytes: light alone, on black, to be added to a page. */
  finish({ exposure, glow, ramp, edges }: Finish): Buffer {
    const { width, height } = this;
    const [light, cooled] = this.layers;
    const [glowLight, glowCooled] = this.glow();
    const stops = ramp.map((stop) => stop.map(toLinear));
    const out = Buffer.alloc(width * height * 3);
    // A steady grain of less than one shade, so the dark parts don't show bands.
    let seed = 1;
    const grain = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296 - 0.5;
    };
    const [top, right, bottom, left] = edges;
    const fade = (from: number, share: number) =>
      from > 0 ? smoothstep(0, from, share) : 1;
    for (let y = 0; y < height; y++) {
      const v = (y + 0.5) / height;
      const down = fade(top, v) * fade(bottom, 1 - v);
      for (let x = 0; x < width; x++) {
        const u = (x + 0.5) / width;
        const i = y * width + x;
        const all = light[i] + glow * glowLight[i];
        const cool = all > 0 ? (cooled[i] + glow * glowCooled[i]) / all : 0;
        const amount =
          all * exposure * down * fade(left, u) * fade(right, 1 - u);
        const shown = 1 - Math.exp(-amount);
        // The densest light burns out toward cream.
        const hot = 0.7 * smoothstep(1, 7, amount);
        const t = cool * 2;
        for (let k = 0; k < 3; k++) {
          const hue =
            t < 1
              ? stops[0][k] + (stops[1][k] - stops[0][k]) * t
              : stops[1][k] + (stops[2][k] - stops[1][k]) * (t - 1);
          const color = (hue + (stops[1][k] - hue) * hot) * shown;
          out[i * 3 + k] = Math.min(
            255,
            Math.max(0, Math.round(255 * color ** (1 / 2.2) + grain())),
          );
        }
      }
    }
    return out;
  }
}
