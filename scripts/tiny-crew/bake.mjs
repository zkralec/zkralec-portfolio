/**
 * Saves the still pictures of a set for the page that moves (src/scripts/tiny-crew/bake.ts):
 *
 *     npx astro dev --port 4401
 *     node scripts/tiny-crew/bake.mjs when-wide work-wide when-tall work-tall
 *     node scripts/tiny-crew/bake.mjs triage-wide triage-tall hello-wide hello-tall
 *
 * Each set becomes two pictures: with its headline and without, or with its windows lit and dark. A letter
 * that falls uncovers the second.
 */
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
import sharp from 'sharp';

const out = 'src/assets/lab/tiny-crew/plates';
const sizes = {
  'when-wide': [2040, 1140, 1.5],
  'work-wide': [2040, 1140, 1.5],
  'when-tall': [430, 680, 3],
  'work-tall': [430, 680, 3],
  'triage-wide': [880, 500, 3.3],
  'triage-tall': [480, 490, 3],
  'hello-wide': [2040, 1140, 1.5],
  'hello-tall': [430, 530, 3],
};
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  args: ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'],
});
for (const name of process.argv.slice(2)) {
  const [width, height, ratio] = sizes[name];
  for (const lit of [true, false]) {
    const page = await browser.newPage({ viewport: { width, height } });
    page.on('pageerror', (error) => console.error(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') console.error(message.text());
    });
    await page.goto(`http://localhost:4401/lab/tiny-crew?bake=${name}`);
    await page.waitForFunction(() => 'bake' in window);
    const url = await page.evaluate(
      ([lit, ratio]) => window.bake(lit, ratio),
      [lit, ratio],
    );
    const picture = sharp(Buffer.from(url.split(',')[1], 'base64')).removeAlpha(); // prettier-ignore
    const file = `${out}/${name}${lit ? '' : '-bare'}`;
    // Without letters there is little to see but gradients: half the size will do.
    const small = lit || name.startsWith('triage') ? picture : picture.resize({ width: Math.round((width * ratio) / 2) }); // prettier-ignore
    const png = await small.png().toBuffer();
    if (process.env.KEEP) await sharp(png).toFile(`${process.env.KEEP}/${name}${lit ? '' : '-bare'}.png`); // prettier-ignore
    const info = await sharp(png)
      .webp({ quality: lit ? 86 : 90, smartSubsample: true, effort: 6 })
      .toFile(`${file}.webp`);
    console.log(`${file}.webp`, info.width, info.height, `${Math.round(info.size / 1000)} KB`); // prettier-ignore
    await page.close();
  }
}
await browser.close();
