// Shoots the finished lily and tower, into src/assets/light: what the pages show of them without JavaScript, WebGL 2
// or a graphics card. The tower's is also what /work/cmmc-audit/ shows from its first paint until the canvas has it.
// Shoot them again when they look different:
//
//   npm run dev
//   npm run still                            or with another address: npm run still -- http://localhost:4420
//
// They're real pictures of the pages, so this needs a graphics card. They're in git: no build draws them.
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import sharp, { type Sharp } from 'sharp';

const address = process.argv[2] ?? 'http://localhost:4321';
const out = path.resolve(import.meta.dirname, '../../src/assets/light');
/** What the picture has around the tower's room, in floors. `.still` in light.css puts it back there. */
const AROUND = { left: 0.4, right: 3.2, top: 0.4, bottom: 0.4 };
const FLOORS = 17.7;
const views = {
  wide: { width: 1440, height: 900, deviceScaleFactor: 2 },
  phone: { width: 390, height: 844, deviceScaleFactor: 3 },
};

/** Saves a picture in both formats, and says how large they are. */
async function save(name: string, picture: Sharp) {
  const flat = picture.removeAlpha();
  const files = await Promise.all([
    flat
      .clone()
      .avif({ quality: 50, effort: 6 })
      .toFile(path.join(out, `${name}.avif`)),
    flat
      .clone()
      .webp({ quality: 62, effort: 6 })
      .toFile(path.join(out, `${name}.webp`)),
  ]);
  const [{ width, height }] = files;
  const [avif, webp] = files.map(({ size }) => Math.round(size / 1024));
  console.log(
    `${name}: ${width} × ${height}, AVIF ${avif} KB, WebP ${webp} KB`,
  );
}

mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  args: ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'],
});
for (const [name, { deviceScaleFactor, ...viewport }] of Object.entries(
  views,
)) {
  const page = await browser.newPage({
    viewport,
    deviceScaleFactor,
    // Everything is there at once, and holds still.
    reducedMotion: 'reduce',
  });
  // Only the tower and the light: without the words beside it, and without the last picture of it. The light looks
  // for a title, so there's an empty one.
  await page.route('**/work/cmmc-audit/', async (route) => {
    const response = await route.fetch();
    const body = (await response.text())
      .replace(
        /(<div class="words"[^>]*>)[\s\S]*?<\/div>/,
        '$1<h1 data-ink="words"></h1></div>',
      )
      .replace(/<picture>[\s\S]*?<\/picture>/, '');
    await route.fulfill({ response, body });
  });
  await page.goto(`${address}/work/cmmc-audit/`);
  await page.locator('html[data-light="on"]').waitFor();
  await page.waitForTimeout(500);
  const room = await page.locator('[data-tower]').boundingBox();
  if (!room) throw new Error('The page has no tower');
  const floor = room.height / FLOORS;
  // Cut out here, to the pixel: a screenshot's own `clip` rounds to whole CSS px.
  const px = (value: number) => Math.round(value * deviceScaleFactor);
  const width = px(room.width + (AROUND.left + AROUND.right) * floor);
  const height = px(room.height + (AROUND.top + AROUND.bottom) * floor);
  await save(
    `tower-${name}`,
    sharp(await page.screenshot()).extract({
      left: px(room.x - AROUND.left * floor),
      top: px(room.y - AROUND.top * floor),
      width,
      height,
    }),
  );
  await page.close();
}

// The lily is in the middle of its room, clear of the words, and one picture does for every screen.
const { deviceScaleFactor, ...viewport } = views.wide;
const page = await browser.newPage({
  viewport,
  deviceScaleFactor,
  reducedMotion: 'reduce',
});
await page.goto(`${address}/`);
await page.locator('html[data-light="on"]').waitFor();
await page.locator('#work').scrollIntoViewIfNeeded();
await page.evaluate(() =>
  document.querySelector('#work')?.scrollIntoView({ behavior: 'instant' }),
);
await page.locator('#work[data-state="built"]').waitFor();
await page.waitForTimeout(500);
const room = await page.locator('[data-lily]').boundingBox();
if (!room) throw new Error('The home page has no lily');
const side = Math.min(room.width, room.height);
await save(
  'lily',
  sharp(
    await sharp(await page.screenshot())
      .extract({
        left: Math.round(
          (room.x + (room.width - side) / 2) * deviceScaleFactor,
        ),
        top: Math.round(
          (room.y + (room.height - side) / 2) * deviceScaleFactor,
        ),
        width: Math.round(side * deviceScaleFactor),
        height: Math.round(side * deviceScaleFactor),
      })
      .toBuffer(),
  ).resize(1200),
);
await browser.close();
