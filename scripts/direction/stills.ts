// Takes the pictures that /lab/direction shows before anything moves, and instead of it where nothing
// may: the first screen of each direction, and Artata's two models in each. The scenes draw them
// themselves, at rest, before their first step. Run it again after a change to a scene or its light.
//
//   npm run build && npm run preview -- --host 127.0.0.1 --port 4350
//   node scripts/direction/stills.ts http://127.0.0.1:4350 [the start of a name]
//
// It needs a GPU, so the pictures are in git and no build takes them.
//
// All but Colossal's first screens are light on black, to be added to the page. Those have letters in
// them that threads pass in front of, so they are what the page lacks, with as much see-through as
// possible: laid over the page's own letters they give the scene again.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium, type Page } from '@playwright/test';
import sharp from 'sharp';
import { walls } from '../../src/lib/direction-wall.ts';

const root = path.resolve(import.meta.dirname, '../..');
const folder = path.join(root, 'src/assets/lab/direction');
const [site = 'http://127.0.0.1:4321', only = ''] = process.argv.slice(2);

type Box = { x: number; y: number; width: number; height: number };
interface Still {
  name: string;
  page: string;
  /** The screen in CSS pixels, and picture pixels per CSS pixel. */
  view: [width: number, height: number];
  ratio: number;
  /** What the page looks like for it. */
  style?: string;
  /** Brought to the middle of the screen first. */
  middle?: string;
  /** The box on the page that the picture will be placed by. */
  by?: string;
  /** Which part of the screen it is, given that box. All of it, if there's no answer. */
  part?: (by: Box) => Box;
  /** Over which part of the picture it goes out toward its top, right, bottom and left. */
  fade: [number, number, number, number];
  /** It has letters in it. */
  letters?: boolean;
}

/** The widest screen each wall is for, in pixels. The last one has no end; beyond it there's only night. */
const widest: Record<string, [number, number]> = {
  phone: [390, 844],
  portrait: [900, 958],
  square: [1090, 873],
  tablet: [1240, 828],
  laptop: [1480, 860],
  desktop: [1690, 868],
  wide: [2000, 850],
};
const colossal = walls.map(({ name }): Still => {
  const view = widest[name];
  return {
    name: `colossal-${name}`,
    page: '/lab/direction/',
    view,
    ratio: name === 'phone' ? 1.5 : view[0] > 1300 ? 1 : 1.2,
    by: '.wall',
    fade: [0, 0.03, 0.12, 0.03],
    letters: true,
  };
});

const chart = (
  name: string,
  view: [number, number],
  above: number,
  below: number,
): Still => ({
  name: `instrument-${name}`,
  page: '/lab/direction/instrument/',
  view,
  ratio: name === 'phone' ? 1.5 : 1,
  by: '.staff',
  part: ({ y, height }) => ({
    x: 0,
    y: y - above,
    width: view[0],
    height: Math.min(view[1], y + height + below) - y + above,
  }),
  fade: [0.1, 0, 0.3, 0],
});

/** Of the margin of canvas below the screen, what is in the picture. As in player.ts. */
const MORE = 90;
const night = (name: string, [width, height]: [number, number]): Still => ({
  name: `exposure-${name}`,
  page: '/lab/direction/long-exposure/',
  view: [width, height + MORE],
  ratio: name === 'phone' ? 1.5 : name === 'portrait' ? 1.2 : 1,
  style: `.hero, .field i { height: ${height}px !important }`,
  fade: [0, 0, 0.13, 0],
});

/** How much around a model of this width is in its picture. As in components/direction/Study.astro. */
const MODEL = 1040;
const AROUND: Record<string, number> = { lily: 1300, galaxy: 1700 };
/** A model from its heart to beyond its tips, with the ribbon that passes it. */
const flower = (
  direction: string,
  page: string,
  model: string,
  style = '',
): Still => ({
  name: `${direction}-${model}`,
  page: `${page}?model=${model}`,
  view: [AROUND[model], AROUND[model]],
  ratio: 1,
  middle: '.model',
  style: `.chapter { min-height: 140svh !important; place-items: center !important }
    .model { width: ${MODEL}px !important; height: ${MODEL}px !important; margin: 0 !important;
      align-self: center !important; justify-self: center !important }
    ${style}`,
  fade: [0.16, 0.16, 0.16, 0.16],
});
const models = ['lily', 'galaxy'].flatMap((model) => [
  flower(
    'colossal',
    '/lab/direction/',
    model,
    `.model { top: 50% !important; left: 50% !important; translate: -50% -50% }`,
  ),
  flower('instrument', '/lab/direction/instrument/', model),
  flower('exposure', '/lab/direction/long-exposure/', model),
]);

const stills: Still[] = [
  ...colossal,
  chart('phone', [390, 900], 100, 420),
  chart('wide', [1440, 1160], 260, 400),
  night('phone', [390, 800]),
  night('portrait', [900, 1130]),
  night('laptop', [1440, 900]),
  night('wide', [1900, 960]),
  ...models,
];

/** A page with nothing on it but its light, before anything has moved. */
async function open(page: Page, { page: at, style, middle, letters }: Still) {
  const url = new URL(at, site).href;
  await page.route(url, async (route) => {
    const response = await route.fetch();
    const html = (await response.text())
      // Not dimmed at first, so the light is up from the start.
      .replace("dataset.motion = 'wait'", '')
      // Only the first screens have their letters in them.
      .replaceAll(
        letters ? /\sdata-letters(?=[^>]*id="artata)/g : /\sdata-letters/g,
        '',
      )
      // The models' text and the readout aren't in the picture, so nothing keeps clear of them.
      .replaceAll(middle ? /\sdata-(quiet(="\w*")?|reading)/g : /^$/g, '')
      .replace(
        '</head>',
        `<style>
          html { background: ${letters ? 'var(--color-canvas)' : '#000'} !important; scrollbar-width: none }
          .stage, body { background: none !important }
          .stage * { visibility: hidden; transition: none !important; animation: none !important }
          .stage canvas ${letters ? ', #headline, #headline *' : ''} { visibility: visible }
          [data-poster], [data-still] { display: none !important }
          ${style ?? ''}
        </style></head>`,
      );
    await route.fulfill({ response, body: html });
  });
  await page.addInitScript(() => {
    // Paused before the first step. The document has no elements yet.
    new MutationObserver((_, observer) => {
      if (document.documentElement.dataset.motion !== 'on') return;
      observer.disconnect();
      document.querySelector<HTMLElement>('[data-pause]')!.click();
    }).observe(document, {
      subtree: true,
      attributeFilter: ['data-motion'],
    });
  });
  await page.goto(url);
  await page.waitForSelector('html[data-motion="on"]', { state: 'attached' });
  if (middle)
    await page.evaluate((selector) => {
      const box = document.querySelector(selector)!.getBoundingClientRect();
      window.scrollBy({
        top: box.top - (innerHeight - box.height) / 2,
        behavior: 'instant',
      });
    }, middle);
  // Until the model is there and everything has settled.
  await page.waitForTimeout(3500);
}

const rise = (value: number, over: number) => {
  if (!over) return 1;
  const t = Math.min(1, Math.max(0, value / over));
  return t * t * (3 - 2 * t);
};

/** Goes out toward its edges. */
function faded(
  pixels: Buffer,
  width: number,
  height: number,
  channels: number,
  [top, right, bottom, left]: Still['fade'],
) {
  for (let i = 0; i < width * height; i++) {
    const x = ((i % width) + 0.5) / width;
    const y = (Math.floor(i / width) + 0.5) / height;
    const share =
      rise(x, left) * rise(1 - x, right) * rise(y, top) * rise(1 - y, bottom);
    // Light goes out; what covers something becomes see-through.
    if (channels === 4) pixels[i * 4 + 3] *= share;
    else for (let c = 0; c < 3; c++) pixels[i * 3 + c] *= share;
  }
  return pixels;
}

/** What has to be laid over `under` to get `whole`, and as little of it as possible. */
async function difference(
  whole: Buffer,
  under: Buffer,
  width: number,
  height: number,
) {
  const count = width * height;
  const over = Buffer.alloc(count * 4);
  const weighted = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    let alpha = 0;
    for (let c = 0; c < 3; c++) {
      const [to, from] = [whole[i * 3 + c], under[i * 3 + c]];
      const most = to > from ? 255 - from : from;
      alpha = Math.max(alpha, Math.abs(to - from) / most);
    }
    // A shade is only the grain that hides the steps of a gradient.
    const kept = Math.max(0, alpha - 1.2 / 255);
    for (let c = 0; c < 3; c++) {
      const [to, from] = [whole[i * 3 + c], under[i * 3 + c]];
      const color = kept ? from + (to - from) / alpha : 0;
      weighted[i * 4 + c] = Math.min(255, Math.max(0, color)) * kept;
    }
    weighted[i * 4 + 3] = kept;
  }
  // Where there's next to nothing its color is a matter of chance, so it takes the one around it.
  const around = await sharp(weighted, { raw: { width, height, channels: 4 } })
    .blur(5)
    .raw({ depth: 'float' })
    .toBuffer();
  const soft = new Float32Array(
    around.buffer,
    around.byteOffset,
    around.length / 4,
  );
  for (let i = 0; i < count; i++) {
    const kept = weighted[i * 4 + 3];
    const own = rise(kept, 0.16);
    for (let c = 0; c < 3; c++) {
      const near = soft[i * 4 + c] / Math.max(1e-5, soft[i * 4 + 3]);
      const exact = kept ? weighted[i * 4 + c] / kept : near;
      over[i * 4 + c] = Math.round(
        Math.min(255, Math.max(0, near + (exact - near) * own)),
      );
    }
    over[i * 4 + 3] = Math.round(kept * 255);
  }
  return over;
}

const list = path.join(folder, 'stills.json');
const places: Record<string, unknown> = (() => {
  try {
    return JSON.parse(readFileSync(list, 'utf8'));
  } catch {
    return {};
  }
})();

const browser = await chromium.launch({
  args: ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'],
});
for (const still of stills.filter(({ name }) => name.startsWith(only))) {
  const { name, view, ratio, by, part, fade, letters } = still;
  const context = await browser.newContext({
    viewport: { width: view[0], height: view[1] },
    deviceScaleFactor: ratio,
  });
  const page = await context.newPage();
  page.on('pageerror', ({ message }) => console.log(name, message));
  await open(page, still);
  const box = by ? await page.locator(by).boundingBox() : undefined;
  const clip = (box && part?.(box)) ?? {
    x: 0,
    y: 0,
    width: view[0],
    height: view[1],
  };
  const shoot = async () =>
    sharp(await page.screenshot({ clip }))
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
  const { data, info } = await shoot();
  const { width, height } = info;
  let image;
  if (letters) {
    await page.addStyleTag({
      content: '.stage canvas { visibility: hidden !important }',
    });
    const under = await shoot();
    const over = await difference(data, under.data, width, height);
    image = sharp(faded(over, width, height, 4, fade), {
      raw: { width, height, channels: 4 },
    });
  } else
    image = sharp(faded(data, width, height, 3, fade), {
      raw: { width, height, channels: 3 },
    });
  const { size } = await image
    .avif({ quality: letters ? 55 : 52, effort: 7 })
    .toFile(path.join(folder, `stills/${name}.avif`));
  if (box)
    places[name] = {
      left: (clip.x - box.x) / box.width,
      top: (clip.y - box.y) / box.height,
      width: clip.width / box.width,
    };
  console.log(name, `${width} x ${height}`, `${(size / 1000).toFixed(0)} KB`);
  await context.close();
}
await browser.close();
const round = (_: string, value: unknown) =>
  typeof value === 'number' ? Number(value.toFixed(4)) : value;
writeFileSync(list, `${JSON.stringify(places, round, 2)}\n`);
