/**
 * Saves the first picture of each scene, crew included, which the page shows until the scene itself has loaded:
 *
 *     npx astro dev --port 4401
 *     node scripts/tiny-crew/poster.mjs when-wide when-tall triage-wide triage-tall hello-wide hello-tall
 *
 * Run it after bake.mjs, or after a change to anything that moves.
 */
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
import sharp from 'sharp';

const out = 'src/assets/lab/tiny-crew/posters';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  args: ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'],
});
for (const name of process.argv.slice(2)) {
  const page = await browser.newPage();
  page.on('pageerror', (error) => console.error(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') console.error(message.text());
  });
  await page.goto(`http://localhost:4401/lab/tiny-crew?poster=${name}`);
  await page.waitForFunction(() => 'poster' in window);
  const url = await page.evaluate(
    (ratio) => window.poster(ratio),
    // Pixels to one of the design's
    name.endsWith('tall') ? 3 : name.startsWith('triage') ? 3.3 : 1.5,
  );
  const info = await sharp(Buffer.from(url.split(',')[1], 'base64'))
    .removeAlpha()
    .webp({ quality: 93, smartSubsample: true, effort: 6 })
    .toFile(`${out}/${name}.webp`);
  console.log(`${out}/${name}.webp`, info.width, info.height, `${Math.round(info.size / 1000)} KB`); // prettier-ignore
  await page.close();
}
await browser.close();
