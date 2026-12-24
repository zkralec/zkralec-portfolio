// Paints the archive form to pixels: the static poster the hero shows first, and keeps where there
// is no WebGL. Lines go down in commit order at --particle-line-alpha, blended in sRGB the way a
// browser and a WebGL canvas both blend; each star then gets its dark halo, its glow and its core.
import { hexToRgb } from '../../src/lib/color.ts';
import type {
  ArchiveForm,
  PaintStyle,
  ParticleArrays,
} from '../../src/lib/archive-form.ts';
import { cropPixels, projector, type Crop } from '../../src/lib/hero-views.ts';

/** A particle on the image, in image pixels. */
interface Spot {
  x: number;
  y: number;
  radius: number;
  /** Image pixels per disc radius where it sits; perspective makes near ones larger. */
  scale: number;
}

/** Where a crop's camera puts each particle. */
export function camera(crop: Crop) {
  const project = projector(crop);
  const ratio = crop.scale / crop.designed;
  return (set: ParticleArrays, i: number, floor: number): Spot => {
    const [px, py, pz] = set.positions.subarray(i * 3, i * 3 + 3);
    const { x, y, near } = project(px, py, pz);
    const scale = crop.scale * near;
    return {
      x: (x - crop.left) * crop.scale,
      y: (y - crop.top) * crop.scale,
      radius: Math.max(floor * ratio, set.sizes[i] * scale) / 2,
      scale,
    };
  };
}

export interface Raster {
  width: number;
  height: number;
  /** RGB, 8 bits a channel, row by row. */
  data: Uint8Array;
}

export interface Poster extends Raster {
  /** Stars whose center is inside the crop. */
  stars: number;
  /** Of those, the ones that don't stand out: see `standsOut`. */
  lost: number;
  /** The smallest star in the crop, in CSS pixels at the crop's designed size. */
  smallest: number;
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

export function paintPoster(
  form: ArchiveForm,
  crop: Crop,
  style: PaintStyle,
): Poster {
  const { width, height } = cropPixels(crop);
  const ratio = crop.scale / crop.designed;
  const canvas = hexToRgb(style.canvas);
  const pixels = new Float32Array(width * height * 3);
  for (let i = 0; i < pixels.length; i++) pixels[i] = canvas[i % 3];

  /** Blends `color` over a disc; `alpha` maps the distance from its center to coverage. */
  const disc = (
    { x, y }: Spot,
    reach: number,
    color: ArrayLike<number>,
    alpha: (distance: number) => number,
  ) => {
    const [left, right] = [Math.floor(x - reach), Math.ceil(x + reach)];
    const [top, bottom] = [Math.floor(y - reach), Math.ceil(y + reach)];
    for (let row = Math.max(0, top); row < Math.min(height, bottom); row++)
      for (let col = Math.max(0, left); col < Math.min(width, right); col++) {
        const a = alpha(Math.hypot(col + 0.5 - x, row + 0.5 - y));
        if (a <= 0) continue;
        const k = (row * width + col) * 3;
        for (let c = 0; c < 3; c++)
          pixels[k + c] += (color[c] - pixels[k + c]) * a;
      }
  };
  const colorOf = (set: ParticleArrays, i: number) =>
    set.colors.subarray(i * 3, i * 3 + 3);
  const place = camera(crop);

  for (let i = 0; i < form.lines.count; i++) {
    const spot = place(form.lines, i, style.lineFloor);
    disc(
      spot,
      spot.radius + 0.5,
      colorOf(form.lines, i),
      (d) => clamp01(spot.radius + 0.5 - d) * style.lineAlpha,
    );
  }

  // Seen flat, a halo is already clear. Leaning back, lines close in from above and below, so the
  // halo is painted too. All halos come first: none may cover another star.
  const stars = Array.from({ length: form.stars.count }, (_, i) => {
    const spot = place(form.stars, i, style.starFloor);
    const halo = Math.max(style.halo * spot.scale, style.haloFloor * ratio);
    return { spot, halo, color: colorOf(form.stars, i) };
  });
  for (const { spot, halo } of stars)
    disc(spot, spot.radius + halo, canvas, (d) =>
      clamp01((spot.radius + halo - d) / (halo / 2)),
    );
  for (const { spot, halo, color } of stars)
    disc(
      spot,
      spot.radius + halo,
      color,
      (d) => style.glow * clamp01(1 - (d - spot.radius) / halo) ** 2,
    );
  for (const { spot, color } of stars)
    disc(spot, spot.radius + 0.5, color, (d) => clamp01(spot.radius + 0.5 - d));

  const raster = {
    width,
    height,
    data: Uint8Array.from(pixels, (value) => Math.round(value)),
  };
  const inside = stars.filter(
    ({ spot }) =>
      spot.x >= 0 && spot.x < width && spot.y >= 0 && spot.y < height,
  );
  return {
    ...raster,
    stars: inside.length,
    lost: inside.filter((star) => !standsOut(raster, star)).length,
    smallest: Math.min(...inside.map(({ spot }) => (spot.radius * 2) / ratio)),
  };
}

const linear = (channel: number) => {
  const v = channel / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};

/**
 * Whether a star reads as a star in the finished pixels: at least 60% of its core shows (no other
 * star covers the rest), and the core is at least 2:1 against what surrounds it.
 */
function standsOut(
  { width, height, data }: Raster,
  star: { spot: Spot; halo: number; color: Uint8Array },
): boolean {
  const { spot, halo, color } = star;
  const core = Math.max(0.75, spot.radius - 0.5);
  // What surrounds the star: the halo's outer half, or the nearest pixels where there's none.
  const inner = spot.radius + Math.max(halo / 2, 1);
  const reach = spot.radius + Math.max(halo, 2);
  let shown = 0;
  let total = 0;
  let coreLight = 0;
  let haloLight = 0;
  let haloPixels = 0;
  for (let row = Math.floor(spot.y - reach); row < spot.y + reach; row++)
    for (let col = Math.floor(spot.x - reach); col < spot.x + reach; col++) {
      if (row < 0 || col < 0 || row >= height || col >= width) continue;
      const d = Math.hypot(col + 0.5 - spot.x, row + 0.5 - spot.y);
      const k = (row * width + col) * 3;
      const light =
        0.2126 * linear(data[k]) +
        0.7152 * linear(data[k + 1]) +
        0.0722 * linear(data[k + 2]);
      if (d <= core) {
        total++;
        coreLight += light;
        if ([0, 1, 2].every((c) => Math.abs(data[k + c] - color[c]) < 24))
          shown++;
      } else if (d >= inner && d <= reach) {
        haloPixels++;
        haloLight += light;
      }
    }
  if (!total || !haloPixels) return true; // Cut by the crop's edge.
  const contrast = (coreLight / total + 0.05) / (haloLight / haloPixels + 0.05);
  return shown / total >= 0.6 && contrast >= 2;
}
