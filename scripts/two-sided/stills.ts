// Takes the pictures of the machines that /lab/two-sided shows before its scene is there, and instead of it
// where nothing moves. The scene draws them itself. Run it again after a change to a machine or its light:
//
//   npm run dev -- --port 4431
//   node scripts/two-sided/stills.ts http://localhost:4431 [the start of a name]
//
// It needs a GPU, so the pictures are in git and no build takes them.
//
// The slab itself is CSS (src/components/two-sided/Poster.astro), so a picture has only what is on it: the
// machine, its shadows and what sticks out past the edges. The scene draws every moment four times, with
// and without the machine and on two colors of paper. Where the paper's color shows is see-through, so laid
// over the CSS slab a picture gives the scene again.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import sharp from 'sharp';
import {
  tall,
  wide,
  type Design,
  type Side,
} from '../../src/lib/two-sided-lens.ts';
import { catchOut } from '../../src/lib/two-sided-loop.ts';
import { placeOn, still } from '../../src/lib/two-sided-still.ts';
import type { Shot, Taken } from '../../src/scripts/two-sided/scene/still.ts';

const root = path.resolve(import.meta.dirname, '../..');
const folder = path.join(root, 'src/assets/lab/two-sided/stills');
const [site = 'http://localhost:4321', only = ''] = process.argv.slice(2);

const NAMES = ['loop', 'sorter', 'post'];
/** `around` is how much of a machine there is to see past a slab's edges, in design units. */
const layouts: {
  key: string;
  sides: Side[];
  design: Design;
  view: [number, number];
  scale: number;
  around: number;
  /** How much farther down each machine is than on a slab 590 units high, and where its card starts. */
  lower?: { down: number; card: number }[];
}[] = [
  {
    key: 'w',
    sides: ['front', 'back'],
    design: wide,
    view: [1440, 900],
    scale: 1.5,
    around: 60,
  },
  {
    key: 't',
    sides: ['front'],
    design: tall(590),
    view: [390, 664],
    scale: 2,
    around: 130,
  },
  // On a phone the cards are CSS as well, as long as what is on them. A taller slab has them away from the
  // machines, so there is nothing of them in the pictures.
  {
    key: 't',
    sides: ['back'],
    design: tall(690),
    view: [390, 664],
    scale: 2,
    around: 130,
    lower: [
      { down: 40, card: 558 },
      { down: 50, card: 540 },
      { down: 65, card: 578 },
    ],
  },
];
/** The marks on the code are CSS too: its lines are not always in the same place. */
const away = { middle: -9999, half: 1 };
const shot = (index: number, side: Side, loop = still.loop) => ({
  name: `${NAMES[index]}-${side}`,
  index,
  side,
  state: {
    loop,
    sorter: { time: still.sorted[side], strip: away },
    post: { time: still.posted[side], strip: away },
  },
});
const shots = [
  // The first back also as it starts, for whoever gets there before the scene.
  {
    ...shot(0, 'back', { halfTurns: 0, steps: 0, out: catchOut(0) }),
    name: 'loop-start',
  },
  ...NAMES.flatMap((_, index) => [shot(index, 'front'), shot(index, 'back')]),
];

const pixels = async (url: string) =>
  sharp(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'))
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

/** Blurs a plane of numbers: three running means one after the other are close to a Gaussian. */
function soft(plane: Float32Array, width: number, radius: number) {
  const height = plane.length / width;
  let from = plane;
  for (let pass = 0; pass < 6; pass++) {
    const to = new Float32Array(plane.length);
    const [lines, length, line, step] =
      pass % 2 ? [width, height, 1, width] : [height, width, width, 1];
    for (let l = 0; l < lines; l++) {
      const at = (i: number) =>
        from[l * line + Math.min(length - 1, Math.max(0, i)) * step];
      let sum = 0;
      for (let i = -radius; i <= radius; i++) sum += at(i);
      for (let i = 0; i < length; i++) {
        to[l * line + i * step] = sum / (2 * radius + 1);
        sum += at(i + radius + 1) - at(i - radius);
      }
    }
    from = to;
  }
  return from;
}

/** What has to be laid over the bare slab to get the whole one. */
async function matte({ whole, bare }: Taken) {
  const [w1, w2, b1, b2] = await Promise.all([...whole, ...bare].map(pixels));
  const { width, height } = w1.info;
  const count = width * height;
  const plane = () => new Float32Array(count);
  /** How much of each pixel it covers, and its color times that. */
  const alpha = plane();
  const color = [plane(), plane(), plane()];
  /** Faint shade is a few steps of 255, so most of its detail is rounding: how faint a pixel is. */
  const faint = plane();
  for (let i = 0; i < count; i++) {
    const at = (image: typeof w1, c: number) => image.data[i * 3 + c];
    let [shared, own, least] = [0, 0, 0];
    for (let c = 0; c < 3; c++) {
      const paper = at(b1, c) - at(b2, c);
      shared += (at(w1, c) - at(w2, c)) * paper;
      own += paper * paper;
      const [to, from] = [at(w1, c), at(b1, c)];
      // One step up or down is only rounding.
      const far = Math.abs(to - from) - 1.5;
      least = Math.max(least, far / Math.max(4, to > from ? 255 - from : from));
    }
    // Where both papers look the same, it is either the bare slab or something that covers it.
    const covers = own < 300 ? Number(least > 0.04) : 1 - shared / own;
    alpha[i] = Math.min(1, Math.max(least, covers, 0));
    faint[i] = Math.min(1, Math.max(0, (0.4 - alpha[i]) / 0.2));
    color.forEach((part, c) => {
      part[i] = at(w1, c) - (1 - alpha[i]) * at(b1, c);
    });
  }
  // There it takes what is around it, but nothing from beyond an edge.
  const weight = soft(faint, width, 2);
  for (const part of [alpha, ...color]) {
    const around = soft(
      part.map((value, i) => value * faint[i]),
      width,
      2,
    );
    for (let i = 0; i < count; i++)
      if (faint[i]) part[i] += (around[i] / weight[i] - part[i]) * faint[i];
  }
  // Where there is next to nothing its color is a matter of chance, so it takes the one around it.
  const cover = soft(alpha, width, 6);
  const near = color.map((part) => soft(part, width, 6));
  const out = Buffer.alloc(count * 4);
  for (let i = 0; i < count; i++) {
    const own = Math.min(1, alpha[i] / 0.2);
    color.forEach((part, c) => {
      const there = near[c][i] / Math.max(1e-4, cover[i]);
      const exact = alpha[i] ? part[i] / alpha[i] : there;
      const value = there + (exact - there) * own;
      out[i * 4 + c] = Math.round(Math.min(255, Math.max(0, value)));
    });
    out[i * 4 + 3] = Math.round((Math.max(0, alpha[i] - 0.008) / 0.992) * 255);
  }
  return { out, width, height };
}

/** Where there is something in it, in px. */
function edges(out: Buffer, width: number, height: number) {
  let [left, top, right, bottom] = [width, height, 0, 0];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (out[(y * width + x) * 4 + 3] > 3) {
        left = Math.min(left, x);
        right = Math.max(right, x + 1);
        top = Math.min(top, y);
        bottom = y + 1;
      }
  return { left, top, width: right - left, height: bottom - top };
}

// Written all at the end: the dev server loads the page again when one of them changes.
const files: [name: string, data: Buffer | string][] = [];
const places: Record<string, number[]> = {};
const labels: Record<string, Record<string, unknown>> = { w: {}, t: {} };
const browser = await chromium.launch({
  args: ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'],
});
for (const { key, sides, design, view, scale, around, lower } of layouts) {
  const mine = shots.filter(({ side }) => sides.includes(side));
  const page = await browser.newPage({
    viewport: { width: view[0], height: view[1] },
    reducedMotion: 'reduce',
  });
  page.on('pageerror', ({ message }) => console.log(message));
  await page.goto(new URL('/lab/two-sided/', site).href);
  const { taken, sizes } = (await page.evaluate(
    async ({ design, shots, around, scale }) => {
      // The dev server has the page's own modules.
      const load = (name: string) =>
        import(/* @vite-ignore */ `/src/scripts/two-sided/${name}.ts`);
      const [{ takeStills }, { readPalette }] = await Promise.all([
        load('scene/still'),
        load('palette'),
      ]);
      await document.fonts.ready;
      const slab = getComputedStyle(document.querySelector('h1')!).fontFamily;
      const fonts = { slab };
      const taken = takeStills(
        design,
        readPalette(),
        fonts,
        shots,
        around,
        scale,
      );
      const sizes = Object.fromEntries(
        [...document.querySelectorAll<HTMLElement>('[data-label]')].map(
          ({ dataset, offsetWidth, offsetHeight }) => [
            dataset.label!,
            [offsetWidth, offsetHeight],
          ],
        ),
      );
      return { taken: await taken, sizes };
    },
    { design, shots: mine as Shot[], around, scale },
  )) as { taken: Taken[]; sizes: Record<string, [number, number]> };
  await page.close();

  for (const [i, { name, index, side }] of mine.entries()) {
    const { down = 0, card = undefined } = lower?.[index] ?? {};
    for (const [label, place] of Object.entries(taken[i].labels)) {
      const { x, y, height, hidden = [0, 0, 0] } = place;
      const [wide, high] = sizes[label];
      const covered = hidden[1] >= wide || hidden[0] + hidden[2] >= high;
      const spot = placeOn(design, side, {
        x: design.width / 2 + x,
        y: design.height / 2 - y,
        height,
      });
      labels[key][label] = {
        ...spot,
        y: spot.y - down,
        // Other parts cover all of it. What the page has only with a scene has no size here.
        under: wide > 0 && covered,
      };
    }
    const { out, width, height } = await matte(taken[i]);
    // From a little over the card, where its own shade starts.
    if (card) out.fill(0, Math.floor((card - 6 + around) * scale) * width * 4);
    const box = edges(out, width, height);
    places[`${name}-${key}`] = [
      box.left / scale - around,
      box.top / scale - around - down,
      box.width / scale,
      box.height / scale,
    ];
    if (!`${name}-${key}`.startsWith(only)) continue;
    const picture = await sharp(out, { raw: { width, height, channels: 4 } })
      .extract(box)
      .avif({ quality: 62, effort: 7, chromaSubsampling: '4:4:4' })
      .toBuffer();
    files.push([`${name}-${key}.avif`, picture]);
    console.log(
      `${name}-${key}`,
      `${box.width} x ${box.height}`,
      `${(picture.length / 1000).toFixed(1)} KB`,
    );
  }
}
await browser.close();
const round = (_: string, value: unknown) =>
  typeof value === 'number' ? Number(value.toFixed(4)) : value;
files.push([
  '../stills.json',
  `${JSON.stringify({ places, labels }, round, 2)}\n`,
]);
mkdirSync(folder, { recursive: true });
for (const [name, data] of files) writeFileSync(path.join(folder, name), data);
