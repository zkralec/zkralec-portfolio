/**
 * A project's screenshots, as its page shows them: cut to the part that matters, once for wide screens and once
 * for phones, and compressed. The originals stay in public/images as they are. This runs while the site is
 * built, never in a browser.
 */
import { statSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { GRAY } from './lit';

/** A part of a picture, in its own pixels: from its left, from its top, how wide and how tall. */
export type Crop = [left: number, top: number, width: number, height: number];

const fileOf = (src: string) => path.join(process.cwd(), 'public', src);
const cut = (src: string, [left, top, width, height]: Crop) =>
  sharp(fileOf(src)).extract({ left, top, width, height }).removeAlpha();

/** Where src/pages/work/shots puts the part of a screenshot that's for wide screens, or for phones. */
export const nameOf = (src: string, small = false) =>
  path.parse(src).name + (small ? '-small' : '');

/** That takes a second each. The dev server is asked for the same few again and again. */
const compressed = new Map<string, Promise<Buffer>>();
export function compress(src: string, crop: Crop) {
  const key = `${src} ${crop} ${statSync(fileOf(src)).mtimeMs}`;
  const known = compressed.get(key);
  if (known) return known;
  const made = cut(src, crop)
    .avif({ quality: 62, effort: 5, chromaSubsampling: '4:4:4' })
    .toBuffer();
  compressed.set(key, made);
  return made;
}

/** A plain ground isn't quite plain in a compressed picture. This much more of it goes to black. */
const GRAIN = 3 / 255;

/**
 * Whether a screenshot is light, and so gets flipped, and what its contrast is stretched between: after that its
 * darkest 1% are black and its brightest 0.3% white.
 */
export async function levelsOf(src: string, crop: Crop) {
  const pixels = await cut(src, crop).raw().toBuffer();
  const count = new Uint32Array(256);
  let sum = 0;
  for (let i = 0; i < pixels.length; i += 3) {
    const gray = Math.round(
      pixels[i] * GRAY[0] + pixels[i + 1] * GRAY[1] + pixels[i + 2] * GRAY[2],
    );
    count[gray]++;
    sum += gray;
  }
  const total = pixels.length / 3;
  const light = sum / total > 127;
  if (light) count.reverse();
  /** The value this share of the picture is darker than. */
  const below = (share: number) => {
    let seen = 0;
    return count.findIndex((some) => (seen += some) > share * total) / 255;
  };
  const low = Math.min(0.5, below(0.01) + GRAIN);
  return { light, low, high: Math.max(low + 0.1, below(0.997)) };
}
