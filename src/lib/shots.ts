/**
 * A project's pictures, as its page shows them. A screenshot is cut to the part that matters, and for phones
 * it's several parts, one under the other, so that their text can be read. The originals stay in public/images
 * as they are. This runs while the site is built, never in a browser.
 */
import { statSync } from 'node:fs';
import path from 'node:path';
import sharp, { type Sharp } from 'sharp';
import tokensCss from '../styles/tokens.css?raw';
import { readTokens } from './color';
import { GRAY } from './lit';

/** A part of a picture, in its own pixels: from its left, from its top, how wide and how tall. */
export type Crop = [left: number, top: number, width: number, height: number];
/** What a phone shows: parts of it, and how wide the picture is that they make. */
export interface Small {
  width: number;
  parts: Crop[];
}

/** One stretch of the original, and where it goes. */
interface Strip {
  from: Crop;
  left: number;
  top: number;
}
/** A picture that's put together from strips. What's between them is empty. */
interface Sheet {
  width: number;
  height: number;
  strips: Strip[];
  /** What's behind the strips: the ground of the part that each comes from. */
  bands: { top: number; height: number; ground: string }[];
}

const fileOf = (src: string) => path.join(process.cwd(), 'public', src);
const cut = (src: string, [left, top, width, height]: Crop) =>
  sharp(fileOf(src)).extract({ left, top, width, height }).removeAlpha();

/** Where src/pages/work/shots puts a picture, and a version of it: "small", or how wide it is. */
export const nameOf = (src: string, version?: 'small' | number) =>
  path.parse(src).name + (version ? `-${version}` : '');

/** Compressing takes a second each. The dev server is asked for the same few again and again. */
const known = new Map<string, unknown>();
function once<T>(what: string, src: string, of: unknown, make: () => T): T {
  const key = `${what} ${src} ${JSON.stringify(of)} ${statSync(fileOf(src)).mtimeMs}`;
  if (!known.has(key)) known.set(key, make());
  return known.get(key) as T;
}

/** Two parts that aren't next to each other in the original have this much between them. */
const APART = 16;
/** At least this wide is a space between words. */
const SPACE = 7;
/** Lines of text that has to wrap are this far apart: a screenshot has two px for each of its text's 14 or so. */
const LEADING = 42;
/** Letters have soft edges, this far out. */
const SOFT = 4;
/** Darker or lighter than the ground by this much is part of a letter. */
const INK = 14;

/**
 * A part's ground, which is what most of it is, the words in it, as [from, to] across the original, and the
 * rows of it that those are in.
 */
async function look(src: string, part: Crop) {
  const [left, top, width, height] = part;
  const pixels = await cut(src, part).raw().toBuffer();
  const grays = Uint8Array.from({ length: width * height }, (_, i) =>
    Math.round(
      GRAY.reduce((sum, share, k) => sum + share * pixels[i * 3 + k], 0),
    ),
  );
  const count = new Uint32Array(256);
  for (const gray of grays) count[gray]++;
  const plain = count.indexOf(Math.max(...count));
  const at = grays.indexOf(plain) * 3;
  const words: [from: number, to: number][] = [];
  let [first, last] = [height, 0];
  for (let x = 0; x < width; x++) {
    let inked = false;
    for (let y = 0; y < height; y++) {
      if (Math.abs(grays[y * width + x] - plain) <= INK) continue;
      inked = true;
      first = Math.min(first, y);
      last = Math.max(last, y);
    }
    if (!inked) continue;
    const word = words.at(-1);
    if (word && left + x - word[1] < SPACE) word[1] = left + x;
    else words.push([left + x, left + x]);
  }
  return {
    ground: `rgb(${pixels[at]}, ${pixels[at + 1]}, ${pixels[at + 2]})`,
    words,
    rows: [top + first, top + last],
  };
}

/** Lays out what a phone shows. A line of text that's too long wraps, as it would in a narrow window. */
const sheetOf = (src: string, small: Small) =>
  once('sheet', src, small, async (): Promise<Sheet> => {
    const { width, parts } = small;
    const strips: Strip[] = [];
    const bands: Sheet['bands'] = [];
    let height = 0;
    for (const [i, part] of parts.entries()) {
      const [left, top, wide, tall] = part;
      const before = parts[i - 1];
      if (before && (before[0] !== left || before[1] + before[3] !== top))
        height += APART;
      const { ground, words, rows } = await look(src, part);
      const start = height;
      if (wide <= width) {
        strips.push({ from: part, left: 0, top: height });
        height += tall;
      } else {
        const margin = words[0][0] - left;
        const [upper, lower] = [rows[0] - SOFT, rows[1] + SOFT + 1];
        height += upper - top;
        for (let first = 0; first < words.length;) {
          const [from] = words[first];
          const room = from + width - 2 * margin;
          let last = first;
          while (last + 1 < words.length && words[last + 1][1] <= room) last++;
          if (first > 0) height += LEADING;
          strips.push({
            from: [
              from - SOFT,
              upper,
              words[last][1] - from + 2 * SOFT + 1,
              lower - upper,
            ],
            left: margin - SOFT,
            top: height,
          });
          first = last + 1;
        }
        height += top + tall - upper;
      }
      bands.push({ top: start, height: height - start, ground });
    }
    return { width, height, strips, bands };
  });

const encoded = (picture: Sharp) =>
  picture
    .avif({ quality: 62, effort: 5, chromaSubsampling: '4:4:4' })
    .toBuffer();

/** The part of a screenshot that a wide screen shows. */
export const compress = (src: string, crop: Crop) =>
  once('wide', src, crop, () => encoded(cut(src, crop)));

/** What a phone shows of it. */
export const compressSmall = (src: string, small: Small) =>
  once('small', src, small, async () => {
    const { width, height, strips, bands } = await sheetOf(src, small);
    const layers = [
      ...bands.map(({ top, height: tall, ground }) => ({
        input: {
          create: {
            width,
            height: tall,
            channels: 3 as const,
            background: ground,
          },
        },
        left: 0,
        top,
      })),
      ...(await Promise.all(
        strips.map(async ({ from, left, top }) => ({
          input: await cut(src, from).png().toBuffer(),
          left,
          top,
        })),
      )),
    ];
    const empty = { r: 0, g: 0, b: 0, alpha: 0 };
    return encoded(
      sharp({ create: { width, height, channels: 4, background: empty } })
        .composite(layers)
        // In one go they'd be compressed first.
        .png(),
    );
  });

export const sizeOf = async (src: string, small: Small) => {
  const { width, height } = await sheetOf(src, small);
  return { width, height };
};

/** How wide the versions of a project's own picture are, in px, next to one as large as it is. */
const WIDTHS = [780, 1200];
/** Those, the largest last, and how large that is. */
export async function versionsOf(src: string) {
  const { width, height } = await sharp(fileOf(src)).metadata();
  if (!width || !height) throw new Error(`${src} has no size`);
  return { width, height, widths: [...WIDTHS, width] };
}
/**
 * One of those. Where the original is clear this one is the page's black. That looks the same there, saves most
 * of its size, and a browser that opens it by itself doesn't put it on white.
 */
export const compressOwn = (src: string, width: number) =>
  once('own', src, width, () =>
    encoded(
      sharp(fileOf(src))
        .resize({ width })
        .flatten({ background: readTokens(tokensCss)['--color-light-void'] }),
    ),
  );

const percent = (part: number, whole: number) =>
  `${+((100 * part) / whole).toFixed(2)}%`;
/** Where a spot is in what's shown, as a CSS `inset`. */
const insetIn = (
  [left, top, right, bottom]: number[],
  width: number,
  height: number,
) =>
  [
    percent(top, height),
    percent(width - right, width),
    percent(height - bottom, height),
    percent(left, width),
  ].join(' ');

/** A spot of the original, on a wide screen. */
export function insetOf([x, y, wide, tall]: Crop, crop: Crop) {
  const [left, top, width, height] = crop;
  return insetIn(
    [x - left, y - top, x - left + wide, y - top + tall],
    width,
    height,
  );
}
/** And on a phone: around every strip that has some of it. */
export async function insetInSmall(spot: Crop, src: string, small: Small) {
  const { width, height, strips } = await sheetOf(src, small);
  const [x, y, wide, tall] = spot;
  const parts = strips.flatMap(({ from, left, top }) => {
    const [fromLeft, fromTop, fromWide, fromTall] = from;
    const box = [
      Math.max(x, fromLeft) - fromLeft + left,
      Math.max(y, fromTop) - fromTop + top,
      Math.min(x + wide, fromLeft + fromWide) - fromLeft + left,
      Math.min(y + tall, fromTop + fromTall) - fromTop + top,
    ];
    return box[2] - box[0] > 1 && box[3] - box[1] > 1 ? [box] : [];
  });
  if (!parts.length)
    throw new Error(`${src}: a phone doesn't show the spot at ${spot}`);
  const [lefts, tops, rights, bottoms] = [0, 1, 2, 3].map((k) =>
    parts.map((box) => box[k]),
  );
  return insetIn(
    [
      Math.min(...lefts),
      Math.min(...tops),
      Math.max(...rights),
      Math.max(...bottoms),
    ],
    width,
    height,
  );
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
