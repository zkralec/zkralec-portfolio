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
import { placeOn, still } from '../../src/lib/two-sided-still.ts';
import type { Shot, Taken } from '../../src/scripts/two-sided/scene/still.ts';

const root = path.resolve(import.meta.dirname, '../..');
const folder = path.join(root, 'src/assets/lab/two-sided/stills');
const [site = 'http://localhost:4321', only = ''] = process.argv.slice(2);

const NAMES = ['loop', 'sorter', 'post'];
/** How much there is to see past a slab's edges, in design units. */
const AROUND = 60;
const layouts = [
  { key: 'w', design: wide, view: [1440, 900], scale: 1.5, cut: undefined },
  // On a phone the cards are CSS as well, as long as what is on them. They start here.
  {
    key: 't',
    design: tall(590),
    view: [390, 664],
    scale: 2,
    cut: [458, 440, 478],
  },
] satisfies {
  key: string;
  design: Design;
  view: [number, number];
  scale: number;
  cut?: number[];
}[];
/** The marks on the code are CSS too: its lines are not always in the same place. */
const away = { middle: -9999, half: 1 };
const shots = NAMES.flatMap((name, index) =>
  (['front', 'back'] as Side[]).map((side) => ({
    name: `${name}-${side}`,
    index,
    side,
    state: {
      loop: still.loop,
      sorter: { time: still.sorted[side], strip: away },
      post: { time: still.posted[side], strip: away },
    },
  })),
);

const pixels = async (url: string) =>
  sharp(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'))
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

/** What has to be laid over the bare slab to get the whole one. */
async function matte({ whole, bare }: Taken) {
  const [w1, w2, b1, b2] = await Promise.all([...whole, ...bare].map(pixels));
  const { width, height } = w1.info;
  const count = width * height;
  const alphas = new Float32Array(count);
  const colors = new Float32Array(count * 4);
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
    let alpha = own < 300 ? Number(least > 0.04) : 1 - shared / own;
    alpha = Math.min(1, Math.max(least, alpha));
    alpha = Math.max(0, (alpha - 0.014) / 0.986);
    alphas[i] = alpha;
    for (let c = 0; c < 3 && alpha; c++) {
      const color = (at(w1, c) - (1 - alpha) * at(b1, c)) / alpha;
      colors[i * 4 + c] = Math.min(255, Math.max(0, color)) * alpha;
    }
    colors[i * 4 + 3] = alpha;
  }
  // Where there is next to nothing its color is a matter of chance, so it takes the one around it.
  const raw = { width, height, channels: 4 } as const;
  const around = await sharp(colors, { raw })
    .blur(6)
    .raw({ depth: 'float' })
    .toBuffer();
  const soft = new Float32Array(around.buffer, around.byteOffset, count * 4);
  const out = Buffer.alloc(count * 4);
  for (let i = 0; i < count; i++) {
    const alpha = alphas[i];
    const own = Math.min(1, alpha / 0.2);
    for (let c = 0; c < 3; c++) {
      const near = soft[i * 4 + c] / Math.max(1e-4, soft[i * 4 + 3]);
      const exact = alpha ? colors[i * 4 + c] / alpha : near;
      out[i * 4 + c] = Math.round(
        Math.min(255, Math.max(0, near + (exact - near) * own)),
      );
    }
    out[i * 4 + 3] = Math.round(alpha * 255);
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
const labels: Record<string, Record<string, unknown>> = {};
const browser = await chromium.launch({
  args: ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'],
});
for (const { key, design, view, scale, cut } of layouts) {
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
    { design, shots: shots as Shot[], around: AROUND, scale },
  )) as { taken: Taken[]; sizes: Record<string, [number, number]> };
  await page.close();

  labels[key] = {};
  for (const [i, { name, index, side }] of shots.entries()) {
    for (const [label, place] of Object.entries(taken[i].labels)) {
      const { x, y, height, hidden = [0, 0, 0] } = place;
      const [wide, high] = sizes[label];
      labels[key][label] = {
        ...placeOn(design, side, {
          x: design.width / 2 + x,
          y: design.height / 2 - y,
          height,
        }),
        // Other parts cover all of it.
        under: hidden[1] >= wide || hidden[0] + hidden[2] >= high,
      };
    }
    const { out, width, height } = await matte(taken[i]);
    if (cut && side === 'back')
      out.fill(0, Math.floor((cut[index] + AROUND) * scale) * width * 4);
    const box = edges(out, width, height);
    places[`${name}-${key}`] = [
      box.left / scale - AROUND,
      box.top / scale - AROUND,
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
