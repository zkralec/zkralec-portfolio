// Shoots the finished tower, into src/assets/light. It's what /work/cmmc-audit/ shows from its first paint until
// the canvas has it, and what there is of it without JavaScript or WebGL 2, there and on the home page. Shoot it
// again when the tower or its computers look different:
//
//   npm run dev
//   npm run still                            or with another address: npm run still -- http://localhost:4420
//
// It's a real picture of the page, so it needs a graphics card. The pictures are in git: no build draws them.
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import sharp from 'sharp';

const address = process.argv[2] ?? 'http://localhost:4321';
const out = path.resolve(import.meta.dirname, '../../src/assets/light');
/** What the picture has around the tower's room, in floors. `.still` in light.css puts it back there. */
const AROUND = { left: 0.4, right: 3.2, top: 0.4, bottom: 0.4 };
const FLOORS = 17.7;
const views = {
  wide: { width: 1440, height: 900, deviceScaleFactor: 2 },
  phone: { width: 390, height: 844, deviceScaleFactor: 3 },
};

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
  // Only the tower and the light: without the words beside it, and without the last picture of it.
  await page.route('**/work/cmmc-audit/', async (route) => {
    const response = await route.fetch();
    const body = (await response.text())
      .replace(/(<div class="words"[^>]*>)[\s\S]*?<\/div>/, '$1</div>')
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
  const picture = sharp(await page.screenshot())
    .extract({
      left: px(room.x - AROUND.left * floor),
      top: px(room.y - AROUND.top * floor),
      width,
      height,
    })
    .removeAlpha();
  const files = await Promise.all([
    picture
      .clone()
      .avif({ quality: 50, effort: 6 })
      .toFile(path.join(out, `tower-${name}.avif`)),
    picture
      .clone()
      .webp({ quality: 62, effort: 6 })
      .toFile(path.join(out, `tower-${name}.webp`)),
  ]);
  const sizes = files.map(({ size }) => `${Math.round(size / 1024)} KB`);
  console.log(
    `tower-${name}: ${width} × ${height}, a floor is ${floor.toFixed(2)} px, AVIF ${sizes[0]}, WebP ${sizes[1]}`,
  );
  await page.close();
}
await browser.close();
